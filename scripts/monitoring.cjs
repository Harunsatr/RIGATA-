const assert = require('node:assert/strict')
const { spawn, spawnSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { existsSync } = require('node:fs')
const { mkdir, readFile, writeFile, rename } = require('node:fs/promises')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { devicePassword } = require('../infra/monitoring/mqtt-auth.cjs')

const local = '.monitoring-local'
const envFile = join(local,'.env')
const apiFile = join(local,'api.env')
const certDir = join(local,'tls')
const registryDir = join(local,'registry')
const fields = ['DEVICE_SECRET','TELEGRAF_PASSWORD','CONSUMER_PASSWORD','EMQX_COOKIE','EMQX_PASSWORD',
  'INFLUX_PASSWORD','INFLUX_ADMIN_TOKEN','GRAFANA_PASSWORD','MONITORING_BRIDGE_KEY','INGEST_KEY']
const identity = /^RGT-[A-Za-z0-9-]{1,28}$/
const influx = 'http://127.0.0.1:8086'
const grafana = 'http://127.0.0.1:3100'
const compose = ['--context','desktop-linux','compose','--env-file',envFile,'-f','infra/docker-compose.yml']

async function apiEnvironment() {
  await writeFile(apiFile,
    'RIGATA_MONITORING_BRIDGE_KEY='+process.env.RIGATA_MONITORING_BRIDGE_KEY+'\n'+
    'RIGATA_INFLUX_READ_TOKEN='+(process.env.RIGATA_INFLUX_READ_TOKEN ?? '')+'\n',{ mode:0o600 })
}

async function setup() {
  await mkdir(certDir,{recursive:true})
  await mkdir(registryDir,{recursive:true})
  if (!existsSync(envFile)) {
    await writeFile(envFile,fields.map(field=>'RIGATA_'+field+'='+randomBytes(32).toString('hex')).join('\n')+'\n',{flag:'wx',mode:0o600})
  }
  process.loadEnvFile(envFile)
  if (!process.env.RIGATA_INGEST_KEY) {
    const generated = randomBytes(32).toString('hex')
    const current = await readFile(envFile,'utf8')
    await writeFile(envFile,current+'\nRIGATA_INGEST_KEY='+generated+'\n',{mode:0o600})
  }
  await apiEnvironment()
  const openssl = process.env.RIGATA_OPENSSL ?? (process.platform==='win32' &&
    existsSync('C:/Program Files/Git/usr/bin/openssl.exe') ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl')
  function run(args) {
    const result = spawnSync(openssl,args,{cwd:certDir,stdio:'ignore',windowsHide:true})
    if (result.status!==0) throw new Error('OpenSSL gagal. Periksa executable RIGATA_OPENSSL.')
  }
  if (!existsSync(join(certDir,'ca.crt'))) {
    run(['req','-x509','-newkey','rsa:2048','-nodes','-keyout','ca.key','-out','ca.crt','-sha256','-days','365',
      '-subj','/CN=RIGATA local lab CA','-addext','basicConstraints=critical,CA:TRUE'])
  }
  if (!existsSync(join(certDir,'server.crt'))) {
    await writeFile(join(certDir,'server.ext'),'subjectAltName=DNS:emqx,DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n')
    run(['req','-new','-newkey','rsa:2048','-nodes','-keyout','server.key','-out','server.csr','-subj','/CN=emqx'])
    run(['x509','-req','-in','server.csr','-CA','ca.crt','-CAkey','ca.key','-CAcreateserial','-out','server.crt',
      '-days','365','-sha256','-extfile','server.ext'])
  }
  run(['verify','-CAfile','ca.crt','-verify_hostname','emqx','server.crt'])
  run(['verify','-CAfile','ca.crt','-verify_ip','127.0.0.1','server.crt'])
  console.log('PASS konfigurasi lokal dan sertifikat EMQX')
}

function request(url,options = {}) {
  return fetch(url,{...options,signal:AbortSignal.timeout(5000),redirect:'error'})
}

async function expectJson(url,options) {
  const response = await request(url,options)
  if (!response.ok) throw new Error('HTTP '+response.status+' dari '+new URL(url).pathname)
  return response.json()
}

async function tokens() {
  const headers = { Authorization:'Token '+process.env.RIGATA_INFLUX_ADMIN_TOKEN,'Content-Type':'application/json' }
  const { buckets } = await expectJson(influx+'/api/v2/buckets?org=rigata&name=rigata',{headers})
  const bucket = buckets.find(row=>row.name==='rigata')
  assert.ok(bucket,'Bucket rigata belum tersedia.')
  for (const action of ['read','write']) {
    const key = 'RIGATA_INFLUX_'+action.toUpperCase()+'_TOKEN'
    if (process.env[key]) continue
    const created = await expectJson(influx+'/api/v2/authorizations',{
      method:'POST',headers,body:JSON.stringify({ orgID:bucket.orgID,description:'RIGATA local '+action,
        permissions:[{action,resource:{type:'buckets',id:bucket.id,orgID:bucket.orgID}}] }),
    })
    assert.ok(typeof created.token==='string' && created.token.length>10,'InfluxDB tidak mengembalikan token.')
    const current = await readFile(envFile,'utf8')
    await writeFile(envFile,current+'\n'+key+'='+created.token+'\n',{mode:0o600})
    process.env[key] = created.token
  }
  await apiEnvironment()
  console.log('PASS token baca dan tulis dibatasi ke bucket rigata')
}

async function mirror() {
  const port = Number(process.env.API_PORT ?? 4000)
  assert.ok(Number.isInteger(port) && port>0 && port<=65535,'Port Registry lokal tidak valid.')
  let healthy = false
  for (;;) {
    try {
      const { devices } = await expectJson('http://127.0.0.1:'+port+'/monitoring/devices',{
        headers:{Authorization:'Bearer '+process.env.RIGATA_MONITORING_BRIDGE_KEY},
      })
      const projection = {
        expiresAt:Date.now()+15000,
        devices:Object.fromEntries(devices.filter(device=>identity.test(device.id)).map(({id,status})=>[id,status])),
      }
      const out = join(registryDir,'devices.json')
      const tmp = join(registryDir,'devices-'+process.pid+'.tmp')
      await writeFile(tmp,JSON.stringify(projection))
      await rename(tmp,out)
      if (!healthy) console.log('PASS proyeksi Registry aktif')
      healthy = true
    } catch {
      if (healthy) console.error('Registry tidak terjangkau. Proyeksi akan kedaluwarsa.')
      healthy = false
    }
    await delay(3000)
  }
}

function docker(args, env = process.env) {
  return new Promise((resolve,reject)=>{
    const child = spawn(process.env.RIGATA_DOCKER ?? 'docker',[...compose,...args],{
      env,windowsHide:true,stdio:['ignore','pipe','pipe'],
    })
    let output = ''
    child.stdout.on('data',chunk=>{output+=chunk})
    child.stderr.resume()
    child.on('error',reject)
    child.on('exit',code=>resolve({code,output}))
  })
}

function publish(id,target,voltage,protocol,password,event=generateEvent()) {
  return docker(['run','--rm','--no-deps','mqtt-tools','publish',protocol,id,'rigata/data/'+target,
    JSON.stringify({voltage,current:23.5,...event})],{
    ...process.env,RIGATA_MQTT_TEST_PASSWORD:password,
  })
}

function generateEvent() {
  return {event_id:randomBytes(12).toString('hex'),measured_at_ms:Date.now()}
}

async function waitFor(description,fn) {
  for (let attempt=0;attempt<20;attempt++) {
    if (await fn().catch(()=>false)) return
    await delay(1000)
  }
  throw new Error(description+' tidak terverifikasi.')
}

function flux(id) {
  return 'from(bucket: "rigata") |> range(start: -1h) |> filter(fn: (r) => r._measurement == "rigata_meter_event" and r.device_id == '+
    JSON.stringify(id)+' and r._field == "voltage")'
}

async function influxQuery(id) {
  const response = await request(influx+'/api/v2/query?org=rigata',{
    method:'POST',headers:{Authorization:'Token '+process.env.RIGATA_INFLUX_READ_TOKEN,
      'Content-Type':'application/vnd.flux',Accept:'text/csv'},body:flux(id),
  })
  if (!response.ok) throw new Error('Kueri InfluxDB gagal.')
  return response.text()
}

async function test() {
  // Check Docker before reading credentials or invoking the pipeline.
  const ready = await docker(['ps'])
  assert.equal(ready.code,0,'Docker Compose tidak dapat mengakses engine.')
  const registryPath = join(registryDir,'devices.json')
  const snapshot = JSON.parse(await readFile(registryPath,'utf8'))
  assert.ok(snapshot.expiresAt>Date.now(),'Jalankan mirror Registry terlebih dahulu.')
  const active = Object.keys(snapshot.devices).filter(id=>snapshot.devices[id]==='aktif' && identity.test(id))
  const inactive = Object.keys(snapshot.devices).find(id=>snapshot.devices[id]==='nonaktif' && identity.test(id))
  const [id,other] = active
  assert.ok(id && other && inactive,'Fixture perangkat untuk pengujian belum lengkap.')
  const secret = process.env.RIGATA_DEVICE_SECRET
  const password = devicePassword(secret,id)
  const suffix = Number.parseInt(randomBytes(3).toString('hex'),16)/1e8
  const tcp = Number((221+suffix).toFixed(8))
  const tls = Number((222+suffix).toFixed(8))
  const blocked = Number((223+suffix).toFixed(8))
  const unknown = 'RGT-UNKNOWN-TEST'

  assert.equal((await publish(id,id,tcp,'tcp',password)).code,0,'Perangkat aktif gagal publish TCP.')
  assert.equal((await publish(id,id,tls,'tls',password)).code,0,'Perangkat aktif gagal publish TLS.')
  await waitFor('Sampel TCP dan TLS pada InfluxDB',async ()=>{
    const csv = await influxQuery(id)
    return csv.includes(String(tcp)) && csv.includes(String(tls))
  })
  console.log('PASS simulator TCP/TLS → EMQX → Telegraf → InfluxDB')

  for (const [user,topic,key] of [
    [unknown,unknown,devicePassword(secret,unknown)],
    [inactive,inactive,devicePassword(secret,inactive)],
    [id,id,'invalid-test-password'],
    [id,other,password],
    ['rigata-consumer',id,process.env.RIGATA_CONSUMER_PASSWORD],
  ]) {
    assert.notEqual((await publish(user,topic,blocked,'tcp',key)).code,0,'Broker menerima operasi yang seharusnya ditolak.')
  }
  const subscriber = docker(['run','--rm','--no-deps','mqtt-tools','subscribe'])
  await delay(2000)
  assert.equal((await publish(id,id,tls,'tcp',password)).code,0)
  const subscribed = await subscriber
  assert.equal(subscribed.code,0,'Consumer khusus tidak menerima pesan.')
  assert.ok(subscribed.output.includes(String(tls)))
  // A payload can reach MQTT yet must be rejected by the Telegraf schema/range checks.
  assert.equal((await publish(id,id,501.12345,'tcp',password)).code,0)
  await delay(4000)
  for (const target of [id,other,inactive,unknown]) {
    const csv = await influxQuery(target)
    assert.ok(!csv.includes(String(blocked)) && !csv.includes('501.12345'),'InfluxDB menyimpan sampel yang ditolak.')
  }
  console.log('PASS autentikasi, ACL, consumer baca dan validasi payload')

  const basic = 'Basic '+Buffer.from('admin:'+process.env.RIGATA_GRAFANA_PASSWORD).toString('base64')
  const headers = {Authorization:basic,'Content-Type':'application/json'}
  const { dashboard } = await expectJson(grafana+'/api/dashboards/uid/rigata-mqtt',{headers})
  assert.equal(dashboard.uid,'rigata-mqtt')
  const inspectGrafana = async()=>{
    const response = await expectJson(grafana+'/api/ds/query',{method:'POST',headers,body:JSON.stringify({
      from:String(Date.now()-3600000),to:String(Date.now()),queries:[{
        refId:'A',query:flux(id),datasource:{uid:'rigata-influx',type:'influxdb'},
      }],
    })})
    return JSON.stringify(response.results?.A?.frames ?? []).includes(String(tls))
  }
  await waitFor('Data historis dapat dibaca melalui datasource Grafana',inspectGrafana)
  console.log('PASS dashboard terprovisi dan Grafana mengembalikan sampel InfluxDB')

  const retry = generateEvent()
  const equalValue = Number((224+suffix).toFixed(8))
  assert.equal((await publish(id,id,equalValue,'tls',password,retry)).code,0)
  const count = async()=> (await influxQuery(id)).split(/\r?\n/).filter(line=>line.includes(String(equalValue))).length
  await waitFor('Event awal',async()=>await count()===1)
  assert.equal((await publish(id,id,equalValue,'tcp',password,retry)).code,0)
  await delay(3500)
  assert.equal(await count(),1)
  assert.equal((await docker(['restart','emqx','influxdb','telegraf','telemetry-dedup','grafana'])).code,0,'Restart stack uji gagal.')
  await waitFor('Histori InfluxDB setelah restart',async()=> (await influxQuery(id)).includes(String(tls)))
  await waitFor('Histori Grafana setelah restart',inspectGrafana)
  assert.equal((await request('http://127.0.0.1:3000/')).status,200)
  const health = await expectJson('http://127.0.0.1:4000/health')
  assert.equal(health.adapter,'mysql')
  await waitFor('Broker MQTT setelah restart',async()=> (await publish(id,id,tls,'tls',password)).code===0)
  assert.equal((await publish(id,id,equalValue,'tls',password,retry)).code,0)
  await delay(3500)
  assert.equal(await count(),1)
  assert.equal((await publish(id,id,equalValue,'tls',password,{...retry,event_id:randomBytes(12).toString('hex')})).code,0)
  await waitFor('Event berbeda dengan nilai dan waktu sama',async()=>await count()===2)
  console.log('PASS deduplikasi sebelum dan sesudah restart; event sah identik tetap terpisah')
  console.log('PASS restart stack dengan volume yang sama; histori dan Registry tetap tersedia')
}

async function grafanaUi() {
  const { chromium } = require('playwright-core')
  const executablePath = process.env.RIGATA_BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ executablePath,headless:true })
  try {
    const page = await browser.newPage({viewport:{width:1440,height:960}})
    await page.goto(grafana+'/d/rigata-mqtt')
    await page.locator('input[name="user"]').fill('admin')
    await page.locator('input[name="password"]').fill(process.env.RIGATA_GRAFANA_PASSWORD)
    await page.getByRole('button',{name:/log in/i}).click()
    await page.waitForURL(url=>url.pathname!=='/login')
    await page.goto(grafana+'/d/rigata-mqtt')
    await page.getByText('Meter terlihat dalam 2 menit',{exact:true}).waitFor()
    await page.locator('.uplot canvas').first().waitFor({state:'visible'})
    await page.screenshot({path:join(local,'grafana-dashboard.png')})
    console.log('PASS panel dan grafik terlihat di dashboard Grafana')
  } catch {
    throw new Error('Tampilan dashboard Grafana belum terverifikasi.')
  } finally {
    await browser.close()
  }
}

const command = process.argv[2]
const commands = {setup,tokens,mirror,test,'grafana-ui':grafanaUi}
if (!Object.hasOwn(commands,command)) throw new Error('Gunakan setup, tokens, mirror, test, atau grafana-ui.')
if (command!=='setup') process.loadEnvFile(envFile)
commands[command]().catch(error=>{
  console.error(error.code==='ENOENT' && error.path==='docker' ? 'Docker CLI tidak ditemukan.' : error.message)
  process.exitCode = 1
})
