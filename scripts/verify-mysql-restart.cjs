const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { mkdir, readFile, writeFile } = require('node:fs/promises')

const port = Number(process.env.API_PORT ?? 4000)
const checkpoint = '.mysql-local/restart-check.json'

async function main() {
  const phase = process.argv[2]
  assert.ok(phase==='prepare' || phase==='verify','Gunakan prepare atau verify.')
  if (phase==='prepare') {
    const previous = await readFile(checkpoint).catch(error=>{
      if (error.code!=='ENOENT') throw error
    })
    assert.equal(previous,undefined,'Checkpoint sudah ada. Gunakan verify atau arsipkan checkpoint sebelum mengulang.')
    await mkdir('.mysql-local',{recursive:true})
  }
  const base = 'http://127.0.0.1:'+port
  const health = await fetch(base+'/health').then(response=>response.json())
  assert.equal(health.adapter,'mysql')
  const email = process.env.RIGATA_TEST_LOGIN_EMAIL ?? 'admin@rigata.test'
  const password = process.env.RIGATA_TEST_LOGIN_PASSWORD ?? JSON.parse(process.env.RIGATA_DEV_PASSWORDS ?? '{}')[email]
  assert.ok(password,'Siapkan password akun fixture di environment lokal.')
  const login = await fetch(base+'/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})})
  assert.equal(login.status,201)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const headers = { 'Cookie':cookie,'Content-Type':'application/json','X-Rigata-Profile':'admin' }
  const request = (path,body) => fetch(base+'/'+path,{
    headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
  })
  const initial = await login.json()
  if (phase==='prepare') {
    const provision = await request('provision',{name:'Meter Uji Restart',ct:200,gardu:'g1'})
    assert.equal(provision.status,201)
    const { id } = await provision.json()
    const mutation = { key:randomUUID(),generation:initial.generation,
      command:{type:'move',deviceId:id,version:1,gardu:'g2',note:'Uji persistensi setelah restart'} }
    assert.equal((await request('sync',mutation)).status,201)
    await writeFile(checkpoint,JSON.stringify(mutation),{flag:'wx'})
    console.log('PASS operasi sebelum restart tercatat')
    return
  }

  const mutation = JSON.parse(await readFile(checkpoint,'utf8'))
  const id = mutation.command.deviceId
  assert.equal(initial.generation,mutation.generation)
  const device = initial.devices.find(row=>row.id===id)
  assert.equal(device?.version,2)
  assert.equal(device.name,'Meter Uji Restart')
  assert.equal((await request('sync',mutation)).status,201)
  assert.equal((await request('sync',{...mutation,key:randomUUID()})).status,409)
  const after = await request('snapshot').then(response=>response.json())
  const placements = after.placements.filter(row=>row.deviceId===id)
  assert.equal(placements.length,2)
  assert.equal(placements.filter(row=>row.end===null).length,1)
  assert.equal(placements.find(row=>row.end===null).gardu,'g2')
  assert.equal(after.audit.filter(row=>row.action==='Pindah gardu '+id).length,1)
  console.log('PASS Device ID, versi, generasi, histori, receipt, dan audit bertahan setelah restart')
}

main().catch(error=>{ console.error(error.message); process.exitCode=1 })
