import type { CSSProperties, ReactNode } from 'react'
import type { UserPrefs } from '../lib/api'
import { fmtMoney, fmtNum, fmtPct, pnlClass } from '../lib/format'
import { t } from '../lib/i18n'

interface Props {
  kpi: {
    period_pnl?: number
    period_return: number
    benchmark_level: number
    benchmark_return: number | null
    alpha: number | null
    total_asset: number
    max_drawdown: number
    sharpe_ratio: number
  }
  benchmark: string
  prefs: UserPrefs
  capitalDetails?: ReactNode
  reportPeriod?: ReactNode
  summaryChart?: ReactNode
}

function KpiCard({
  label,
  value,
  unit,
  sub,
  valueClass,
  plain = false,
}: {
  label: string
  value: string
  unit?: string
  sub?: ReactNode
  plain?: boolean
  valueClass?: string
}) {
  return (
    <div className={plain ? "report-metric" : "kpi-layout-card card relative overflow-hidden p-5"}>
      <div className="metric-label text-xs font-medium text-stone-500 mb-2">{label}</div>
      <div style={plain ? { '--value-length': value.length } as CSSProperties : undefined} className={`kpi-layout-value text-2xl font-bold tracking-tight ${valueClass ?? 'text-stone-800'}`}>
        {unit ? <span className="whitespace-nowrap">{value}<span className="text-[0.6em] font-normal tracking-normal text-stone-500"> {unit}</span></span> : value}
      </div>
      {sub && <div className="text-xs text-stone-400 mt-1">{sub}</div>}
    </div>
  )
}

export function KpiGrid({ kpi, benchmark, prefs, summaryChart, capitalDetails, reportPeriod }: Props) {
  const lang = prefs.lang
  const plain = Boolean(summaryChart)
  const periodReturn = <KpiCard plain={plain} label={t('kpi.period_return', lang)} value={fmtPct(kpi.period_return)} sub={kpi.period_pnl == null ? undefined : <span className={pnlClass(kpi.period_pnl, prefs)}>{lang === 'zh' ? '区间收益额' : 'Period P/L'} {fmtMoney(kpi.period_pnl, prefs)}</span>} valueClass={pnlClass(kpi.period_return, prefs)} />
  const totalAsset = <KpiCard plain={plain} label={t('kpi.total_asset', lang)} value={fmtMoney(kpi.total_asset, prefs)} />
  const comparison = <>
    <KpiCard plain={plain} label={t('kpi.benchmark', lang, { name: benchmark })} value={fmtNum(kpi.benchmark_level, lang)} unit={Number.isFinite(kpi.benchmark_level) ? 'pts' : undefined} sub={<span className={pnlClass(kpi.benchmark_return, prefs)}>{fmtPct(kpi.benchmark_return)}</span>} />
    <KpiCard plain={plain} label={t('kpi.alpha', lang)} value={fmtPct(kpi.alpha)} valueClass={pnlClass(kpi.alpha, prefs)} />
  </>
  const risk = <>
    <KpiCard plain={plain} label={t('kpi.max_dd', lang)} value={fmtPct(kpi.max_drawdown, false)} valueClass={pnlClass(kpi.max_drawdown, prefs)} />
    <KpiCard plain={plain} label={t('kpi.sharpe', lang)} value={Number.isFinite(kpi.sharpe_ratio) ? kpi.sharpe_ratio.toFixed(2) : '—'} />
  </>
  if (summaryChart) return (
    <div className="report-performance">
      <section className="report-summary">
        <div className="report-headlines">{periodReturn}{reportPeriod}{totalAsset}</div>
        {capitalDetails}
      </section>
      <div className="min-w-0">
        <section className="report-analysis">
          <div className="report-analysis-data">
            <h3>{t('client.comparison_risk', lang)}</h3>
            <div className="report-indicators">{comparison}{risk}</div>
          </div>
        </section>
        {summaryChart}
      </div>
    </div>
  )
  return <div className="kpi-layout-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
    {periodReturn}{comparison}{totalAsset}{risk}
  </div>
}
