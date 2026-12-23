const tracker = 'https://www.linkedin.com/jobs-tracker/?stage=applied'
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'jobtracker' || port.sender.frameId !== 0 ||
      !['http://localhost:5080','http://127.0.0.1:5080'].includes(port.sender.origin)) return
  const controller = new AbortController()
  port.onDisconnect.addListener(() => controller.abort())
  function start({knownIds, knownListings}) {
    port.onMessage.removeListener(start)
    const keys = new Set((knownListings ?? []).map(x => listingKey(x.company, x.position)).filter(Boolean))
    scan(controller.signal, new Set(knownIds ?? []), keys).catch(() => ({error:'Tarama durdu. LinkedIn sekmesini açık tutup yeniden deneyin.'}))
    .then(result => {
      if (!controller.signal.aborted) {
        chrome.tabs.update(port.sender.tab.id, {active:true}).catch(() => {})
        port.postMessage(result)
      }
    })
  }
  port.onMessage.addListener(start)
})

function listingKey(company, position) {
  const clean = value => (value || '').trim().replace(/\s+/g,' ')
    .replace(/[İIı]/g,'i').toLowerCase()
  const companyName = clean(company)
  const title = clean(position)
  return companyName && title ? companyName + '\n' + title : null
}

async function scan(signal, knownIds, knownKeys = new Set()) {
  const tab = await chrome.tabs.create({url:tracker})
  const target = {tabId:tab.id}
  const cards = new Map()
  const result = partial => ({cards:[...cards.values()], partial})
  const deadline = Date.now() + 300000
  let idle = 0, pending = false, clicked = false
  while (!signal.aborted && Date.now() < deadline) {
    await wait(1000)
    if (signal.aborted) break
    const current = await chrome.tabs.get(tab.id)
    if (!current.url || current.status === 'loading') continue
    const url = new URL(current.url)
    if (url.origin !== 'https://www.linkedin.com' ||
        !/^\/(jobs-tracker|my-items\/saved-jobs|jobs\/(?:job-)?tracker)\/?$/.test(url.pathname)) continue
    const [{result:page}] = await chrome.scripting.executeScript({target,files:['extract.js']})
    if (!page.Applied) {
      if (!clicked && page.HasTab) {
        clicked = true
        await chrome.scripting.executeScript({target,func:clickControl,args:['applied']})
      }
      continue
    }
    if (page.Empty && !cards.size) return result(false)
    const before = cards.size
    for (const card of page.Cards) {
      card.Activity |= cards.get(card.Id)?.Activity ?? 0
      cards.set(card.Id,card)
      const key = listingKey(card.Company, card.Position)
      if (knownIds.has(card.Id) || (key && knownKeys.has(key)))
        return {...result(false), stoppedAtKnown:true}
    }
    if (before !== cards.size) { idle = 0; pending = false; continue }
    idle++
    if (!cards.size) {
      if (idle >= 20) return {error:'İlan kartları okunamadı. Başvurulanlar sekmesini kontrol edin.'}
      continue
    }
    if (pending) {
      if (idle >= 8) return result(true)
      continue
    }
    if (idle < 3) continue
    const [next] = await chrome.scripting.executeScript({target,func:clickControl,args:['next']})
    if (!next.result) return result(false)
    pending = true
    idle = 0
  }
  return cards.size ? result(true) : {error:'Süre doldu. LinkedIn’de Başvurulanlar sekmesini kontrol edin.'}
}

function clickControl(kind) {
  const pattern = kind === 'next' ? /^(next|sonraki|ileri|İleri|daha fazla göster|show more results)$/iu :
    /^(applied|başvurulanlar|başvuruldu|başvurduklarım|başvurulan)(\s*\(\d+\))?$/iu
  const root = document.querySelector('main,[role=main]') || document.body
  const control = [...root.querySelectorAll('button,a,[role=tab],[role=radio]')].find(el =>
    el.getClientRects().length && !el.disabled && el.getAttribute('aria-disabled') !== 'true' &&
    [el.innerText,el.getAttribute('aria-label')].some(text => pattern.test(text?.trim())))
  control?.click()
  return !!control
}
