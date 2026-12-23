'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Activity, ArrowLeft, ArrowRight, ArrowUpRight, Bell, Building2, ChevronLeft,
  ChevronRight, CircleHelp, ClipboardList, CloudOff, Download, Gauge, LayoutDashboard, MapPin,
  Menu, Plus, Radio, RefreshCw, Search, Server, Signal, SlidersHorizontal, Users, Wrench, X, Zap
} from 'lucide-react'
import { MQTT_TOPIC, ONLINE_MS, moduleIds,modules,type Command, type Device, type Location, type LocationKind, type Snapshot, type User } from '@rigata/shared'
import { Button } from '../components/ui/button'
import { Chart } from './chart'
import { api, overlay, target, type Entry } from './local'
import { useRegistry } from './use-registry'
import { IncludePanel,ModulePanel,ProgressPanel,RegisterForm,Registrations,useModuleQueue } from './revamp'

const navigation = [
  { id:'dashboard',name:'Dashboard',icon:LayoutDashboard },
  { id:'perangkat',name:'Registry Perangkat',icon:Server },
  { id:'lokasi',name:'Master Lokasi',icon:MapPin },
  { id:'telemetri',name:'Telemetri',icon:Activity },
  { id:'pengguna',name:'Manajemen Pengguna',icon:Users },
  { id:'aktivitas',name:'Riwayat Aktivitas',icon:ClipboardList },
]
const statuses = { baru:'Baru',aktif:'Aktif',nonaktif:'Nonaktif',rusak:'Rusak' }
const kindNames = { up3:'UP3',ulp:'ULP',gardu:'Gardu' }
type Modal = { type:'provision' } | { type:'edit' | 'move' | 'withdraw'; device:Device } |
  { type:'location'; item:Location } | { type:'user' | 'password'; item:User } | { type:'sync' | 'help' }
const dateTime = new Intl.DateTimeFormat('id-ID',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jakarta'})
const dateOnly = new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Jakarta'})
const formatDate = (value: string | null) => value ? dateTime.format(new Date(value))+' WIB' : '—'
const isOnline = (device: Device, reference: number) =>
  device.status === 'aktif' && !!device.lastSeen && reference-Date.parse(device.lastSeen) <= ONLINE_MS
const locationFor = (snapshot: Snapshot, id?: string | null) => snapshot.locations.find(item => item.id === id)
const unplaced = (device: Device) => device.placementState === 'restricted' ? 'Lokasi di luar cakupan' : 'Gudang / belum terpasang'
function where(snapshot: Snapshot, device: Device) {
  const placement = snapshot.placements.find(row=>row.deviceId===device.id && row.end===null)
  const gardu = locationFor(snapshot,placement?.gardu)
  const ulp = locationFor(snapshot,gardu?.parent)
  const up3 = locationFor(snapshot,ulp?.parent)
  return { gardu, ulp, up3 }
}
function Badge({ children,tone = 'muted' }: { children:React.ReactNode; tone?: string }) {
  return <span className={'badge badge-'+tone}>{children}</span>
}
function ConnectionBadge({ device,now }: { device:Device;now:number }) {
  const connected = isOnline(device,now)
  return <Badge tone={connected?'green':'red'}><i/>{connected?'Online':'Offline'}</Badge>
}

export function Rigata() {
  const registry = useRegistry()
  const [route,setRoute] = useState('dashboard')
  const [sidebar,setSidebar] = useState(false)
  const [modal,setModal] = useState<Modal>()
  const [notice,setNotice] = useState('')
  const [token,setToken] = useState<{ id:string;token:string }>()
  const [formBusy,setFormBusy] = useState(false)
  const [up3,setUp3] = useState('')
  const [ulp,setUlp] = useState('')
  const [gardu,setGardu] = useState('')
  const [query,setQuery] = useState('')
  const [page,setPage] = useState(1)
  const [kind,setKind] = useState<LocationKind>('up3')
  const [meter,setMeter] = useState('')
  const [clock,setClock] = useState<number>()
  const dialog = useRef<HTMLDialogElement>(null)
  const snapshot = useMemo(()=>registry.snapshot && overlay(registry.snapshot,registry.queue),[registry.snapshot,registry.queue])

  useEffect(()=>{
    const read = () => { setRoute(window.location.hash.slice(1) || 'dashboard'); setSidebar(false) }
    read()
    window.addEventListener('hashchange',read)
    const timer = window.setInterval(()=>setClock(Date.now()),10000)
    return ()=>{ window.removeEventListener('hashchange',read); window.clearInterval(timer) }
  },[])
  useEffect(()=>{
    if (modal) dialog.current?.showModal()
    else dialog.current?.close()
  },[modal])

  const section = route.split('/')[0]
  const deviceId = route.split('/')[1]
  const device = snapshot?.devices.find(item=>item.id===deviceId)
  const role = snapshot?.user.role
  const module = moduleIds.find(id=>section==='modul-'+id)
  const moduleQueue = useModuleQueue(snapshot?.user.id,registry.online)
  const admin = role==='admin'
  const canWrite = role === 'admin' || role === 'operator'
  const now = snapshot ? Math.max(Date.parse(snapshot.at),clock ?? Date.now()) : 0
  const up3s = snapshot?.locations.filter(item=>item.kind==='up3') ?? []
  const ulps = snapshot?.locations.filter(item=>item.kind==='ulp' && (!up3 || item.parent===up3)) ?? []
  const stations = snapshot?.locations.filter(item=>item.kind==='gardu' && (ulp ? item.parent===ulp : ulps.some(unit=>unit.id===item.parent))) ?? []
  const visible = snapshot?.devices.filter(item=>{
    const location = where(snapshot,item)
    return (!up3 || location.up3?.id===up3 || (!location.up3 && item.owner===up3)) &&
      (!ulp || location.ulp?.id===ulp) && (!gardu || location.gardu?.id===gardu) &&
      [item.name,item.id,location.gardu?.name,location.gardu?.code].some(value=>value?.toLowerCase().includes(query.trim().toLowerCase()))
  }) ?? []
  const activeCount = visible.filter(item=>isOnline(item,now)).length
  const inactiveCount = visible.filter(item=>item.status==='nonaktif').length
  const brokenCount = visible.filter(item=>item.status==='rusak').length
  const scopedStations = stations.filter(item=>!gardu || item.id===gardu)
  const scopedUnits = ulps.filter(item=>gardu ? scopedStations.some(row=>row.parent===item.id) : !ulp || item.id===ulp)
  const scopedUp3s = up3s.filter(item=>ulp || gardu ? scopedUnits.some(row=>row.parent===item.id) : !up3 || item.id===up3)
  const pending = [...registry.queue,...moduleQueue.entries].filter(entry=>entry.status==='pending').length
  const blocked = registry.queue.length+moduleQueue.entries.length-pending
  const storagePercent = Math.round(100*registry.storage.used/registry.storage.limit)
  const syncLabel = blocked ? 'Sync Failed' : pending ? 'Pending Sync' : registry.online ? 'Online' : 'Offline'
  const syncTone = blocked ? 'failed' : pending ? 'pending' : registry.online ? 'online' : 'offline'
  const meterId = visible.some(item=>item.id===meter) ? meter : visible.find(item=>snapshot?.telemetry[item.id]?.length)?.id ?? ''
  const maxPage = Math.max(1,Math.ceil(visible.length/6))
  const displayedPage = Math.min(page,maxPage)
  const resetPage = () => setPage(1)
  const clearFilters = () => { setUp3('');setUlp('');setGardu('');setQuery('');resetPage() }
  const close = () => { setModal(undefined);setToken(undefined);setNotice('') }
  const show = (value: Modal) => { setNotice('');setToken(undefined);setModal(value) }
  const queued = (id: string) => registry.queue.some(entry=>target(entry.command)===id)
  const primary = section === 'lokasi' ? 'Tambah lokasi' : section === 'pengguna' ? 'Tambah pengguna' : 'Provisioning'
  const create = () => {
    if (section==='lokasi') show({ type:'location',item:{ id:crypto.randomUUID(),kind,code:'',name:'',active:true,parent:null,version:0 } })
    else if (section==='pengguna') show({ type:'user',item:{ id:crypto.randomUUID(),name:'',email:'',role:'operator',active:true,up3:[],version:0 } })
    else show({ type:'provision' })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!modal || !snapshot) return
    const form = new FormData(event.currentTarget)
    const value = (key: string) => String(form.get(key) ?? '')
    let command: Command | undefined
    setFormBusy(true)
    setNotice('')
    try {
      switch (modal.type) {
        case 'password':
          await api('users/'+encodeURIComponent(modal.item.id)+'/password',undefined,{ password:value('password') })
          registry.setMessage('Password disimpan. Sesi lama akun telah dicabut.')
          if (modal.item.id===snapshot.user.id) void registry.sync()
          close()
          return
        case 'provision': {
          const result = await api<{id:string;token:string}>('provision',snapshot.user.id,{ name:value('name'),ct:Number(value('ct')),gardu:value('gardu') })
          setToken(result)
          void registry.sync()
          return
        }
        case 'edit':
          command = { type:'edit',deviceId:modal.device.id,version:modal.device.version,name:value('name'),ct:Number(value('ct')),status:value('status') as Device['status'] }
          break
        case 'move':
          command = { type:'move',deviceId:modal.device.id,version:modal.device.version,gardu:value('gardu'),note:value('note'),transfer:form.has('transfer') }
          break
        case 'withdraw':
          command = { type:'withdraw',deviceId:modal.device.id,version:modal.device.version,note:value('note') }
          break
        case 'location':
          command = { type:'location',item:{ ...modal.item,name:value('name'),code:value('code'),parent:modal.item.version ? modal.item.parent : value('parent') || null,active:form.has('active') } }
          break
        case 'user':
          command = { type:'user',item:{ ...modal.item,name:value('name'),email:value('email'),role:value('role') as User['role'],up3:form.getAll('up3').map(String),active:form.has('active') } }
          break
      }
      if (command) { await registry.enqueue(command);close() }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Perubahan gagal disimpan.')
    } finally { setFormBusy(false) }
  }

  const title = device?.name ?? (module ? modules[module].label : section==='include'?'Sumber data':undefined) ?? ({
    dashboard:'Dashboard Monitoring',perangkat:'Registry Perangkat',lokasi:'Master Lokasi',
    telemetri:'Monitoring Telemetri',pengguna:'Manajemen Pengguna',aktivitas:'Riwayat Aktivitas',
  } as Record<string,string>)[section] ?? 'RIGATA'
  const subtitle = ({
    dashboard:'Pantau kondisi meter dan telemetri dari seluruh unit operasional.',
    perangkat:'Kelola identitas perangkat dan penempatan gardu.',
    lokasi:'Kelola struktur UP3, ULP, dan gardu.',
    telemetri:'Pantau pengukuran tegangan dan arus perangkat.',
    pengguna:'Kelola peran dan cakupan akses UP3.',
    aktivitas:'Tinjau perubahan yang sudah diterima server.',
  } as Record<string,string>)[section]
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    if (await registry.switchProfile(String(data.get('email')),String(data.get('password')))) {
      clearFilters()
      form.reset()
    }
  }
  const badges = snapshot && <>
    <span className="profile-avatar">{snapshot.user.name.split(' ').map(word=>word[0]).slice(0,2).join('')}</span>
    <div className="profile-name"><strong>{snapshot.user.name}</strong><span>{{admin:'Administrator',operator:'Operator',viewer:'Viewer',developer:'Developer',uid:'UID',up3:'UP3'}[snapshot.user.role]}</span></div>
  </>

  const brand = <a href="#dashboard" className="brand"><span className="brand-mark"><Zap size={21} fill="currentColor"/></span><span><b>RIGATA</b><small>MONITORING MULTI-UP3</small></span></a>

  return <div className={snapshot?'shell':'shell login-shell'}>
    {sidebar && <button className="scrim" aria-label="Tutup navigasi" onClick={()=>setSidebar(false)}/>}
    {snapshot&&<aside id="rigata-sidebar" className={sidebar?'sidebar sidebar-open':'sidebar'} onKeyDown={event=>{if(event.key==='Escape')setSidebar(false)}}>
      {brand}
      <div className="workspace"><span className="workspace-mark"><Building2 size={17}/></span><span><b>Operasional RIGATA</b><small>Registry Kelistrikan</small></span></div>
      <nav aria-label="Navigasi utama">
        <div className="nav-caption">MONITORING</div>
        {navigation.filter(item=>item.id==='dashboard'||item.id==='perangkat'||item.id==='telemetri').map(item=><a key={item.id} href={'#'+item.id} className={section===item.id?'nav-active':''} aria-current={section===item.id?'page':undefined}><item.icon size={18}/>{item.name}</a>)}
        <div className="nav-caption">ADMINISTRASI</div>
        {navigation.filter(item=>item.id==='lokasi'||item.id==='aktivitas'||(item.id==='pengguna'&&admin)).map(item=><a key={item.id} href={'#'+item.id} className={section===item.id?'nav-active':''} aria-current={section===item.id?'page':undefined}><item.icon size={18}/>{item.name}</a>)}
        {role==='developer'?<a href="#include" className={section==='include'?'nav-active':''}><Server size={18}/>Sumber include.db</a>:<>
          <div className="nav-caption">MODUL UP3</div>
          {moduleIds.map(id=><a key={id} href={'#modul-'+id} className={module===id?'nav-active':''} aria-current={module===id?'page':undefined}><Activity size={16}/>{modules[id].label}</a>)}
        </>}
      </nav>
      <div className="sidebar-footer">
        <button onClick={()=>show({type:'help'})}><CircleHelp size={18}/> Panduan Prototype</button>
        <div><span className="demo-dot"/> Lingkungan simulasi</div>
      </div>
    </aside>}

    <div className="main-shell">
      <header className="topbar">
        {snapshot?<div className="breadcrumbs"><Button variant="ghost" className="mobile-menu" aria-label="Buka navigasi" aria-expanded={sidebar} aria-controls="rigata-sidebar" onClick={()=>setSidebar(true)}><Menu size={21}/></Button><span>Operasional</span><ChevronRight size={14}/><strong>{navigation.find(item=>item.id===section)?.name ?? 'RIGATA'}</strong></div>:brand}
        <div className="top-actions">
          {registry.install&&<Button variant="outline" onClick={()=>void registry.install?.prompt()}><Download size={16}/> <span className="hide-small">Instal aplikasi</span></Button>}
          <button className={'connection connection-'+syncTone} onClick={()=>show({type:'sync'})} title="Tinjau sinkronisasi">{registry.online?<i/>:<CloudOff size={14}/>} {syncLabel}{pending+blocked>0&&<span>{pending+blocked}</span>}</button>
          <button className="bell" aria-label="Status sinkronisasi" onClick={()=>show({type:'sync'})}><Bell size={19}/>{blocked>0&&<i/>}</button>
          {snapshot&&<div className="profile">{badges}<Button variant="ghost" disabled={!registry.online||registry.working} onClick={()=>void registry.logout()}>Keluar</Button></div>}
        </div>
      </header>

      <main className="content">
        {section==='perangkat'&&deviceId&&<a href="#perangkat" className="back"><ArrowLeft size={16}/> Kembali ke Registry</a>}
        {snapshot&&<div className="page-heading">
          <div><h1>{title}</h1><p>{device?.id ?? subtitle}</p></div>
          <div className="heading-actions">
            {section==='dashboard'&&snapshot&&<span className="date">{dateOnly.format(new Date(now))}</span>}
            <Button variant="outline" onClick={()=>void registry.sync(true)} disabled={registry.working}><RefreshCw size={16} className={registry.working?'spin':''}/><span>Sinkronkan</span></Button>
            {snapshot&&!deviceId&&((canWrite&&['dashboard','perangkat'].includes(section))||(admin&&['lokasi','pengguna'].includes(section)))&&<Button onClick={create} disabled={!registry.online&&['dashboard','perangkat'].includes(section)} title="Provisioning membutuhkan koneksi API"><Plus size={18}/>{primary}</Button>}
          </div>
        </div>}
        {registry.message&&<div className="notice" role="status">{registry.message}<button aria-label="Tutup pesan" onClick={()=>registry.setMessage('')}><X size={15}/></button></div>}
        {!snapshot&&<section className="panel dialog-body login-panel" aria-labelledby="login-heading">
          <div className="login-heading"><h1 id="login-heading">Masuk ke RIGATA</h1><p>Gunakan akun Anda untuk membuka Registry dan monitoring kelistrikan.</p></div>
          <form className="form" onSubmit={login}>
            <label>Email akun<input type="email" name="email" autoComplete="username" required maxLength={190}/></label>
            <label>Password<input type="password" name="password" required autoComplete="current-password" maxLength={256}/></label>
            <div className="dialog-actions"><Button type="submit" disabled={registry.working||!registry.online}>Masuk</Button></div>
          </form>
          <RegisterForm/>
        </section>}
        {snapshot&&storagePercent>=80&&<p className="notice" role="status">Penyimpanan offline mendekati batas ({storagePercent}%). Sinkronkan antrean untuk mengurangi penggunaan.</p>}
        {snapshot&&<>
          {module && role!=='developer' && <ModulePanel key={snapshot.user.id+'/'+module} snapshot={snapshot} module={module} online={registry.online} queue={moduleQueue}/>}
          {section==='include' && role==='developer' && <IncludePanel online={registry.online}/>}
          {section==='dashboard' && <ProgressPanel key={snapshot.user.id} snapshot={snapshot} online={registry.online}/>}
          {section==='pengguna' && admin && <Registrations snapshot={snapshot} online={registry.online}/>}
          {['dashboard','telemetri'].includes(section)||section==='perangkat'&&!deviceId ? <section className="filters" aria-label="Filter lokasi">
            <span className="filter-mark"><SlidersHorizontal size={16}/> Lokasi</span>
            <div><label htmlFor="filter-up3">UP3</label><select id="filter-up3" value={up3} onChange={event=>{setUp3(event.target.value);setUlp('');setGardu('');resetPage()}}><option value="">Semua UP3</option>{up3s.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
            <div><label htmlFor="filter-ulp">ULP</label><select id="filter-ulp" value={ulp} onChange={event=>{setUlp(event.target.value);setGardu('');resetPage()}}><option value="">Semua ULP</option>{ulps.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
            <div><label htmlFor="filter-gardu">Gardu</label><select id="filter-gardu" value={gardu} onChange={event=>{setGardu(event.target.value);resetPage()}}><option value="">Semua Gardu</option>{stations.map(item=><option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></div>
            {(up3||ulp||gardu)&&<Button variant="ghost" onClick={clearFilters}>Reset</Button>}
          </section> : null}

          {section==='dashboard'&&<>
            <div className="metrics">
              <Metric label="Total perangkat" count={visible.length} detail="Inventaris dalam filter" color="blue" icon={Server} priority/>
              <Metric label="Perangkat online" count={activeCount} detail="Terlihat dalam 2 menit" color="green" icon={Signal}/>
              <Metric label="Perangkat offline" count={visible.length-activeCount-inactiveCount-brokenCount} detail="Meter baru atau tanpa sinyal" color="red" icon={CloudOff}/>
              <Metric label="Perangkat nonaktif" count={inactiveCount} detail="Dinonaktifkan atau dicabut" color="blue" icon={Server}/>
              <Metric label="Perangkat rusak" count={brokenCount} detail="Perlu pemeriksaan" color="amber" icon={Wrench}/>
              <Metric label="Total UP3" count={scopedUp3s.length} detail="Dalam filter lokasi" color="blue" icon={Building2}/>
              <Metric label="Total ULP" count={scopedUnits.length} detail="Dalam filter lokasi" color="green" icon={MapPin}/>
              <Metric label="Total gardu" count={scopedStations.length} detail="Dalam filter lokasi" color="violet" icon={Zap}/>
            </div>
            <div className="dashboard-grid">
              <section className="panel"><Chart locations={snapshot.locations} source={snapshot.telemetrySource} key={meterId} readings={snapshot.telemetry[meterId]??[]}/>{meterId&&<div className="chart-device"><Radio size={14}/> {snapshot.devices.find(item=>item.id===meterId)?.name}<a href="#telemetri">Lihat telemetri <ArrowUpRight size={13}/></a></div>}</section>
              <section className="panel coverage"><div className="panel-head"><div><h3>Status per UP3</h3><p>Konektivitas perangkat</p></div><span className="icon-tile blue"><Building2 size={18}/></span></div>
                {scopedUp3s.map(unit=>{
                  const meters = visible.filter(item=>(where(snapshot,item).up3?.id??item.owner)===unit.id)
                  const connected = meters.filter(item=>isOnline(item,now)).length
                  return <div className="coverage-unit" key={unit.id}><div><b>{unit.name}</b><span>{connected}/{meters.length} online</span></div><progress max={Math.max(1,meters.length)} value={connected}/></div>
                })}
                <div className="coverage-legend"><span><i/> Online</span><span><i/> Offline</span></div>
                <a className="coverage-link" href="#lokasi">Lihat master lokasi <ArrowRight size={15}/></a>
              </section>
            </div>
          </>}

          {(section==='dashboard'||section==='perangkat'&&!deviceId)&&<section className="panel registry-table">
            <div className="panel-head"><div><h3>{section==='dashboard'?'Perangkat terdaftar':'Daftar perangkat'}</h3><p>Identitas, lokasi, dan status koneksi meter.</p></div>
              <div className="table-tools"><label className="search"><Search size={17}/><input aria-label="Cari perangkat" placeholder="Cari perangkat…" value={query} onChange={event=>{setQuery(event.target.value);resetPage()}}/></label>{section==='dashboard'&&<Button asChild variant="outline"><a href="#perangkat">Lihat registry <ArrowRight size={15}/></a></Button>}</div>
            </div>
            <div className="table-scroll"><table><thead><tr><th>Perangkat</th><th>UP3 / ULP</th><th>Gardu</th><th>Koneksi</th><th>Terakhir terlihat</th><th><span className="sr-only">Detail</span></th></tr></thead><tbody>
              {visible.slice((displayedPage-1)*6,displayedPage*6).map(item=>{
                const location=where(snapshot,item)
                return <tr key={item.id}><td><a className="device-title" href={'#perangkat/'+item.id}><span className="device-icon"><Gauge size={17}/></span><span><b>{item.name}</b><small>{item.id}{queued(item.id)&&' · Tertunda'}</small></span></a></td><td>{(location.up3??locationFor(snapshot,item.owner))?.name??'—'}<small>{location.ulp?.name??'—'}</small></td><td>{location.gardu?.code??'—'}<small>{location.gardu?.name??unplaced(item)}</small></td><td><ConnectionBadge device={item} now={now}/></td><td>{formatDate(item.lastSeen)}</td><td><a className="row-link" href={'#perangkat/'+item.id} aria-label={'Detail '+item.id}><ChevronRight size={17}/></a></td></tr>
              })}
              {!visible.length&&<tr><td colSpan={6} className="empty">Tidak ada perangkat yang cocok.</td></tr>}
            </tbody></table></div>
            <div className="pagination"><span>{visible.length ? `${(displayedPage-1)*6+1}–${Math.min(displayedPage*6,visible.length)} dari ${visible.length} perangkat` : '0 perangkat'}</span><div><Button variant="outline" aria-label="Halaman sebelumnya" disabled={displayedPage<=1} onClick={()=>setPage(displayedPage-1)}><ChevronLeft size={16}/></Button><b>{displayedPage} / {maxPage}</b><Button variant="outline" aria-label="Halaman berikutnya" disabled={displayedPage>=maxPage} onClick={()=>setPage(displayedPage+1)}><ChevronRight size={16}/></Button></div></div>
          </section>}

          {section==='perangkat'&&deviceId&&(device?<div className="stack">
            <section className="panel"><div className="panel-head"><div><h3>Informasi perangkat</h3><p>Identitas tetap dan penempatan terkini.</p></div><div className="heading-actions">{canWrite&&<><Button variant="outline" disabled={queued(device.id)} onClick={()=>show({type:'edit',device})}>Edit perangkat</Button><Button disabled={queued(device.id)||device.placementState==='restricted'} onClick={()=>show({type:'move',device})}><MapPin size={16}/> Pindah gardu</Button>{where(snapshot,device).gardu&&<Button variant="outline" disabled={queued(device.id)} onClick={()=>show({type:'withdraw',device})}>Cabut ke gudang</Button>}</>}</div></div>
              <dl className="detail-grid"><div><dt>Koneksi</dt><dd><ConnectionBadge device={device} now={now}/></dd></div><div><dt>Status perangkat</dt><dd>{statuses[device.status]}</dd></div><div><dt>Rasio CT</dt><dd>{device.ct}</dd></div><div><dt>Terakhir terlihat</dt><dd>{formatDate(device.lastSeen)}</dd></div><div><dt>UP3 pemilik</dt><dd>{locationFor(snapshot,device.owner)?.name??'—'}</dd></div><div><dt>UP3 lokasi fisik</dt><dd>{where(snapshot,device).up3?.name??unplaced(device)}</dd></div><div><dt>Gardu aktif</dt><dd>{where(snapshot,device).gardu?.name??unplaced(device)}</dd></div><div><dt>Topik MQTT</dt><dd><code>{MQTT_TOPIC+device.id}</code></dd></div></dl>
            </section>
            <section className="panel"><Chart locations={snapshot.locations} source={snapshot.telemetrySource} key={device.id} readings={snapshot.telemetry[device.id]??[]}/></section>
            <section className="panel"><div className="panel-head"><div><h3>Riwayat penempatan</h3><p>Periode pemasangan pada setiap gardu.</p></div></div>
              <div className="table-scroll"><table><thead><tr><th>Gardu</th><th>Mulai</th><th>Selesai</th><th>Catatan</th></tr></thead><tbody>
                {snapshot.placements.filter(row=>row.deviceId===device.id).sort((a,b)=>b.start.localeCompare(a.start)).map(row=><tr key={row.id}><td>{locationFor(snapshot,row.gardu)?.name??'—'}</td><td>{formatDate(row.start)}</td><td>{row.end?formatDate(row.end):<Badge tone="green">Aktif</Badge>}</td><td>{row.note||'—'}{row.endNote&&<small>Pencabutan: {row.endNote}</small>}</td></tr>)}
                {!snapshot.placements.some(row=>row.deviceId===device.id)&&<tr><td colSpan={4} className="empty">Belum ada penempatan.</td></tr>}
              </tbody></table></div>
            </section>
          </div>:<div className="panel empty">Perangkat tidak tersedia dalam cakupan akun ini.</div>)}

          {section==='telemetri'&&<section className="panel"><div className="panel-head"><div><h3>Pilih perangkat</h3></div><select aria-label="Perangkat telemetri" value={meterId} onChange={event=>setMeter(event.target.value)}><option value="">Pilih perangkat</option>{visible.map(item=><option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}</select></div><Chart locations={snapshot.locations} source={snapshot.telemetrySource} key={meterId} readings={snapshot.telemetry[meterId]??[]}/></section>}

          {section==='lokasi'&&<section className="panel"><div className="panel-head"><div className="segmented">{(['up3','ulp','gardu'] as const).map(key=><button key={key} aria-pressed={key===kind} onClick={()=>setKind(key)}>{kindNames[key]}</button>)}</div></div>
            <div className="table-scroll"><table><thead><tr><th>Kode</th><th>Nama</th><th>Induk</th><th>Status</th>{admin&&<th>Aksi</th>}</tr></thead><tbody>
              {snapshot.locations.filter(item=>item.kind===kind).map(item=><tr key={item.id}><td><code>{item.code}</code></td><td><b>{item.name}</b></td><td>{locationFor(snapshot,item.parent)?.name??'—'}</td><td><Badge tone={item.active?'green':'muted'}>{item.active?'Aktif':'Nonaktif'}</Badge></td>{admin&&<td><Button variant="ghost" disabled={queued(item.id)} onClick={()=>show({type:'location',item})}>{queued(item.id)?'Tertunda':'Edit'}</Button></td>}</tr>)}
              {!snapshot.locations.some(item=>item.kind===kind)&&<tr><td colSpan={admin?5:4} className="empty">Belum ada lokasi.</td></tr>}
            </tbody></table></div>
          </section>}

          {section==='pengguna'&&(admin?<section className="panel"><div className="table-scroll"><table><thead><tr><th>Nama</th><th>Email</th><th>Peran</th><th>Cakupan UP3</th><th>Status</th><th>Aksi</th></tr></thead><tbody>
            {snapshot.users.map(item=><tr key={item.id}><td><b>{item.name}</b></td><td>{item.email}</td><td><Badge tone="blue">{item.role}</Badge></td><td>{item.role==='admin'?'Semua UP3':item.up3.map(id=>locationFor(snapshot,id)?.name??id).join(', ')}</td><td><Badge tone={item.active?'green':'muted'}>{item.active?'Aktif':'Nonaktif'}</Badge></td><td><Button variant="ghost" disabled={queued(item.id)} onClick={()=>show({type:'user',item})}>{queued(item.id)?'Tertunda':'Edit'}</Button><Button variant="ghost" disabled={!registry.online||queued(item.id)} onClick={()=>show({type:'password',item})}>Atur password</Button></td></tr>)}
          </tbody></table></div></section>:<div className="panel empty">Halaman ini tersedia untuk admin.</div>)}

          {section==='aktivitas'&&<section className="panel"><div className="table-scroll"><table><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aktivitas</th></tr></thead><tbody>
            {snapshot.audit.map(item=><tr key={item.id}><td>{formatDate(item.at)}</td><td>{item.actor}</td><td>{item.action}</td></tr>)}
            {!snapshot.audit.length&&<tr><td colSpan={3} className="empty">Belum ada aktivitas yang tercatat.</td></tr>}
          </tbody></table></div></section>}
        </>}
        <footer className="content-footer"><span>RIGATA Multi-UP3</span><span>Waktu Indonesia Barat</span></footer>
      </main>
    </div>

    <dialog ref={dialog} onCancel={event=>{event.preventDefault();if(!formBusy) close()}} aria-labelledby="dialog-title">
      {modal&&<div className="dialog-body">
        <div className="dialog-header"><h2 id="dialog-title">{{provision:'Provisioning perangkat',edit:'Edit perangkat',move:'Pindah gardu',withdraw:'Cabut ke gudang',location:'Master lokasi',user:'Profil pengguna',password:'Atur password',sync:'Status sinkronisasi',help:'Panduan prototype'}[modal.type]}</h2><Button variant="ghost" disabled={formBusy} onClick={close} aria-label="Tutup"><X size={20}/></Button></div>
        {modal.type==='sync'?<>
          <p>Koneksi API <b>{registry.online?'Online':'Offline'}</b>. {pending} tertunda, {blocked} perlu ditinjau.</p>
          {snapshot&&<p>Penyimpanan data offline {storagePercent}% · {(registry.storage.pendingBytes/1024).toFixed(1)} KiB antrean.</p>}
          {pending+blocked===0&&<div className="empty">Antrean sinkronisasi kosong.</div>}
          {registry.queue.map(entry=><QueueItem key={entry.key} entry={entry} snapshot={registry.snapshot} resolve={registry.resolve} online={registry.online}/>)}
          {moduleQueue.entries.map(entry=><a key={entry.key} className="notice" href={'#modul-'+entry.module} onClick={close}>{modules[entry.module].label} · {entry.status==='pending'?'Pending Sync':'Sync Failed'}</a>)}
          <Button variant="outline" disabled={registry.working} onClick={()=>void registry.sync(true)}><RefreshCw size={16}/> Sinkronkan sekarang</Button>
        </>:modal.type==='help'?<>
          <p>Masuk dengan email akun dan password. Akses offline berlaku selama sesi offline masih aktif.</p>
          <p>Buka aplikasi saat online terlebih dahulu. Pada build produksi lokal, browser mengunduh cache aplikasi dan menyimpan data profil di IndexedDB.</p>
          <p>Perubahan Registry, master lokasi, dan pengguna masuk antrean. Buka status sinkronisasi untuk meninjau konflik atau perubahan yang gagal. Provisioning membutuhkan koneksi API.</p>
        </>:token?<div className="stack">
          <p>Simpan token ini untuk simulasi konfigurasi perangkat. Token ditampilkan sekali.</p>
          <label>Device ID<input readOnly value={token.id}/></label><label>Device token<input readOnly value={token.token} autoComplete="off"/></label>
          <label>Topik MQTT<input readOnly value={MQTT_TOPIC+token.id}/></label>
          <Button onClick={()=>{window.location.hash='perangkat/'+token.id;close()}}>Buka detail perangkat</Button>
        </div>:<form className="form" onSubmit={submit}>
          {modal.type==='password'&&<><p>{modal.item.email}</p><label>Password baru<input name="password" type="password" required minLength={12} maxLength={256} autoComplete="new-password"/></label></>}
          {(modal.type==='provision'||modal.type==='edit')&&<>
            <label>Nama perangkat<input name="name" defaultValue={modal.type==='edit'?modal.device.name:''} required maxLength={120}/></label>
            <label>Rasio CT<input type="number" name="ct" min="1" max="100000" required defaultValue={modal.type==='edit'?modal.device.ct:200}/></label>
          </>}
          {modal.type==='edit'&&<label>Status<select name="status" defaultValue={modal.device.status}>{Object.entries(statuses).map(([id,value])=><option key={id} value={id}>{value}</option>)}</select></label>}
          {(modal.type==='move'||modal.type==='provision')&&<label>Gardu {modal.type==='move'?'tujuan':'awal'}<select name="gardu" required defaultValue=""><option value="" disabled>Pilih gardu</option>{snapshot?.locations.filter(item=>item.kind==='gardu'&&item.active&&locationFor(snapshot,item.parent)?.active&&(modal.type!=='move'||where(snapshot,modal.device).gardu?.id!==item.id)).map(item=><option key={item.id} value={item.id}>{item.code} · {item.name} · {locationFor(snapshot,item.parent)?.name}</option>)}</select></label>}
          {modal.type==='move'&&<><label>Catatan penempatan<textarea name="note" maxLength={255} rows={3}/></label>{admin&&<label className='check'><input type='checkbox' name='transfer'/> Alihkan kepemilikan ke UP3 tujuan</label>}</>}
          {modal.type==='withdraw'&&<label>Alasan pencabutan<textarea name='note' maxLength={255} rows={3} required/></label>}
          {modal.type==='location'&&<>
            <label>Nama {kindNames[modal.item.kind]}<input name="name" defaultValue={modal.item.name} required maxLength={120}/></label>
            <label>Kode<input name="code" defaultValue={modal.item.code} required maxLength={modal.item.kind==='gardu'?30:20}/></label>
            {modal.item.kind!=='up3'&&<label>Unit induk<select name="parent" defaultValue={modal.item.parent??''} required disabled={modal.item.version>0}><option value="" disabled>Pilih unit induk</option>{snapshot?.locations.filter(item=>item.kind===(modal.item.kind==='gardu'?'ulp':'up3')).map(item=><option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>}
            <label className="check"><input type="checkbox" name="active" defaultChecked={modal.item.active}/> Aktif</label>
          </>}
          {modal.type==='user'&&<>
            <label>Nama<input name="name" defaultValue={modal.item.name} required maxLength={120}/></label>
            <label>Email<input name="email" type="email" defaultValue={modal.item.email} required maxLength={190}/></label>
            <label>Peran<select name="role" defaultValue={modal.item.role}><option value="admin">Admin</option><option value="developer">Developer</option><option value="uid">UID</option><option value="up3">UP3</option><option value="operator">Operator</option><option value="viewer">Viewer</option></select></label>
            <fieldset><legend>Cakupan UP3 akun</legend>{up3s.map(item=><label key={item.id} className="check"><input type="checkbox" name="up3" value={item.id} defaultChecked={modal.item.up3.includes(item.id)}/>{item.name}</label>)}</fieldset>
            <label className="check"><input type="checkbox" name="active" defaultChecked={modal.item.active}/> Aktif</label>
          </>}
          {!registry.online&&modal.type!=='provision'&&modal.type!=='password'&&<p className="hint">Perubahan akan disimpan di perangkat ini dan dikirim saat API tersedia.</p>}
          {notice&&<p className="form-error" role="alert">{notice}</p>}
          <div className="dialog-actions"><Button variant="outline" onClick={close} disabled={formBusy}>Batal</Button><Button type="submit" disabled={formBusy||['provision','password'].includes(modal.type)&&!registry.online}>{modal.type==='provision'?'Buat ID dan token':'Simpan perubahan'}</Button></div>
        </form>}
      </div>}
    </dialog>
  </div>
}

function Metric({ label,count,detail,color,icon:Icon,priority }: { label:string;count:number;detail:string;color:string;icon:typeof Zap;priority?:boolean }) {
  return <section className={priority?'panel metric metric-priority':'panel metric'}><div><span>{label}</span><span className={'icon-tile '+color}><Icon size={19}/></span></div><strong>{count}</strong><p>{detail}</p></section>
}

function QueueItem({ entry,snapshot,resolve,online }: { entry:Entry;snapshot?:Snapshot;resolve:(entry:Entry,retry:boolean)=>Promise<void>;online:boolean }) {
  const command = entry.command
  const id = target(command)
  const current = snapshot?.devices.find(item=>item.id===id)
  let local: string
  let server: string
  if (command.type==='move') {
    local=(snapshot ? locationFor(snapshot,command.gardu)?.name : undefined)??command.gardu
    server=current&&snapshot?where(snapshot,current).gardu?.name??'Tanpa gardu':'Tidak tersedia'
  } else if (command.type==='withdraw') {
    local='Gudang · '+command.note
    server=current&&snapshot?where(snapshot,current).gardu?.name??unplaced(current):'Tidak tersedia'
  } else if (command.type==='edit') {
    local=`${command.name} · CT ${command.ct} · ${statuses[command.status]}`
    server=current?`${current.name} · CT ${current.ct} · ${statuses[current.status]}`:'Tidak tersedia'
  } else if (command.type==='location') {
    const item=snapshot?.locations.find(row=>row.id===id)
    local=`${command.item.code} · ${command.item.name} · ${command.item.active?'Aktif':'Nonaktif'}`
    server=item?`${item.code} · ${item.name} · ${item.active?'Aktif':'Nonaktif'}`:'Tidak tersedia'
  } else {
    const item=snapshot?.users.find(row=>row.id===id)
    local=`${command.item.email} · ${command.item.role} · ${command.item.active?'Aktif':'Nonaktif'} · ${command.item.up3.join(', ')}`
    server=item?`${item.email} · ${item.role} · ${item.active?'Aktif':'Nonaktif'} · ${item.up3.join(', ')}`:'Tidak tersedia'
  }
  return <article className="queue-item"><div><b>{{move:'Pindah gardu',withdraw:'Cabut ke gudang',edit:'Edit perangkat',location:'Master lokasi',user:'Profil pengguna'}[command.type]} {'deviceId' in command?command.deviceId:command.item.name}</b><Badge tone={entry.status==='pending'?'amber':'red'}>{entry.status==='conflict'?'Konflik':entry.status==='failed'?'Sync Failed':'Pending Sync'}</Badge></div>
    {entry.message&&<p>{entry.message}</p>}
    {entry.status==='conflict'&&<dl><dt>Lokal</dt><dd>{local}</dd><dt>Server</dt><dd>{server}</dd></dl>}
    {entry.status!=='pending'&&<div className="queue-actions">{entry.status==='failed'&&<Button variant="outline" disabled={!online} onClick={()=>void resolve(entry,true)}>Coba lagi</Button>}<Button variant="outline" onClick={()=>void resolve(entry,false)}>{entry.status==='conflict'?'Pertahankan data server':'Buang perubahan lokal'}</Button></div>}
  </article>
}
