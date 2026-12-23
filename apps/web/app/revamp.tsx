'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { moduleIds,modules,type ModuleId,type ModuleRow,type ModuleUpload,type Snapshot } from '@rigata/shared'
import { Button } from '../components/ui/button'
import { api, ApiError, db } from './local'
import { Chart } from './chart'

type History = { version:number; at:string; actor:string; source?:string; sourceSwitch?:boolean }
type Dataset = { version:number; rows:ModuleRow[]; history:History[] }
type Progress = { up3:string; devices:number; latest?:ModuleRow; modules:{module:ModuleId;version:number;count:number;at?:string}[] }
type Column = { name:string; type:string }
type Source = { id:string; at:string; bytes:number; tables:{name:string; columns:Column[]}[]; mappings:{up3:string;module:ModuleId;table:string}[] }
type Sources = { active:string|null; sources:Source[]; activations:{id:string;actor:string;at:string}[] }
export type ModuleEntry = ModuleUpload & { profile:string; status:'pending'|'failed'|'conflict'; message?:string }

const message = (error: unknown) => error instanceof Error ? error.message : 'Permintaan gagal.'
const draftFields = (module: ModuleId) => ['device_id','timestamp',...modules[module].fields]
const date = (value?: string) => value ? new Date(value).toLocaleString('id-ID') : '—'

function csv(text: string) {
  const lines: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i=0;i<text.length;i++) {
    const char = text[i]
    if (char==='"') {
      if (quoted && text[i+1]==='"') { cell+='"'; i++ }
      else if (quoted || !cell) quoted=!quoted
      else throw new Error('Kutip CSV tidak valid.')
    } else if (!quoted && char===',') {
      row.push(cell); cell=''
    } else if (!quoted && (char==='\r' || char==='\n')) {
      row.push(cell)
      if (row.some(Boolean)) lines.push(row)
      row=[]; cell=''
      if (char==='\r' && text[i+1]==='\n') i++
    } else cell+=char
  }
  if (quoted) throw new Error('Kutip CSV belum ditutup.')
  row.push(cell)
  if (row.some(Boolean)) lines.push(row)
  const headers = lines.shift()?.map(header=>header.trim()) ?? []
  if (new Set(headers).size!==headers.length || lines.some(line=>line.length!==headers.length)) throw new Error('Header atau jumlah kolom CSV tidak valid.')
  return lines.map(line=>Object.fromEntries(headers.map((header,index)=>[header,line[index].trim()])))
}

async function parse(file: File, module: ModuleId): Promise<ModuleRow[]> {
  if (file.size>512*1024) throw new Error('Ukuran maksimum unggahan modul adalah 512 KiB.')
  const raw = (await file.text()).replace(/^\uFEFF/,'')
  const data: unknown = /\.json$/i.test(file.name) ? JSON.parse(raw) : /\.csv$/i.test(file.name) ? csv(raw) : null
  if (!Array.isArray(data) || !data.length || data.length>250) throw new Error('Gunakan CSV atau array JSON berisi 1–250 baris.')
  const allowed = new Set(draftFields(module))
  for (const item of data) {
    if (!item || typeof item!=='object' || typeof item.device_id!=='string' || typeof item.timestamp!=='string' ||
      Object.entries(item).some(([key,value])=>!allowed.has(key) || !['string','number'].includes(typeof value))) {
      throw new Error('Periksa kolom template, device_id, timestamp, dan tipe nilai.')
    }
  }
  return data as ModuleRow[]
}

export function useModuleQueue(profile: string|undefined,online: boolean) {
  const [entries,setEntries] = useState<ModuleEntry[]>([])
  const [notice,setNotice] = useState('')
  const refresh = useCallback(async ()=>{
    setEntries(profile ? await db.moduleQueue.where('profile').equals(profile).toArray() : [])
  },[profile])
  useEffect(()=>{
    void refresh().catch(error=>setNotice(message(error)))
  },[refresh])
  useEffect(()=>{
    if (!online || !profile) return
    let stopped = false
    let running = false
    const flush = async ()=>{
      if (running) return
      running = true
      try {
        for (const entry of await db.moduleQueue.where('profile').equals(profile).toArray()) {
          if (stopped || entry.status!=='pending') continue
          try {
            const {profile:_profile,status:_status,message:_message,...body} = entry
            const result = await api<{version:number}>('revamp/module/publish',profile,body)
            await db.transaction('rw',db.moduleQueue,db.moduleVersions,async ()=>{
              await db.moduleQueue.delete(entry.key)
              await db.moduleVersions.put({id:[profile,entry.up3,entry.module].join('/'),version:result.version})
            })
            if (!stopped) setNotice('Unggahan '+modules[entry.module].label+' tersinkron.')
          } catch (error) {
            if (error instanceof ApiError && error.status>=400 && error.status<500 && ![401,408,429].includes(error.status)) {
              await db.moduleQueue.update(entry.key,{status:error.status===409?'conflict':'failed',message:message(error)})
            }
          }
        }
        if (!stopped) await refresh()
      } finally { running=false }
    }
    const run = () => void flush().catch(error=>{if (!stopped) setNotice(message(error))})
    run()
    const timer = window.setInterval(run,2500)
    return ()=>{ stopped=true; window.clearInterval(timer) }
  },[profile,online,refresh])
  return { entries,notice,refresh }
}

function Grid({ rows,fields }: {rows:Record<string,unknown>[];fields:readonly string[]}) {
  if (!rows.length) return <p>Belum ada data.</p>
  return <div className="table-scroll"><table><thead><tr>{fields.map(field=><th key={field}>{field}</th>)}</tr></thead><tbody>
    {rows.map((row,index)=><tr key={index}>{fields.map(field=><td key={field}>{String(row[field]??'—')}</td>)}</tr>)}
  </tbody></table></div>
}

function download(module: ModuleId, format: 'csv'|'json', deviceId: string) {
  const fields = draftFields(module)
  const content = format==='csv' ? fields.join(',')+'\n' :
    JSON.stringify([Object.fromEntries(fields.map(field=>[field,
      field==='device_id'?deviceId:field==='timestamp'?new Date().toISOString():'',
    ]))],null,2)+'\n'
  const href = URL.createObjectURL(new Blob([content],{type:format==='csv'?'text/csv;charset=utf-8':'application/json'}))
  const link = document.createElement('a')
  link.href=href
  link.download='rigata-'+module+'-draft.'+format
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(()=>URL.revokeObjectURL(href),5000)
}

const monitorNames: Record<string,string> = {
  voltage_ln:'Voltage L-N',voltage_ll:'Voltage L-L',current:'Current',terminal_1:'Terminal 1',terminal_2:'Terminal 2',
  terminal_3:'Terminal 3',terminal_4:'Terminal 4',terminal_5:'Terminal 5',frequency:'Frequency',power_factor:'Power Factor',
  power:'Power',active_energy:'Active Energy',reactive_energy:'Reactive Energy',apparent_energy:'Apparent Energy',
  thd_voltage:'THD Voltage',thd_current:'THD Current',temperature:'Temperature',humidity:'Humidity',alarm:'Alarm',unbalance:'Unbalance',
}

function ModuleTelemetry({ snapshot, up3, module, rows }: {snapshot:Snapshot;up3:string;module:ModuleId;rows:ModuleRow[]}) {
  const devices = snapshot.devices.filter(item=>item.owner===up3)
  const [chosen,setChosen] = useState('')
  const [metric,setMetric] = useState('voltage_ln')
  const [series,setSeries] = useState('')
  const device = devices.find(item=>item.id===chosen) ?? devices.find(item=>rows.some(row=>row.device_id===item.id)) ?? devices[0]
  if (!device) return null
  const data = rows.filter(row=>row.device_id===device.id)
  const seriesOptions = [...new Set(data.map(row=>String(row.metric??'')).filter(Boolean))]
  const selectedSeries = seriesOptions.includes(series)?series:seriesOptions[0]
  const trend = data.filter(row=>module==='monitor'?typeof row[metric]==='number':row.metric===selectedSeries && typeof row.value==='number')
    .slice(0,48).reverse().map(row=>({at:row.timestamp,value:Number(row[module==='monitor'?metric:'value'])}))
  const min = Math.min(...trend.map(point=>point.value))
  const max = Math.max(...trend.map(point=>point.value))
  const start = Date.parse(trend[0]?.at??'')
  const span = Math.max(1,Date.parse(trend.at(-1)?.at??'')-start)
  const coords = trend.map(point=>({x:16+668*(Date.parse(point.at)-start)/span,y:20+115*(1-(point.value-min)/(max-min||1))}))
  return <div className="revamp-mapping revamp-telemetry">
    <label>Perangkat<select value={device.id} onChange={event=>setChosen(event.target.value)}>{devices.map(item=><option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}</select></label>
    {module==='monitor' && data.length>0 && <><p>{date(data[0].timestamp)}</p><dl className="revamp-readings">
      {modules.monitor.fields.map(field=><div key={field}><dt>{monitorNames[field]}</dt><dd>{String(data[0][field]??'—')}</dd></div>)}
    </dl></>}
    {module==='monitor' && data.length>0 && <label>Seri grafik<select value={metric} onChange={event=>setMetric(event.target.value)}>
      {modules.monitor.fields.filter(field=>field!=='alarm').map(field=><option key={field} value={field}>{monitorNames[field]}</option>)}
    </select></label>}
    {module==='grafik' && seriesOptions.length>0 && <label>Seri grafik<select value={selectedSeries} onChange={event=>setSeries(event.target.value)}>
      {seriesOptions.map(item=><option key={item}>{item}</option>)}
    </select></label>}
    {trend.length>0 && <div className="revamp-trend"><svg viewBox="0 0 700 150" role="img" aria-label="Grafik data modul berdasarkan waktu">
      <polyline points={coords.map(point=>point.x+','+point.y).join(' ')} fill="none" stroke="var(--chart-line)" strokeWidth="3"/>
      {coords.map((point,index)=><circle key={index} cx={point.x} cy={point.y} r="4" fill="var(--chart-line)"><title>{date(trend[index].at)} · {trend[index].value}</title></circle>)}
    </svg><p>{date(trend[0].at)} – {date(trend.at(-1)?.at)} · Rentang {min}–{max}</p></div>}
    {data.length===0 && <div className="revamp-trend"><Chart readings={snapshot.telemetry[device.id]??[]} source={snapshot.telemetrySource} locations={snapshot.locations}/></div>}
  </div>
}

export function ModulePanel({ snapshot,module,online,queue }: {snapshot:Snapshot;module:ModuleId;online:boolean;queue:ReturnType<typeof useModuleQueue>}) {
  const available = snapshot.locations.filter(item=>item.kind==='up3')
  const [chosen,setChosen] = useState('')
  const up3 = available.some(item=>item.id===chosen) ? chosen : available[0]?.id ?? ''
  const profile = snapshot.user.id
  const [state,setState] = useState<Dataset>()
  const [version,setVersion] = useState<number>()
  const [selected,setSelected] = useState('')
  const [draft,setDraft] = useState<ModuleRow[]>([])
  const [notice,setNotice] = useState('')
  const [busy,setBusy] = useState(false)
  const [review,setReview] = useState<string>()
  const [revision,setRevision] = useState(0)
  const fields = draftFields(module)
  const offlineKey = [profile,up3,module].join('/')
  const entries = queue.entries.filter(entry=>entry.up3===up3 && entry.module===module)
  const queueKey = entries.map(item=>item.key+item.status).join(',')
  useEffect(()=>{
    let active = true
    setState(undefined)
    setVersion(undefined)
    if (!up3) return
    const load = async ()=>{
      if (!online) {
        const cached = await db.moduleVersions.get(offlineKey)
        if (active) setVersion(cached?.version)
        return
      }
      const result = await api<Dataset>('revamp/module/'+encodeURIComponent(up3)+'/'+module+(selected?'/'+selected:''))
      await db.moduleVersions.put({id:offlineKey,version:result.version})
      if (active) { setState(result); setVersion(result.version) }
    }
    void load().catch(error=>{if(active) setNotice(message(error))})
    return ()=>{active=false}
  },[online,offlineKey,module,selected,up3,queueKey,revision])

  async function prepare(file?: File) {
    setDraft([]); setReview(undefined); setNotice('')
    if (!file || version===undefined) return
    try {
      const rows = await parse(file,module)
      if (online) await api('revamp/module/preview',profile,{key:crypto.randomUUID(),up3,module,baseVersion:version,rows})
      setDraft(rows)
    } catch (error) { setNotice(message(error)) }
  }

  async function save() {
    if (version===undefined || !draft.length || busy) return
    setBusy(true)
    try {
      if (JSON.stringify(draft).length>512*1024) throw new Error('Draf melampaui 512 KiB.')
      await db.transaction('rw',db.moduleQueue,async ()=>{
        const all = await db.moduleQueue.toArray()
        if (all.length>=16) throw new Error('Antrean modul penuh.')
        if (all.some(item=>item.profile===profile && item.up3===up3 && item.module===module && item.key!==review)) {
          throw new Error('Selesaikan unggahan tertunda pada modul ini terlebih dahulu.')
        }
        if (review) await db.moduleQueue.delete(review)
        await db.moduleQueue.add({key:crypto.randomUUID(),baseVersion:version,up3,module,rows:draft,profile,status:'pending'})
      })
      await queue.refresh()
      setDraft([]); setReview(undefined); setNotice('Pending Sync')
    } catch (error) { setNotice(message(error)) }
    finally { setBusy(false) }
  }

  return <section className="panel revamp-panel">
    <h2>{modules[module].label}</h2>
    <label>UP3<select value={up3} onChange={event=>{setChosen(event.target.value);setSelected('');setDraft([]);setReview(undefined)}}>{available.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    {!up3 && <p>Tidak ada UP3 dalam cakupan akun.</p>}
    {up3 && <><div className="revamp-actions"><Button variant="outline" onClick={()=>download(module,'csv','')}>Unduh template CSV draft</Button>
      <Button variant="outline" onClick={()=>download(module,'json',snapshot.devices.find(device=>device.owner===up3)?.id??'')}>Unduh template JSON draft</Button>
      {snapshot.user.role==='up3' && <label>Berkas CSV atau JSON<input type="file" accept=".csv,.json" disabled={version===undefined} onChange={event=>{void prepare(event.target.files?.[0]);event.target.value=''}}/></label>}
    </div>
    {!online && version===undefined && <p>Buka modul ini saat online untuk menyimpan versi dasar.</p>}
    {notice && <p role="status">{notice}</p>}
    {queue.notice && <p role="status">{queue.notice}</p>}
    {entries.map(entry=><div className="notice" key={entry.key}><div><strong>{entry.status==='pending'?'Pending Sync':'Sync Failed'}</strong> {entry.message}</div>
      {entry.status!=='pending' && <><Button variant="outline" disabled={!online} onClick={()=>{setVersion(undefined);setState(undefined);setSelected('');setRevision(value=>value+1);setDraft(entry.rows);setReview(entry.key)}}>Tinjau ulang</Button>
        <Button variant="ghost" onClick={()=>void db.moduleQueue.delete(entry.key).then(queue.refresh)}>Buang draf</Button></>}
    </div>)}
    {draft.length>0 && <><h3>Preview draf</h3><Grid rows={draft.slice(0,10)} fields={fields}/>
      <p>{draft.length} baris · versi dasar {version??'—'}</p>
      <Button disabled={busy || version===undefined || (Boolean(review) && !state)} onClick={()=>void save()}>{review?'Konfirmasi setelah meninjau versi server':'Simpan ke antrean'}</Button>
    </>}
    <h3>Data {selected?'versi '+selected:'terkini'}</h3>
    {state && <><label>Riwayat upload<select value={selected} onChange={event=>setSelected(event.target.value)}><option value="">Terkini</option>
      {state.history.map(item=><option key={item.version} value={item.version}>v{item.version} · {date(item.at)} · {item.sourceSwitch?'Pergantian sumber':item.source?'include.db':'Unggahan UP3'}</option>)}
    </select></label><Grid rows={state.rows} fields={fields}/></>}
    {(module==='monitor'||module==='grafik') && <ModuleTelemetry snapshot={snapshot} up3={up3} module={module} rows={state?.rows??[]}/>}
    </>}
  </section>
}

export function ProgressPanel({snapshot,online}: {snapshot:Snapshot;online:boolean}) {
  const [items,setItems] = useState<Progress[]>([])
  const [notice,setNotice] = useState('')
  useEffect(()=>{
    let live = true
    if (online) void api<Progress[]>('revamp/progress').then(value=>{if(live)setItems(value)}).catch(error=>{if(live)setNotice(message(error))})
    return ()=>{live=false}
  },[online,snapshot.user.id])
  if (!['admin','uid','up3'].includes(snapshot.user.role)) return null
  return <section className="panel revamp-panel"><h2>Progres modul UP3</h2>
    {notice && <p role="alert">{notice}</p>}
    {!online && <p>Sambungkan kembali untuk memperbarui progres.</p>}
    <p>{items.length} UP3 · {items.filter(item=>item.modules.some(module=>!module.count)).length} belum melengkapi seluruh modul</p>
    <Grid fields={['UP3','Perangkat','Kelengkapan','Upload terakhir','Pembacaan Monitor terbaru',...moduleIds.map(module=>modules[module].label)]} rows={items.map(item=>({
      UP3:snapshot.locations.find(location=>location.id===item.up3)?.name ?? item.up3, Perangkat:item.devices,
      Kelengkapan:item.modules.filter(module=>module.count).length+' / '+moduleIds.length,
      'Upload terakhir':date(item.modules.map(module=>module.at??'').sort().at(-1)),
      'Pembacaan Monitor terbaru':item.latest ? [
        item.latest.device_id,date(item.latest.timestamp),
        ...['voltage_ln','current','frequency','alarm'].filter(field=>item.latest?.[field]!==undefined)
          .map(field=>monitorNames[field]+' '+item.latest?.[field]),
      ].join(' · ') : '—',
      ...Object.fromEntries(item.modules.map(module=>[modules[module.module].label,module.count ? module.count+' baris · v'+module.version : 'Belum lengkap'])),
    }))}/>
    <a className="button button-outline" href="#modul-monitor">Buka Monitor perangkat</a>
  </section>
}

export function IncludePanel({online}: {online:boolean}) {
  const [state,setState] = useState<Sources>()
  const [units,setUnits] = useState<{id:string;name:string}[]>([])
  const [selected,setSelected] = useState('')
  const [tableName,setTableName] = useState('')
  const [module,setModule] = useState<ModuleId>('monitor')
  const [sample,setSample] = useState<Record<string,unknown>[]>([])
  const [notice,setNotice] = useState('')
  const source = state?.sources.find(item=>item.id===selected) ?? state?.sources[0]
  const table = source?.tables.find(item=>item.name===tableName) ?? source?.tables[0]
  const refresh = async ()=>{
    const [sources,up3] = await Promise.all([api<Sources>('revamp/include'),api<typeof units>('revamp/up3')])
    setState(sources); setUnits(up3)
  }
  useEffect(()=>{if(online)void refresh().catch(error=>setNotice(message(error)))},[online])
  const action = async (callback:()=>Promise<unknown>, success:string)=>{
    try { await callback(); await refresh(); setNotice(success) }
    catch (error) { setNotice(message(error)) }
  }
  async function upload(file: File) {
    if (file.name!=='include.db' || file.size>6*1024*1024) throw new Error('Gunakan include.db hingga 6 MiB.')
    const content = await new Promise<string>((resolve,reject)=>{
      const reader = new FileReader()
      reader.onload = ()=>resolve(String(reader.result).split(',')[1])
      reader.onerror = reject
      reader.readAsDataURL(file)
    })
    const result = await api<Source>('revamp/include',undefined,{name:file.name,content})
    setSelected(result.id)
  }
  return <section className="panel revamp-panel"><h2>Sumber include.db</h2>
    <p>{online?'Koneksi lokal tersedia':'Offline · unggahan database memerlukan koneksi'} · {state?.active?'Versi aktif '+state.active.slice(0,12):'Belum ada sumber aktif'}</p>
    {notice && <p role="status">{notice}</p>}
    <label>Unggah SQLite tervalidasi<input type="file" accept=".db" disabled={!online} onChange={event=>{const file=event.target.files?.[0];if(file)void action(()=>upload(file),'File SQLite lolos pemeriksaan integritas.');event.target.value=''}}/></label>
    {source && table && <>
      <label>Riwayat sumber<select value={source.id} onChange={event=>{setSelected(event.target.value);setTableName('');setSample([])}}>
        {state?.sources.map(item=><option value={item.id} key={item.id}>{date(item.at)} · {item.id.slice(0,12)} · {item.bytes} byte</option>)}
      </select></label>
      <label>Tabel<select value={table.name} onChange={event=>{setTableName(event.target.value);setSample([])}}>{source.tables.map(item=><option key={item.name}>{item.name}</option>)}</select></label>
      <Grid fields={['name','type']} rows={table.columns}/>
      <Button variant="outline" disabled={!online} onClick={()=>void api<Record<string,unknown>[]>('revamp/include/'+source.id+'/sample/'+encodeURIComponent(table.name)).then(setSample).catch(error=>setNotice(message(error)))}>Preview sampel</Button>
      {sample.length>0 && <Grid rows={sample} fields={table.columns.map(item=>item.name)}/>}
      <h3>Pemetaan modul</h3>
      <form key={source.id+'/'+table.name+'/'+module} className="revamp-mapping" onSubmit={event=>{
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const columns = Object.fromEntries(draftFields(module).map(field=>[field,String(data.get(field)??'')]).filter(([,column])=>column))
        void action(()=>api('revamp/include/'+source.id+'/map',undefined,{up3:data.get('up3'),module,table:table.name,columns}),'Pemetaan tersimpan.')
      }}>
        <label>UP3<select name="up3" required>{units.map(unit=><option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
        <label>Modul<select value={module} onChange={event=>setModule(event.target.value as ModuleId)}>{moduleIds.map(id=><option key={id} value={id}>{modules[id].label}</option>)}</select></label>
        {draftFields(module).map(field=><label key={field}>{field}<select name={field} required={field==='device_id'||field==='timestamp'}><option value="">Pilih kolom</option>{table.columns.map(column=><option key={column.name}>{column.name}</option>)}</select></label>)}
        <Button type="submit" disabled={!online || Boolean(state?.activations.some(item=>item.id===source.id))}>Simpan pemetaan</Button>
      </form>
      <Grid rows={source.mappings} fields={['up3','module','table']}/>
      <Button disabled={!online || !source.mappings.length || source.id===state?.active} onClick={()=>void action(()=>api('revamp/include/'+source.id+'/activate',undefined,{}),'Versi sumber aktif.')}>
        {state?.activations.some(item=>item.id===source.id)?'Pulihkan versi ini':'Validasi dan aktifkan'}
      </Button>
      <h3>Riwayat aktivasi</h3><Grid rows={state?.activations.map(item=>({...item,id:item.id.slice(0,12),at:date(item.at)}))??[]} fields={['id','at','actor']}/>
    </>}
  </section>
}

type Registration = {id:string;name:string;email:string;up3:string;at:string;approvedAt?:string}
export function Registrations({snapshot,online}: {snapshot:Snapshot;online:boolean}) {
  const [items,setItems] = useState<Registration[]>([])
  const [notice,setNotice] = useState('')
  const load = ()=>api<Registration[]>('revamp/registrations').then(setItems).catch(error=>setNotice(message(error)))
  useEffect(()=>{if(online)void load()},[online])
  return <section className="panel revamp-panel"><h2>Persetujuan registrasi UP3</h2>
    {notice && <p role="status">{notice}</p>}
    {!items.length && <p>Belum ada pendaftaran.</p>}
    {items.map(item=><div className="revamp-actions" key={item.id}><span>{item.name} · {item.email} · {snapshot.locations.find(unit=>unit.id===item.up3)?.name??item.up3}</span>
      {item.approvedAt?<span>Disetujui {date(item.approvedAt)}</span>:<Button disabled={!online} onClick={()=>void api('revamp/registrations/'+item.id,undefined,{}).then(load).catch(error=>setNotice(message(error)))}>Setujui</Button>}
    </div>)}
  </section>
}

export function RegisterForm() {
  const [notice,setNotice] = useState('')
  const [busy,setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form=event.currentTarget
    setBusy(true)
    try {
      await api('revamp/register',undefined,Object.fromEntries(new FormData(form)))
      form.reset()
      setNotice('Pendaftaran diterima. Tunggu verifikasi Admin sebelum masuk.')
    } catch(error) { setNotice(message(error)) }
    finally { setBusy(false) }
  }
  return <details><summary>Daftar akun UP3</summary><form onSubmit={submit} className="revamp-mapping">
    <label>Nama<input name="name" maxLength={120} required/></label>
    <label>Email<input name="email" type="email" maxLength={190} required/></label>
    <label>Password registrasi<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={256} required/></label>
    <label>Kode UP3<input name="up3" maxLength={80} required/></label>
    <Button type="submit" disabled={busy}>Kirim pendaftaran</Button>{notice && <p role="status">{notice}</p>}
  </form></details>
}
