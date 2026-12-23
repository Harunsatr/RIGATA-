import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rmdir, unlink } from 'node:fs/promises'
import { join,resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { moduleIds } from '@rigata/shared'
import { Revamp,validateRows } from './revamp'
import { MockRegistry } from './registry'

test('draft validation normalizes UTC and rejects unknown fields, invalid numbers and duplicate identities',()=>{
  const row = {device_id:'RGT-demo',timestamp:'2026-01-01T07:00:00+07:00',voltage_ln:'223.1'}
  assert.deepEqual(validateRows('monitor',[row]),[{...row,timestamp:'2026-01-01T00:00:00.000Z',voltage_ln:223.1}])
  assert.throws(()=>validateRows('monitor',[row,row]))
  assert.throws(()=>validateRows('monitor',[{...row,voltage_ln:'0x12'}]))
  assert.throws(()=>validateRows('monitor',[{...row,field:'x'}]))
  assert.throws(()=>validateRows('wifi',[{...row,wifi_password:'blocked'}]))
})

test('SQLite fixture validates integrity, maps rows, activates, restores and preserves UP3 history',async ()=>{
  const temp = await mkdtemp(resolve(__dirname,'../../../.revamp-test-'))
  const store = new Revamp(undefined,temp)
  const admin = new MockRegistry().snapshot('admin')
  const device = admin.devices[0]
  const create = async (voltage: number)=>{
    const filename = join(temp,'draft-'+voltage+'.sqlite')
    const db = new DatabaseSync(filename)
    db.exec('CREATE TABLE readings (device TEXT, measured TEXT, v REAL)')
    db.prepare('INSERT INTO readings VALUES (?,?,?)').run(device.id,'2026-01-01T00:00:00Z',voltage)
    db.close()
    return store.importFile('developer','include.db',(await readFile(filename)).toString('base64'))
  }
  try {
    await assert.rejects(store.importFile('developer','include.db',Buffer.from('unsupported').toString('base64')))
    await assert.rejects(store.importFile('developer','include.db',Buffer.from('SQLite format 3\0broken').toString('base64')))
    const first = await create(201)
    const second = await create(202)
    assert.equal(first.tables[0].name,'readings')
    assert.equal((await store.sample(first.id,'readings'))[0].v,201)
    await assert.rejects(store.activate('developer',first.id,admin))
    for (const source of [first,second]) {
      await store.map(source.id,{up3:device.owner,module:'monitor',table:'readings',columns:{device_id:'device',timestamp:'measured',voltage_ln:'v'}},admin)
      await store.activate('developer',source.id,admin)
    }
    assert.equal((await store.module(admin,device.owner,'monitor')).rows[0].voltage_ln,202)
    await store.activate('developer',first.id,admin)
    assert.equal((await store.module(admin,device.owner,'monitor')).rows[0].voltage_ln,201)
    assert.equal((await store.module(admin,device.owner,'monitor','2')).rows[0].voltage_ln,202)
    assert.equal((await store.progress(admin)).length,5)
    const up3 = {...admin,user:{...admin.user,id:'up3-tester',role:'up3' as const},locations:admin.locations.filter(item=>item.id===device.owner)}
    const input = {key:randomUUID(),up3:device.owner,module:'monitor' as const,baseVersion:2,
      rows:[{device_id:device.id,timestamp:'2026-01-01T00:00:00Z',voltage_ln:220}]}
    await assert.rejects(async()=>store.upload(up3,{...input,key:randomUUID()},false),{status:409})
    const reviewed = {...input,baseVersion:3}
    assert.deepEqual(await store.upload(up3,reviewed,false),{version:4})
    assert.deepEqual(await store.upload(up3,reviewed,false),{version:4})
    assert.equal((await store.module(admin,device.owner,'monitor')).rows[0].voltage_ln,220)
    for (const module of moduleIds.filter(module=>module!=='monitor')) {
      assert.equal((await store.module(admin,device.owner,module)).version,0)
    }
  } finally {
    for (const name of await readdir(temp)) await unlink(join(temp,name))
    await rmdir(temp)
  }
})
