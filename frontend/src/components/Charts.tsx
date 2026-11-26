import type { EChartsCoreOption } from 'echarts'
import type { UserPrefs } from '../lib/api'
import { fmtMoney, fmtPct, pnlClass } from '../lib/format'
import { t } from '../lib/i18n'
import { chartColors } from '../lib/chartColors'
import { EChartBox } from './EChartBox'

interface Point {
  日期: string
  账户累计收益率: number
  大盘累计收益率: number | null
  总持仓市值: number
  累计净本金: number
}

export function ReturnChart({ data, prefs, printable, onPrintReady }: { data: Point[]; prefs: UserPrefs; printable?: boolean; onPrintReady?: (ready: boolean) => void }) {
  const lang = prefs.lang
  const dates = data.map((d) => d.日期)
  const option: EChartsCoreOption = {
    backgroundColor: 'transparent',
    grid: { left: 48, right: 16, top: 40, bottom: 32 },
    tooltip: {
      trigger: 'axis',
      formatter: (params: Array<{ dataIndex: number }>) => {
        const day = data[params[0]?.dataIndex]
        const card = document.createElement('div')
        if (!day) return card
        card.textContent = day.日期
        for (const [label, value] of [
          [t('chart.portfolio', lang), day.账户累计收益率],
          [t('chart.benchmark', lang), day.大盘累计收益率],
        ] as const) {
          const row = document.createElement('div')
          const figure = document.createElement('strong')
          figure.className = pnlClass(value, prefs)
          figure.textContent = fmtPct(value)
          row.append(label + '  ', figure)
          card.append(row)
        }
        return card
      },
    },
    legend: {
      data: [t('chart.portfolio', lang), t('chart.benchmark', lang)],
      top: 0,
    },
    xAxis: { type: 'category', data: dates, boundaryGap: false },
    yAxis: {
      type: 'value',
      axisLabel: { formatter: '{value}%' },
      splitLine: { lineStyle: { color: '#f5f5f4' } },
    },
    series: [
      {
        name: t('chart.benchmark', lang),
        type: 'line',
        data: data.map((d) => d.大盘累计收益率),
        smooth: true,
        itemStyle: { color: chartColors.benchmark },
        lineStyle: { type: 'dotted' },
        areaStyle: { opacity: 0.06 },
        symbol: 'none',
      },
      {
        name: t('chart.portfolio', lang),
        type: 'line',
        data: data.map((d) => d.账户累计收益率),
        lineStyle: { width: 2.5 },
        itemStyle: { color: chartColors.portfolio[lang] },
        symbol: 'none',
      },
      {
        name: t('chart.breakeven', lang),
        type: 'line',
        data: dates.map(() => 0),
        itemStyle: { color: chartColors.reference },
        lineStyle: { type: 'dashed' },
        symbol: 'none',
        tooltip: { show: false },
      },
    ],
  }
  return <EChartBox printable={printable} onPrintReady={onPrintReady} option={option} height={360} />
}

export function AssetChart({ data, prefs, printable, onPrintReady }: { data: Point[]; prefs: UserPrefs; printable?: boolean; onPrintReady?: (ready: boolean) => void }) {
  const lang = prefs.lang
  const dates = data.map((d) => d.日期)
  const option: EChartsCoreOption = {
    backgroundColor: 'transparent',
    grid: { left: 64, right: 16, top: 40, bottom: 32 },
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value: number) => fmtMoney(Number(value), prefs),
    },
    legend: { data: [t('chart.total_assets', lang), t('chart.net_principal', lang)], top: 0 },
    xAxis: { type: 'category', data: dates, boundaryGap: false },
    yAxis: {
      type: 'value',
      axisLabel: {
        formatter: (v: number) =>
          lang === 'zh' ? `¥${(v / 10000).toFixed(2)}万` : `¥${(v / 10000).toFixed(2)}w`,
      },
      splitLine: { lineStyle: { color: '#f5f5f4' } },
    },
    series: [
      {
        name: t('chart.total_assets', lang),
        type: 'line',
        data: data.map((d) => d.总持仓市值),
        smooth: true,
        itemStyle: { color: chartColors.portfolio[lang] },
        lineStyle: { width: 2.5 },
        areaStyle: { opacity: 0.08 },
        symbol: 'none',
      },
      {
        name: t('chart.net_principal', lang),
        type: 'line',
        data: data.map((d) => d.累计净本金),
        smooth: true,
        itemStyle: { color: chartColors.reference },
        lineStyle: { type: 'dashed' },
        symbol: 'none',
      },
    ],
  }
  return <EChartBox printable={printable} onPrintReady={onPrintReady} option={option} height={360} />
}

