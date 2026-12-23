import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import type { Device, Location, Placement, User } from '@rigata/shared'
import type { RegistryAudit, RegistryState } from './registry'

export async function rows<T>(db: PoolConnection, sql: string, values: string[] = []): Promise<T[]> {
  const [result] = await db.query<RowDataPacket[]>(sql,values)
  return result as unknown as T[]
}

type LocationRow = Omit<Location,'active'> & { active: number }
type UserRow = Omit<User,'active'|'up3'> & { active: number }
type DeviceRow = Omit<Device,'lastSeen'> & { lastSeen: Date | null; live: number }
type PlacementRow = Omit<Placement,'start'|'end'|'endNote'> & { start: Date; finished: Date | null; endNote: string | null }
type AuditRow = Omit<RegistryAudit,'at'|'owner'> & { at: Date; owner: string | null }

export async function loadState(db: PoolConnection, generation: string, includeAudit: boolean): Promise<RegistryState> {
  const up3 = await rows<LocationRow>(db,`SELECT public_id id, kode code, nama name, 'up3' kind,
    NULL parent, aktif active, version FROM up3 ORDER BY up3.id`)
  const ulp = await rows<LocationRow>(db,`SELECT l.public_id id, l.kode code, l.nama name, 'ulp' kind,
    p.public_id parent, l.aktif active, l.version FROM ulp l JOIN up3 p ON p.id=l.up3_id ORDER BY l.id`)
  const gardu = await rows<LocationRow>(db,`SELECT g.public_id id, g.kode code, g.nama name, 'gardu' kind,
    l.public_id parent, g.aktif active, g.version FROM gardu g JOIN ulp l ON l.id=g.ulp_id ORDER BY g.id`)
  const users = await rows<UserRow>(db,`SELECT public_id id, nama name, email, peran role, aktif active, version
    FROM users ORDER BY users.id`)
  const assignments = await rows<{ userId:string; up3Id:string }>(db,`SELECT u.public_id userId, p.public_id up3Id
    FROM user_up3 a JOIN users u ON a.user_id=u.id JOIN up3 p ON a.up3_id=p.id ORDER BY p.id`)
  const devices = await rows<DeviceRow>(db,`SELECT d.device_id id, d.nama name, p.public_id owner, d.ct_ratio ct,
    d.status, d.last_seen lastSeen, d.version, d.simulated_live live
    FROM devices d JOIN up3 p ON p.id=d.up3_pemilik_id ORDER BY d.id`)
  const placements = await rows<PlacementRow>(db,`SELECT p.public_id id, d.device_id deviceId, g.public_id gardu,
    p.mulai start, p.selesai finished, COALESCE(p.catatan,'') note, p.catatan_selesai endNote
    FROM placements p JOIN devices d ON p.device_pk=d.id JOIN gardu g ON p.gardu_id=g.id ORDER BY p.id DESC`)
  const audit = includeAudit ? await rows<AuditRow>(db,`SELECT a.public_id id, a.terjadi_pada at, a.actor_name actor,
    u.public_id actorId, a.action, p.public_id owner FROM audit_logs a
    JOIN users u ON a.actor_id=u.id LEFT JOIN up3 p ON a.up3_id=p.id ORDER BY a.id DESC`) : []
  return {
    generation,
    data: {
      locations:[...up3,...ulp,...gardu].map(item=>({...item,active:!!item.active})),
      users:users.map(item=>({...item,active:!!item.active,up3:assignments.filter(row=>row.userId===item.id).map(row=>row.up3Id)})),
      devices:devices.map(({live: _live,lastSeen,...item})=>({...item,lastSeen:lastSeen?.toISOString() ?? null})),
      placements:placements.map(({start,finished,endNote,...item})=>({
        ...item,start:start.toISOString(),end:finished?.toISOString() ?? null,endNote:endNote ?? undefined,
      })),
    },
    audit:audit.map(item=>({...item,at:item.at.toISOString(),owner:item.owner ?? undefined})),
    live:new Set(devices.filter(item=>item.live).map(item=>item.id)),
    tokens:new Map(), receipts:new Map(),
  }
}

export function emptyData() {
  return { locations:[],users:[],devices:[],placements:[] }
}

function changes<T extends { id:string }>(before: T[], after: T[]) {
  const prior = new Map(before.map(row=>[row.id,row]))
  return after.flatMap(row=>{
    const previous = prior.get(row.id)
    return JSON.stringify(previous)===JSON.stringify(row) ? [] : [{row,previous}]
  })
}

function sqlTime(value: string | null) {
  return value ? new Date(value) : null
}

export async function saveChanges(db: PoolConnection, before: RegistryState['data'], state: RegistryState, actor?: string) {
  for (const {row,previous} of changes(before.locations,state.data.locations)) {
    const table = row.kind
    if (previous) {
      await db.execute(`UPDATE ${table} SET kode=?, nama=?, aktif=?, version=? WHERE public_id=?`,
        [row.code,row.name,row.active,row.version,row.id])
    } else if (table==='up3') {
      await db.execute('INSERT INTO up3 (public_id,kode,nama,aktif,version) VALUES (?,?,?,?,?)',
        [row.id,row.code,row.name,row.active,row.version])
    } else {
      const parent = table==='ulp' ? 'up3' : 'ulp'
      await db.execute(`INSERT INTO ${table} (public_id,kode,nama,aktif,version,${parent}_id)
        VALUES (?,?,?,?,?,(SELECT id FROM ${parent} WHERE public_id=?))`,
        [row.id,row.code,row.name,row.active,row.version,row.parent])
    }
  }
  for (const {row,previous} of changes(before.users,state.data.users)) {
    if (previous) {
      await db.execute('UPDATE users SET email=?,nama=?,peran=?,aktif=?,version=? WHERE public_id=?',
        [row.email,row.name,row.role,row.active,row.version,row.id])
      await db.execute('DELETE a FROM user_up3 a JOIN users u ON a.user_id=u.id WHERE u.public_id=?',[row.id])
      if (row.active!==previous.active || row.role!==previous.role || JSON.stringify(row.up3)!==JSON.stringify(previous.up3)) {
        await db.execute('DELETE s FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE u.public_id=?',[row.id])
      }
    } else {
      await db.execute(`INSERT INTO users (email,nama,peran,aktif,version,public_id,password_hash)
        VALUES (?,?,?,?,?,?,'!demo-only')`,[row.email,row.name,row.role,row.active,row.version,row.id])
    }
    for (const scope of row.up3) {
      await db.execute(`INSERT INTO user_up3 (user_id,up3_id)
        SELECT u.id,p.id FROM users u CROSS JOIN up3 p WHERE u.public_id=? AND p.public_id=?`,[row.id,scope])
    }
  }
  for (const {row,previous} of changes(before.devices,state.data.devices)) {
    const values = [row.name,row.ct,row.status,sqlTime(row.lastSeen),row.version,state.live.has(row.id),row.owner,row.id]
    if (previous) {
      await db.execute(`UPDATE devices SET nama=?,ct_ratio=?,status=?,last_seen=?,version=?,simulated_live=?,
        up3_pemilik_id=(SELECT id FROM up3 WHERE public_id=?) WHERE device_id=?`,values)
    } else {
      await db.execute(`INSERT INTO devices (nama,ct_ratio,status,last_seen,version,simulated_live,up3_pemilik_id,
        device_id,token_hash,dibuat_oleh) VALUES (?,?,?,?,?,?,(SELECT id FROM up3 WHERE public_id=?),?,?,
        (SELECT id FROM users WHERE public_id=?))`,[...values,state.tokens.get(row.id) ?? '!seed-no-token',actor ?? null])
    }
  }

  const placements = changes(before.placements,state.data.placements)
  for (const {row,previous} of placements) {
    if (previous) await db.execute('UPDATE placements SET selesai=?,catatan_selesai=? WHERE public_id=?',
      [sqlTime(row.end),row.endNote ?? null,row.id])
  }
  for (const {row,previous} of placements) {
    if (previous) continue
    await db.execute(`INSERT INTO placements (public_id,device_pk,gardu_id,mulai,selesai,catatan,dicatat_oleh)
      VALUES (?,(SELECT id FROM devices WHERE device_id=?),(SELECT id FROM gardu WHERE public_id=?),?,?,?,
        (SELECT id FROM users WHERE public_id=?))`,[row.id,row.deviceId,row.gardu,sqlTime(row.start),sqlTime(row.end),row.note,actor ?? null])
  }
  for (const deviceId of new Set(placements.map(({row})=>row.deviceId))) {
    await db.execute(`UPDATE devices d LEFT JOIN placements p ON p.device_aktif=d.id
      SET d.placement_aktif_id=p.id WHERE d.device_id=?`,[deviceId])
  }
  for (const log of state.audit) {
    await db.execute(`INSERT INTO audit_logs (public_id,terjadi_pada,actor_id,actor_name,action,up3_id)
      VALUES (?,?,(SELECT id FROM users WHERE public_id=?),?,?,(SELECT id FROM up3 WHERE public_id=?))`,
      [log.id,sqlTime(log.at),log.actorId,log.actor,log.action,log.owner ?? null])
  }
}
