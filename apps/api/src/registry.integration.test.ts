import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import type { Command, Device, Snapshot } from '@rigata/shared'
import { startApi } from './main'
import { localPool } from './mysql-local'
import { demoUsers } from './seed'
import { LoginLimit } from './authentication'

test('HTTP revamp enforces four roles, approval, module versioning and MySQL restart receipts',async ()=>{
  const admin = await session('admin')
  const up3 = 'smg'
  const local = admin.snapshot.devices.find(device=>device.owner===up3)!
  const foreign = admin.snapshot.devices.find(device=>device.owner!==up3)!
  const suffix = randomUUID()
  const password = randomUUID()
  const email = 'registrasi-'+suffix+'@rigata.test'
  assert.equal((await post('revamp/register',{name:'Calon UP3',email,password,up3})).status,201)
  assert.equal((await post('session',{email,password})).status,401)
  const requests = await (await admin.get('revamp/registrations')).json() as {id:string;email:string;passwordHash?:string}[]
  const user = requests.find(item=>item.email===email)!
  assert.equal(user.passwordHash,undefined)
  assert.equal((await post('revamp/registrations/'+user.id,{},admin.headers)).status,201)
  const account = await session(user.id,password,email)

  async function createRole(role: 'developer'|'uid',up3: string[]) {
    const id = randomUUID()
    const email = id+'@rigata.test'
    assert.equal((await admin.sync({type:'user',item:{id,email,role,up3,name:role,active:true,version:0}})).status,201)
    assert.equal((await post('users/'+id+'/password',{password},admin.headers)).status,201)
    return session(id,password,email)
  }

  const developer = await createRole('developer',[])
  const uid = await createRole('uid',['smg','slt'])
  assert.equal((await developer.get('revamp/include')).status,200)
  assert.equal((await admin.get('revamp/include')).status,403)
  assert.equal((await uid.get('revamp/up3')).status,403)
  assert.equal((await account.get('revamp/registrations')).status,403)
  assert.equal(developer.snapshot.devices.length,0)
  assert.deepEqual((await (await admin.get('revamp/progress')).json() as unknown[]).length,5)
  assert.deepEqual((await (await uid.get('revamp/progress')).json() as {up3:string}[]).map(item=>item.up3).sort(),['slt','smg'])
  assert.equal((await uid.get('revamp/module/kds/monitor')).status,404)
  assert.equal((await account.get('revamp/module/slt/monitor')).status,404)
  const stream = await (await account.get('revamp/module/smg/monitor')).json() as {version:number}
  const draft = {key:randomUUID(),module:'monitor',up3,baseVersion:stream.version,
    rows:[{device_id:local.id,timestamp:new Date().toISOString(),frequency:50}]}
  assert.equal((await post('revamp/module/publish',draft,uid.headers)).status,403)
  assert.equal((await post('revamp/module/publish',draft,admin.headers)).status,403)
  assert.equal((await post('revamp/module/preview',{...draft,rows:[{...draft.rows[0],device_id:foreign.id}]},account.headers)).status,404)
  assert.equal((await post('revamp/module/preview',draft,account.headers)).status,201)
  assert.equal((await post('revamp/module/publish',draft,account.headers)).status,201)
  assert.equal((await post('revamp/module/publish',{...draft,key:randomUUID()},account.headers)).status,409)
  if (useMysql) { await app.close(); await start() }
  const replay = await post('revamp/module/publish',draft,account.headers)
  assert.equal(replay.status,201)
  assert.deepEqual(await replay.json(),{version:stream.version+1})
  assert.equal((await uid.get('revamp/module/smg/monitor/'+(stream.version+1))).status,200)
  const published = await (await account.get('revamp/module/smg/monitor')).json() as {version:number;rows:{device_id:string}[]}
  assert.equal(published.version,stream.version+1)
  assert.equal(published.rows.filter(row=>row.device_id===local.id).length,1)
  for (const [module,fields] of Object.entries({
    settings:{parameter:'interval',value:'60'},wifi:{status:'tersambung',signal_dbm:-67},
    grafik:{metric:'frequency',value:50},'data-log':{event:'sampling',detail:'simulasi'},
    notifikasi:{severity:'info',message:'Uji alarm'},kalibrasi:{parameter:'offset',value:0.2},
    ota:{firmware_version:'sim-1',status:'siap'},
  })) {
    const dataset = await (await account.get('revamp/module/smg/'+module)).json()
    const operation = {key:randomUUID(),module,up3,baseVersion:dataset.version,rows:[{
      device_id:local.id,timestamp:new Date().toISOString(),...fields,
    }]}
    assert.equal((await post('revamp/module/publish',operation,account.headers)).status,201)
    const updated = await (await uid.get('revamp/module/smg/'+module)).json()
    assert.equal(updated.version,dataset.version+1)
    assert.equal(updated.rows[0].device_id,local.id)
  }
  assert.equal((await (await account.get('revamp/module/smg/monitor')).json()).version,stream.version+1)
})


let app: Awaited<ReturnType<typeof startApi>>
let base: string
const useMysql = process.env.RIGATA_TEST_STORAGE==='mysql'
process.env.RIGATA_AUTH_MODE ??= 'test'
process.env.RIGATA_DEV_PASSWORDS ??= JSON.stringify(Object.fromEntries(demoUsers.map(user=>[user.email,randomUUID()])))
const fixturePasswords = JSON.parse(process.env.RIGATA_DEV_PASSWORDS) as Record<string,string>

async function start() {
  app = await startApi(0,useMysql?'mysql':'mock')
  base = await app.getUrl()
}
before(start)
after(async () => { await app?.close() })

function post(route: string, body: unknown, headers: Record<string,string> = {}) {
  return fetch(base+'/'+route, {
    method:'POST', headers:{'Content-Type':'application/json',...headers}, body:JSON.stringify(body),
  })
}

async function session(id: string, password=fixturePasswords[id+'@rigata.test'], email=id+'@rigata.test') {
  const response = await post('session',{ email,password })
  assert.equal(response.status,201)
  assert.match(response.headers.get('set-cookie')!,/;\s*Secure/i)
  const cookie = response.headers.get('set-cookie')!.split(';')[0]
  const headers = { Cookie:cookie, 'X-Rigata-Profile':id }
  const snapshot: Snapshot = await response.json()
  return {
    snapshot, headers,
    get: (path: string) => fetch(base+'/'+path,{headers}),
    sync: (command: Command, key = randomUUID()) => post('sync',{ key, command, generation:snapshot.generation },headers),
    provision: (gardu: string) => post('provision',{ name:'Meter Integrasi',gardu,ct:200 },headers),
  }
}

test('HTTP scopes all five UP3, rejects direct ID access, and enforces role', async () => {
  const admin = await session('admin')
  assert.equal(admin.snapshot.devices.length,226)
  assert.equal(admin.snapshot.locations.filter(item=>item.kind==='up3').length,5)
  assert.equal(admin.snapshot.locations.filter(item=>item.kind==='ulp').length,15)
  const stations = admin.snapshot.locations.filter(item=>item.kind==='gardu')
  assert.equal(stations.length,75)
  assert.ok(stations.every(item=>admin.snapshot.placements.filter(row=>row.gardu===item.id&&!row.end).length===3))

  const scopes = ['smg','slt','kds','pkt','tgl']
  for (const scope of scopes) {
    const operator = await session(scope==='smg'?'operator':'operator-'+scope)
    const viewer = await session(scope==='slt'?'viewer':'viewer-'+scope)
    const local = admin.snapshot.devices.find(item=>item.owner===scope)!
    const foreign = admin.snapshot.devices.find(item=>item.owner!==scope)!
    for (const actor of [operator,viewer]) {
      assert.deepEqual(actor.snapshot.locations.filter(item=>item.kind==='up3').map(item=>item.id),[scope])
      assert.equal(actor.snapshot.locations.filter(item=>item.kind==='ulp').length,3)
      assert.equal(actor.snapshot.locations.filter(item=>item.kind==='gardu').length,15)
      assert.equal(actor.snapshot.devices.length,scope==='smg'?46:45)
      assert.ok(actor.snapshot.devices.every(item=>item.owner===scope))
      assert.ok(Object.keys(actor.snapshot.telemetry).every(id=>actor.snapshot.devices.some(item=>item.id===id)))
      assert.equal((await actor.get('devices/'+local.id)).status,200)
      assert.equal((await actor.get('devices/'+foreign.id)).status,404)
    }
    const edit: Command = { type:'edit', deviceId:foreign.id,version:foreign.version,name:'Ubah',ct:200,status:'aktif' }
    assert.equal((await operator.sync(edit)).status,404)
    assert.equal((await viewer.sync({...edit,deviceId:local.id,version:local.version})).status,403)
    assert.equal((await viewer.provision(stations[0].id)).status,403)
    const unit = operator.snapshot.locations.find(item=>item.id===scope)!
    assert.equal((await operator.sync({type:'location',item:{...unit,name:'Ubah UP3'}})).status,403)
    assert.equal((await operator.sync({type:'user',item:{...operator.snapshot.user,role:'admin'}})).status,403)
    assert.equal((await post('sync',{key:randomUUID(),generation:admin.snapshot.generation,command:edit},
      {...operator.headers,'X-Rigata-Profile':'admin'})).status,401)
    assert.equal((await post('session',{id:'admin'},operator.headers)).status,401)
  }
  assert.equal((await fetch(base+'/devices/'+admin.snapshot.devices[0].id)).status,401)
})

test('login rejects wrong password and inactive accounts; logout revokes only its session', async () => {
  const admin = await session('admin')
  const another = await session('admin')
  assert.equal((await post('session',{email:'admin@rigata.test',password:'invalid-fixture-password'})).status,401)
  assert.equal((await post('logout',{},admin.headers)).status,201)
  assert.equal((await admin.get('snapshot')).status,401)
  assert.equal((await another.get('snapshot')).status,200)
  if (useMysql) {
    const pool = localPool()
    try {
      await pool.execute("UPDATE auth_sessions SET expires_at=UTC_TIMESTAMP(3) WHERE key_hash=SHA2(?,256)",[
        another.headers.Cookie.split('=')[1],
      ])
    } finally { await pool.end() }
    assert.equal((await another.get('snapshot')).status,401)
  }
  const limiter = new LoginLimit()
  for (let attempt=0;attempt<6;attempt++) limiter.consume('127.0.0.1','fixture@example.test')
  assert.throws(()=>limiter.consume('127.0.0.1','fixture@example.test'))
})

test('HTTP simulates lifecycle, cross-ULP and UP3 movement, warehouse, audit and idempotency', async () => {
  const admin = await session('admin')
  const regional = await session('operator-regional')
  const operator = await session('operator')
  assert.equal((await operator.provision('g4')).status,403)
  const provision = await operator.provision('g1')
  assert.equal(provision.status,201)
  assert.equal(provision.headers.get('cache-control'),'no-store')
  const { id,token } = await provision.json()
  assert.match(id,/^RGT-[a-f0-9]{16}$/)
  assert.match(token,/^[\w-]{40,}$/)
  const detail = async (actor = admin): Promise<Device> => actor.get('devices/'+id).then(response=>response.json())
  assert.equal((await detail()).status,'baru')
  assert.ok(!(await admin.get('snapshot').then(response=>response.text())).includes(token))
  for (const status of ['aktif','rusak','nonaktif'] as const) {
    const device = await detail()
    assert.equal((await operator.sync({type:'edit',deviceId:id,version:device.version,name:device.name,ct:device.ct,status})).status,201)
    assert.equal((await detail()).status,status)
    if (status==='aktif') {
      const current: Snapshot = await admin.get('snapshot').then(response=>response.json())
      assert.ok(current.telemetry[id]?.length)
    }
  }

  const move: Command = {type:'move',deviceId:id,version:(await detail()).version,gardu:'g3',note:'Lintas ULP'}
  const key = randomUUID()
  assert.deepEqual(await Promise.all([operator.sync(move,key),operator.sync(move,key)]).then(rows=>rows.map(row=>row.status)),[201,201])
  assert.equal((await operator.sync({...move,gardu:'g2'},key)).status,409)
  assert.equal((await operator.sync({...move,gardu:'g2'})).status,409)
  const cross: Command = {...move,version:(await detail()).version,gardu:'g4',note:'Penugasan fisik lintas UP3'}
  assert.equal((await operator.sync(cross)).status,403)
  assert.equal((await regional.sync({...cross,transfer:true})).status,403)
  assert.equal((await regional.sync(cross)).status,201)
  assert.equal((await detail()).owner,'smg')
  assert.equal((await detail(operator)).placementState,'restricted')
  const withdraw: Command = {type:'withdraw',deviceId:id,version:(await detail()).version,note:'Pemeriksaan gudang'}
  assert.equal((await operator.sync(withdraw)).status,403)
  assert.equal((await regional.sync(withdraw)).status,201)
  assert.equal((await detail()).placementState,'warehouse')

  assert.equal((await admin.sync({...cross,version:(await detail()).version,transfer:true})).status,201)
  assert.equal((await detail()).owner,'slt')
  assert.equal((await operator.get('devices/'+id)).status,404)
  assert.equal((await detail()).id,id)
  const after: Snapshot = await admin.get('snapshot').then(response=>response.json())
  const history = after.placements.filter(item=>item.deviceId===id)
  assert.equal(history.length,4)
  assert.equal(history.filter(item=>item.end===null).length,1)
  assert.equal(history.find(item=>item.end===null)?.gardu,'g4')
  assert.equal(history.find(item=>item.endNote)?.endNote,'Pemeriksaan gudang')
  assert.equal(after.audit.filter(item=>item.action.includes(id)).length,8)
})

test('MySQL persists master data, credentials hashes and receipts across API restart', {skip:!useMysql}, async () => {
  const admin = await session('admin')
  const id = randomUUID()
  const names = [
    { id:'up3-'+id, kind:'up3', parent:null, code:'T-'+id.slice(0,8), name:'UP3 Persisten', active:true,version:0 },
    { id:'ulp-'+id, kind:'ulp', parent:'up3-'+id, code:'L-'+id.slice(0,8), name:'ULP Persisten',active:true,version:0 },
    { id:'gardu-'+id, kind:'gardu', parent:'ulp-'+id, code:'G-'+id.slice(0,8), name:'Gardu Persisten',active:true,version:0 },
  ] as const
  for (const item of names) assert.equal((await admin.sync({ type:'location',item })).status,201)
  const account = { id:'viewer-'+id,name:'Viewer Persisten',email:id+'@rigata.test',role:'viewer' as const,up3:[names[0].id],active:true,version:0 }
  assert.equal((await admin.sync({type:'user',item:account})).status,201)
  const password = randomUUID()
  assert.equal((await post('users/'+account.id+'/password',{password},admin.headers)).status,201)
  const viewer = await session(account.id,password,account.email)
  assert.equal(viewer.snapshot.locations.length,3)
  for (const item of names) {
    assert.equal((await admin.sync({type:'location',item:{...item,name:item.name+' 2',version:1}})).status,201)
  }
  assert.equal((await admin.sync({type:'user',item:{...account,name:'Viewer Diperbarui',version:1}})).status,201)
  const provision = await admin.provision(names[2].id)
  assert.equal(provision.status,201)
  const minted: { id:string;token:string } = await provision.json()
  assert.equal((await viewer.get('devices/'+minted.id)).status,200)
  const move: Command = {type:'move',deviceId:minted.id,version:1,gardu:'g1',note:'Uji restart'}
  const key = randomUUID()
  assert.equal((await admin.sync(move,key)).status,201)

  const pool = localPool()
  try {
    const [result] = await pool.query('SELECT token_hash FROM devices WHERE device_id=?',[minted.id])
    const stored = (result as {token_hash:string}[])[0].token_hash
    assert.match(stored,/^[a-f0-9]{32}:[a-f0-9]{128}$/)
    assert.ok(!stored.includes(minted.token))
    await assert.rejects(pool.execute(`INSERT INTO placements (public_id,device_pk,gardu_id,mulai)
      SELECT ?,device_pk,gardu_id,UTC_TIMESTAMP(3) FROM placements p JOIN devices d ON p.device_pk=d.id
      WHERE d.device_id=? AND p.selesai IS NULL`,[randomUUID(),minted.id]),{code:'ER_DUP_ENTRY'})
  } finally {
    await pool.end()
  }

  await app.close()
  await start()
  const after: Snapshot = await admin.get('snapshot').then(response=>response.json())
  assert.equal(after.generation,admin.snapshot.generation)
  assert.equal(after.users.find(user=>user.id===account.id)?.name,'Viewer Diperbarui')
  assert.equal(after.locations.find(item=>item.id===names[2].id)?.name,'Gardu Persisten 2')
  assert.equal((await admin.sync(move,key)).status,201)
  assert.equal((await admin.sync(move)).status,409)
  const replayed: Snapshot = await admin.get('snapshot').then(response=>response.json())
  assert.equal(replayed.placements.filter(row=>row.deviceId===minted.id).length,2)
  assert.equal(replayed.audit.filter(row=>row.action==='Pindah gardu '+minted.id).length,1)

  for (const item of [...names].reverse()) {
    assert.equal((await admin.sync({type:'location',item:{...item,name:item.name+' 2',active:false,version:2}})).status,201)
  }
  assert.equal((await admin.sync({type:'user',item:{...account,name:'Viewer Diperbarui',active:false,version:2}})).status,201)
  assert.equal((await viewer.get('snapshot')).status,401)
  assert.equal((await post('session',{email:account.email,password})).status,401)
})
