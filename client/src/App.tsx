import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { Plus, Search, X, CalendarDays, BriefcaseBusiness, Pencil, Trash2, Eye, Download } from 'lucide-react'
import '@fontsource-variable/inter'
import { LinkedIn } from './LinkedIn'
import { cityLabel } from './city'

const labels = { applied: 'Başvuruldu', interview: 'Mülakat', offer: 'Teklif', rejected: 'Olumsuz' }
type Status = keyof typeof labels
const statuses = Object.keys(labels) as Status[]
const colors = ['#644bea', '#32b7d7', '#25b587', '#fa8b76']
const modes = { hybrid:'Hibrit', onsite:'Ofiste', remote:'Uzaktan' }
type Mode = keyof typeof modes
const modeKeys = Object.keys(modes) as Mode[]
const unknown = 'Belirtilmemiş'
export type Job = { id: number, company: string, position: string, appliedOn: string | null, status: Status, linkedInId?: string, activity?: number, location?: string | null, workMode?: Mode | null }

function Activity({ flags = 0 }: { flags?: number }) {
  return <div className="activity">
    {flags === 0 && '—'}
    {(flags & 1) !== 0 && <small title="Application viewed"><Eye size={14}/>Başvuru görüntülendi</small>}
    {(flags & 2) !== 0 && <small title="Resume downloaded"><Download size={14}/>CV indirildi</small>}
  </div>
}
const endpoint = '/api/applications'

function day(offset = 0) {
  const date = new Date()
  date.setDate(date.getDate() - offset)
  return date.toLocaleDateString('sv-SE')
}

function WorkplaceCharts({jobs}: {jobs: Job[]}) {
  const places = new Map<string, number>()
  for (const job of jobs) {
    const name = cityLabel(job.location)
    places.set(name, (places.get(name) ?? 0) + 1)
  }
  const ranked = [...places].sort(([a,x],[b,y]) => y-x || a.localeCompare(b,'tr'))
  const models: [string,number][] = modeKeys.map(key => [modes[key], jobs.filter(j=>j.workMode===key).length])
  models.push([unknown, jobs.filter(j=>!j.workMode).length])
  function chart(title: string, rows: [string,number][], byMode: boolean) {
    return <article className="workChart">
      <div className="line"><h2>{title}</h2><small>{byMode ? 'Başvuru oranı' : 'Başvuru sayısı'}</small></div>
      <div className="ranks">
        {rows.map(([name,count],i) => {
          const percent = 100 * count / (jobs.length || 1)
          return <div key={name} className="rank" title={name + ' · ' + count + ' başvuru'}>
            <div>{name}</div>
            <div className="track"><div style={{width:percent+'%',background:name===unknown?'#9ba5ba':colors[byMode?i:0]}}/></div>
            <b>{count}</b>{byMode && <small>%{Math.round(percent)}</small>}
          </div>
        })}
        {!rows.length && <small>Henüz konum verisi yok.</small>}
      </div>
    </article>
  }
  return <>{chart('Şehir dağılımı', ranked, false)}{chart('Çalışma modeli', models, true)}</>
}

function Charts({ jobs }: { jobs: Job[] }) {
  const days = Array.from({ length: 7 }, (_, i) => day(6 - i))
  const counts = days.map(date => jobs.filter(job => job.appliedOn === date).length)
  const totals = statuses.map(status => jobs.filter(job => job.status === status).length)
  const stops = totals.map((count, i) => {
    const start = totals.slice(0, i).reduce((sum, n) => sum + n, 0)
    return colors[i] + ' ' + start / jobs.length * 100 + '% ' + (start + count) / jobs.length * 100 + '%'
  })
  return <section className="charts">
    <article>
      <div className="line"><h2>Başvuru hareketi</h2><small><CalendarDays size={15}/> Son 7 gün</small></div>
      <div className="bars">{days.map((date, i) =>
        <div key={date} title={date}>
          {counts[i]}
          <div className="bar" style={{height: Math.max(3, counts[i] / Math.max(...counts, 1) * 68) + '%'}}/>
          <small>{new Date(date + 'T12:00').toLocaleDateString('tr', {weekday:'short'})}</small>
        </div>)}</div>
    </article>
    <article>
      <h2>Durum dağılımı</h2>
      <div className="distribution">
        <div className="ring" style={{background: jobs.length ? 'conic-gradient(' + stops.join(',') + ')' : '#eceef6'}}>
          <div>{jobs.length}<small>Toplam</small></div>
        </div>
        <div className="legend">{statuses.map((s,i) => <div key={s}><i style={{background:colors[i]}}/>{labels[s]}<b>{totals[i]}</b></div>)}</div>
      </div>
    </article>
    <WorkplaceCharts jobs={jobs}/>
  </section>
}

function App() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [place, setPlace] = useState('')
  const [model, setModel] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<Job | null>(null)
  const [failed, setFailed] = useState(false)
  const [importNotice, setImportNotice] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const confirmation = useRef<HTMLDialogElement>(null)
  const [deletion, setDeletion] = useState<{all: boolean, jobs: Job[]} | null>(null)

  function confirmDelete(job?: Job) {
    setError('')
    setDeletion({all: !job, jobs: job ? [job] : jobs})
    confirmation.current?.showModal()
  }

  async function removeJobs() {
    if (!deletion || saving) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch(endpoint, {
        method: 'DELETE', headers: {'Content-Type':'application/json'},
        body: JSON.stringify(deletion),
      })
      if (response.status === 409) {
        setError('Kayıtlar değişti. Hiçbir başvuru silinmedi. Sayfayı yenileyip tekrar dene.')
        return
      }
      if (!response.ok) throw Error()
      const remaining: Job[] = await response.json()
      setJobs(remaining)
      if (!remaining.length) resetFilters()
      confirmation.current?.close()
    } catch { setError('Silme işlemi doğrulanamadı. Sayfayı yenileyip kayıtları kontrol et.') }
    finally { setSaving(false) }
  }

  useEffect(() => {
    const controller = new AbortController()
    fetch(endpoint, {signal:controller.signal}).then(response => {
      if (!response.ok) throw Error()
      return response.json()
    }).then(setJobs).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [])

  function resetFilters() { setQuery(''); setStatus(''); setPlace(''); setModel('') }

  function openEditor(job: Job | null) {
    setEditing(job)
    setError('')
    dialog.current?.showModal()
  }

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setSaving(true)
    setError('')
    try {
      const response = await fetch(editing ? endpoint + '/' + editing.id : endpoint, {
        method:editing ? 'PUT' : 'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify(Object.fromEntries(new FormData(form)), (key, value) =>
          ['appliedOn','location','workMode'].includes(key) && !value ? null : value),
      })
      if (!response.ok) throw Error()
      const job: Job = await response.json()
      setJobs(previous => [job, ...previous.filter(item => item.id !== job.id)]
        .sort((a,b) => (b.appliedOn ?? '').localeCompare(a.appliedOn ?? '') || b.id - a.id))
      if (!editing) resetFilters()
      dialog.current?.close()
      form.reset()
    } catch { setError('Kaydedilemedi. Alanları ve bağlantıyı kontrol edin.') }
    finally { setSaving(false) }
  }

  const locations = [...new Set(jobs.map(j=>cityLabel(j.location)))].sort((a,b)=>a.localeCompare(b,'tr'))
  const visible = jobs.filter(job => (!status || job.status === status) &&
    (!place || cityLabel(job.location) === place) && (!model || (job.workMode || 'unknown') === model) &&
    (job.company + ' ' + job.position).toLocaleLowerCase('tr').includes(query.trim().toLocaleLowerCase('tr')))
  const options = statuses.map(s => <option key={s} value={s}>{labels[s]}</option>)
  const modelOptions = modeKeys.map(key => <option key={key} value={key}>{modes[key]}</option>)

  return <>
    <header><div className="line wrap">
      <strong><img width="34" src="/favicon.svg" alt=""/>Job Tracker</strong>
    </div></header>
    <main className="wrap">
      <div className="heading">
        <div className="line headingRow">
          <h1>Başvurularım</h1>
          <div className="headingActions">
            {!failed && <LinkedIn jobs={jobs} onImport={updated => { setJobs(updated); resetFilters() }}
              onNotice={setImportNotice}/>}
            <button className="primary" disabled={failed} onClick={() => openEditor(null)}><Plus size={18}/>Başvuru ekle</button>
          </div>
        </div>
        <div className="importNotice" role="status">{importNotice}</div>
      </div>
      {failed ? <p role="alert">Başvurular yüklenemedi. Sunucu bağlantısını kontrol edip sayfayı yenileyin.</p> : <>
        <Charts jobs={jobs}/>
        <article className="list">
          <div className="line tools">
            <h2>Başvuru listesi <span>{visible.length}</span></h2>
            {(place || model || query || status) && <button onClick={resetFilters}>Filtreleri temizle</button>}
            {jobs.length > 0 && <button className="delete" onClick={() => confirmDelete()}><Trash2 size={15}/>Tümünü sil</button>}
          </div>
          <div className="filters">
            <label className="search"><Search size={17}/><input type="search" placeholder="Şirket veya pozisyon ara" aria-label="Şirket veya pozisyon ara" value={query} onChange={e=>setQuery(e.target.value)}/></label>
            <select aria-label="Konuma göre filtrele" value={place} onChange={e=>setPlace(e.target.value)}>
              <option value="">Tüm şehirler</option>
              {locations.map(name=><option key={name}>{name}</option>)}
            </select>
            <select aria-label="Çalışma modeline göre filtrele" value={model} onChange={e=>setModel(e.target.value)}>
              <option value="">Tüm çalışma modelleri</option>{modelOptions}<option value="unknown">{unknown}</option>
            </select>
            <select aria-label="Duruma göre filtrele" value={status} onChange={e=>setStatus(e.target.value)}><option value="">Tüm durumlar</option>{options}</select>
          </div>
          <div className="row columnNames"><div>Pozisyon / Model</div><div>Şirket / Konum</div><div>Başvuru tarihi</div><div>LinkedIn etkinliği</div><div>Durum</div></div>
          {visible.map(job => <div className="row" key={job.id}>
            <b>{job.linkedInId ? <a href={'https://www.linkedin.com/jobs/view/'+job.linkedInId+'/'} target="_blank" rel="noreferrer">{job.position}</a> : job.position}
              <small>{job.workMode ? modes[job.workMode] : 'Model belirtilmemiş'}</small></b>
            <div>{job.company}<small>{job.location || 'Konum belirtilmemiş'}</small></div>
            <time>{job.appliedOn ? new Date(job.appliedOn + 'T12:00').toLocaleDateString('tr', {dateStyle:'medium'}) : 'Tarih bilinmiyor'}</time>
            <Activity flags={job.activity}/>
            <button className={'editJob ' + job.status} onClick={() => openEditor(job)}
              aria-label={job.company + ' ' + job.position + ' başvurusunu düzenle, ' + labels[job.status]}>
              {labels[job.status]}<Pencil size={13}/>
            </button>
            <button className="delete single" title="Başvuruyu sil"
              aria-label={job.company + ' ' + job.position + ' başvurusunu sil'}
              onClick={() => confirmDelete(job)}><Trash2 size={16}/></button>
          </div>)}
          {!visible.length && <div className="empty"><BriefcaseBusiness size={28}/>
            {jobs.length ? 'Eşleşen başvuru bulunamadı.' :
              'Henüz başvuru yok. Bir başvuru ekle veya LinkedIn’den aktar.'}
          </div>}
        </article>
      </>}
    </main>
    <dialog ref={confirmation} aria-labelledby="deleteTitle" onCancel={event => { if (saving) event.preventDefault() }}>
      <h2 id="deleteTitle">{deletion?.all ? 'Tüm başvurular silinsin mi?' : 'Başvuru silinsin mi?'}</h2>
      {deletion && <p className="deleteText">{deletion.all
        ? <>Filtrelerle gizlenenler dahil <b>{deletion.jobs.length} başvuru</b> kalıcı olarak silinecek.</>
        : <><b>{deletion.jobs[0].company} · {deletion.jobs[0].position}</b> kaydı kalıcı olarak silinecek.</>}
        {' '}Bu işlem geri alınamaz. LinkedIn hesabın etkilenmez.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="line">
        <button disabled={saving} onClick={() => confirmation.current?.close()}>Vazgeç</button>
        <button className="danger" disabled={saving} onClick={removeJobs}>{deletion?.all ? 'Tümünü sil' : 'Sil'}</button>
      </div>
    </dialog>
    <dialog ref={dialog} onCancel={event => { if (saving) event.preventDefault() }} onClose={() => setEditing(null)}>
      <form key={editing?.id ?? 'new'} onSubmit={save}>
        <div className="line"><h2>{editing ? 'Başvuruyu düzenle' : 'Başvuru ekle'}</h2><button type="button" disabled={saving} aria-label="Kapat" onClick={()=>dialog.current?.close()}><X size={16}/></button></div>
        <label>Şirket<input name="company" defaultValue={editing?.company} maxLength={120} required/></label>
        <label>Pozisyon<input name="position" defaultValue={editing?.position} maxLength={160} required/></label>
        <label>Konum<input name="location" defaultValue={editing?.location ?? ''} maxLength={250} placeholder="Örn. Ankara, Türkiye"/></label>
        <label>Çalışma modeli<select name="workMode" defaultValue={editing?.workMode ?? ''}><option value="">{unknown}</option>{modelOptions}</select></label>
        <label>Başvuru tarihi (isteğe bağlı)<input type="date" name="appliedOn" defaultValue={editing ? editing.appliedOn ?? '' : day()} max={day()}/></label>
        <label>Durum<select name="status" defaultValue={editing?.status}>{options}</select></label>
        {error && <div role="alert">{error}</div>}
        <button className="primary" disabled={saving}>Kaydet</button>
      </form>
    </dialog>
  </>
}
export default App
