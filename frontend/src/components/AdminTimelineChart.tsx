import { useEffect, useMemo, useState } from 'react'
import type { ECharts, EChartsCoreOption } from 'echarts'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import type { AdminMeta } from '../lib/api'
import { fmtDate, fmtMoney } from '../lib/format'
import { t, txLabel } from '../lib/i18n'
import { chartColors } from '../lib/chartColors'
import { EChartBox } from './EChartBox'

type Timeline = AdminMeta['timeline']

function eventName(kind: string, lang: 'zh' | 'en') {
  if (kind === '送转股') return lang === 'zh' ? '送转股' : 'Bonus shares'
  return txLabel(kind, lang)
}

export function AdminTimelineChart({ timeline }: { timeline: Timeline }) {
  const { prefs } = useAuth()
  const lang = prefs.lang
  const zh = lang === 'zh'
  const asset = t('chart.total_assets', lang)
  const principal = t('chart.net_principal', lang)
  const latest = timeline.series.at(-1)
  const [chosen, setChosen] = useState('')
  const byDay = useMemo(() => {
    const days = new Map<string, Timeline['markers']>()
    for (const event of timeline.markers) {
      const group = days.get(event.date)
      if (group) group.push(event)
      else days.set(event.date, [event])
    }
    return days
  }, [timeline.markers])
  const days = useMemo(() => Array.from(byDay.keys()).sort(), [byDay])
  const day = byDay.has(chosen) ? chosen : days.at(-1) ?? ''
  const index = days.indexOf(day)
  const [chart, setChart] = useState<ECharts | null>(null)
  const dates = useMemo(() => timeline.series.map(row => row.日期), [timeline.series])
  useEffect(() => {
    if (!chart) return
    const selectDay = (event: { name: string }) => {
      if (byDay.has(event.name)) setChosen(event.name)
    }
    chart.on('click', { seriesIndex: 0 }, selectDay)
    return () => { if (!chart.isDisposed()) chart.off('click', selectDay) }
  }, [chart, byDay])

  const option = useMemo((): EChartsCoreOption => {
    const axisMoney = new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US', { notation: 'compact', maximumFractionDigits: 1 })
    const values = new Map(timeline.series.map(row => [row.日期, row]))
    function tooltip(params: unknown) {
      const first = Array.isArray(params) ? params[0] : params
      const date = first?.axisValueLabel ?? first?.name
      const data = values.get(date)
      const box = document.createElement('div')
      box.className = 'activity-tooltip'
      if (!data) return box
      function line(text: string, bold = false) {
        const item = document.createElement(bold ? 'strong' : 'div')
        item.textContent = text
        box.appendChild(item)
      }
      line(fmtDate(date, prefs), true)
      line(asset + '  ' + fmtMoney(data.总持仓市值, prefs))
      line(principal + '  ' + fmtMoney(data.累计净本金, prefs))
      const events = byDay.get(date) ?? []
      if (events.length) {
        line(zh ? '当日操作' : 'Daily activity', true)
        for (const event of events) {
          const amount = event.type === '送转股' ? event.amount.toLocaleString() + (zh ? ' 股' : ' shares') : fmtMoney(event.amount, prefs)
          line([eventName(event.type, lang), event.asset, amount].filter(Boolean).join(' · '))
        }
      }
      return box
    }
    return {
      animation: false,
      color: [chartColors.portfolio[lang], chartColors.reference],
      grid: { top: 42, left: 8, right: 18, bottom: 62, containLabel: true },
      legend: { top: 3, left: 4, data: [asset, principal], textStyle: { color: '#57534e', fontSize: 11 } },
      tooltip: { trigger: 'axis', confine: true, renderMode: 'html', enterable: true, formatter: tooltip,
        axisPointer: { type: 'line', lineStyle: { color: '#a8a29e', type: 'dashed' } },
      },
      xAxis: { type: 'category', boundaryGap: false, data: dates, axisTick: { show: false },
        axisLabel: { hideOverlap: true, color: '#78716c', fontSize: 10 }, axisLine: { lineStyle: { color: '#dedbd6' } } },
      yAxis: { type: 'value', scale: true, axisLabel: { color: '#78716c', fontSize: 10,
        formatter: (v: number) => '¥' + axisMoney.format(v) }, splitLine: { lineStyle: { color: '#eeeae5' } } },
      dataZoom: [{ type: 'slider', bottom: 7, height: 22, brushSelect: false,
        showDetail: false, borderColor: '#e7e5e4', fillerColor: 'rgba(201,162,39,.12)' }],
      series: [
        { name: asset, type: 'line', data: timeline.series.map(row => ({
            value: row.总持仓市值, symbol: byDay.has(row.日期) || dates.length === 1 ? 'circle' : 'none',
            itemStyle: { color: chartColors.portfolio[lang], borderColor: '#fff', borderWidth: 2,
              shadowColor: 'rgba(40,32,24,.32)', shadowBlur: 3 },
          })), showAllSymbol: true, symbolSize: 13, z: 4,
          emphasis: { scale: 1.25 },
          lineStyle: { width: 2.5 }, areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [{ offset: 0, color: chartColors.portfolio[lang] + '24' }, { offset: 1, color: chartColors.portfolio[lang] + '00' }] } } },
        { name: principal, type: 'line', step: 'end', data: timeline.series.map(row => row.累计净本金),
          showSymbol: dates.length === 1, lineStyle: { width: 1.8, type: 'dashed' } },

      ],
    }
  }, [timeline.series, dates, byDay, asset, principal, prefs, lang, zh])

  return <section className="activity-panel card" aria-labelledby="activity-title">
    <header className="activity-heading">
      <div>
        <h3 id="activity-title">{t('admin.timeline_title', lang)}</h3>
        {latest && <p>{fmtDate(timeline.series[0].日期, prefs)} — {fmtDate(latest.日期, prefs)}</p>}
      </div>
      {latest && <div className="activity-balance"><span>{asset}</span><strong>{fmtMoney(latest.总持仓市值, prefs)}</strong></div>}
    </header>
    <div className="activity-body">
      <div className="activity-plot">
        {latest ? <div className="activity-canvas">
          <EChartBox option={option} height={330} onChartReady={setChart} />
        </div> : <p>{t('client.no_data', lang)}</p>}
      </div>
      <aside className="activity-detail">
        <h4>{zh ? '当日操作' : 'Daily activity'}</h4>
        {day ? <>
          <div className="activity-date">
            <button type="button" aria-label={zh ? '上一个操作日' : 'Previous activity day'} disabled={index <= 0} onClick={() => setChosen(days[index - 1])}><ChevronLeft size={16} /></button>
            <select aria-label={zh ? '操作日期' : 'Activity date'} value={day} onChange={event => setChosen(event.target.value)}>
              {days.map(date => <option key={date} value={date}>{fmtDate(date, prefs)}</option>)}
            </select>
            <button type="button" aria-label={zh ? '下一个操作日' : 'Next activity day'} disabled={index === days.length - 1} onClick={() => setChosen(days[index + 1])}><ChevronRight size={16} /></button>
          </div>
          <ul key={day} className="activity-list">
            {byDay.get(day)?.map((event, i) => <li key={i}>
              <span><i aria-hidden style={{ background: event.color }} />{eventName(event.type, lang)}{event.asset && <small className="block pl-3 text-stone-500">{event.asset}</small>}</span><b>{event.type === '送转股' ? event.amount.toLocaleString() + (zh ? ' 股' : ' shares') : fmtMoney(event.amount, prefs)}</b>
            </li>)}
          </ul>
        </> : <p className="activity-hint">{zh ? '暂无操作记录' : 'No recorded activity'}</p>}
      </aside>
    </div>
  </section>
}
