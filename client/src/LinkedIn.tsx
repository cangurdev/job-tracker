import { useRef, useState } from 'react'
import { X, RefreshCw } from 'lucide-react'
import type { Job } from './App'

type Entry = {
  linkedInId: string, company: string, position: string,
  appliedOn: string | null, dateText: string, selected?: boolean
  previousCompany?: string, previousPosition?: string
}
type Result = { jobs: Entry[], total: number, partial: boolean, stoppedAtKnown: boolean, activityUpdates: number, workplaceUpdates: number, refreshed?: Job[] }

function scanChrome(signal: AbortSignal, knownIds: string[], knownListings: {company: string, position: string}[]) {
  return new Promise<unknown>((resolve, reject) => {
    const timer = window.setTimeout(() => stop(), 310000)
    function cleanup() {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      signal.removeEventListener('abort', stop)
    }
    function stop() {
      cleanup()
      window.postMessage({type:'jobtracker-stop'}, location.origin)
      reject(Error('Chrome taraması durdu. Uygulama sekmesini yenileyip tekrar deneyin.'))
    }
    function receive(event: MessageEvent) {
      if (event.origin !== location.origin || event.source !== window || event.data?.type !== 'jobtracker-result') return
      cleanup()
      const data = event.data.data
      if (data.error) reject(Error(data.error))
      else resolve(data)
    }
    signal.addEventListener('abort', stop)
    window.addEventListener('message', receive)
    window.postMessage({type:'jobtracker-start', knownIds, knownListings}, location.origin)
  })
}

async function post(path: string, signal: AbortSignal, jobs?: unknown) {
  const response = await fetch('/api/linkedin/' + path, {
    method: 'POST', signal, headers: { 'X-JobTracker': 'import', 'Content-Type': 'application/json' },
    body: JSON.stringify(jobs),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw Error(data?.message || data?.detail || 'Aktarım başarısız. Yerel bağlantıyı ve alanları kontrol edin.')
  return data
}

export function LinkedIn({ jobs, onImport, onNotice }: {
  jobs: Job[], onImport: (jobs: Job[]) => void, onNotice: (message: string) => void
}) {
  const [full, setFull] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const request = useRef<AbortController | null>(null)
  const [result, setResult] = useState<Result>()
  const [busy, setBusy] = useState(false)
  const [extensionAvailable, setExtensionAvailable] = useState(false)
  const [useExtension, setUseExtension] = useState(false)
  const [error, setError] = useState('')
  const selected = result?.jobs.filter(j => j.selected) || []
  const repairs = result?.jobs.filter(j => j.previousCompany).length ?? 0
  const [today] = useState(() => new Date().toLocaleDateString('sv-SE'))

  function update(id: string, patch: Partial<Entry>) {
    setResult(r => r && ({...r, jobs: r.jobs.map(j => j.linkedInId === id ? {...j, ...patch} : j)}))
  }

  async function run() {
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    try {
      if (!result) {
        const suffix = full ? '?full=true' : ''
        let current = jobs
        if (!full && useExtension) {
          try {
            const response = await fetch('/api/applications', { signal: controller.signal })
            if (response.ok) current = await response.json() as Job[]
          } catch (e) {
            if (controller.signal.aborted) throw e
          }
        }
        const ids = full ? [] : current.flatMap(j => j.linkedInId ? [j.linkedInId] : [])
        const listings = full ? [] : current.filter(j => !j.linkedInId)
          .map(j => ({company: j.company, position: j.position}))
        const data: Result = useExtension
          ? await post('preview' + suffix, controller.signal, await scanChrome(controller.signal, ids, listings))
          : await post('scan' + suffix, controller.signal)
        if (data.refreshed) onImport(data.refreshed)
        setResult({...data, jobs:data.jobs.map(j => ({...j, selected: !j.previousCompany}))})
      } else {
        const data = await post('import', controller.signal, selected)
        onImport(data.jobs)
        onNotice(data.added + ' başvuru eklendi.' + (data.updated ? ' ' + data.updated + ' kayıt düzeltildi.' : ''))
        dialog.current?.close()
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Bağlantı hatası')
    } finally {
      if (request.current === controller) setBusy(false)
    }
  }

  return <div className="linkedin">
    <button onClick={() => {
      const available = document.documentElement.dataset.jobTrackerChrome === '1'
      setExtensionAvailable(available)
      if (!available) setUseExtension(false)
      setFull(false)
      onNotice(''); setResult(undefined); setError(''); dialog.current?.showModal()
    }}><RefreshCw size={16}/>LinkedIn’den aktar</button>
    <dialog ref={dialog} onCancel={e => { if (busy && result) e.preventDefault() }}
      onClose={() => request.current?.abort()}>
      <form onSubmit={e => {e.preventDefault(); void run()}}>
        <div className="line">
          <h2>LinkedIn’den aktar</h2>
          <button type="button" disabled={busy && !!result} onClick={()=>dialog.current?.close()} aria-label="Kapat"><X size={16}/></button>
        </div>
        {!result && !busy && <div>
          {extensionAvailable && <label>Tarama yöntemi
            <select value={useExtension ? 'extension' : 'persistent'} onChange={e => setUseExtension(e.target.value === 'extension')}>
              <option value="persistent">Kalıcı profil (Playwright)</option>
              <option value="extension">Mevcut Chrome oturumu (uzantı)</option>
            </select>
          </label>}
          {useExtension ? <p>LinkedIn mevcut Chrome oturumunda yeni sekmede açılacak.</p> :
            <p>İlk taramada Job Tracker için açılan ayrı tarayıcı penceresinde LinkedIn’e giriş yap. Oturum bu bilgisayarda saklanır ve geçerli olduğu sürece sonraki taramalarda kullanılır.</p>}
          <p>Tarama ilk kayıtlı ilanda durur. Taranan kayıtların LinkedIn etkinliği otomatik güncellenir. Tüm başvuruların bildirimleri için tam taramayı seç.</p>
          <label style={{display:'flex',alignItems:'center'}}><input type="checkbox" checked={full} onChange={e=>setFull(e.target.checked)}/>Eski kayıtları da kontrol et (tam tarama)</label>
          <a href="https://www.linkedin.com/help/linkedin/answer/a1341543" target="_blank" rel="noreferrer">LinkedIn otomatik veri toplamayı yasaklıyor.</a> Hesabın kısıtlanabilir.
        </div>}
        {busy && !result && <div role="status">LinkedIn’de Başvurulanlar sekmesini açık tut. Tarama en fazla 5 dakika sürer. Sonuçlar burada görünecek.</div>}
        {result && <>
          <div>{result.stoppedAtKnown ? 'İlk kayıtlı ilana ulaşıldı.' : result.total + ' ilan bulundu.'} {result.jobs.length - repairs} yeni ilan var.
            {repairs > 0 && <p>{repairs} kayıt için düzeltme önerildi. Uygulamak istediklerini seç. Durum ve tarih korunacak.</p>}
            {result.partial && <p role="alert">Tarama kısmen tamamlandı. Bazı ilanlar eksik olabilir.</p>}
            {result.activityUpdates > 0 && <p>{result.activityUpdates} başvurunun LinkedIn etkinliği güncellendi.</p>}
            {result.workplaceUpdates > 0 && <p>{result.workplaceUpdates} başvurunun eksik konum veya çalışma modeli bilgisi tamamlandı.</p>}
            {!!result.jobs.length && <p>Başvuru tarihi isteğe bağlı. Tarihi bilinmeyen ilanları da kaydedebilirsin.</p>}
          </div>
          <div className="entries">{result.jobs.map(j => <div key={j.linkedInId}>
            <label><input type="checkbox" checked={!!j.selected} onChange={e=>update(j.linkedInId,{selected:e.target.checked})}/>
              <a href={'https://www.linkedin.com/jobs/view/'+j.linkedInId+'/'} target="_blank" rel="noreferrer">İlan #{j.linkedInId}</a></label>
            {j.previousCompany && <small style={{gridColumn:'1 / -1'}}>Düzeltme önerisi · Önceki pozisyon: {j.previousPosition} · Önceki şirket: {j.previousCompany}</small>}
            <input aria-label="Pozisyon" placeholder="Pozisyon" required={j.selected} maxLength={160} value={j.position} onChange={e=>update(j.linkedInId,{position:e.target.value})}/>
            <input aria-label="Şirket" placeholder="Şirket" required={j.selected} maxLength={120} value={j.company} onChange={e=>update(j.linkedInId,{company:e.target.value})}/>
            <label>{j.previousCompany ? 'Kayıtlı tarih' : j.dateText || 'Tarih bilinmiyor'}<input disabled={!!j.previousCompany} aria-label="Başvuru tarihi" type="date" max={today} value={j.appliedOn || ''} onChange={e=>update(j.linkedInId,{appliedOn:e.target.value || null})}/></label>
          </div>)}</div>
        </>}
        {error && <div role="alert">{error}</div>}
        {busy && !result ? <button type="button" onClick={()=>dialog.current?.close()}>Taramayı iptal et</button> :
          (!result || !!result.jobs.length) && <button className="primary" disabled={busy || (!!result && !selected.length)}>
            {result ? selected.length + ' başvuruyu kaydet' : useExtension ? 'Chrome oturumuyla tara' : 'Kalıcı profille tara'}
          </button>}
      </form>
    </dialog>
  </div>
}
