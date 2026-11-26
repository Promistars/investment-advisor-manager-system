/** Vite base, e.g. `/IAMS/` */
export const APP_BASE = import.meta.env.BASE_URL

/** App-relative path under the mount (leading slash optional). */
export function appPath(path: string): string {
  const trimmed = path.replace(/^\/+/, '')
  return `${APP_BASE}${trimmed}`
}

/** Absolute URL for share links and external `<a href>`. */
export function appUrl(path: string): string {
  return `${window.location.origin}${appPath(path)}`
}

export function clientReportPath(username: string, account: string): string {
  return '/client/' + encodeURIComponent(username) + '/' + encodeURIComponent(account)
}

export function sharedReportUrl(token: string): string {
  return new URL('/r#' + token, window.location.origin).href
}
