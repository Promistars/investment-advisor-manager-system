import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, type UserPrefs, type UserRole } from '../lib/api'
import { normalizePrefs, pnlColorsForLang } from '../lib/prefsNormalize'

interface AuthState {
  user: string | null
  isDemo: boolean
  role: UserRole | null
  loading: boolean
  prefs: UserPrefs
  setPrefs: (p: Partial<UserPrefs>) => void
  refreshPrefs: () => Promise<void>
  login: (u: string, p: string, remember: boolean) => Promise<void>
  demoLogin: () => Promise<void>
  logout: () => Promise<void>
  refresh: () => Promise<void>
}

const defaultPrefs: UserPrefs = normalizePrefs({})

const AuthContext = createContext<AuthState | null>(null)

function mergePrefs(raw: Partial<UserPrefs>): UserPrefs {
  const merged = normalizePrefs({ ...defaultPrefs, ...raw })
  return { ...merged, pnl_colors: pnlColorsForLang(merged.lang) }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [user, setUser] = useState<string | null>(null)
  const [role, setRole] = useState<UserRole | null>(null)
  const isDemo = role === 'demo'
  const [loading, setLoading] = useState(true)
  const [prefs, setPrefsState] = useState<UserPrefs>(defaultPrefs)

  const refreshPrefs = async () => {
    const p = await api.prefs()
    setPrefsState(mergePrefs(p))
  }

  const refresh = async () => {
    try {
      const me = await api.me()
      setUser(me.username)
      setRole(me.role)
    } catch {
      qc.clear()
      setUser(null)
      setRole(null)
    }
    await refreshPrefs().catch(() => setPrefsState(defaultPrefs))
    setLoading(false)
  }

  useEffect(() => {
    refresh()
  }, [])

  const login = async (username: string, password: string, remember: boolean) => {
    const me = await api.login(username, password, remember)
    qc.clear()
    setUser(me.username)
    setRole(me.role)
    await refreshPrefs().catch(() => setPrefsState(defaultPrefs))
  }

  const demoLogin = async () => {
    const me = await api.demoLogin()
    qc.clear()
    setUser(me.username)
    setRole(me.role)
    await refreshPrefs().catch(() => setPrefsState(defaultPrefs))
  }

  const logout = async () => {
    await api.logout()
    qc.clear()
    setUser(null)
    setRole(null)
  }

  const setPrefs = (partial: Partial<UserPrefs>) => {
    setPrefsState((prev) => mergePrefs({ ...prev, ...partial }))
  }

  return (
    <AuthContext.Provider
      value={{ user, isDemo, role, loading, prefs, setPrefs, refreshPrefs, login, demoLogin, logout, refresh }}
    >
      <div className="contents" data-workspace-lang={prefs.lang} lang={prefs.lang}>{children}</div>
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth outside provider')
  return ctx
}
