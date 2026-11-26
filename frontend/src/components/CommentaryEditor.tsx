import { useEffect, useMemo, useRef, useState } from 'react'
import { Link2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/api'
import { t, type Lang } from '../lib/i18n'
import { appPath, sharedReportUrl } from '../lib/paths'

function commentaryExcerpt(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 110)
}

export function CommentaryEditor({
  account,
  reportPeriods,
  readOnly = false,
}: {
  account: string
  reportPeriods: Record<string, string>
  readOnly?: boolean
}) {
  const { prefs, user, isDemo } = useAuth()
  const lang = prefs.lang
  const qc = useQueryClient()
  const options = useMemo(() => Object.values(reportPeriods), [reportPeriods])
  const [rep, setRep] = useState(options[0] || '')
  const [html, setHtml] = useState('')
  const [confirmDel, setConfirmDel] = useState<string | null>(null)
  const editorRef = useRef<HTMLDivElement>(null)

  const { data: loaded } = useQuery({
    queryKey: ['commentary', account, rep, user, isDemo],
    queryFn: () => api.getCommentary(account, rep),
    enabled: !!rep,
  })

  const { data: archive = {} } = useQuery({
    queryKey: ['commentaries', account, user, isDemo],
    queryFn: () => api.listCommentaries(account),
  })
  const archiveEntries = useMemo(
    () => Object.entries(archive).sort(([a], [b]) => b.localeCompare(a, lang === 'zh' ? 'zh-CN' : 'en-US')),
    [archive, lang],
  )

  useEffect(() => {
    const next = loaded?.html || ''
    setHtml(next)
    if (editorRef.current && editorRef.current.innerHTML !== next) {
      editorRef.current.innerHTML = next
    }
  }, [loaded?.html, rep])

  useEffect(() => {
    if (!rep && options[0]) setRep(options[0])
  }, [options, rep])

  const save = useMutation({
    mutationFn: () => api.saveCommentary(account, rep, html),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['commentaries', account] })
      qc.invalidateQueries({ queryKey: ['admin', account] })
    },
  })

  const del = useMutation({
    mutationFn: (name: string) => api.deleteCommentary(account, name),
    onSuccess: () => {
      setConfirmDel(null)
      qc.invalidateQueries({ queryKey: ['commentaries', account] })
    },
  })

  const syncEditor = () => setHtml(editorRef.current?.innerHTML || '')
  const command = (name: string, value?: string) => {
    editorRef.current?.focus()
    document.execCommand(name, false, value)
    syncEditor()
  }
  const addLink = () => {
    const url = window.prompt(t('commentary.link_prompt', lang), 'https://')
    if (url && url !== 'https://') command('createLink', url)
  }

  const toolbarButton = (label: string, title: string, action: () => void, extra = '') => (
    <button
      type="button"
      className={`h-8 min-w-8 rounded-md px-2 text-sm text-stone-600 transition hover:bg-stone-100 hover:text-stone-900 ${extra}`}
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={action}
    >
      {label}
    </button>
  )

  return (
    <div className="card p-5 space-y-4">
      <h3 className="font-bold text-brand-700">{t('commentary.manage', lang)}</h3>
      {readOnly && <p className="text-xs text-stone-400">{t('demo.disabled', lang)}</p>}
      <select className="input" value={rep} onChange={(e) => setRep(e.target.value)}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm focus-within:border-brand-100 focus-within:ring-2 focus-within:ring-brand-100/70">
        <div className="flex flex-wrap items-center gap-0.5 border-b border-stone-100 bg-stone-50/80 px-2 py-1.5">
          {toolbarButton('H1', t('commentary.heading1', lang), () => !readOnly && command('formatBlock', 'h1'), 'font-semibold')}
          {toolbarButton('H2', t('commentary.heading2', lang), () => !readOnly && command('formatBlock', 'h2'), 'font-semibold')}
          <span className="mx-1 h-5 w-px bg-stone-200" />
          {toolbarButton('B', t('commentary.bold', lang), () => !readOnly && command('bold'), 'font-bold')}
          {toolbarButton('I', t('commentary.italic', lang), () => !readOnly && command('italic'), 'italic')}
          {toolbarButton('U', t('commentary.underline', lang), () => !readOnly && command('underline'), 'underline')}
          <span className="mx-1 h-5 w-px bg-stone-200" />
          {toolbarButton('• ≡', t('commentary.bullet_list', lang), () => !readOnly && command('insertUnorderedList'))}
          {toolbarButton('1. ≡', t('commentary.number_list', lang), () => !readOnly && command('insertOrderedList'))}
          {toolbarButton('❝', t('commentary.quote', lang), () => !readOnly && command('formatBlock', 'blockquote'))}
          {toolbarButton('↗', t('commentary.link', lang), () => !readOnly && addLink())}
          <select
            className="ml-1 h-8 rounded-md border-0 bg-transparent px-2 text-xs text-stone-500 outline-none hover:bg-stone-100"
            defaultValue=""
            onMouseDown={(e) => e.stopPropagation()}
            onChange={(e) => { if (!readOnly && e.target.value) command('fontName', e.target.value); e.target.value = '' }}
            title={t('commentary.font', lang)}
          >
            <option value="">{t('commentary.font', lang)}</option>
            <option value="Microsoft YaHei">微软雅黑</option>
            <option value="KaiTi">楷体</option>
            <option value="SimSun">宋体</option>
            <option value="SimHei">黑体</option>
            <option value="Times New Roman">Times</option>
          </select>
          <span className="mx-1 h-5 w-px bg-stone-200" />
          {toolbarButton('Tx', t('commentary.clear_format', lang), () => !readOnly && command('removeFormat'))}
        </div>
        <div
          ref={editorRef}
          className="notion-editor prose prose-sm max-w-none min-h-[320px] px-7 py-6 outline-none"
          contentEditable={!readOnly}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          data-placeholder={t('commentary.notion_placeholder', lang)}
          onInput={syncEditor}
        />
      </div>
      <button type="button" className="btn-primary" onClick={() => save.mutate()} disabled={readOnly || save.isPending || !rep}>
        {t('commentary.save', lang)}
      </button>
      <section className="border-t border-stone-100 pt-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h4 className="font-semibold text-stone-800">{t('commentary.archive', lang)}</h4>
            <p className="mt-0.5 text-xs text-stone-400">{t('commentary.archive_hint', lang)}</p>
          </div>
          <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-500">
            {t('commentary.archive_count', lang, { n: archiveEntries.length })}
          </span>
        </div>

        {archiveEntries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-stone-200 bg-stone-50/60 px-4 py-8 text-center text-sm text-stone-400">
            {t('commentary.archive_empty', lang)}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {archiveEntries.map(([name, txt]) => (
              <details key={name} className="group rounded-xl border border-stone-100 bg-white p-4 shadow-sm open:col-span-2 open:border-brand-100">
                <summary className="cursor-pointer list-none">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-stone-800">{name}</div>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-stone-400">
                        {commentaryExcerpt(txt) || t('commentary.empty', lang)}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-brand-600 group-open:hidden">{t('common.expand', lang)}</span>
                    <span className="hidden shrink-0 text-xs text-brand-600 group-open:inline">{t('common.collapse', lang)}</span>
                  </div>
                </summary>
                <div className="mt-4 border-t border-stone-100 pt-4">
                  <div className="notion-editor prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: txt }} />
                  {confirmDel === name ? (
                    <div className="flex gap-2 mt-4">
                      <button type="button" className="btn-primary text-xs" onClick={() => del.mutate(name)}>
                        {t('commentary.confirm_del', lang)}
                      </button>
                      <button type="button" className="btn-secondary text-xs" onClick={() => setConfirmDel(null)}>
                        {t('common.cancel', lang)}
                      </button>
                    </div>
                  ) : !readOnly ? (
                    <button type="button" className="text-xs text-red-600 mt-4" onClick={() => setConfirmDel(name)}>
                      {t('commentary.del', lang)}
                    </button>
                  ) : null}
                </div>
              </details>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

export function ReportLinkDisclosure({ account, lang }: { account: string; lang: Lang }) {
  const disclosure = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLElement>(null)

  useEffect(() => {
    const closeOnOutsidePress = (event: PointerEvent) => {
      const panel = disclosure.current
      if (panel?.open && !event.composedPath().includes(panel)) panel.open = false
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      const panel = disclosure.current
      if (event.key !== 'Escape' || event.defaultPrevented || !panel?.open) return
      event.preventDefault()
      panel.open = false
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', closeOnOutsidePress, true)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePress, true)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [])

  return (
    <details ref={disclosure} className="account-share">
      <summary ref={trigger} className="btn-secondary inline-flex items-center gap-1.5 text-xs">
        <Link2 size={14} aria-hidden /> {t('share.client_links', lang)}
      </summary>
      <div className="account-share-panel">
        <SharePanel account={account} lang={lang} />
      </div>
    </details>
  )
}

function SharePanel({ account, lang = 'zh' }: { account: string; lang?: Lang }) {
  const qc = useQueryClient()
  const queryKey = ['report-link', account]
  const [originalLink, setOriginalLink] = useState('')
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const status = useQuery({ queryKey, queryFn: () => api.reportLinkStatus(account), staleTime: 0 })
  const issue = useMutation({
    mutationFn: () => api.issueReportLink(account),
    onSuccess: ({ token }) => {
      setOriginalLink('')
      setCopied(false)
      setCopyFailed(false)
      qc.setQueryData(queryKey, { active: true, token })
    },
  })
  const revoke = useMutation({
    mutationFn: () => api.revokeReportLink(account),
    onSuccess: () => {
      setOriginalLink('')
      setCopied(false)
      setCopyFailed(false)
      qc.setQueryData(queryKey, { active: false })
    },
  })
  const restore = useMutation({
    mutationFn: async () => {
      const supplied = new URL(originalLink.trim())
      const path = supplied.pathname.replace(/\/$/, '')
      if (supplied.origin !== window.location.origin || !['/r', appPath('shared-report')].includes(path)) throw new Error()
      return api.restoreReportLink(account, supplied.hash.slice(1))
    },
    onSuccess: (link) => {
      setOriginalLink('')
      setCopied(false)
      setCopyFailed(false)
      qc.setQueryData(queryKey, link)
    },
  })
  const active = status.data?.active === true
  const url = status.data?.token ? sharedReportUrl(status.data.token) : ''
  const pending = issue.isPending || revoke.isPending || restore.isPending
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setCopyFailed(false)
    } catch {
      setCopyFailed(true)
    }
  }
  const generate = () => {
    if (!active || window.confirm(t('share.replace_confirm', lang))) {
      revoke.reset()
      issue.mutate()
    }
  }
  const disable = () => {
    if (window.confirm(t('share.revoke_confirm', lang))) {
      issue.reset()
      revoke.mutate()
    }
  }
  return (
    <div className="card p-4 space-y-3">
      <h3 className="font-semibold">{t('share.client_links', lang)}</h3>
      <p className="text-xs text-stone-500">{t('share.public_hint', lang)}</p>
      {(status.isPending || pending) && <p role="status" className="text-xs text-stone-500">{t('common.loading', lang)}</p>}
      {status.isError && (
        <button type="button" className="btn-secondary text-xs" onClick={() => void status.refetch()}>
          {t('common.retry', lang)}
        </button>
      )}
      {status.data && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary text-xs" disabled={pending} onClick={generate}>
            {t(active ? 'share.replace' : 'share.generate', lang)}
          </button>
          {active && (
            <button type="button" className="btn-secondary text-xs" disabled={pending} onClick={disable}>
              {t('share.revoke', lang)}
            </button>
          )}
        </div>
      )}
      {copied && <span className="sr-only" role="status">{t('share.copied', lang)}</span>}
      {active && url && (
        <div className="space-y-2">
          <a className="block rounded-lg bg-stone-50 p-2 text-xs text-brand-700 break-all hover:underline" href={url} target="_blank" rel="noreferrer">{url}</a>
          <button type="button" className="btn-secondary text-xs" disabled={pending} onClick={() => void copy()}>
            {t(copied ? 'share.copied' : 'share.copy', lang)}
          </button>
        </div>
      )}
      {active && !url && (
        <form className="space-y-2" onSubmit={(event) => {
          event.preventDefault()
          if (originalLink.trim() && !pending) restore.mutate()
        }}>
          <p className="text-xs text-stone-500">{t('share.active_hint', lang)}</p>
          <label className="block text-xs font-medium text-stone-700">
            {t('share.original_link', lang)}
            <input type="url" className="input mt-1" value={originalLink} disabled={pending}
              onChange={(event) => { restore.reset(); setOriginalLink(event.target.value) }} />
          </label>
          <button type="submit" className="btn-secondary text-xs" disabled={pending || !originalLink.trim()}>
            {t('share.restore', lang)}
          </button>
          {restore.isError && <p role="alert" className="text-xs text-red-700">{t('share.restore_error', lang)}</p>}
        </form>
      )}
      {(status.isError || issue.isError || revoke.isError || copyFailed) && (
        <p role="alert" className="text-sm text-red-700">{t('common.error', lang)}</p>
      )}
    </div>
  )
}
