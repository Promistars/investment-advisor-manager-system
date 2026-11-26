import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useMatch } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, ChevronDown, ChevronRight, Menu, Settings, WalletCards, X } from 'lucide-react'
import { AccountSidebar } from './AdminTools'
import { useAuth } from '../context/AuthContext'
import { t, e } from '../lib/i18n'
import { api } from '../lib/api'

function AccountSidebarRail() {
  const match = useMatch('/account/:accountName')
  if (!match?.params.accountName) return null
  const account = decodeURIComponent(match.params.accountName)
  return <AccountSidebar key={account} account={account} />
}

export function AppShell() {
  const { user, isDemo, prefs, logout } = useAuth()
  const qc = useQueryClient()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [sectionSlot, setSectionSlot] = useState<HTMLDivElement | null>(null)
  const mobileMenu = useRef<HTMLButtonElement>(null)
  const mobileClose = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!mobileNavOpen) return
    mobileClose.current?.focus()
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        setMobileNavOpen(false)
        mobileMenu.current?.focus()
      }
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [mobileNavOpen])

  const [accountFolderOpen, setAccountFolderOpen] = useState(false)
  const lang = prefs.lang
  const showEmoji = prefs.show_emoji
  const accountMatch = useMatch('/account/:accountName')
  const currentAccount = accountMatch?.params.accountName
    ? decodeURIComponent(accountMatch.params.accountName)
    : ''
  const { data: accounts = [] } = useQuery({
    queryKey: ['accounts', user, isDemo],
    queryFn: api.accounts,
  })
  const visibleAccounts = accountFolderOpen
    ? accounts
    : currentAccount
      ? accounts.filter((account) => account.name === currentAccount)
      : []

  const touchAccount = (name: string) => {
    if (isDemo) return
    api.touchAccount(name)
      .then(() => qc.invalidateQueries({ queryKey: ['accounts'] }))
      .catch(() => {})
  }

  const sidebarContent = (
    <>
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-4 lg:hidden">
        <strong className="text-sm text-brand-700">IAMS</strong>
        <button
          type="button"
          className="lg:hidden shrink-0 rounded-lg p-2 text-stone-500 hover:bg-brand-50 hover:text-brand-700"
          ref={mobileClose}
          aria-label={t('nav.close', lang)}
          onClick={() => { setMobileNavOpen(false); mobileMenu.current?.focus() }}
        >
          <X size={20} />
        </button>
      </div>
      <div className="shell-rail-scroll">
      <nav className="space-y-1 px-3 py-4 min-w-0">
        {isDemo && (
          <div className="mb-3 rounded-xl border border-gold-200 bg-gold-50 px-3 py-2 text-xs leading-relaxed text-brand-700">
            {t('demo.banner', lang)}
          </div>
        )}
        <div
          className="space-y-1"
          onMouseEnter={() => setAccountFolderOpen(true)}
          onMouseLeave={() => setAccountFolderOpen(false)}
        >
          <div className="relative">
            <NavLink
              to="/"
              end
              onClick={() => setMobileNavOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-xl px-3 py-2.5 pr-9 text-sm font-medium transition ${
                  isActive ? 'bg-brand-50 text-brand-700 border-l-2 border-gold-500' : 'text-stone-600 hover:bg-stone-50'
                }`
              }
            >
              <Building2 size={18} className="shrink-0" />
              <span className="truncate">{e('nav.hall', lang, '🏠', showEmoji)}</span>
            </NavLink>
            <button
              type="button"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-stone-400 hover:bg-white hover:text-brand-700"
              aria-label={t('nav.toggle_accounts', lang)}
              aria-expanded={accountFolderOpen}
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                setAccountFolderOpen((open) => !open)
              }}
            >
              {accountFolderOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button>
          </div>

          {visibleAccounts.length > 0 && (
            <div className="ml-5 space-y-1 border-l border-brand-100 pl-2">
              {visibleAccounts.map((account) => (
                <NavLink
                  key={account.name}
                  to={`/account/${encodeURIComponent(account.name)}`}
                  onClick={() => {
                    touchAccount(account.name)
                    setMobileNavOpen(false)
                  }}
                  className={({ isActive }) =>
                    `flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                      isActive ? 'bg-brand-50 font-semibold text-brand-700' : 'text-stone-500 hover:bg-stone-50 hover:text-stone-800'
                    }`
                  }
                >
                  <WalletCards size={15} className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate" title={account.name}>{account.name}</span>
                  {account.is_house_account && (
                    <span className="shrink-0 rounded-full bg-gold-100 px-1.5 py-0.5 text-[9px] font-semibold text-brand-700">
                      {t('nav.house_short', lang)}
                    </span>
                  )}
                </NavLink>
              ))}
            </div>
          )}
        </div>
        <NavLink
          to="/settings"
          onClick={() => setMobileNavOpen(false)}
          className={({ isActive }) =>
            `flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
              isActive ? 'bg-brand-50 text-brand-700 border-l-2 border-gold-500' : 'text-stone-600 hover:bg-stone-50'
            }`
          }
        >
          <Settings size={18} className="shrink-0" /> <span className="truncate">{e('nav.settings', lang, '⚙️', showEmoji)}</span>
        </NavLink>
      </nav>
      {currentAccount && (
        <details className="shell-rail-tools" key={currentAccount}>
          <summary>{t('nav.account_tools', lang)}</summary>
          <AccountSidebarRail />
        </details>
      )}
      </div>
      <div className="lg:hidden px-4 py-4 border-t border-brand-100 shrink-0 min-w-0">
        <div className="text-xs text-stone-500 mb-2 truncate" title={user ?? ''}>
          {isDemo ? t('auth.demo_user', lang) : user}
        </div>
        <button type="button" className="btn-secondary w-full text-xs whitespace-normal leading-snug" onClick={() => logout()}>
          {e('auth.logout', lang, '🚪', showEmoji)}
        </button>
      </div>
    </>
  )

  return (
    <div className={`app-shell min-h-screen ${prefs.compact_ui ? 'workspace-compact text-[13px]' : ''}`}>
      <header className="shell-masthead no-print">
        <div className="shell-brand">
          <span className="shell-wordmark">IAMS</span>
          <h1>{t('app.title', lang)}</h1>
        </div>
        {accountMatch && <div className="masthead-sections" ref={setSectionSlot} />}
        <div className="hidden min-w-0 items-center gap-4 lg:flex">
          <span className="truncate text-sm text-stone-600">{isDemo ? t('auth.demo_user', lang) : user}</span>
          <button type="button" className="btn-secondary text-xs" onClick={() => logout()}>{e('auth.logout', lang, '🚪', showEmoji)}</button>
        </div>
        <button
          type="button"
          className="lg:hidden rounded-xl border border-brand-100 bg-white p-2.5 text-brand-700 shadow-sm"
          ref={mobileMenu}
          aria-label={t('nav.open', lang)}
          aria-expanded={mobileNavOpen}
          aria-controls="iams-main-navigation"
          onClick={() => setMobileNavOpen(true)}
        >
          <Menu size={20} />
        </button>
      </header>

      <div className="shell-columns">
      {mobileNavOpen && (
        <button
          type="button"
          className="no-print fixed inset-0 z-40 bg-stone-900/35 backdrop-blur-[1px] lg:hidden"
          aria-label={t('nav.close', lang)}
          onClick={() => { setMobileNavOpen(false); mobileMenu.current?.focus() }}
        />
      )}

      <aside
        id="iams-main-navigation"
        className={`no-print fixed inset-y-0 left-0 z-50 flex h-screen w-72 flex-col overflow-x-hidden overflow-y-auto border-r border-brand-100 bg-white shadow-2xl transition-transform duration-200 lg:sticky lg:z-auto lg:w-64 lg:translate-x-0 lg:self-start lg:shadow-none ${
          mobileNavOpen ? 'translate-x-0' : 'invisible -translate-x-full lg:visible'
        }`}
      >
        {sidebarContent}
      </aside>

      <div className="min-w-0 flex-1">
        <main className="workspace-content min-w-0 p-4 sm:p-6 lg:p-8">
          <Outlet context={sectionSlot} />
        </main>
      </div>
      </div>
    </div>
  )
}

export function ClientShell({ children }: { children?: ReactNode }) {
  return <div className="min-h-screen">{children ?? <Outlet />}</div>
}
