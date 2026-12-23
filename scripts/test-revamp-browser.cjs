const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { existsSync } = require('node:fs')
if (existsSync('.env.auth.local')) process.loadEnvFile('.env.auth.local')

const base = process.env.RIGATA_TEST_URL ?? 'http://127.0.0.1:3000'
const adminPassword = JSON.parse(process.env.RIGATA_DEV_PASSWORDS ?? '{}')['admin@rigata.test']
const request = (context,path,data)=>context.request.post(base+'/api/'+path,{data})

async function login(page,email,password) {
  await page.goto(base)
  await page.getByLabel('Email akun').fill(email)
  await page.getByLabel('Password',{exact:true}).fill(password)
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.getByRole('heading',{name:'Masuk ke RIGATA'}).waitFor({state:'hidden'})
}

async function main() {
  assert.ok(adminPassword,'Atur fixture admin lokal.')
  const browser = await chromium.launch({executablePath:process.env.RIGATA_BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true})
  try {
    const first = await browser.newContext({viewport:{width:1440,height:1000}})
    const second = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
    const staff = await browser.newContext()
    const registered = 'browser-'+randomUUID()+'@rigata.test'
    const password = randomUUID()
    assert.equal((await request(first,'revamp/register',{name:'UP3 Browser',email:registered,password,up3:'smg'})).status(),201)
    assert.equal((await request(staff,'session',{email:'admin@rigata.test',password:adminPassword})).status(),201)
    const registrations = await (await staff.request.get(base+'/api/revamp/registrations')).json()
    const applicant = registrations.find(item=>item.email===registered)
    assert.ok(applicant)
    assert.equal((await request(staff,'revamp/registrations/'+applicant.id,{})).status(),201)

    const pageA = await first.newPage()
    const pageB = await second.newPage()
    await Promise.all([login(pageA,registered,password),login(pageB,registered,password)])
    for (const page of [pageA,pageB]) {
      await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
      for (const id of ['monitor','settings','wifi','grafik','data-log','notifikasi','kalibrasi','ota']) {
        await page.evaluate(id=>{location.hash='modul-'+id},id)
        await page.getByRole('heading',{name:'Data terkini'}).waitFor()
        await page.getByLabel('Riwayat upload').waitFor()
        for (const format of ['CSV','JSON']) {
          const expected = 'rigata-'+id+'-draft.'+format.toLowerCase()
          await page.evaluate(()=>{
            window.templateDownload = undefined
            const capture = async event=>{
              const link = event.target.closest('a[download]')
              if (!link) return
              event.preventDefault()
              document.removeEventListener('click',capture)
              window.templateDownload = { name:link.download, content:await fetch(link.href).then(response=>response.text()) }
            }
            document.addEventListener('click',capture)
          })
          await page.getByRole('button',{name:'Unduh template '+format+' draft'}).click()
          const file = await page.waitForFunction(()=>window.templateDownload).then(value=>value.jsonValue())
          assert.equal(file.name,expected)
          if (format==='JSON') assert.deepEqual(Object.keys(JSON.parse(file.content)[0]).slice(0,2),['device_id','timestamp'])
          else assert.match(file.content,/^device_id,timestamp,/)
        }
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow halaman '+id)
      }
      await page.evaluate(()=>{location.hash='modul-monitor'})
      await page.getByRole('heading',{name:'Data terkini'}).waitFor()
      await page.getByLabel('Berkas CSV atau JSON').isEnabled().then(async enabled=>{
        if (!enabled) await page.waitForFunction(()=>!document.querySelector('input[type=file]')?.disabled)
      })
    }
    const snapshot = await (await first.request.get(base+'/api/snapshot')).json()
    const device = snapshot.devices[0].id
    const values = value=>[{device_id:device,timestamp:'2026-08-01T00:00:00Z',voltage_ln:value}]
    const pick = (page,value)=>page.getByLabel('Berkas CSV atau JSON').setInputFiles({
      name:'monitor.json', mimeType:'application/json',buffer:Buffer.from(JSON.stringify(values(value))),
    })
    await first.setOffline(true)
    await pick(pageA,218)
    await pageA.getByRole('button',{name:'Simpan ke antrean'}).click()
    await pageA.getByText('Pending Sync',{exact:true}).first().waitFor()
    await pageA.reload()
    await pageA.getByText('Pending Sync',{exact:true}).first().waitFor()
    let retries = 0
    await pageB.route('**/api/revamp/module/publish',async route=>{
      if (retries++===0) await route.fulfill({status:503,json:{message:'Simulasi gangguan API'}})
      else await route.continue()
    })
    await pick(pageB,225)
    await pageB.getByRole('button',{name:'Simpan ke antrean'}).click()
    await pageB.getByText('Unggahan Monitor tersinkron.',{exact:true}).waitFor()
    assert.ok(retries>=2)
    await first.setOffline(false)
    await pageA.getByText('Sync Failed',{exact:true}).first().waitFor()
    await pageA.getByRole('button',{name:'Tinjau ulang'}).click()
    await pageA.getByText('225',{exact:true}).first().waitFor()
    await pageA.getByRole('button',{name:'Konfirmasi setelah meninjau versi server'}).click()
    await pageA.getByText('Unggahan Monitor tersinkron.',{exact:true}).waitFor()
    const dataset = await (await first.request.get(base+'/api/revamp/module/smg/monitor')).json()
    assert.equal(dataset.history.length,2)
    assert.equal(dataset.rows.filter(row=>row.device_id===device && row.voltage_ln===218).length,1)
    console.log('PASS dua sesi desktop/mobile, IndexedDB setelah reload, sync otomatis, retry 503, konflik dan konfirmasi versi')
  } finally { await browser.close() }
}

main().catch(error=>{console.error(error);process.exitCode=1})
