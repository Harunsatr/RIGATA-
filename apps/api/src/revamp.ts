import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { moduleIds, modules, type ModuleId, type ModuleRow, type ModuleUpload, type ModuleVersion, type Snapshot } from '@rigata/shared'
import type { MysqlRegistry } from './mysql-registry'
import type { PoolConnection } from 'mysql2/promise'
import { loadState, rows } from './mysql-store'
import { RegistryModel } from './registry'

export const INCLUDE_BYTES = 6 * 1024 * 1024
const identifier = (name: string) => '"' + name.replaceAll('"','""') + '"'
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const invalid = (message: string): never => { throw new BadRequestException(message) }
const numberFields = new Set([...modules.monitor.fields.filter(field=>field!=='alarm'), 'signal_dbm'])
const textFields = new Set(['alarm','parameter','status','metric','event','detail','severity','message','firmware_version'])
const validModule = (value: unknown): value is ModuleId => moduleIds.some(id=>id===value)
const keyPattern = /^[a-zA-Z0-9-]{16,80}$/

type Mapping = { up3: string; module: ModuleId; table: string; columns: Record<string,string> }
type Source = { id: string; at: string; actor: string; bytes: number; tables: { name: string; columns: { name: string; type: string }[] }[]; mappings: Mapping[] }
type Registration = { id: string; name: string; email: string; up3: string; passwordHash: string; at: string; approvedAt?: string }
type State = { versions: (ModuleVersion & { fingerprint: string })[]; sources: Source[]; active: string | null; activations: { id: string; actor: string; at: string }[]; registrations: Registration[] }
const empty = (): State => ({ versions:[], sources:[], active:null, activations:[], registrations:[] })

export function validateRows(module: ModuleId, input: unknown): ModuleRow[] {
  if (!Array.isArray(input) || !input.length || input.length>250) return invalid('Gunakan 1–250 baris per unggahan.')
  const fields = modules[module].fields as readonly string[]
  const seen = new Set<string>()
  return input.map((value, index) => {
    const fail = (message: string): never => invalid('Baris '+(index+1)+'. '+message)
    if (!value || typeof value!=='object' || Array.isArray(value)) return fail('Format baris harus berupa objek.')
    const { device_id, timestamp } = value
    if (typeof device_id!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(device_id)) return fail('device_id tidak valid.')
    if (typeof timestamp!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(timestamp) ||
      !Number.isFinite(Date.parse(timestamp)) ||
      new Date(timestamp.slice(0,10)+'T00:00:00Z').toISOString().slice(0,10)!==timestamp.slice(0,10) ||
      timestamp.slice(11,13)==='24') return fail('timestamp harus ISO 8601 dengan tanggal dan zona waktu yang valid.')
    const row: ModuleRow = { device_id, timestamp:new Date(timestamp).toISOString() }
    if (Object.keys(value).some(field=>field!=='device_id' && field!=='timestamp' && !fields.includes(field))) return fail('Kolom di luar template.')
    for (const field of fields) {
      const cell = value[field]
      if (cell===undefined || cell===null || cell==='') continue
      if (numberFields.has(field) || (field==='value' && (module==='grafik' || module==='kalibrasi'))) {
        if ((typeof cell!=='number' && (typeof cell!=='string' || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(cell))) ||
            !Number.isFinite(Number(cell))) return fail(field+' harus berupa angka.')
        row[field] = Number(cell)
      } else if ((textFields.has(field) || field==='value') && typeof cell==='string' && cell.trim() && cell.length<=500) {
        row[field] = cell.trim()
      } else return fail(field+' harus berupa teks hingga 500 karakter.')
    }
    if (Object.keys(row).length===2) return fail('Isi minimal satu kolom modul.')
    const identity = rowKey(row)
    if (seen.has(identity)) return fail('Duplikat perangkat dan timestamp dalam unggahan.')
    seen.add(identity)
    return row
  })
}
const rowKey = (row: ModuleRow) => row.device_id+'|'+row.timestamp

function sqlite(path: string) {
  const db = new DatabaseSync(path,{ readOnly:true, enableForeignKeyConstraints:false, allowExtension:false })
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;')
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export class Revamp {
  private memory = empty()
  private pending = Promise.resolve()
  constructor(private readonly mysql?: MysqlRegistry,
    private readonly sourceFolder = resolve(__dirname,'../../../.include-local')) {}

  private async state<T>(write: boolean, operation: (data: State,db?: PoolConnection)=>T | Promise<T>): Promise<T> {
    if (this.mysql) return this.mysql.transaction(write,async db=>{
      const [record] = await rows<{ value:State | string }>(db,'SELECT value FROM revamp_state WHERE id=1'+(write?' FOR UPDATE':''))
      if (!record) throw new Error('Jalankan npm run db:init.')
      const data = typeof record.value==='string' ? JSON.parse(record.value) as State : record.value
      const result = await operation(data,db)
      if (write) await db.execute('UPDATE revamp_state SET value=? WHERE id=1',[JSON.stringify(data)])
      return result
    })
    const run = this.pending.then(async ()=>{
      const data = structuredClone(this.memory)
      const result = await operation(data)
      if (write) this.memory = data
      return result
    })
    this.pending = run.then(()=>undefined,()=>undefined)
    return run
  }

  private scope(snapshot: Snapshot) {
    return new Set(snapshot.locations.filter(item=>item.kind==='up3').map(item=>item.id))
  }

  private stream(data: State, up3: string, module: ModuleId) {
    return data.versions.filter(version=>version.up3===up3 && version.module===module)
  }

  private current(versions: ModuleVersion[]) {
    const merged = new Map<string,ModuleRow>()
    for (const version of versions) for (const row of version.rows) merged.set(rowKey(row),row)
    return [...merged.values()].sort((left,right)=>right.timestamp.localeCompare(left.timestamp))
  }

  register(input: Omit<Registration,'id'|'at'|'approvedAt'>) {
    return this.state(true,data=>{
      if (!data.registrations.some(item=>item.email===input.email)) {
        data.registrations.push({...input,id:randomUUID(),at:new Date().toISOString()})
      }
      return { pending:true }
    })
  }

  registrations() {
    return this.state(false,data=>data.registrations.map(({passwordHash: _hash,...item})=>item))
  }

  approve(id: string, create: (item: Registration,db?: PoolConnection)=>Promise<void>) {
    return this.state(true,async (data,db)=>{
      const item = data.registrations.find(item=>item.id===id)
      if (!item) throw new NotFoundException()
      if (!item.approvedAt) {
        await create(item,db)
        item.approvedAt = new Date().toISOString()
        item.passwordHash = ''
      }
      return { approved:true }
    })
  }

  progress(snapshot: Snapshot) {
    return this.state(false,data=>[...this.scope(snapshot)].map(up3=>{
      const allowed = new Set(snapshot.devices.filter(device=>device.owner===up3).map(device=>device.id))
      let latest: ModuleRow | undefined
      const progress = moduleIds.map(module=>{
        const stream = this.stream(data,up3,module)
        const published = this.current(stream.filter(item=>!item.source || item.source===data.active))
          .filter(row=>allowed.has(row.device_id))
        if (module==='monitor') latest = published[0]
        return {module,version:stream.length,count:published.length,at:stream.at(-1)?.at}
      })
      return {up3,devices:allowed.size,modules:progress,latest}
    }))
  }

  module(snapshot: Snapshot, up3: string, module: string, selected?: string) {
    if (!this.scope(snapshot).has(up3) || !validModule(module)) throw new NotFoundException()
    return this.state(false,data=>{
      const allowed = new Set(snapshot.devices.filter(device=>device.owner===up3).map(device=>device.id))
      const stream = this.stream(data,up3,module)
      const version = selected ? stream.find(item=>item.version===Number(selected)) : undefined
      if (selected && !version) throw new NotFoundException()
      return {
        version:stream.length,
        rows:(version?.rows ?? this.current(stream.filter(item=>!item.source || item.source===data.active))).filter(row=>allowed.has(row.device_id)).slice(0,250),
        history:stream.map(({ version, at, actor, source, sourceSwitch })=>({version,at,actor,source,sourceSwitch})).reverse(),
      }
    })
  }

  private append(data: State, actor: string, body: ModuleUpload, source?: string, sourceSwitch?: boolean) {
    const fingerprint = hash(JSON.stringify(body))
    const receipt = data.versions.find(item=>item.actor===actor && item.key===body.key)
    if (receipt) {
      if (receipt.fingerprint!==fingerprint) throw new ConflictException('Kunci sinkronisasi sudah digunakan.')
      return { version:receipt.version }
    }
    const stream = this.stream(data,body.up3,body.module)
    if (stream.length!==body.baseVersion) throw new ConflictException('Versi server berubah. Tinjau versi terbaru sebelum mengirim ulang.')
    const version = stream.length+1
    data.versions.push({...body,version,actor,source,sourceSwitch,fingerprint,at:new Date().toISOString()})
    return { version }
  }

  upload(snapshot: Snapshot, input: ModuleUpload, preview: boolean) {
    if (snapshot.user.role!=='up3') throw new ForbiddenException()
    if (!input || !this.scope(snapshot).has(input.up3)) throw new NotFoundException()
    if (!validModule(input.module) || !keyPattern.test(input.key ?? '') || !Number.isSafeInteger(input.baseVersion) || input.baseVersion<0) {
      return invalid('Metadata unggahan tidak valid.')
    }
    const rows = validateRows(input.module,input.rows)
    const checkOwners = (current: Snapshot)=>{
      if (current.user.role!=='up3') throw new ForbiddenException()
      if (!this.scope(current).has(input.up3)) throw new NotFoundException()
      const owned = new Set(current.devices.filter(device=>device.owner===input.up3).map(device=>device.id))
      if (rows.some(row=>!owned.has(row.device_id))) throw new NotFoundException('Perangkat tidak ditemukan pada UP3 ini.')
    }
    checkOwners(snapshot)
    const body = { key:input.key, baseVersion:input.baseVersion, up3:input.up3, module:input.module, rows }
    if (preview) return { rows }
    return this.state(true,async (data,db)=>{
      if (db) checkOwners(new RegistryModel(await loadState(db,'',false)).snapshot(snapshot.user.id))
      return this.append(data,snapshot.user.id,body)
    })
  }

  sources() {
    return this.state(false,data=>({ sources:data.sources, active:data.active, activations:data.activations }))
  }

  async importFile(actor: string, name: unknown, content: unknown) {
    if (typeof name!=='string' || basename(name)!=='include.db' || typeof content!=='string' || content.length>Math.ceil(INCLUDE_BYTES/3)*4 ||
        content.length%4!==0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) return invalid('Unggah include.db dengan ukuran maksimum 6 MiB.')
    const bytes = Buffer.from(content,'base64')
    if (bytes.length>INCLUDE_BYTES || bytes.subarray(0,16).toString()!=='SQLite format 3\0') return invalid('Format database tidak didukung. Gunakan SQLite 3.')
    const id = hash(bytes)
    await mkdir(this.sourceFolder,{recursive:true,mode:0o700})
    const staging = await mkdtemp(join(this.sourceFolder,'check-'))
    const path = join(staging,'include.db')
    let tables: Source['tables']
    try {
      await writeFile(path,bytes,{flag:'wx',mode:0o600})
      const db = sqlite(path)
      try {
        const result = db.prepare('PRAGMA integrity_check(1)').get()
        if (result?.integrity_check!=='ok') throw new Error('integrity')
        tables = db.prepare("SELECT name FROM pragma_table_list WHERE schema='main' AND type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 101")
          .all().map(row=>({
            name:String(row.name),
            columns:db.prepare('SELECT name,type FROM pragma_table_info(?) ORDER BY cid LIMIT 101').all(String(row.name))
              .map(column=>({name:String(column.name),type:String(column.type)})),
          }))
        if (!tables.length || tables.length>100 || tables.some(table=>table.columns.length>100)) throw new Error('schema')
      } finally { db.close() }
    } catch {
      return invalid('Integritas atau batas struktur SQLite tidak terpenuhi.')
    } finally {
      await unlink(path).catch(error=>{if(error.code!=='ENOENT')throw error})
      await rmdir(staging)
    }
    await writeFile(join(this.sourceFolder,id+'.db'),bytes,{flag:'wx',mode:0o600}).catch(error=>{ if (error.code!=='EEXIST') throw error })
    return this.state(true,data=>{
      const existing = data.sources.find(source=>source.id===id)
      if (existing) return existing
      const source = { id, at:new Date().toISOString(), actor, bytes:bytes.length, tables, mappings:[] }
      data.sources.unshift(source)
      return source
    })
  }

  private findSource(data: State,id: string) {
    const source = data.sources.find(item=>item.id===id)
    if (!source) throw new NotFoundException('Versi sumber tidak ditemukan.')
    return source
  }

  private readRows(source: Source, table: string, columns: Record<string,string>, limit: number) {
    const declaration = source.tables.find(item=>item.name===table)
    if (!declaration || Object.values(columns).some(name=>!declaration.columns.some(item=>item.name===name))) return invalid('Tabel atau kolom tidak ditemukan.')
    const projection = Object.entries(columns).map(([alias,name])=>
      "CASE typeof("+identifier(name)+") WHEN 'blob' THEN NULL WHEN 'text' THEN substr("+identifier(name)+",1,501) ELSE "+identifier(name)+" END AS "+identifier(alias))
    const db = sqlite(join(this.sourceFolder,source.id+'.db'))
    try {
      return db.prepare('SELECT '+projection.join(',')+' FROM main.'+identifier(table)+' LIMIT ?').all(limit)
    } finally { db.close() }
  }

  sample(id: string, name: string) {
    return this.state(false,data=>{
      const source = this.findSource(data,id)
      const table = source.tables.find(item=>item.name===name)
      if (!table) throw new NotFoundException()
      return this.readRows(source,name,Object.fromEntries(table.columns.map(column=>[column.name,column.name])),10)
    })
  }

  map(id: string, input: Mapping, admin: Snapshot) {
    if (!input || !validModule(input.module) || typeof input.table!=='string' ||
      !this.scope(admin).has(input.up3) || !input.columns || typeof input.columns!=='object') return invalid('Pemetaan tidak valid.')
    const { up3, module, table, columns } = input
    const fields = modules[module].fields as readonly string[]
    if (!Object.hasOwn(columns,'device_id') || !Object.hasOwn(columns,'timestamp') ||
      Object.entries(columns).some(([key,value])=>typeof value!=='string' || !['device_id','timestamp',...fields].includes(key))) {
      return invalid('Petakan device_id, timestamp dan kolom template modul.')
    }
    return this.state(true,data=>{
      const source = this.findSource(data,id)
      if (data.activations.some(item=>item.id===id)) throw new ConflictException('Versi yang pernah aktif memiliki pemetaan tetap.')
      this.readRows(source,table,columns,1)
      source.mappings = [...source.mappings.filter(item=>item.up3!==up3 || item.module!==module),{up3,module,table,columns}]
      return source
    })
  }

  activate(actor: string, id: string, admin: Snapshot) {
    return this.state(true,async (data,db)=>{
      const source = this.findSource(data,id)
      if (data.active===id) return { active:id }
      const model = db ? new RegistryModel(await loadState(db,'',false)) : undefined
      if (model && model.user(actor).role!=='developer') throw new ForbiddenException()
      if (!source.mappings.length) return invalid('Tentukan pemetaan sebelum aktivasi.')
      const current = model?.snapshot('admin') ?? admin
      const restore = data.activations.some(item=>item.id===id)
      const previous = data.sources.find(item=>item.id===data.active)
      const newStreams = new Set(source.mappings.map(item=>item.up3+'/'+item.module))
      const removed = (previous?.mappings ?? []).filter(item=>!newStreams.has(item.up3+'/'+item.module))
      for (const mapping of source.mappings) {
        const rows = restore ?
          this.stream(data,mapping.up3,mapping.module).find(item=>item.source===id && !item.sourceSwitch)?.rows ?? [] :
          validateRows(mapping.module,this.readRows(source,mapping.table,mapping.columns,251))
        const owned = new Set(current.devices.filter(device=>device.owner===mapping.up3).map(device=>device.id))
        if (rows.some(row=>!owned.has(row.device_id))) return invalid('Pemetaan berisi perangkat di luar UP3 tujuan.')
        const baseVersion = this.stream(data,mapping.up3,mapping.module).length
        // A source switch advances the optimistic revision without replaying old rows over newer manual edits.
        this.append(data,actor,{key:randomUUID(),baseVersion,up3:mapping.up3,module:mapping.module,rows:restore?[]:rows},id,restore)
      }
      for (const {up3,module} of removed) {
        const baseVersion = this.stream(data,up3,module).length
        this.append(data,actor,{key:randomUUID(),baseVersion,up3,module,rows:[]},id,true)
      }
      data.active = id
      data.activations.unshift({id,actor,at:new Date().toISOString()})
      return { active:id }
    })
  }
}
