import { HoldingsBar } from './HoldingsBar'
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { ChevronDown, ChevronUp, Save, Trash2, Wallet, PieChart, Landmark, Activity, Receipt } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import type { AdminMeta, TradeRow } from '../lib/api'
import { fmtCell, fmtMoney, fmtPct, pnlClass, round2 } from '../lib/format'
import { t, txLabel } from '../lib/i18n'

const TX_TYPES = ['转入本金', '提取现金', '内部转入', '内部转出', '买入股票', '卖出股票', '红利入账', '利息归本', '股息红利差异扣税', '指定交易', '提取管理费(内扣)', '结账重置(外付)']
const PREVIEW_ROWS = 5

function ExpandBar({
  expanded,
  total,
  onToggle,
  lang,
}: {
  expanded: boolean
  total: number
  onToggle: () => void
  lang: 'zh' | 'en'
}) {
  if (total <= PREVIEW_ROWS) return null
  return (
    <button type="button" className="btn-secondary w-full text-xs mt-3 inline-flex items-center justify-center gap-1" onClick={onToggle}>
      {expanded ? (
        <>
          <ChevronUp size={14} /> {t('common.collapse', lang)}
        </>
      ) : (
        <>
          <ChevronDown size={14} /> {t('common.expand_all', lang)} ({total})
        </>
      )}
    </button>
  )
}

function LedgerNumInput({
  value,
  onChange,
  onBlurRound,
  disabled = false,
}: {
  value: number | null
  onChange: (v: number | null) => void
  onBlurRound: (v: number) => void
  disabled?: boolean
}) {
  return (
    <input
      type="number"
      step="0.01"
      className="input py-0.5"
      style={{ paddingInline: '0.5rem' }}
      value={value ?? ''}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
      onBlur={(e) => {
        if (e.target.value) onBlurRound(round2(Number(e.target.value)))
      }}
    />
  )
}

function RadarPnl({ amount, percent, lang }: { amount?: number; percent?: number; lang: 'zh' | 'en' }) {
  const money = amount == null || !Number.isFinite(amount) ? '—'
    : (amount > 0 ? '+' : amount < 0 ? '−' : '') + fmtMoney(Math.abs(amount), lang)

  return (
    <div className="radar-pnl">
      <strong className={pnlClass(amount, { lang })}>{money}</strong>
      <span className={pnlClass(percent, { lang })}>{percent == null ? '—' : fmtPct(percent)}</span>
    </div>
  )
}

function HoldingDeck({ history }: { history: AdminMeta['holding_history'] }) {
  const { prefs } = useAuth()
  const zh = prefs.lang === 'zh'
  const deckId = useId()
  const [expanded, setExpanded] = useState(false)
  const multiple = history.length > 1
  const layers = Math.min(4, Math.max(0, history.length - 1))
  function toggle() {
    if (multiple) setExpanded(value => !value)
  }

  return <section className="holding-deck" data-expanded={expanded}
    style={{ '--layers': layers } as CSSProperties}
    onPointerEnter={event => {
      if (multiple && event.pointerType === 'mouse') setExpanded(true)
    }}
    onPointerLeave={event => {
      if (event.pointerType === 'mouse') setExpanded(false)
    }}
    onKeyDown={event => { if (event.key === 'Escape') setExpanded(false) }}>
    <header className="holding-deck-heading">
      <h4>{zh ? '历史持仓' : 'Holding history'}</h4>
      {multiple && <button type="button" onClick={toggle} aria-expanded={expanded} aria-controls={deckId}>
        {zh ? `${history.length} 段持仓` : `${history.length} periods`} · {expanded ? (zh ? '收起' : 'Collapse') : (zh ? '展开' : 'Expand')}
        <ChevronDown size={15} aria-hidden />
      </button>}
    </header>
    {!history.length && <p className="text-sm text-stone-500">{zh ? '暂无持仓记录' : 'No positions recorded'}</p>}
    <div id={deckId} className="holding-deck-list" onClick={() => { if (!expanded && multiple) setExpanded(true) }}>
      {history.map((row, index) => <div key={row.name + row.start} className="holding-deck-slot"
        aria-hidden={!expanded && index > 0}
        style={{ '--layer': Math.min(index, layers), zIndex: history.length - index } as CSSProperties}>
        <div className="holding-deck-inner"><article className="holding-deck-card">
          <div><div className="holding-deck-name"><strong>{row.name}</strong>
            <small>{row.open ? (zh ? '持有中' : 'Open') : (zh ? '已清仓' : 'Closed')}</small></div>
            <div className="holding-deck-date">{row.start} – {row.end}</div></div>
          <dl>{[[zh ? '盈亏金额' : 'Profit / loss', fmtMoney(row.pnl, prefs), row.pnl],
            [zh ? '区间收益率' : 'Period return', fmtPct(row.return_pct), row.return_pct]].map(([label, value, amount]) =>
            <div key={label}><dt>{label}</dt><dd className={pnlClass(Number(amount), prefs)}>{value}</dd></div>)}</dl>
        </article></div>
      </div>)}
    </div>
  </section>
}

export function RadarPanel({ admin }: { admin: AdminMeta }) {
  const { prefs } = useAuth()
  const lang = prefs.lang
  const stockPositions = admin.holdings.filter((item) => item.shares > 0)
  return (
    <div className="holdings-overview card p-4 space-y-3">
      <header className="radar-heading">
        <h3>{t('admin.radar', lang)}</h3>
        <p>{t('admin.radar_asof', lang, { date: admin.snap_date }).replace(/\*\*/g, '')}</p>
      </header>

      <div className="holdings-summary">
        <div className="radar-balance">
          <div className="text-xs text-stone-500">{t('admin.radar_total_asset', lang)}</div>
          <strong className="radar-assets">{fmtMoney(admin.total_asset, prefs)}</strong>
          <div className="radar-pnl-label">{t('admin.radar_unrealized', lang)}</div>
          <RadarPnl amount={admin.unrealized_pnl} percent={admin.return_pct} lang={lang} />
        </div>

        <HoldingsBar items={admin.holdings} asOf={admin.snap_date} />
      </div>

      {stockPositions.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-stone-600">{t('admin.radar_positions_detail', lang)}</div>
          <div className="holdings-positions">
          {stockPositions.map((position) => {
            return (
              <div key={position.name} className="rounded-xl border border-stone-100 bg-white p-3 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-bold text-stone-800">{position.name}</span>
                      <span className="font-mono text-xs text-stone-400">{position.code || '—'}</span>
                    </div>
                    <div className="mt-1 text-xs text-stone-500">
                      {t('holdings.shares', lang)} {position.shares.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US')}
                      <span className="mx-1.5 text-stone-300">·</span>
                      {t('holdings.value', lang)} {fmtMoney(position.value, prefs)}
                    </div>
                  </div>
                  <RadarPnl amount={position.position_pnl} percent={position.position_pnl_pct} lang={lang} />
                </div>
                <div className="mt-2 flex items-center justify-between border-t border-stone-100 pt-2 text-xs">
                  <span className="text-stone-400">{t('holdings.current_cost', lang)}</span>
                  <span className="font-medium text-stone-700">
                    ¥{(position.current_price ?? 0).toFixed(3)} / ¥{(position.cost_price ?? 0).toFixed(3)}
                  </span>
                </div>
              </div>
            )
          })}
          </div>
        </div>
      )}

      <dl className="radar-metrics">
        {[
          { icon: Wallet, label: t('admin.cash_avail', lang), value: fmtMoney(admin.cash, prefs), note: admin.cash_pct.toFixed(1) + '%' },
          { icon: PieChart, label: t('admin.radar_stock_pct', lang), value: admin.stock_pct.toFixed(1) + '%', note: admin.position_count + ' ' + t('admin.radar_positions', lang) },
          { icon: Landmark, label: t('admin.metric_principal', lang), value: fmtMoney(admin.engine_principal, prefs) },
          { icon: Activity, label: t('admin.radar_nav', lang), value: admin.nav.toFixed(4) },
        ].map(({ icon: Icon, label, value, note }) => (
          <div key={label}><dt><Icon size={15} aria-hidden />{label}</dt>
            <dd><strong>{value}</strong>{note && <small>{note}</small>}</dd>
          </div>
        ))}
      </dl>

      <section className="radar-settlement">
        <header><div><Receipt size={17} aria-hidden /><h4>{t('admin.metric_fees', lang)}</h4>
          <strong>{admin.fees > 0 ? '−' : ''}{fmtMoney(admin.fees, prefs)}</strong></div>
          <span>{t('admin.radar_trades', lang)} <b>{admin.trade_count}</b></span>
        </header>
        <dl>{[
          [t('admin.metric_commission', lang), admin.commission],
          [t('admin.metric_stamp_tax', lang), admin.stamp_tax],
          [t('admin.metric_transfer_fee', lang), admin.transfer_fee],
        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{fmtMoney(Number(value), prefs)}</dd></div>)}</dl>
        <details><summary>{lang === 'zh' ? '结算口径与本金核对' : 'Settlement and principal reconciliation'}</summary>
          <p>{t('admin.fee_rule', lang)}</p>
          <p>{t('ledger.ledger_note', lang, {
            in: fmtMoney(admin.ledger_in, prefs),
            out: fmtMoney(admin.ledger_out, prefs),
            net: fmtMoney(admin.ledger_net, prefs),
          })}</p>
        </details>
      </section>
      <HoldingDeck history={admin.holding_history ?? []} />
      {admin.principal_mismatch && (
        <p className="text-xs text-amber-700 bg-amber-50 rounded-lg p-2">{t('ledger.principal_warn', lang)}</p>
      )}
    </div>
  )
}

export function LedgerEditor({
  trades,
  stockNames,
  billingExempt = false,
  onChange,
  onSave,
  saving,
  dirty,
  saveState,
  readOnly = false,
}: {
  trades: TradeRow[]
  stockNames: string[]
  billingExempt?: boolean
  onChange: (rows: TradeRow[]) => void
  onSave: () => void
  saving: boolean
  dirty: boolean
  saveState: 'idle' | 'pending' | 'success' | 'error'
  readOnly?: boolean
}) {
  const { prefs } = useAuth()
  const lang = prefs.lang
  const [selected, setSelected] = useState<number[]>([])
  const [expanded, setExpanded] = useState(false)
  const allowedTypes = billingExempt
    ? TX_TYPES.filter((tx) => tx !== '提取管理费(内扣)' && tx !== '结账重置(外付)')
    : TX_TYPES

  const toggle = (i: number) => setSelected((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]))
  const visibleCount = expanded ? trades.length : Math.min(PREVIEW_ROWS, trades.length)
  const visibleTrades = trades.slice(0, visibleCount)
  const [focusRow, setFocusRow] = useState<{ index: number } | null>(null)
  const newDateInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (focusRow) newDateInput.current?.focus()
  }, [focusRow])

  return (
    <div className="card p-4 sm:p-5">
      <div className="ledger-heading flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="font-semibold">{t('admin.ledger', lang)}</h3>
        <div className="flex gap-2 flex-wrap">
          <button
            type="button"
            className="btn-secondary text-xs"
            disabled={readOnly || saving}
            onClick={() => {
              setFocusRow({ index: trades.length })
              setExpanded(true)
              onChange([
                ...trades,
                { 日期: new Date().toISOString().slice(0, 10), 操作类型: '转入本金', 标的: '', '数量(股)': null, '成交单价(¥)': null, '实际结算总金额(¥)': 10000, '手续费(¥)': 0, '印花税(¥)': 0, '过户费(¥)': 0 },
              ])
            }}
          >
            {t('ledger.add_row', lang)}
          </button>
          <button
            type="button"
            className="btn-secondary text-xs text-red-700"
            disabled={readOnly || saving || !selected.length}
            onClick={() => {
              onChange(trades.filter((_, i) => !selected.includes(i)))
              setSelected([])
            }}
          >
            <Trash2 size={14} className="inline" /> {t('ledger.del_selected', lang)}
          </button>
          <button type="button" className="btn-primary text-xs" onClick={onSave} disabled={readOnly || saving || !dirty}>
            <Save size={14} className="inline" /> {t(saving ? 'common.saving' : 'admin.ledger_save', lang)}
          </button>
        </div>
      </div>
      {readOnly && <p className="mb-3 text-xs text-stone-400">{t('demo.disabled', lang)}</p>}
      {saveState === 'error' && <p role="alert" className="mb-3 text-xs text-red-700">{t('common.error', lang)}</p>}
      {dirty && !saving && <p role="status" className="mb-3 text-xs text-stone-500">{t('admin.ledger_unsaved', lang)}</p>}
      {!dirty && saveState === 'success' && <p role="status" className="mb-3 text-xs text-green-700">{t('common.saved', lang)}</p>}
      <div className="scroll-ledger" tabIndex={0} role="region" aria-label={t('admin.ledger', lang)}>
        <table className="w-full text-xs" style={{ tableLayout: 'fixed', minWidth: '940px' }}>
          <colgroup>
            <col style={{ width: '32px' }} />
            <col style={{ width: '110px' }} />
            <col style={{ width: '145px' }} />
            <col style={{ width: '145px' }} />
            <col style={{ width: '80px' }} />
            <col style={{ width: '90px' }} />
            <col style={{ width: '112px' }} />
            <col style={{ width: '68px' }} />
            <col style={{ width: '68px' }} />
            <col style={{ width: '68px' }} />
          </colgroup>
          <thead>
            <tr className="text-stone-500 border-b">
              <th className="py-1 w-8" />
              <th>{t('ledger.col_date', lang)}</th>
              <th>{t('ledger.col_type', lang)}</th>
              <th>{t('ledger.col_symbol', lang)}</th>
              <th>{t('ledger.col_qty', lang)}</th>
              <th>{t('ledger.col_price', lang)}</th>
              <th>{t('ledger.col_amount', lang)}</th>
              <th>{t('admin.metric_commission', lang)}</th>
              <th>{t('admin.metric_stamp_tax', lang)}</th>
              <th>{t('admin.metric_transfer_fee', lang)}</th>
            </tr>
          </thead>
          <tbody>
            {visibleTrades.map((row, i) => (
              <tr key={i} className="border-b border-stone-50">
                <td><input type="checkbox" checked={selected.includes(i)} onChange={() => toggle(i)} disabled={readOnly} /></td>
                <td><input ref={focusRow?.index === i ? newDateInput : undefined} aria-label={t('ledger.col_date', lang)} className="input py-0.5 w-24" value={row.日期} onChange={(e) => { const n = [...trades]; n[i] = { ...row, 日期: e.target.value }; onChange(n) }} disabled={readOnly} /></td>
                <td>
                  <select className="input py-0.5" value={row.操作类型} onChange={(e) => { const n = [...trades]; n[i] = { ...row, 操作类型: e.target.value }; onChange(n) }} disabled={readOnly}>
                    {allowedTypes.map((tx) => (
                      <option key={tx} value={tx}>
                        {txLabel(tx, lang)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select className="input py-0.5" value={row.标的 ?? ''} onChange={(e) => { const n = [...trades]; n[i] = { ...row, 标的: e.target.value }; onChange(n) }} disabled={readOnly}>
                    <option value="" />
                    {stockNames.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </td>
                <td>
                  <LedgerNumInput
                    value={row['数量(股)']}
                    onChange={(v) => { const n = [...trades]; n[i] = { ...row, '数量(股)': v }; onChange(n) }}
                    onBlurRound={(v) => { const n = [...trades]; n[i] = { ...row, '数量(股)': v }; onChange(n) }}
                    disabled={readOnly}
                  />
                </td>
                <td>
                  <LedgerNumInput
                    value={row['成交单价(¥)']}
                    onChange={(v) => { const n = [...trades]; n[i] = { ...row, '成交单价(¥)': v }; onChange(n) }}
                    onBlurRound={(v) => { const n = [...trades]; n[i] = { ...row, '成交单价(¥)': v }; onChange(n) }}
                    disabled={readOnly}
                  />
                </td>
                <td>
                  <LedgerNumInput
                    value={row['实际结算总金额(¥)']}
                    onChange={(v) => { const n = [...trades]; n[i] = { ...row, '实际结算总金额(¥)': v }; onChange(n) }}
                    onBlurRound={(v) => { const n = [...trades]; n[i] = { ...row, '实际结算总金额(¥)': v }; onChange(n) }}
                    disabled={readOnly}
                  />
                </td>
                {(['手续费(¥)', '印花税(¥)', '过户费(¥)'] as const).map((col) => (
                  <td key={col}>
                    <LedgerNumInput
                      value={row[col]}
                      onChange={(v) => { const n = [...trades]; n[i] = { ...row, [col]: v }; onChange(n) }}
                      onBlurRound={(v) => { const n = [...trades]; n[i] = { ...row, [col]: v }; onChange(n) }}
                      disabled={readOnly}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!expanded && trades.length > PREVIEW_ROWS && (
        <p className="text-xs text-stone-400 mt-2 text-center">{t('common.rows_hidden', lang, { n: trades.length - PREVIEW_ROWS })}</p>
      )}
      <ExpandBar expanded={expanded} total={trades.length} onToggle={() => setExpanded((v) => !v)} lang={lang} />
      <p className="text-xs text-stone-400 mt-2">{t('common.total_rows', lang, { n: trades.length })}</p>
    </div>
  )
}

export function StatementTable({ rows }: { rows: Array<Record<string, unknown>> }) {
  const { prefs } = useAuth()
  const lang = prefs.lang
  const [expanded, setExpanded] = useState(false)
  if (!rows.length) return null
  const cols = Object.keys(rows[0])
  const visibleCount = expanded ? rows.length : Math.min(PREVIEW_ROWS, rows.length)
  const visibleRows = rows.slice(0, visibleCount)

  return (
    <div className="card p-4 sm:p-5">
      <h4 className="font-medium mb-2">{t('ledger.statement_title', lang)}</h4>
      <div className="scroll-ledger" tabIndex={0} role="region" aria-label={t('ledger.statement_title', lang)}>
        <table className="w-full text-xs whitespace-nowrap">
          <thead>
            <tr className="text-stone-500 border-b">{cols.map((c) => <th key={c} className="text-left py-1 pr-3">{c}</th>)}</tr>
          </thead>
          <tbody>
            {visibleRows.map((row, i) => (
              <tr key={i} className="border-b border-stone-50">
                {cols.map((c) => (
                  <td key={c} className="py-1 pr-3 tabular-nums">{fmtCell(row[c], lang)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!expanded && rows.length > PREVIEW_ROWS && (
        <p className="text-xs text-stone-400 mt-2 text-center">{t('common.rows_hidden', lang, { n: rows.length - PREVIEW_ROWS })}</p>
      )}
      <ExpandBar expanded={expanded} total={rows.length} onToggle={() => setExpanded((v) => !v)} lang={lang} />
    </div>
  )
}
