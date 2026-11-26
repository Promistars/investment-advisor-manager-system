const releaseMeta = 'meta[name="iams-release"]'
const reloadKey = 'iams.release-reload'
const releaseId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

export function startReleaseCheck(baseUrl: string) {
  const installed = document.querySelector<HTMLMetaElement>(releaseMeta)?.content
  if (!installed || !releaseId.test(installed)) return

  let checking = false
  const check = async () => {
    if (checking) return
    checking = true

    try {
      // The public shell and its release ID are installed together.
      const response = await fetch(baseUrl, {
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(3000),
      })
      if (!response.ok) return

      const html = new DOMParser().parseFromString(await response.text(), 'text/html')
      const latest = html.querySelector<HTMLMetaElement>(releaseMeta)?.content
      if (!latest || !releaseId.test(latest) || latest === installed) return

      // Keep the current URL and allow only one automatic reload for this change.
      const transition = `${installed}:${latest}`
      if (sessionStorage.getItem(reloadKey) === transition) return
      sessionStorage.setItem(reloadKey, transition)
      window.location.reload()
    } catch {
      // A failed check or unavailable session storage leaves the page usable.
    } finally {
      checking = false
    }
  }

  void check()
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void check()
  })
}
