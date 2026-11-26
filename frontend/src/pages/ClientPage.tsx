import { CalendarDays, Printer, LogOut } from 'lucide-react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { KpiGrid } from '../components/KpiGrid'
import type { AdminBundle, UserPrefs } from '../lib/api'
import { fmtDate, fmtMoney, pnlColorsForLang } from '../lib/format'
import { t, viewLabels } from '../lib/i18n'

const ReturnChart = lazy(() => import('../components/Charts').then(m => ({ default: m.ReturnChart })))
const AssetChart = lazy(() => import('../components/Charts').then(m => ({ default: m.AssetChart })))

const guestPrefs: UserPrefs = {
  lang: 'zh',
  pnl_colors: 'cn',
  date_format: 'iso',
  compact_ui: false,
  show_emoji: true,
  default_view: 'month',
}

interface ClientPageProps {
  reportKey: readonly unknown[]
  accountLabel?: string
  loadDashboard: (view: string, custom?: { start: string; end: string }) => Promise<AdminBundle>
  onLogout?: () => Promise<void>
  backToReports?: boolean
}

export function ClientPage({ reportKey, accountLabel = '', loadDashboard, onLogout, backToReports }: ClientPageProps) {
  const [params] = useSearchParams()
  const location = useLocation()
  const viewParam = params.get('view') || 'monthly'
  const [view, setView] = useState(viewParam)
  const [printReady, setPrintReady] = useState(false)
  const [tab, setTab] = useState<'return' | 'asset'>('return')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [switching, setSwitching] = useState(false)
  const switchTimer = useRef<number | null>(null)
  const qc = useQueryClient()

  useEffect(() => {
    setView(params.get('view') || 'monthly')
  }, [params, location.key])

  useEffect(() => () => {
    if (switchTimer.current !== null) window.clearTimeout(switchTimer.current)
  }, [])

  const switchView = (nextView: string) => {
    if (nextView === view) return
    if (switchTimer.current !== null) window.clearTimeout(switchTimer.current)
    const nextCustom = nextView === 'custom' && customStart && customEnd
      ? { start: customStart, end: customEnd }
      : undefined
    const cached = qc.getQueryData([...reportKey, nextView, nextCustom?.start, nextCustom?.end]) !== undefined
    setSwitching(!cached)
    setView(nextView)
    if (cached) {
      switchTimer.current = null
      return
    }
    switchTimer.current = window.setTimeout(() => {
      setSwitching(false)
      switchTimer.current = null
    }, 420)
  }

  const [lang, setLang] = useState<UserPrefs['lang']>(() => params.get('lang') === 'en' ? 'en' : 'zh')
  const nextLang = lang === 'zh' ? 'en' : 'zh'
  const languageButton = (
    <button
      type="button"
      className="btn-secondary no-print"
      aria-label={lang === 'zh' ? '切换到英文' : 'Switch to Chinese'}
      onClick={() => setLang(nextLang)}
    >
      <span lang={nextLang}>{nextLang === 'en' ? 'English' : '中文'}</span>
    </button>
  )
  const prefs: UserPrefs = { ...guestPrefs, lang, pnl_colors: pnlColorsForLang(lang) }
  const rangeInvalid = view === 'custom' && Boolean(customStart && customEnd && customStart > customEnd)
  const custom = view === 'custom' && customStart && customEnd ? { start: customStart, end: customEnd } : undefined

  const { data, isLoading, isError, isFetching, isPlaceholderData, refetch } = useQuery({
    queryKey: [...reportKey, view, custom?.start, custom?.end],
    queryFn: () => loadDashboard(view, custom),
    enabled: !rangeInvalid,
    placeholderData: keepPreviousData,
    staleTime: onLogout ? Infinity : 0,
    refetchOnMount: 'always',
  })

  const maxDate = data?.max_selectable_date || data?.period_end
  const periodControls = data?.available_views.length ? (
    <div className="space-y-4">
      <div className="report-periods no-print">
        {data?.available_views.map((v) => (
          <button key={v} type="button" className="report-period-option" aria-pressed={view === v} onClick={() => switchView(v)}>
            {viewLabels[v]?.[lang] ?? v}
          </button>
        ))}
      </div>

      {view === 'custom' && (
        <div className="grid w-full max-w-2xl grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 no-print">
          <input type="date" className="input min-w-0" aria-label={t('common.start_date', lang)} aria-invalid={rangeInvalid} value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
          <span className="inline-flex h-8 items-center gap-1 rounded-full bg-gold-100 px-2 text-xs font-semibold text-brand-700">
            <span className="h-px w-2 bg-gold-400" />
            {lang === 'zh' ? '至' : 'to'}
            <span className="h-px w-2 bg-gold-400" />
          </span>
          <input type="date" className="input min-w-0" aria-label={t('common.end_date', lang)} aria-invalid={rangeInvalid} value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} max={maxDate} />
          {rangeInvalid && <p role="alert" className="col-span-full text-xs text-red-700">{t('common.date_order', lang)}</p>}
        </div>
      )}
    </div>
  ) : null

  if (isLoading) return <p data-report-lang={lang} lang={lang} className="text-stone-500 p-8">{t('common.loading', lang)}</p>

  const msg =
      isError
        ? t('client.load_fail', lang)
        : data?.message === 'insufficient_data'
          ? t('client.insufficient', lang)
          : data?.message || t('client.no_data', lang)
  const ready = !isError && data?.ok
  const account = data?.account || accountLabel
  const periodDays = ready && data.period_start && data.period_end
    ? 1 + Math.round((Date.parse(data.period_end) - Date.parse(data.period_start)) / 86400000)
    : 0
  return (
    <main className="report-document" data-report-lang={lang} lang={lang}>
      <header className="report-document-heading">
        <div className="min-w-0">
          <div className="report-signature"><b>IAMS</b><span>{t('client.report_label', lang)}</span></div>
          <h2 className="font-bold text-stone-800">
            {account || t('client.title', lang)}
          </h2>

        </div>
        <div className="report-actions flex flex-wrap justify-end gap-2 no-print">
          {languageButton}
          {backToReports && <Link to="/reports" className="btn-secondary">{t('client.title', lang)}</Link>}
          <button type="button" className="report-icon-action" title={t('layout.print', lang)} aria-label={t('layout.print', lang)} disabled={!printReady || !ready || rangeInvalid || isPlaceholderData} onClick={() => window.print()}><Printer size={17} /></button>
          {onLogout && <button type="button" className="report-icon-action" title={t('auth.logout', lang)} aria-label={t('auth.logout', lang)} onClick={() => void onLogout()}><LogOut size={17} /></button>}
        </div>
        <div className="report-document-controls">{periodControls}</div>
      </header>

      {!ready ? (
        <div className="report-empty" role={isError ? 'alert' : 'status'}>
          <p>{msg}</p>
          {isError && <button type="button" className="btn-secondary mt-4" onClick={() => void refetch()}>{t('common.retry', lang)}</button>}
        </div>
      ) : <>
      {switching && isFetching && (
        <div className="inline-flex items-center gap-2 rounded-full border border-brand-100 bg-white px-3 py-1.5 text-xs font-medium text-brand-700 shadow-sm no-print" role="status">
          <span className="report-spinner h-3.5 w-3.5 rounded-full border-2 border-brand-100 border-t-brand-600" aria-hidden />
          {lang === 'zh' ? '正在更新数据' : 'Updating data'}
        </div>
      )}

      <div
        key={`${data.period_start}-${data.period_end}`}
        className={`transition duration-200 ease-out ${
          switching || isPlaceholderData ? 'opacity-70' : 'report-swap-in'
        }`}
      >
        <KpiGrid kpi={data.kpi} benchmark={data.benchmark} prefs={prefs} reportPeriod={periodDays > 0 && (
          <div className="report-span">
            <span className="report-span-label"><CalendarDays size={15} aria-hidden="true" />{lang === 'zh' ? '报告跨度' : 'Report span'}</span>
            <strong>{periodDays.toLocaleString(lang)} {lang === 'zh' ? '天' : periodDays === 1 ? 'day' : 'days'}</strong>
            <div><time dateTime={data.period_start}>{fmtDate(data.period_start, prefs)}</time>
              {' – '}<time dateTime={data.period_end}>{fmtDate(data.period_end, prefs)}</time></div>
          </div>
        )} capitalDetails={
        <div className="report-capital text-sm text-stone-500">
          <p>
            <span>{t('analytics.period_inflow', lang)}</span><b>{fmtMoney(data.kpi.period_net_inflow, prefs)}</b>
          </p>
          <p>
            <span>{t('analytics.engine_principal', lang)}</span><b>{fmtMoney(data.kpi.engine_principal, prefs)}</b>
          </p>
        </div>
        } summaryChart={
          <div className="report-figure">
            <div className="report-chart-bar">
              <h3><span className="no-print">{t('client.trend', lang)}</span><span className="paper-only">{t(tab === 'return' ? 'chart.tab_return' : 'chart.tab_asset', lang)}</span></h3>
              <div className="report-chart-switch">
              {(['return', 'asset'] as const).map((k) => (
                <button key={k} type="button" className="report-chart-option" title={t(k === 'return' ? 'chart.tab_return' : 'chart.tab_asset', lang)} aria-pressed={tab === k} onClick={() => setTab(k)}>
                  {t(k === 'return' ? 'client.return_tab' : 'client.asset_tab', lang)}
                </button>
              ))}
              </div>
            </div>
            <div key={tab} className="report-swap-in">
              <Suspense fallback={<div style={{ height: 360 }} className="grid place-items-center text-sm text-stone-500" role="status">{t('common.loading', lang)}</div>}>
              {tab === 'return' ? (
                <ReturnChart printable onPrintReady={setPrintReady} key={`return-${location.key}-${view}`} data={data.charts} prefs={prefs} />
              ) : (
                <AssetChart printable onPrintReady={setPrintReady} key={`asset-${location.key}-${view}`} data={data.charts} prefs={prefs} />
              )}
              </Suspense>
            </div>
            <p className="text-xs text-stone-400 mt-3 no-print">{t('client.chart_note', lang)}</p>
          </div>
        } />
        {data.commentary?.html ? (
          <div className="report-commentary">
            <h3 className="font-semibold mb-3">{data.commentary.period}</h3>
            <div className="prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: data.commentary.html }} />
          </div>
        ) : (
          <p className="report-commentary no-print text-sm text-stone-400">{t('client.commentary_empty', lang)}</p>
        )}
      </div>
      </>}
    </main>
  )
}
