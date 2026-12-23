const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { existsSync } = require('node:fs')
if (existsSync('.env.auth.local')) process.loadEnvFile('.env.auth.local')

const base = process.env.RIGATA_TEST_URL ?? 'http://127.0.0.1:3000'
const fixture = JSON.parse(process.env.RIGATA_DEV_PASSWORDS ?? '{}')
async function login(page,email='admin@rigata.test',password=fixture[email]) {
  assert.ok(password,'Konfigurasi password fixture browser belum tersedia.')
  await page.getByLabel('Email akun').fill(email)
  await page.getByLabel('Password',{exact:true}).fill(password)
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.getByRole('heading',{name:'Masuk ke RIGATA'}).waitFor({state:'hidden'})
}
async function main() {
  const browser = await chromium.launch({ executablePath:process.env.RIGATA_BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless:true })
  try {
    const context = await browser.newContext({ viewport:{width:1440,height:1000} })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror',error=>errors.push(error.message))
    await page.goto(base)
    const screenDir = process.env.RIGATA_TEST_SCREENSHOTS
    if (screenDir) await page.screenshot({path:screenDir+'/login-desktop.png'})
    await page.getByLabel('Email akun').fill('admin@rigata.test')
    await page.getByLabel('Password',{exact:true}).fill('fixture-invalid-password')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    await page.getByText('Email atau password tidak valid.',{exact:true}).waitFor()
    await login(page)
    await page.getByText('Meter Simpang Lima',{exact:true}).first().waitFor()
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
    const contrast = await page.evaluate(()=>{
      const primary = document.querySelector('.heading-actions .button-primary')
      const selected = document.querySelector('.segmented [aria-pressed="true"]')
      const root = getComputedStyle(document.documentElement)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const context = canvas.getContext('2d')
      function luminance(color) {
        context.clearRect(0,0,1,1)
        context.fillStyle = color
        context.fillRect(0,0,1,1)
        const channels = Array.from(context.getImageData(0,0,1,1).data.slice(0,3),value=>value/255)
        const [red,green,blue] = channels.map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4)
        return .2126*red+.7152*green+.0722*blue
      }
      const ratio = (front,back)=>{
        const colors = [luminance(front),luminance(back)].sort((a,b)=>b-a)
        return (colors[0]+.05)/(colors[1]+.05)
      }
      return {
        blue:ratio(getComputedStyle(primary).color,root.getPropertyValue('--pln-blue').trim()),
        yellow:ratio(getComputedStyle(selected).color,getComputedStyle(selected).backgroundColor),
      }
    })
    assert.ok(contrast.blue>=4.5 && contrast.yellow>=4.5,JSON.stringify(contrast))
    console.log('PASS kontras teks PLN biru '+contrast.blue.toFixed(2)+':1, seleksi kuning '+contrast.yellow.toFixed(2)+':1')
    assert.equal(await page.title(),'RIGATA | Monitoring Kelistrikan')
    if (screenDir) await page.screenshot({ path:screenDir+'/dashboard.png' })
    const cdp = await context.newCDPSession(page)
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
    assert.deepEqual(installabilityErrors.filter(error=>error.errorId!=='in-incognito'),[])
    await cdp.detach()
    const search = page.getByRole('textbox',{name:'Cari perangkat'})
    await search.fill('RGT-b21e40d7')
    await page.getByText('1–1 dari 1 perangkat',{exact:true}).waitFor()
    await search.clear()
    await page.getByRole('button',{name:'Halaman berikutnya'}).click()
    await page.getByText('7–12 dari 226 perangkat',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Halaman sebelumnya'}).click()
    await page.getByLabel('UP3',{exact:true}).selectOption('slt')
    await page.getByText('1–6 dari 45 perangkat',{exact:true}).waitFor()
    await page.getByLabel('ULP',{exact:true}).selectOption('slt-k')
    await page.getByText('1–6 dari 15 perangkat',{exact:true}).waitFor()
    await page.getByLabel('Gardu',{exact:true}).selectOption('g4')
    await page.getByText('1–3 dari 3 perangkat',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Reset',exact:true}).click()
    for (const [label,count] of [['Total UP3',5],['Total ULP',15],['Total gardu',75],['Total perangkat',226]]) {
      assert.equal(await page.locator('.metric').filter({hasText:label}).locator('strong').innerText(),String(count))
    }
    const canonicalBefore = await context.request.get(base+'/api/snapshot').then(response=>response.json())
    for (const [label,status] of [['Perangkat nonaktif','nonaktif'],['Perangkat rusak','rusak']]) {
      const expected = canonicalBefore.devices.filter(device=>device.status===status).length
      assert.equal(await page.locator('.metric').filter({hasText:label}).locator('strong').innerText(),String(expected))
    }
    console.log('PASS dashboard, pencarian, pagination, filter UP3/ULP/gardu dan kesiapan instalasi PWA')

    await page.getByRole('link',{ name:'Meter Simpang Lima RGT-7f3a9c2e' }).click()
    await page.getByRole('heading',{ name:'Riwayat penempatan' }).waitFor()
    await context.setOffline(true)
    await page.reload()
    await page.getByRole('heading',{ name:'Meter Simpang Lima' }).waitFor()
    await page.getByRole('button',{name:'Offline',exact:true}).waitFor()
    await page.getByRole('button',{name:'Pindah gardu',exact:true}).click()
    await page.getByLabel('Gardu tujuan').selectOption('g2')
    await page.getByLabel('Catatan penempatan').fill('Uji offline E2E')
    await page.getByRole('button',{name:'Simpan perubahan'}).click()
    await page.getByRole('button',{name:/Pending Sync/}).waitFor()
    if (screenDir) await page.screenshot({path:screenDir+'/pending-desktop.png'})
    await page.getByText('Uji offline E2E',{exact:true}).waitFor()
    await page.reload()
    await page.getByText('Uji offline E2E',{exact:true}).waitFor()
    console.log('PASS reload offline, antrean dan overlay penempatan bertahan')

    const originalRequest = page.waitForRequest(request=>request.url()===base+'/api/sync'&&request.method()==='POST')
    await context.setOffline(false)
    await page.getByRole('button',{name:'Online',exact:true}).waitFor()
    const replay = await context.request.post(base+'/api/sync',{
      headers:{'X-Rigata-Profile':'admin'},
      data:(await originalRequest).postDataJSON(),
    })
    assert.equal(replay.status(),201)
    const canonical = await context.request.get(base+'/api/snapshot').then(r=>r.json())
    const placements = canonical.placements.filter(item=>item.deviceId==='RGT-7f3a9c2e')
    assert.equal(placements.filter(row=>!row.end).length,1)
    assert.equal(placements.find(row=>!row.end).gardu,'g2')
    assert.equal(canonical.audit.filter(row=>row.action.includes('RGT-7f3a9c2e')).length,1)
    console.log('PASS sinkron otomatis dan replay UUID, satu penempatan aktif dan satu audit')

    await context.setOffline(true)
    await page.getByRole('button',{name:'Edit perangkat'}).click()
    await page.getByLabel('Nama perangkat').fill('Nama dari offline')
    await page.getByRole('button',{name:'Simpan perubahan'}).click()
    await page.getByRole('button',{name:/Pending Sync/}).waitFor()
    const second = await browser.newContext()
    const secondPage = await second.newPage()
    await secondPage.goto(base+'/#perangkat/RGT-7f3a9c2e')
    await login(secondPage)
    await secondPage.getByRole('button',{name:'Edit perangkat'}).click()
    await secondPage.getByLabel('Nama perangkat').fill('Nama dari server')
    await secondPage.getByRole('button',{name:'Simpan perubahan'}).click()
    await secondPage.getByRole('heading',{name:'Nama dari server',exact:true}).waitFor()
    await secondPage.getByRole('button',{name:'Online',exact:true}).waitFor()
    await secondPage.waitForFunction(()=>!!navigator.serviceWorker.controller)
    await second.setOffline(true)
    await secondPage.reload()
    await secondPage.getByRole('heading',{name:'Nama dari server',exact:true}).waitFor()
    await second.setOffline(false)
    await context.setOffline(false)
    await page.getByRole('button',{name:/Sync Failed/}).click()
    await page.getByText('Konflik',{exact:true}).waitFor()
    await page.getByText('Nama dari offline · CT 200 · Aktif',{exact:true}).waitFor()
    await page.getByText('Nama dari server · CT 200 · Aktif',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Pertahankan data server'}).click()
    await page.getByText('Antrean sinkronisasi kosong.').waitFor()
    await page.getByRole('button',{name:'Tutup',exact:true}).click()
    await page.getByRole('heading',{name:'Nama dari server',exact:true}).waitFor()
    console.log('PASS konflik tampil berdampingan, versi server dipertahankan')

    await page.route('**/api/sync',route=>route.fulfill({status:503,contentType:'application/json',body:'{}'}))
    await page.getByRole('button',{name:'Edit perangkat'}).click()
    await page.getByLabel('Nama perangkat').fill('Nama setelah retry')
    await page.getByRole('button',{name:'Simpan perubahan'}).click()
    await page.waitForFunction(()=>new Promise(resolve=>{
      const open=indexedDB.open('rigata')
      open.onsuccess=()=>{
        const db=open.result
        const request=db.transaction('queue').objectStore('queue').getAll()
        request.onsuccess=()=>{
          db.close()
          resolve(request.result.some(row=>row.attempts===1&&row.next>Date.now()))
        }
      }
    }))
    await page.unroute('**/api/sync')
    await page.getByRole('button',{name:'Sinkronkan',exact:true}).click()
    await page.getByRole('button',{name:'Online',exact:true}).waitFor()
    await page.getByRole('heading',{name:'Nama setelah retry',exact:true}).waitFor()
    console.log('PASS respons 503 menjadwalkan backoff, sinkronisasi manual memulihkan antrean')

    await page.getByRole('link',{name:'Kembali ke Registry'}).click()
    await page.getByRole('button',{name:'Provisioning',exact:true}).click()
    if (screenDir) await page.screenshot({path:screenDir+'/provisioning-desktop.png'})
    await page.getByLabel('Nama perangkat').fill('Meter Provisioning E2E')
    await page.getByLabel('Gardu awal').selectOption('g1')
    await page.getByRole('button',{name:'Buat ID dan token'}).click()
    const token = await page.getByLabel('Device token').inputValue()
    assert.ok(token.length>=40)
    await page.getByRole('button',{name:'Buka detail perangkat'}).click()
    await page.getByRole('heading',{name:'Meter Provisioning E2E',exact:true}).waitFor()
    await context.setOffline(true)
    await page.getByRole('button',{name:'Cabut ke gudang'}).click()
    await page.getByLabel('Alasan pencabutan').fill('Kalibrasi ulang')
    await page.getByRole('button',{name:'Simpan perubahan'}).click()
    await page.getByText('Pencabutan: Kalibrasi ulang').waitFor()
    await page.getByRole('button',{name:/Pending Sync/}).waitFor()
    await page.reload()
    await page.getByText('Pencabutan: Kalibrasi ulang').waitFor()
    await context.setOffline(false)
    await page.getByRole('button',{name:'Online',exact:true}).waitFor()
    const storage = await page.evaluate(async () => {
      const data = await new Promise((resolve,reject)=>{
        const open=indexedDB.open('rigata')
        open.onerror=()=>reject(open.error)
        open.onsuccess=()=>{
          const db=open.result
          const tx=db.transaction(['snapshots','queue'])
          const snapshots=tx.objectStore('snapshots').getAll()
          const queue=tx.objectStore('queue').getAll()
          tx.oncomplete=()=>{db.close();resolve([snapshots.result,queue.result])}
          tx.onerror=()=>reject(tx.error)
        }
      })
      const urls=(await Promise.all((await caches.keys()).map(async name=>(await (await caches.open(name)).keys()).map(request=>request.url)))).flat()
      return {data,urls}
    })
    assert.ok(!JSON.stringify(storage.data).includes(token))
    assert.ok(!JSON.stringify(storage.data).includes(fixture['admin@rigata.test']))
    assert.ok(storage.urls.every(url=>!url.includes('/api/')))
    assert.ok(storage.urls.some(url=>url.endsWith('/icon-512.png')))
    console.log('PASS token satu kali, API dan token tidak ada di cache offline')

    await page.getByRole('link',{name:'Master Lokasi',exact:true}).click()
    await page.getByRole('button',{name:'Tambah lokasi'}).click()
    await page.getByLabel('Nama UP3').fill('Unit Uji')
    await page.getByLabel('Kode', {exact:true}).fill('UP3-UJI')
    await page.getByRole('button',{name:'Simpan perubahan'}).click()
    await page.getByText('UP3-UJI',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Online',exact:true}).waitFor()
    await page.getByRole('button',{name:'ULP',exact:true}).click()
    await page.getByText('Semarang Tengah',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Gardu',exact:true}).click()
    await page.getByText('Simpang Lima',{exact:true}).waitFor()
    await page.getByRole('link',{name:'Riwayat Aktivitas',exact:true}).click()
    await page.getByText(/Provisioning RGT-/).first().waitFor()

    await page.getByRole('link',{name:'Manajemen Pengguna'}).click()
    await page.getByRole('button',{name:'Tambah pengguna'}).click()
    await page.getByLabel('Nama',{exact:true}).fill('Viewer Uji')
    await page.getByLabel('Email',{exact:true}).fill('viewer-uji@rigata.test')
    await page.getByLabel(/^Peran/).selectOption('viewer')
    await page.getByLabel('Unit Uji',{exact:true}).check()
    await page.getByRole('button',{name:'Simpan perubahan'}).click()
    await page.getByText('viewer-uji@rigata.test',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Online',exact:true}).waitFor()
    const viewerPassword = randomUUID()
    await page.getByRole('row').filter({hasText:'viewer-uji@rigata.test'}).getByRole('button',{name:'Atur password'}).click()
    await page.getByLabel('Password baru').fill(viewerPassword)
    await page.getByRole('button',{name:'Simpan perubahan'}).click()
    await page.getByText('Password disimpan. Sesi lama akun telah dicabut.').waitFor()
    await page.getByRole('button',{name:'Keluar',exact:true}).click()
    await page.getByRole('heading',{name:'Masuk ke RIGATA'}).waitFor()
    assert.equal((await context.request.get(base+'/api/snapshot')).status(),401)
    await login(page,'viewer-uji@rigata.test',viewerPassword)
    await page.locator('.profile-name').getByText('Viewer Uji',{exact:true}).waitFor()
    assert.equal(await page.getByRole('link',{name:'Manajemen Pengguna'}).count(),0)
    assert.equal(await page.getByRole('button',{name:'Provisioning',exact:true}).count(),0)
    await page.getByText('Tidak ada perangkat yang cocok.').waitFor()
    const scoped = await context.request.get(base+'/api/snapshot').then(r=>r.json())
    assert.equal(scoped.user.role,'viewer')
    assert.equal(scoped.devices.length,0)
    await page.goto(base+'/#perangkat/RGT-7f3a9c2e')
    await page.getByText('Perangkat tidak tersedia dalam cakupan akun ini.').waitFor()
    assert.equal((await context.request.get(base+'/api/devices/RGT-7f3a9c2e')).status(),404)
    console.log('PASS master lokasi, akun baru, pembatasan viewer')

    await page.getByRole('button',{name:'Keluar',exact:true}).click()
    await login(page)
    await page.getByText('Dimas Pratama',{exact:true}).waitFor()
    await page.setViewportSize({width:820,height:900})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
    await page.setViewportSize({width:390,height:844})
    await page.getByRole('button',{name:'Buka navigasi'}).click()
    await page.getByRole('link',{name:'Telemetri',exact:true}).click()
    await page.getByRole('heading',{name:'Monitoring Telemetri'}).waitFor()
    await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<1)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
    if (screenDir) await page.screenshot({ path:screenDir+'/mobile.png' })
    await page.getByRole('button',{name:'Buka navigasi'}).click()
    await page.getByRole('link',{name:'Dashboard',exact:true}).click()
    await page.getByRole('heading',{name:'Dashboard Monitoring'}).waitFor()
    await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<1)
    await page.waitForFunction(()=>document.documentElement.scrollWidth<=window.innerWidth)
    if (screenDir) await page.screenshot({path:screenDir+'/dashboard-mobile.png',fullPage:true})
    assert.deepEqual(errors,[])
    console.log('PASS navigasi seluler, tanpa overflow halaman atau galat JavaScript')

    const limited = await browser.newContext()
    const offline = await limited.newPage()
    await offline.goto(base+'/#perangkat/RGT-7f3a9c2e')
    await login(offline)
    await offline.waitForFunction(()=>!!navigator.serviceWorker.controller)
    await limited.setOffline(true)
    await offline.evaluate(()=>new Promise((resolve,reject)=>{
      const open = indexedDB.open('rigata')
      open.onerror = ()=>reject(open.error)
      open.onsuccess = ()=>{
        const db = open.result
        const tx = db.transaction('queue','readwrite')
        tx.objectStore('queue').put({
          key:'retention-budget-fixture',profile:'admin',generation:'fixture',created:Date.now(),attempts:0,next:0,status:'pending',
          command:{type:'move',deviceId:'RGT-RETENTION-TEST',version:1,gardu:'g1',note:'x'.repeat(8*1024*1024)},
        })
        tx.oncomplete = ()=>{db.close();resolve()}
        tx.onerror = ()=>reject(tx.error)
      }
    }))
    await offline.getByRole('button',{name:'Pindah gardu',exact:true}).click()
    await offline.getByLabel('Gardu tujuan').selectOption({index:1})
    await offline.getByRole('button',{name:'Simpan perubahan'}).click()
    await offline.getByText(/Penyimpanan offline penuh/).waitFor()
    await offline.clock.install({time:new Date(Date.now()+2*60*60_000)})
    await offline.reload()
    await offline.getByRole('heading',{name:'Masuk ke RIGATA'}).waitFor()
    const left = await offline.evaluate(()=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('rigata')
      open.onerror=()=>reject(open.error)
      open.onsuccess=()=>{
        const db=open.result
        const tx=db.transaction(['queue','snapshots'])
        const queued=tx.objectStore('queue').get('retention-budget-fixture')
        const snapshot=tx.objectStore('snapshots').get('admin')
        tx.oncomplete=()=>{db.close();resolve({pending:queued.result?.status,expired:!snapshot.result})}
        tx.onerror=()=>reject(tx.error)
      }
    }))
    assert.deepEqual(left,{pending:'pending',expired:true})
    console.log('PASS batas penyimpanan menolak mutasi tambahan, snapshot kedaluwarsa terkunci, dan antrean utuh')
  } finally {
    await browser.close()
  }
}
main().catch(error=>{console.error(error);process.exitCode=1})
