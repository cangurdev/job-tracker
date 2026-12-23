if (location.port === '5080' && window.top === window) {
  document.documentElement.dataset.jobTrackerChrome = '1'
  let port
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin) return
    if (event.data?.type === 'jobtracker-stop') {
      port?.disconnect()
      port = undefined
    }
    if (event.data?.type !== 'jobtracker-start' || port || !navigator.userActivation.isActive) return
    const current = chrome.runtime.connect({name:'jobtracker'})
    port = current
    const finish = data => {
      if (current !== port) return
      port = undefined
      current.disconnect()
      window.postMessage({type:'jobtracker-result', data}, location.origin)
    }
    current.onMessage.addListener(finish)
    current.onDisconnect.addListener(() => finish({error:'Chrome uzantısıyla bağlantı kesildi.'}))
    current.postMessage({knownIds:event.data.knownIds ?? [], knownListings:event.data.knownListings ?? []})
  })
}
