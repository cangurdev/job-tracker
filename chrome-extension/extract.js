(() => {
  const root = document.querySelector('main,[role=main]') || document.body
  const clean = s => (s || '').trim().replace(/\s+/g,' ')
  const label = /^(applied|başvurulanlar|başvuruldu|başvurduklarım|başvurulan)(\s*\(\d+\))?$/iu
  const tabs = [...root.querySelectorAll('button,a,[role=tab],[role=radio]')]
    .filter(t => t.getClientRects().length && label.test(clean(t.innerText)))
  const selected = '[aria-selected=true],[aria-pressed=true],[aria-current=page],[aria-checked=true],.artdeco-pill--selected'
  const applied = tabs.some(t => t.matches(selected)) ||
    (!root.querySelector('[role=tab][aria-selected=true]') &&
     /[?&](stage|cardType|filter)=applied(?:&|$)/i.test(location.search))
  const result = { Applied: applied, HasTab: tabs.length>0, Cards: [],
    Empty: /haven.t applied|no applied jobs|henüz .*başvurmadınız/i.test(root.innerText) }
  if (!applied) return result
  const idOf = a => a.href?.match(/\/jobs\/view\/(?:[^/?#]*-)?(\d+)(?:[/?#]|$)/)?.[1] ||
    a.dataset.jobId?.match(/^\d+$/)?.[0]
  const links = [...root.querySelectorAll('a[href*="/jobs/view/"],[data-job-id]:not(:has(a[href*="/jobs/view/"]))')]
    .filter(a => a.getClientRects().length && idOf(a) && !a.closest('aside'))
  const groups = new Map()
  for (const link of links) {
    const id = idOf(link)
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(link)
  }
  const linesOf = el => (el?.innerText || '').split('\n').map(clean).filter(Boolean)
  const stripBadge = text => clean(text)
    .replace(/\s*(?:\((?:verified(?: job)?|doğrulanmış(?: iş ilanı| ilan)?)\)|with verification|doğrulama ile|✓|✔)$/iu,'').trim()
  const metadata = /^(?:verified|doğrulanmış|doğrulandı|promoted|tanıtılan|easy apply|kolay başvuru|remote|hybrid|on-site|uzaktan|hibrit|tam zamanlı|full.time|başvuruldu|applied|application viewed|resume downloaded|başvuru görüntülendi|no longer accepting applications|artık başvuru kabul edilmiyor|göster|more)(?:$|\s*·)|\bago$|önce$|\((?:remote|hybrid|on-site|uzaktan|hibrit|iş yerinde)\)$/iu
  const visible = el => el.getClientRects().length && !el.closest('.visually-hidden,.sr-only,[hidden]')
  const posting = /^\(?\s*(?:re)?posted\b|^\(?no longer accepting applications\b|^\(?artık başvuru kabul edilmiyor|\bago\s*\)?$|önce\s*\)?$/iu
  const companyPart = text => clean(text).split(/\s+[·•]\s+/)[0].trim()
  const modeSuffix = /(?:^|\s*[·•(]\s*|\s+-\s+)(hybrid|hibrit|remote|uzaktan|on[-‑– ]?site|iş yerinde|işyerinde|ofiste|yerinde)\s*\)?\s*$/iu
  function workplace(text) {
    const value = clean(text)
    const match = modeSuffix.exec(value)
    const WorkMode = !match ? null : /^(hybrid|hibrit)$/iu.test(match[1]) ? 'hybrid'
      : /^(remote|uzaktan)$/iu.test(match[1]) ? 'remote' : 'onsite'
    const Location = value.replace(modeSuffix, '').trim() || null
    return {Location, WorkMode}
  }
  const afterCompany = text => clean(text).split(/\s+[·•]\s+/).slice(1).join(' · ')
  // LinkedIn can render employer activity beside the job link, outside its paragraphs.
  function activityOf(anchor, id) {
    let row = anchor
    while (row.parentElement && row.parentElement !== root && !row.matches('li,article,tr,[role=row],[role=listitem]')) {
      const parent = row.parentElement
      if ([...parent.querySelectorAll('a[href*="/jobs/view/"],[data-job-id]')].some(a => idOf(a) && idOf(a) !== id)) break
      row = parent
    }
    const text = clean(row.innerText).toLocaleLowerCase('tr').replaceAll('ı','i')
    const viewed = /application viewed|başvuru(?:nuz|n)? görüntülendi/u.test(text)
    const downloaded = /r[eé]sum[eé] downloaded|(?:özgeçmiş(?:iniz|in)?|cv(?:’niz|'niz)?) indirildi/u.test(text)
    return (viewed ? 1 : 0) | (downloaded ? 2 : 0)
  }
  const companyName = text => {
    const name = companyPart(text)
    return posting.test(name) || metadata.test(name) ? '' : name
  }
  // Job Tracker groups title, company/location, application and publication in separate paragraphs.
  function trackerFields(anchors) {
    for (const link of anchors) {
      const paragraphs = [...link.querySelectorAll('p')]
      const index = paragraphs.findIndex((p,i) => i > 0 && /\s+[·•]\s+/.test(p.innerText) &&
        companyName(p.innerText) && !/^(applied|başvuruldu)\s/iu.test(clean(p.innerText)))
      if (index < 1) continue
      const heading = paragraphs[index-1]
      const display = [...heading.querySelectorAll('span[aria-hidden=true]')].find(s => clean(s.innerText))
      const title = stripBadge(display?.innerText || heading.innerText)
      const company = companyName(paragraphs[index].innerText)
      const date = paragraphs.slice(index+1).map(p => clean(p.innerText))
        .find(s => /^(?:applied(?:\s|$)|başvuruldu)|önce.*başvur|tarihinde başvur/iu.test(s))
      if (title && company && !posting.test(title)) return {
        Position:title, Company:company, Date:date || '', ...workplace(afterCompany(paragraphs[index].innerText))
      }
    }
  }
  function field(parent, selectors) {
    for (const selector of selectors) {
      for (const el of parent.querySelectorAll(selector)) {
        if (!visible(el)) continue
        const value = linesOf(el).find(s => !metadata.test(s))
        if (value) return stripBadge(value)
      }
    }
    return ''
  }
  for (const [Id, anchors] of groups) {
    const Activity = anchors.reduce((flags, link) => flags | activityOf(link, Id), 0)
    const tracker = trackerFields(anchors)
    if (tracker) {
      result.Cards.push({Id, Activity, ...tracker})
      continue
    }
    // A logo, a title and an overlay can all point to the same job.
    const anchor = anchors.find(a => a.querySelector('h2,h3,strong,[data-job-title]')) ||
      anchors.find(a => linesOf(a).some(s => !metadata.test(s) && !/logo(?:su)?$/iu.test(s))) || anchors[0]
    let card = anchor
    while (card.parentElement && card.parentElement !== root &&
           !card.matches('li,article,[role=listitem],tr')) {
      const parent = card.parentElement
      if ([...parent.querySelectorAll('a[href*="/jobs/view/"],[data-job-id]')].some(b=>idOf(b) && idOf(b)!==Id)) break
      card = parent
      if (card.matches('[data-job-id]') && linesOf(card).length > 1) break
    }
    const lines = linesOf(card)
    const date = lines.find(s => /^(?:applied(?:\s|$)|başvuruldu)|önce.*başvur|tarihinde başvur/iu.test(s)) || ''
    const time = [...card.querySelectorAll('time[datetime]')].find(t =>
      /applied|başvur/iu.test(t.parentElement.innerText))
    const title = field(card, ['[data-job-title]']) || field(anchor, ['strong','h3','h2']) ||
      field(card, ['.job-card-list__title', '.job-card-container__link',
      '.entity-result__title-text', 'h3','h2','[role=heading]']) ||
      stripBadge(linesOf(anchor).find(s => !metadata.test(s) && !/logo(?:su)?$/iu.test(s)) || '')
    if (!title) continue
    const named = field(card, ['[data-company-name]', '[data-company]', '.job-card-container__company-name',
      '.artdeco-entity-lockup__subtitle', '.job-card-container__primary-description',
      '.entity-result__primary-subtitle', 'a[href*="/company/"]'])
    const logo = [...card.querySelectorAll('img[alt]')].map(img => clean(img.alt))
      .find(s => /\s+logo(?:su)?$/iu.test(s))?.replace(/\s+logo(?:su)?$/iu,'')
    const pos = lines.findIndex(s => stripBadge(s) === title || s.startsWith(title))
    const fallback = pos < 0 ? '' : lines.slice(pos+1).find(s =>
      companyName(s) && stripBadge(s) !== title && !s.startsWith(title + ' with verification') &&
      s !== date && !/logo(?:su)?$/iu.test(s))
    const company = companyName(named) || companyName(logo) || companyName(fallback)
    const explicit = card.querySelector('[data-location],.job-card-container__metadata-item,.entity-result__secondary-subtitle')
    const combined = lines.find(line => company && companyPart(line) === company && afterCompany(line))
    const location = afterCompany(combined) || explicit?.innerText || lines.find(line => modeSuffix.test(line) && line !== title)
    result.Cards.push({Id, Activity, Position:title, Company:company, Date:time?.dateTime?.slice(0,10) || date,
      ...workplace(location)})
  }
  links.at(-1)?.scrollIntoView({block:'end'})
  return result
})()

