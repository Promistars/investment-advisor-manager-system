import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { ChevronRight, FileText } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { AppShell, ClientShell } from './components/Layout'
import { LoginPage } from './pages/LoginPage'
import { HallPage } from './pages/HallPage'
import { clientLinkFromQuery } from './lib/clientLinkRedirect'
import { t } from './lib/i18n'
import { clientReportPath } from './lib/paths'
import { api } from './lib/api'
import { SettingsPage } from './pages/SettingsPage'

const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })),
)
const ClientPage = lazy(() =>
  import('./pages/ClientPage').then((m) => ({ default: m.ClientPage })),
)

const qc = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
})

function Protected({ children }: { children: React.ReactNode }) {
  const { user, role, loading, prefs } = useAuth()
  const location = useLocation()
  const [params] = useSearchParams()
  const redirectTarget = clientLinkFromQuery(params)

  if (redirectTarget && location.pathname === '/') {
    return <Navigate to={redirectTarget} replace />
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-stone-500">
        {t('common.loading', prefs.lang)}
      </div>
    )
  }
  if (!user) return <Navigate to={`/login${location.search}`} replace />
  if (role === 'client') return <Navigate to="/reports" replace />
  return <>{children}</>
}

function HallEntry() {
  return <HallPage />
}

function LoginEntry() {
  const [params] = useSearchParams()
  const target = clientLinkFromQuery(params)
  if (target) return <Navigate to={target} replace />
  return <LoginPage />
}

function PageLoading() {
  const { prefs } = useAuth()
  return (
    <div className="min-h-[40vh] flex items-center justify-center text-stone-500">
      {t('common.loading', prefs.lang)}
    </div>
  )
}

function ClientRoute() {
  const location = useLocation()
  const { user, role, loading, logout } = useAuth()
  const { username = '', accountName = '' } = useParams()
  if (loading) return <PageLoading />
  if (!user) {
    return <Navigate to="/login" state={{ reportPath: location.pathname + location.search }} replace />
  }
  return (
    <ClientShell>
      <ClientPage
        key={location.key}
        reportKey={['client', user, username, accountName]}
        accountLabel={accountName}
        loadDashboard={(view, custom) => api.clientDashboard(username, accountName, view, custom)}
        onLogout={role === 'client' ? logout : undefined}
        backToReports={role === 'client'}
      />
    </ClientShell>
  )
}

function ReportsEntry() {
  const { user, role, loading, prefs, logout } = useAuth()
  const reports = useQuery({
    queryKey: ['client-reports', user],
    queryFn: api.clientReports,
    enabled: role === 'client',
  })
  const lang = prefs.lang
  if (loading) return <PageLoading />
  if (!user) return <Navigate to="/login" replace />
  if (role !== 'client') return <Navigate to="/" replace />
  return (
    <ClientShell>
      <main className="report-document report-directory">
        <header className="report-document-heading">
          <div>
            <div className="report-signature"><b>IAMS</b><span>{t('client.report_label', lang)}</span></div>
            <h2 className="font-bold text-stone-800">{lang === 'zh' ? '我的报告' : 'My reports'}</h2>
          </div>
          <button type="button" className="btn-secondary" onClick={() => void logout()}>{t('auth.logout', lang)}</button>
        </header>
        <div className="report-directory-list">
        {reports.isPending && <PageLoading />}
        {reports.isError && <p role="alert">{t('client.load_fail', lang)}</p>}
        {reports.data?.length === 0 && <p>{lang === 'zh' ? '尚无已授权的客户报告。' : 'No reports have been shared with this account.'}</p>}
        {reports.data?.map(({ username, account_name }) => (
          <Link
            key={JSON.stringify([username, account_name])}
            className="report-directory-row"
            to={clientReportPath(username, account_name)}
          >
            <FileText size={18} aria-hidden /><span>{account_name}</span><ChevronRight size={16} aria-hidden />
          </Link>
        ))}
        </div>
      </main>
    </ClientShell>
  )
}

function AppRoutes() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Routes>
        <Route path="/login" element={<LoginEntry />} />
        <Route path="/reports" element={<ReportsEntry />} />
        <Route path="/client/:username/:accountName" element={<ClientRoute />} />
        <Route
          path="/"
          element={
            <Protected>
              <AppShell />
            </Protected>
          }
        >
          <Route index element={<HallEntry />} />
          <Route path="account/:accountName" element={<AnalyticsPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}

function SharedReportRoute() {
  const location = useLocation()
  const token = location.hash.slice(1)
  const lang = new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'zh'
  if (!/^(?:[A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})$/.test(token)) {
    return <p className="p-8 text-center">{t('share.invalid', lang)}</p>
  }
  return (
    <Suspense fallback={<p className="p-8 text-center">{t('common.loading', lang)}</p>}>
      <ClientShell>
      <ClientPage
        key={location.key}
        reportKey={['shared-report', location.key]}
        loadDashboard={(view, custom) => api.sharedDashboard(token, view, custom)}
      />
      </ClientShell>
    </Suspense>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={qc}>
      <BrowserRouter basename="/IAMS">
        <Routes>
          <Route path="/shared-report" element={<SharedReportRoute />} />
          <Route path="*" element={<AuthProvider><AppRoutes /></AuthProvider>} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
