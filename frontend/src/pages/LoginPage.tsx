import { type FormEvent, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { t } from '../lib/i18n'

function LoginBackground() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <div className="login-screen__mesh absolute inset-0" />
      <div className="login-screen__grid absolute inset-0" />
      <div className="login-screen__lines absolute inset-0" />
      <svg
        className="absolute inset-0 h-full w-full opacity-[0.07]"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <path
          d="M-40 720 C 180 580, 320 640, 520 480 S 920 360, 1180 280 S 1420 200, 1520 120"
          stroke="url(#login-gold)"
          strokeWidth="1.5"
        />
        <path
          d="M-40 780 C 220 680, 400 720, 620 560 S 980 440, 1240 380 S 1460 320, 1540 240"
          stroke="url(#login-brand)"
          strokeWidth="1"
          opacity="0.7"
        />
        <defs>
          <linearGradient id="login-gold" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#c9a227" stopOpacity="0" />
            <stop offset="35%" stopColor="#e8c547" />
            <stop offset="100%" stopColor="#c9a227" stopOpacity="0.2" />
          </linearGradient>
          <linearGradient id="login-brand" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--color-brand-700)" stopOpacity="0" />
            <stop offset="50%" stopColor="var(--color-brand-600)" />
            <stop offset="100%" stopColor="var(--color-brand-500)" stopOpacity="0" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute -top-24 -right-24 h-72 w-72 rounded-full bg-gold-400/10 blur-3xl" />
      <div className="absolute -bottom-32 -left-20 h-80 w-80 rounded-full bg-brand-500/8 blur-3xl" />
    </div>
  )
}

export function LoginPage() {
  const { user, login, demoLogin, prefs } = useAuth()
  const lang = prefs.lang
  const location = useLocation()
  const [remember, setRemember] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState<'login' | 'demo' | null>(null)

  const reportPath = location.state?.reportPath
  const destination = typeof reportPath === 'string' && reportPath.startsWith('/client/') ? reportPath : '/'
  if (user) return <Navigate to={destination} replace />

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (pending) return
    setError('')
    setPending('login')
    try {
      await login(username, password, remember)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error', lang))
    } finally {
      setPending(null)
    }
  }

  const enterDemo = async () => {
    if (pending) return
    setError('')
    setPending('demo')
    try {
      await demoLogin()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error', lang))
    } finally {
      setPending(null)
    }
  }

  return (
    <div className="login-screen relative min-h-screen flex items-center justify-center p-4 overflow-hidden">
      <LoginBackground />
      <div className="login-split relative z-10">
        <div className="login-title-block text-center md:text-left">
          <div className="text-xs font-semibold tracking-[0.2em] text-stone-400 uppercase">IAMS</div>
          <h1 className="workspace-heading text-brand-700 mt-2">{t('app.title', lang)}</h1>
          <div className="w-9 h-1 mx-auto mt-3 rounded-full md:mx-0 bg-gradient-to-r from-gold-500 to-brand-500 shadow-sm shadow-gold-500/30" />
          <p className="mt-4 text-sm text-stone-500 tracking-wide">{t('auth.tagline', lang)}</p>
        </div>
        <div className="login-card overflow-hidden">
          <div className="h-1 bg-gradient-to-r from-gold-500 via-gold-400 to-brand-500" />
          <div className="p-6 sm:p-8">
            <form onSubmit={onSubmit} aria-busy={pending !== null} className="space-y-4">
              <div>
                <label htmlFor="iams-login-username" className="text-sm text-stone-600">{t('auth.username', lang)}</label>
                <input id="iams-login-username" className="input mt-1 bg-white/90" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />
              </div>
              <div>
                <label htmlFor="iams-login-password" className="text-sm text-stone-600">{t('auth.password', lang)}</label>
                <input
                  id="iams-login-password"
                  className="input mt-1 bg-white/90"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-stone-600">
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                {t('auth.remember_admin', lang)}
              </label>
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              <button type="submit" disabled={pending !== null} className="btn-primary w-full shadow-md shadow-brand-600/15">
                {t(pending === 'login' ? 'common.loading' : 'auth.login', lang)}
              </button>
                <div className="space-y-2 border-t border-brand-100 pt-4">
                  <button
                    type="button"
                    className="btn-secondary w-full border-gold-300 bg-gold-50 text-brand-700 hover:bg-gold-100"
                    onClick={enterDemo}
                    disabled={pending !== null}
                  >
                    {t(pending === 'demo' ? 'common.loading' : 'auth.demo', lang)}
                  </button>
                  <p className="text-center text-xs leading-relaxed text-stone-400">{t('auth.demo_hint', lang)}</p>
                </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}
