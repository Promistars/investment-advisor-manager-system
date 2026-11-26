import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ExternalLink, Plus, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { fmtMoney, fmtPct, pnlClass } from '../lib/format'
import { t, e } from '../lib/i18n'
import { appPath, clientReportPath } from '../lib/paths'
import { useAuth } from '../context/AuthContext'

export function HallPage() {
  const { prefs, user, isDemo } = useAuth()
  const lang = prefs.lang
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const { data: accounts = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['accounts', user, isDemo],
    queryFn: api.accounts,
  })

  const { data: feeTotal } = useQuery({
    queryKey: ['fee-total', user, isDemo],
    queryFn: api.feeTotal,
  })

  const managedAccounts = useMemo(() => accounts.filter((a) => !a.is_house_account), [accounts])

  const totalFees = useMemo(() => {
    if (feeTotal != null) return feeTotal.total_fees
    return managedAccounts.reduce((sum, a) => sum + (a.fees_collected ?? 0), 0)
  }, [feeTotal, managedAccounts])

  const accountCount = feeTotal?.account_count ?? managedAccounts.length

  const feeBreakdown = useMemo(
    () =>
      [...accounts]
        .filter((a) => !a.is_house_account)
        .map((a) => ({ name: a.name, fees: a.fees_collected ?? 0 }))
        .filter((x) => x.fees > 0)
        .sort((a, b) => b.fees - a.fees),
    [accounts],
  )

  const createMut = useMutation({
    mutationFn: (name: string) => api.createAccount(name),
    onSuccess: (_data, name) => {
      qc.invalidateQueries({ queryKey: ['accounts'] })
      qc.invalidateQueries({ queryKey: ['fee-total'] })
      navigate(`/account/${encodeURIComponent(name)}`)
    },
  })

  const deleteMut = useMutation({
    mutationFn: (name: string) => api.deleteAccount(name),
    onSuccess: () => {
      setConfirmDelete(null)
      qc.invalidateQueries({ queryKey: ['accounts'] })
      qc.invalidateQueries({ queryKey: ['fee-total'] })
    },
  })


  return (
    <div className="portal-page">
      <header className="portal-header">
        <h2 className="workspace-heading text-stone-800">{e('hall.title', lang, '🏦', prefs.show_emoji)}</h2>
        <button type="button" className="btn-primary" aria-expanded={creating} aria-controls="portal-create" onClick={() => setCreating(!creating)}>
          <Plus size={16} aria-hidden /> {t('hall.create_title', lang)}
        </button>
      </header>
      <div className="portal-body">
        <div id="portal-create" hidden={!creating}>
          <form className="portal-create-form" onSubmit={(event) => {
            event.preventDefault()
            const name = newName.trim()
            if (!isDemo && name && !createMut.isPending) createMut.mutate(name)
          }}>

            <input
              className="input"
              placeholder={t('hall.create_ph', lang)}
              value={newName}
              aria-label={t('hall.create_ph', lang)}
              onChange={(e) => { if (createMut.isError) createMut.reset(); setNewName(e.target.value) }}
              disabled={isDemo || createMut.isPending}
            />
            {isDemo && <p className="mb-3 text-xs text-stone-400">{t('demo.disabled', lang)}</p>}
            <button
              type="submit"
              className="btn-primary"
              disabled={isDemo || !newName.trim() || createMut.isPending}
            >
              {t(createMut.isPending ? 'common.loading' : 'hall.create_btn', lang)}
            </button>
            {createMut.isError && <p role="alert" className="mt-2 text-xs text-red-700">
              {createMut.error instanceof Error ? createMut.error.message : t('common.error', lang)}
            </p>}
          </form>
        </div>
        {user && !isLoading && !isError && (
          <section className="portal-fees" aria-label={t('hall.total_fees', lang)}>
            <div>
              <h3 className="text-sm font-semibold text-stone-600">{t('hall.total_fees', lang)}</h3>
              <p className="text-3xl font-bold tabular-nums text-brand-700">{fmtMoney(totalFees, prefs)}</p>
              <p className="mt-1 text-xs text-stone-500">{t('hall.total_fees_sub', lang)}</p>
            </div>
            <p className="portal-count"><strong>{accountCount}</strong>{lang === 'zh' ? ' 个专户' : ' accounts'}</p>
            <details className="portal-fee-detail">
              <summary>{t('hall.fees_by_account', lang)}</summary>
                {feeBreakdown.length === 0 ? (
                  <p className="text-xs text-stone-400">{t('hall.fees_none', lang)}</p>
                ) : (
                  <ul className="space-y-1.5">
                    {feeBreakdown.map((row) => (
                      <li key={row.name} className="flex items-center justify-between gap-4 text-sm">
                        <span className="text-stone-700 truncate">{row.name}</span>
                        <span className="font-semibold text-brand-700 tabular-nums shrink-0">{fmtMoney(row.fees, prefs)}</span>
                      </li>
                    ))}
                  </ul>
                )}

            </details>
          </section>
        )}
        <section aria-labelledby="hall-account-heading" className="portal-directory">
          <h3 id="hall-account-heading" className="mb-3 text-base font-semibold text-stone-800">{t('hall.accounts', lang)}</h3>
          <div className="hall-account-grid portal-list">
          {isLoading && <p className="hall-state text-stone-500">{t('common.loading', lang)}</p>}
          {isError && (
            <div className="hall-state card space-y-2 p-4">
              <p role="alert" className="text-sm text-red-700">{t('common.error', lang)}</p>
              <button type="button" className="btn-secondary text-xs" onClick={() => void refetch()}>{t('common.retry', lang)}</button>
            </div>
          )}
          {!isLoading && !isError && accounts.length === 0 && (
            <div className="hall-state card p-8 text-center text-stone-500">{t('hall.empty', lang)}</div>
          )}
          {accounts.map((acc) => (
            <div
              key={acc.name}
              className={`hall-account-tile ${
                acc.is_house_account ? 'portal-house' : ''
              }`}
            >
              <div className="hall-account-info">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="break-words text-base font-semibold text-stone-800">{acc.name}</h4>
                  {acc.is_house_account && (
                    <span className="rounded-full border border-gold-300 bg-gold-100 px-2 py-0.5 text-xs font-bold text-brand-700">
                      {t('hall.house_badge', lang)}
                    </span>
                  )}
                </div>
                {acc.is_house_account && (
                  <p className="mt-1 text-xs font-medium text-gold-500">
                    {acc.parent_account_name
                      ? t('hall.house_of', lang, { name: acc.parent_account_name })
                      : t('hall.house_self', lang)}
                  </p>
                )}
                <p className="text-xs text-stone-400 mt-1">
                  {acc.last_accessed ? `${t('hall.last_access', lang)}: ${acc.last_accessed}` : ''}
                  {acc.as_of_date ? ` · ${t('hall.as_of', lang, { date: acc.as_of_date })}` : ''}
                </p>
              </div>
              <p className={`hall-account-pnl font-bold tabular-nums ${pnlClass(acc.pnl, prefs)}`}>
                <span>{fmtMoney(acc.pnl, prefs)}</span>
                <span className={pnlClass(acc.pnl_pct, prefs)}>({fmtPct(acc.pnl_pct)})</span>
              </p>
              <div className="hall-account-actions border-brand-100">
                {confirmDelete === acc.name ? (
                  <div className="flex flex-col gap-2 sm:items-end">
                    <p className="text-xs text-red-700 max-w-xs">{t('hall.delete_confirm', lang, { name: acc.name }).replace(/\*\*/g, '')}</p>
                    {!acc.is_house_account && <p className="text-xs text-red-600">{t('hall.delete_pair_note', lang)}</p>}
                    <div className="flex gap-2">
                    <button type="button" className="btn-primary" disabled={deleteMut.isPending} onClick={() => deleteMut.mutate(acc.name)}>
                      {t(deleteMut.isPending ? 'common.loading' : 'hall.delete_yes', lang)}
                    </button>
                    <button type="button" className="btn-secondary" disabled={deleteMut.isPending} onClick={() => { deleteMut.reset(); setConfirmDelete(null) }}>
                      {t('hall.delete_no', lang)}
                    </button>
                    </div>
                    {deleteMut.isError && <p role="alert" className="text-xs text-red-700">{t('common.error', lang)}</p>}
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => {
                        if (!isDemo) api.touchAccount(acc.name).catch(() => {})
                        navigate(`/account/${encodeURIComponent(acc.name)}`)
                      }}
                    >
                      {t('hall.enter', lang)} →
                    </button>
                    {user && (
                      <a
                        href={appPath(clientReportPath(user, acc.name))}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-secondary text-xs inline-flex items-center gap-1"
                        title={t('hall.client_preview', lang)}
                      >
                        <ExternalLink size={14} aria-hidden />
                        {t('hall.client_preview', lang)}
                      </a>
                    )}
                    {!acc.is_house_account && !isDemo && (
                      <button
                        type="button"
                        className="btn-secondary px-3"
                        disabled={deleteMut.isPending}
                        onClick={() => { deleteMut.reset(); setConfirmDelete(acc.name) }}
                        aria-label={t('hall.delete', lang)}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ))}
          </div>
        </section>
      </div>
    </div>
  )
}
