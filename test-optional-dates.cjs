const { chromium } = require('./server/bin/Release/net11.0/win-x64/.playwright/package')
const { DatabaseSync } = require('node:sqlite')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')

async function test() {
  const dir = fs.mkdtempSync(path.resolve('server/obj/dates-'))
  const db = new DatabaseSync(path.join(dir,'applications.db'))
  db.exec(`CREATE TABLE applications(id INTEGER PRIMARY KEY,company TEXT NOT NULL,
    position TEXT NOT NULL,applied_on TEXT NOT NULL,status TEXT NOT NULL,linkedin_job_id TEXT UNIQUE);
    INSERT INTO applications VALUES(44,'Previous','Tester','2025-03-22','offer','12345');`)
  db.close()
  const base = 'http://127.0.0.1:15089'
  const app = spawn(path.resolve(process.argv[2] || 'release/JobTracker.exe'), ['--urls',base,'--DataDirectory',dir],{windowsHide:true})
  app.stderr.pipe(process.stderr)
  let browser
  try {
    browser = await chromium.launch({channel:'msedge',headless:true})
    const page = await browser.newPage()
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => document.documentElement.dataset.jobTrackerChrome='1')
      window.addEventListener('message', e => {
        if (e.data.type !== 'jobtracker-start') return
        const cards = Array.from({length:84},(_,i)=>({Id:String(i+100),Company:'Demo',Position:'Developer',Date:i<64?'Applied 2 days ago':'',Activity:i===0?1:0,
          Location:['Istanbul, Türkiye','Ankara','Greater Istanbul','Greater Ankara','İstanbul','Ankara, Türkiye','Kadıköy, İstanbul, Türkiye','Ankara'][i%8],
          WorkMode:['remote','onsite','hybrid'][i%3]}))
        window.postMessage({type:'jobtracker-result',data:{cards,partial:false}},location.origin)
      })
    })
    for (let i=0;i<30;i++) {
      try { await page.goto(base); break } catch { await page.waitForTimeout(300) }
    }
    page.setDefaultTimeout(10000)
    await page.getByText('Previous').waitFor()
    async function actionBounds() {
      const actions = page.locator('.headingActions')
      const [scan, add] = await Promise.all([
        actions.getByRole('button',{name:'LinkedIn’den aktar',exact:true}).boundingBox(),
        actions.getByRole('button',{name:'Başvuru ekle',exact:true}).boundingBox(),
      ])
      assert.equal(scan.width,add.width)
      assert.equal(scan.height,add.height)
      assert.equal(scan.y,add.y)
      return [scan,add]
    }
    const beforeImport = await actionBounds()
    await page.getByText('LinkedIn’den aktar',{exact:true}).first().click()
    await page.getByRole('button',{name:'Kalıcı profille tara'}).waitFor()
    await page.getByLabel('Tarama yöntemi').selectOption('extension')
    await page.getByText('Chrome oturumuyla tara').click()
    const save = page.getByText('84 başvuruyu kaydet')
    await save.waitFor()
    assert.equal(await page.locator('.entries input:checked').count(),84)
    await save.click()
    await page.getByText('84 başvuru eklendi.').waitFor()
    assert.deepEqual(await actionBounds(),beforeImport)
    const desktopViewport = page.viewportSize()
    await page.setViewportSize({width:375,height:760})
    await actionBounds()
    await page.setViewportSize(desktopViewport)
    await page.reload()
    await page.getByText('Previous').waitFor()
    assert.equal(await page.getByText('Tarih bilinmiyor',{exact:true}).count(),20)
    const jobs = await (await page.request.get(base+'/api/applications')).json()
    assert.equal(jobs.length,85)
    assert.equal(jobs.filter(j=>j.appliedOn===null).length,20)
    assert.equal(jobs.find(j=>j.id===44).status,'offer')
    assert.equal(jobs.find(j=>j.linkedInId==='100').activity,1)
    assert.equal(jobs.find(j=>j.linkedInId==='100').location,'Istanbul, Türkiye')
    assert.equal(await page.locator('.rank').filter({hasText:'İstanbul'}).locator('b').innerText(),'42')
    assert.deepEqual(await page.getByLabel('Konuma göre filtrele').locator('option').allTextContents(),
      ['Tüm şehirler','Ankara','Belirtilmemiş','İstanbul'])
    await page.getByLabel('Konuma göre filtrele').selectOption('İstanbul')
    assert.equal(await page.locator('.delete.single').count(),42)
    assert.equal(jobs.find(j=>j.linkedInId==='100').workMode,'remote')
    assert.equal(await page.locator('.rank').filter({hasText:'Ankara'}).locator('b').innerText(),'42')
    assert.equal(await page.locator('.rank').filter({hasText:'Hibrit'}).locator('b').innerText(),'28')
    await page.getByLabel('Konuma göre filtrele').selectOption('Ankara')
    await page.getByLabel('Çalışma modeline göre filtrele').selectOption('hybrid')
    assert.equal(await page.locator('.delete.single').count(),14)
    await page.getByText('Filtreleri temizle').click()
    await page.getByText('Başvuru görüntülendi',{exact:true}).waitFor()
    await page.getByRole('button',{name:/Previous Tester.*düzenle/}).click()
    await page.locator('input[name=company]').fill('(Posted 11h ago)')
    await page.locator('input[name=position]').fill('Business Analyst (Verified job)')
    await page.locator('select[name=status]').selectOption('interview')
    await page.getByRole('button',{name:'Kaydet',exact:true}).click()
    await page.getByRole('button',{name:/Business Analyst.*Mülakat/}).waitFor()
    const headers = {'X-JobTracker':'import'}
    const cards = [{Id:'12345',Company:'Example Company',Position:'Business Analyst',Date:'',Activity:1}]
    const batch = [{...cards[0],Id:'50001'},cards[0],{...cards[0],Id:'50002'}]
    const delta = await (await page.request.post(base+'/api/linkedin/preview',{headers,data:{cards:batch}})).json()
    assert.equal(delta.stoppedAtKnown,true)
    assert.equal(delta.activityUpdates,1)
    assert.equal(delta.refreshed.find(j=>j.id===44).activity,1)
    cards[0].Activity = 2
    cards[0].Location = 'İzmir'
    cards[0].WorkMode = 'onsite'
    assert.deepEqual(delta.jobs.map(j=>j.linkedInId),['50001'])
    const preview = await (await page.request.post(base+'/api/linkedin/preview?full=true',{headers,data:{cards}})).json()
    assert.equal(preview.jobs[0].previousCompany,'(Posted 11h ago)')
    const saved = await (await page.request.post(base+'/api/linkedin/import',{headers,data:preview.jobs})).json()
    assert.equal(saved.updated,1)
    const updated = saved.jobs.find(j=>j.id===44)
    assert.equal(updated.appliedOn,'2025-03-22')
    assert.equal(updated.status,'interview')
    assert.equal(updated.linkedInId,'12345')
    assert.equal(updated.activity,3)
    assert.equal(updated.location,'İzmir')
    assert.equal(updated.workMode,'onsite')
    await page.reload()
    await page.getByRole('button',{name:/Example Company Business Analyst.*Mülakat/}).waitFor()
    const row = page.locator('.row').filter({hasText:'Example Company'})
    await row.getByText('CV indirildi').waitFor()
    await row.getByText('Başvuru görüntülendi').waitFor()
    console.log('OK: employer activity on initial import, incremental scan and full scan')
    console.log('OK: edit and repair preserved date, status and LinkedIn ID')
    console.log('OK: 84 selected and saved, 20 null dates, previous offer preserved')
    const single = page.getByRole('button',{name:'Example Company Business Analyst başvurusunu sil'})
    const confirm = page.getByRole('dialog')
    await single.click()
    await confirm.getByText('Vazgeç').click()
    assert.equal(await page.locator('.delete.single').count(),85)
    await single.click()
    await confirm.getByRole('button',{name:'Sil',exact:true}).click()
    await single.waitFor({state:'detached'})
    assert.equal(await page.locator('.delete.single').count(),84)
    const stale = await page.request.delete(base+'/api/applications',{data:{all:true,jobs}})
    assert.equal(stale.status(),409)
    await page.setViewportSize({width:375,height:760})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true)
    await page.getByLabel('Konuma göre filtrele').selectOption('İstanbul')
    await page.getByLabel('Çalışma modeline göre filtrele').selectOption('remote')
    assert.equal(await page.locator('.delete.single').count(),14)
    console.log('OK: workplace persistence, backfill, charts and combined desktop/mobile filters')
    await page.getByRole('searchbox').fill('no matches')
    await page.getByText('Tümünü sil',{exact:true}).first().click()
    await confirm.getByText('84 başvuru',{exact:true}).waitFor()
    await confirm.getByRole('button',{name:'Tümünü sil'}).click()
    await page.getByText(/Henüz başvuru yok/).waitFor()
    assert.equal(await page.getByText(/örnek veri/i).count(),0)
    assert.deepEqual(await (await page.request.get(base+'/api/applications')).json(),[])
    console.log('OK: cancel, delete one, stale list protection and delete all with filters')
    const manual = await (await page.request.post(base+'/api/applications',{data:{company:'Bilgi Şirket',position:'Yazılım Uzmanı',appliedOn:null,status:'applied'}})).json()
    assert.equal(manual.linkedInId,null)
    const savedListingCards = [
      {Id:'60001',Company:'Yeni',Position:'Yeni İlan',Date:''},
      {Id:'60002',Company:'BİLGİ ŞİRKET',Position:'YAZILIM UZMANI',Date:''},
      {Id:'60003',Company:'Eski',Position:'Sonraki',Date:''}
    ]
    const incrementalListing = await (await page.request.post(base+'/api/linkedin/preview',{headers,data:{cards:savedListingCards}})).json()
    assert.equal(incrementalListing.stoppedAtKnown,true)
    assert.deepEqual(incrementalListing.jobs.map(j=>j.linkedInId),['60001'])
    const fullListing = await (await page.request.post(base+'/api/linkedin/preview?full=true',{headers,data:{cards:savedListingCards}})).json()
    assert.equal(fullListing.stoppedAtKnown,false)
    assert.deepEqual(fullListing.jobs.map(j=>j.linkedInId),['60001','60003'])
    console.log('OK: scan stops at saved listing by company/position unless full scan is selected')
  } finally {
    await browser?.close()
    if (app.exitCode===null) { app.kill(); await once(app,'exit') }
  }
}
test().catch(error=>{console.error(error);process.exitCode=1})
