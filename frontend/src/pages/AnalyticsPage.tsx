import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { AdminTimelineChart } from '../components/AdminTimelineChart'
import { TradeEntryForm } from '../components/AdminTools'
import { BillingPanel } from '../components/BillingPanel'
import { AssetChart, ReturnChart } from '../components/Charts'
import { CommentaryEditor, ReportLinkDisclosure } from '../components/CommentaryEditor'
import { KpiGrid } from '../components/KpiGrid'
import { LedgerEditor, RadarPanel, StatementTable } from '../components/LedgerPanel'
import { useAuth } from '../context/AuthContext'
import { api, type TradeRow } from '../lib/api'
import { fmtDate, fmtMoney } from '../lib/format'
import { prefViewToApi } from '../lib/prefsNormalize'
import { t, e, viewLabels } from '../lib/i18n'
import { appPath, clientReportPath } from '../lib/paths'

const accountSections = [
  ['portfolio-operations', 'nav.operations'],
  ['portfolio-performance', 'nav.performance'],
  ['portfolio-ledger', 'nav.ledger'],
  ['portfolio-billing', 'nav.billing'],
  ['portfolio-reports', 'nav.report_tools'],
] as const

function AccountNavigation({ children, lang }: { children: React.ReactNode; lang: Parameters<typeof t>[1] }) {
  const slot = useOutletContext<HTMLDivElement | null>()
  const navRef = useRef<HTMLElement>(null)
  const scrollFrame = useRef(0)
  function stopScrolling() {
    cancelAnimationFrame(scrollFrame.current)
    scrollFrame.current = 0
  }

  function goToSection(event: React.MouseEvent<HTMLAnchorElement>, id: string) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const section = document.getElementById(id)
    if (!section) return
    event.preventDefault()
    stopScrolling()
    if (location.hash !== '#' + id) history.pushState(history.state, '', '#' + id)
    const start = window.scrollY
    const margin = parseFloat(getComputedStyle(section).scrollMarginTop) || 0
    const bottom = document.documentElement.scrollHeight - window.innerHeight
    const end = Math.max(0, Math.min(bottom, start + section.getBoundingClientRect().top - margin))
    const distance = end - start
    setActive(id)
    if (Math.abs(distance) < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      window.scrollTo({ top: end, behavior: 'instant' })
      return
    }
    const started = performance.now()
    const duration = Math.min(240, 140 + Math.abs(distance) / 25)
    function step(now: number) {
      const progress = Math.min(1, (now - started) / duration)
      window.scrollTo({ top: start + distance * (1 - (1 - progress) ** 3), behavior: 'instant' })
      scrollFrame.current = progress < 1 ? requestAnimationFrame(step) : 0
    }
    scrollFrame.current = requestAnimationFrame(step)
  }

  const [active, setActive] = useState<string>(accountSections[0][0])

  useLayoutEffect(() => {
    const nav = navRef.current!
    const workspace = nav.parentElement!
    const sections = accountSections.flatMap(([id]) => {
      const section = document.getElementById(id)
      return section ? [section] : []
    })
    let frame = 0
    function update() {
      frame = 0
      if (scrollFrame.current) return
      if (window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
        if (sections.length) setActive(sections[sections.length - 1].id)
        return
      }
      const threshold = nav.getBoundingClientRect().bottom + 18
      let current = sections[0]
      for (const section of sections) {
        if (section.getBoundingClientRect().top > threshold) break
        current = section
      }
      if (current) setActive(current.id)
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    function measure() {
      workspace.style.setProperty('--account-nav-height', nav.offsetHeight + 'px')
      schedule()
    }
    measure()
    const target = sections.find(section => '#' + section.id === location.hash)
    if (target) target.scrollIntoView({ block: 'start' })
    const observer = new ResizeObserver(measure)
    observer.observe(nav)
    sections.forEach(section => observer.observe(section))
    const interruptions = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'popstate'] as const
    interruptions.forEach(type => window.addEventListener(type, stopScrolling, { passive: true }))
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', measure)
    return () => {
      interruptions.forEach(type => window.removeEventListener(type, stopScrolling))
      stopScrolling()
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', measure)
    }
  }, [])

  useEffect(() => {
    const link = slot?.querySelector<HTMLAnchorElement>('[aria-current="location"]')
    const strip = link?.parentElement
    if (!link || !strip) return
    const rect = link.getBoundingClientRect()
    const bounds = strip.getBoundingClientRect()
    if (rect.left < bounds.left) strip.scrollLeft += rect.left - bounds.left
    else if (rect.right > bounds.right) strip.scrollLeft += rect.right - bounds.right
  }, [active, lang, slot])

  return (
    <header ref={navRef} className="account-section-nav no-print">
      <div className="account-header-row">{children}</div>
      {slot && createPortal(<nav className="account-nav-links" aria-label={t('nav.account_sections', lang)}>
        {accountSections.map(([id, label]) => (
          <a key={id} href={'#' + id} onClick={event => goToSection(event, id)} aria-current={active === id ? 'location' : undefined}>
            {t(label, lang)}
          </a>
        ))}
      </nav>, slot)}
    </header>
  )
}

export function AnalyticsPage() {
  const { accountName = '' } = useParams()
  const account = decodeURIComponent(accountName)
  const { prefs, user, isDemo } = useAuth()
  const lang = prefs.lang
  const qc = useQueryClient()
  const [view, setView] = useState(() => prefViewToApi(prefs.default_view))
  const [tab, setTab] = useState<'return' | 'asset'>('return')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [draft, setDraft] = useState<{ account: string; rows: TradeRow[] } | null>(null)
  const ledgerDraft = draft?.account === account ? draft : null
  const [switching, setSwitching] = useState(false)
  const switchTimer = useRef<number | null>(null)

  useEffect(() => {
    setView(prefViewToApi(prefs.default_view))
  }, [account, prefs.default_view])

  useEffect(() => () => {
    if (switchTimer.current !== null) window.clearTimeout(switchTimer.current)
  }, [])

  const switchView = (nextView: string) => {
    if (nextView === view) return
    if (switchTimer.current !== null) window.clearTimeout(switchTimer.current)
    const nextCustom = nextView === 'custom' && customStart && customEnd
      ? { start: customStart, end: customEnd }
      : undefined
    const cached = qc.getQueryData(['admin', account, nextView, nextCustom?.start, nextCustom?.end]) !== undefined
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

  const rangeInvalid = view === 'custom' && Boolean(customStart && customEnd && customStart > customEnd)
  const custom = view === 'custom' && customStart && customEnd ? { start: customStart, end: customEnd } : undefined

  const { data, isLoading, error, isFetching, isPlaceholderData, refetch } = useQuery({
    queryKey: ['admin', account, view, custom?.start, custom?.end, user, isDemo],
    queryFn: () => api.adminBundle(account, view, custom),
    enabled: !!account && !rangeInvalid,
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[1] === account ? previous : undefined,
    staleTime: Infinity,
  })

  const trades = ledgerDraft?.rows ?? data?.trades ?? []

  useEffect(() => {
    if (!ledgerDraft) return
    const warnAboutDraft = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnAboutDraft)
    return () => window.removeEventListener('beforeunload', warnAboutDraft)
  }, [ledgerDraft])

  const saveMut = useMutation({
    mutationFn: (submitted: { account: string; rows: TradeRow[] }) => api.saveTrades(submitted.account, submitted.rows),
    onSuccess: async (_result, submitted) => {
      await qc.invalidateQueries({ queryKey: ['admin', submitted.account] })
      setDraft((current) => current === submitted ? null : current)
      void qc.invalidateQueries({ queryKey: ['accounts'] })
    },
  })

  const rollbackMut = useMutation({
    mutationFn: (indices: number[]) => api.removeTradeIndices(account, indices),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', account] })
      qc.invalidateQueries({ queryKey: ['accounts'] })
    },
  })

  const clientUrl = user ? appPath(clientReportPath(user, account)) : ''

  if (isLoading) return <p className="text-stone-500">{t('common.loading', lang)}</p>

  if (error || !data?.admin) {
    const msg = error instanceof Error ? error.message : data?.message || t('analytics.load_fail', lang)
    return (
      <div>
        <Link to="/" className="text-brand-600 text-sm inline-flex items-center gap-1 mb-4">
          <ArrowLeft size={16} /> {t('common.back', lang)}
        </Link>
        <div className="card space-y-3 p-6 text-stone-600">
          <p role="alert">{msg}</p>
          {error && <button type="button" className="btn-secondary" onClick={() => void refetch()}>{t('common.retry', lang)}</button>}
        </div>
      </div>
    )
  }

  const admin = data.admin
  const metricsOk = data.ok === true && data.kpi && data.charts?.length
  const invalidIndices = admin.invalid_trade_indices ?? []

  return (
    <ErrorBoundary title={t('analytics.boundary_fail', lang)}>
      <div className="account-workspace">
        <AccountNavigation key={account} lang={lang}>
          <div className="account-header-info">
            <Link
              to="/"
              className="account-header-back text-brand-600 hover:text-brand-700" title={t('nav.hall', lang)} aria-label={t('nav.hall', lang)}
            >
              <ArrowLeft size={17} />
            </Link>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
              <h2 className="account-nav-name">{account} · {lang === 'zh' ? '账户分析' : 'Account analysis'}</h2>
              {data.account_meta?.is_house_account && (
                <span className="rounded-full border border-gold-300 bg-gold-100 px-2.5 py-1 text-xs font-bold text-brand-700">
                  {t('hall.house_badge', lang)}
                </span>
              )}
            </div>
            <p className="account-period text-xs text-stone-500">
              {lang === 'zh' ? '账户数据截至' : 'Account data as of'} {fmtDate(admin.snap_date, prefs)}
            </p>
          </div>
          </div>
          <div className="account-heading-actions">
            <a
              href={clientUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-primary text-xs inline-flex items-center gap-1.5 shadow-md shadow-brand-600/15"
            >
              <ExternalLink size={14} /> {t('hall.client_preview', lang)}
            </a>
            {!isDemo && data.account_meta?.account_kind === 'managed' && (
              <ReportLinkDisclosure key={account} account={account} lang={lang} />
            )}
          </div>
        </AccountNavigation>

        {isDemo && (
          <div className="card border-gold-200 bg-gold-50 p-4 text-sm text-brand-700">
            {t('demo.banner', lang)}
          </div>
        )}
        {invalidIndices.length > 0 && (
          <div className="card p-4 bg-red-50 border border-red-200 space-y-2">
            <p className="text-sm font-semibold text-red-800">{t('trade.rollback_title', lang)}</p>
            <p className="text-sm text-red-700">
              {t('trade.rollback_msg', lang, { rows: invalidIndices.map((i) => i + 1).join(', ') })}
            </p>
            <button
              type="button"
              className="btn-primary text-xs"
              disabled={isDemo || rollbackMut.isPending || Boolean(ledgerDraft)}
              onClick={() => rollbackMut.mutate(invalidIndices)}
            >
              {t('trade.rollback_btn', lang)}
            </button>
          </div>
        )}

        <section id="portfolio-operations" className="account-section" aria-labelledby="portfolio-operations-heading">
          <div className="account-section-heading">
            <h3 id="portfolio-operations-heading" className="text-stone-800">{t('nav.operations', lang)}</h3>
          </div>
          <div className="account-operations">
            <RadarPanel admin={admin} />
          </div>
        </section>

        <section id="portfolio-performance" className="account-section account-stage card" aria-labelledby="portfolio-performance-heading">
          <div className="account-section-heading">
            <div className="min-w-0">
              <h3 id="portfolio-performance-heading" className="font-bold text-brand-700">{e('analytics.client_preview_title', lang, '📈', prefs.show_emoji)}</h3>
              <p className="mt-1 text-xs text-stone-500">{Boolean(metricsOk) ? <>{lang === 'zh' ? '报告区间' : 'Report period'}　{fmtDate(data.period_start!, prefs)} — {fmtDate(data.period_end!, prefs)}</> : t('analytics.client_preview_sub', lang)}</p>
            </div>
          </div>
          {!metricsOk ? (
            <p className="text-sm text-amber-700 bg-amber-50 rounded-lg p-3">
              {t('analytics.insufficient', lang, { msg: data.message || 'insufficient_data' })}
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2 no-print">
                {(data.available_views || []).map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`rounded-full px-4 py-1.5 text-sm font-medium border transition-all duration-200 ${
                      view === v
                        ? 'scale-[1.04] bg-brand-600 text-white border-brand-600 shadow-md shadow-brand-600/20'
                        : 'bg-white border-stone-200 text-stone-600 hover:-translate-y-0.5 hover:border-brand-100'
                    }`}
                    aria-pressed={view === v}
                    onClick={() => switchView(v)}
                  >
                    {viewLabels[v]?.[lang] ?? v}
                  </button>
                ))}
              </div>
              {view === 'custom' && (
                <div className="grid w-full max-w-2xl grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 mb-4">
                  <input type="date" className="input min-w-0" aria-label={t('common.start_date', lang)} aria-invalid={rangeInvalid} value={customStart} onChange={(e) => setCustomStart(e.target.value)} min={admin.account_start} max={admin.global_max_date} />
                  <span className="inline-flex h-8 items-center gap-1 rounded-full bg-gold-100 px-2 text-xs font-semibold text-brand-700">
                    <span className="h-px w-2 bg-gold-400" />
                    {lang === 'zh' ? '至' : 'to'}
                    <span className="h-px w-2 bg-gold-400" />
                  </span>
                  <input type="date" className="input min-w-0" aria-label={t('common.end_date', lang)} aria-invalid={rangeInvalid} value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} min={admin.account_start} max={admin.global_max_date} />
                  {rangeInvalid && <p role="alert" className="col-span-full text-xs text-red-700">{t('common.date_order', lang)}</p>}
                </div>
              )}
              {switching && isFetching && (
                <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-brand-100 bg-white px-3 py-1.5 text-xs font-medium text-brand-700 shadow-sm no-print" role="status">
                  <span className="report-spinner h-3.5 w-3.5 rounded-full border-2 border-brand-100 border-t-brand-600" aria-hidden />
                  {lang === 'zh' ? '正在更新数据' : 'Updating data'}
                </div>
              )}
            </div>
          )}
          {metricsOk && (
            <div
              key={`${data.period_start}-${data.period_end}`}
              className={`mt-4 transition duration-200 ease-out ${
                switching || isPlaceholderData ? 'opacity-70' : 'report-swap-in'
              }`}
            >
              <div className="account-performance">
                <aside className="report-aside">
                  <dl className="account-capital">
                    <div className="capital-balance">
                      <dt>{t('analytics.engine_principal', lang)}</dt>
                      <dd>{fmtMoney(data.kpi!.engine_principal, prefs)}</dd>
                    </div>
                    <div className="capital-flow">
                      <dt>{t('analytics.period_inflow', lang)}</dt>
                      <dd>{fmtMoney(data.kpi!.period_net_inflow, prefs)}</dd>
                    </div>
                  </dl>
                  <div className="workspace-kpis">
                    <KpiGrid kpi={data.kpi!} benchmark={data.benchmark!} prefs={prefs} />
                  </div>
                </aside>
                <div className="report-figure">
                  <div className="flex flex-wrap gap-x-4 gap-y-2 border-b border-stone-100 mb-4">
                    {(['return', 'asset'] as const).map((k) => (
                      <button key={k} type="button" className={`pb-2 text-sm font-medium border-b-2 ${tab === k ? 'border-brand-600 text-brand-700' : 'border-transparent text-stone-500'}`} aria-pressed={tab === k} onClick={() => setTab(k)}>
                        {k === 'return' ? t('chart.tab_return', lang) : t('chart.tab_asset', lang)}
                      </button>
                    ))}
                  </div>
                  <div key={tab} className="report-swap-in">
                    {tab === 'return' ? (
                      <ReturnChart key="return" data={data.charts!} prefs={prefs} />
                    ) : (
                      <AssetChart key="asset" data={data.charts!} prefs={prefs} />
                    )}
                  </div>
                </div>
              </div>
              {data.commentary?.html && (
                <div className="mt-4 border-t border-stone-200 pt-4">
                  <h4 className="font-semibold mb-2">{data.commentary.period}</h4>
                  <div className="prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: data.commentary.html }} />
                </div>
              )}
            </div>
          )}
        </section>

        <section id="portfolio-ledger" className="account-section" aria-labelledby="portfolio-ledger-heading">
          <div className="account-section-heading">
            <h3 id="portfolio-ledger-heading" className="text-stone-800">{t('nav.ledger', lang)}</h3>
          </div>
          <div className="account-ledgers">
            <AdminTimelineChart key={account} timeline={admin.timeline} />
            <TradeEntryForm account={account} admin={admin} onSaved={() => refetch()} readOnly={isDemo} />
            <LedgerEditor
              key={account}
              trades={trades}
              stockNames={admin.stock_names}
              billingExempt={data.account_meta?.is_house_account}
              onChange={(rows) => {
                if (!saveMut.isPending) saveMut.reset()
                setDraft({ account, rows })
              }}
              onSave={() => { if (ledgerDraft) saveMut.mutate(ledgerDraft) }}
              saving={saveMut.isPending}
              dirty={Boolean(ledgerDraft)}
              saveState={saveMut.variables?.account === account ? saveMut.status : 'idle'}
              readOnly={isDemo}
            />
            <StatementTable rows={admin.statement} />
          </div>
        </section>

        <section id="portfolio-billing" className="account-section" aria-labelledby="portfolio-billing-heading">
          <div className="account-section-heading">
            <h3 id="portfolio-billing-heading" className="text-stone-800">{e('billing.title', lang, '💰', prefs.show_emoji)}</h3>
          </div>
          {data.account_meta?.is_house_account ? (
            <div className="card border-gold-300/70 bg-gold-50/60 p-5 text-sm leading-relaxed text-brand-700">
              {t('billing.house_exempt', lang)}
            </div>
          ) : (
            <BillingPanel account={account} readOnly={isDemo} />
          )}
        </section>

        <section id="portfolio-reports" className="account-section" aria-labelledby="portfolio-reports-heading">
          <div className="account-section-heading">
            <h3 id="portfolio-reports-heading" className="text-stone-800">{t('nav.report_tools', lang)}</h3>
          </div>
          <CommentaryEditor account={account} reportPeriods={admin.report_periods} readOnly={isDemo} />
        </section>
      </div>
    </ErrorBoundary>
  )
}
