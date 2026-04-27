'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, GitBranch, Link2, Loader2, RefreshCw, SearchCheck, X } from 'lucide-react'
import type { getKnowledgeAdminDashboard } from '@/lib/knowledge'

type Dashboard = Awaited<ReturnType<typeof getKnowledgeAdminDashboard>>
type Suggestion = Dashboard['suggestions'][number]

function formatDate(ts: number) {
  return new Date(ts * 1000).toLocaleString('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function suggestionLabel(type: string) {
  if (type === 'topic_mention') return '主题关联'
  if (type === 'source_link') return '来源归档'
  if (type === 'lint_missing_topic') return '缺少主题'
  if (type === 'lint_orphan_topic') return '孤立主题'
  if (type === 'lint_duplicate_topic') return '重复主题'
  return type
}

function SuggestionIcon({ type }: { type: string }) {
  if (type === 'source_link') return <Link2 className="h-3.5 w-3.5" />
  if (type.startsWith('lint_')) return <SearchCheck className="h-3.5 w-3.5" />
  return <GitBranch className="h-3.5 w-3.5" />
}

function payloadText(payload: Record<string, unknown>, key: string) {
  const value = payload[key]
  return typeof value === 'string' ? value : ''
}

function SuggestionCard({
  suggestion,
  busy,
  onApprove,
  onIgnore,
}: {
  suggestion: Suggestion
  busy: boolean
  onApprove: (id: number, payload?: Record<string, unknown>) => void
  onIgnore: (id: number) => void
}) {
  const [topicTitle, setTopicTitle] = useState(payloadText(suggestion.payload, 'topicTitle'))
  const [summary, setSummary] = useState(payloadText(suggestion.payload, 'summary'))
  const isTopicSuggestion = suggestion.type === 'topic_mention' || suggestion.type === 'lint_missing_topic'

  const approvePayload = isTopicSuggestion
    ? {
        topicTitle,
        topicSlug: payloadText(suggestion.payload, 'topicSlug'),
        summary,
      }
    : undefined

  return (
    <section className="rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--editor-accent)]/15 bg-[var(--editor-accent)]/8 px-2.5 py-1 text-xs font-medium text-[var(--editor-accent)]">
              <SuggestionIcon type={suggestion.type} />
              {suggestionLabel(suggestion.type)}
            </span>
            <span className="text-xs text-[var(--stone-gray)]">{formatDate(suggestion.created_at)}</span>
          </div>
          <h2 className="text-base font-semibold leading-snug text-[var(--editor-ink)]">
            {payloadText(suggestion.payload, 'postTitle') || payloadText(suggestion.payload, 'topicTitle') || payloadText(suggestion.payload, 'sourceUrl') || '待审核建议'}
          </h2>
          {payloadText(suggestion.payload, 'obsidianPath') && (
            <p className="mt-1 text-xs text-[var(--stone-gray)]">{payloadText(suggestion.payload, 'obsidianPath')}</p>
          )}
          {payloadText(suggestion.payload, 'sourceUrl') && (
            <p className="mt-1 break-all text-xs text-[var(--editor-muted)]">{payloadText(suggestion.payload, 'sourceUrl')}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onIgnore(suggestion.id)}
            disabled={busy}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--editor-line)] text-[var(--stone-gray)] transition hover:bg-[var(--editor-soft)] hover:text-[var(--editor-ink)] disabled:opacity-50"
            title="忽略"
          >
            <X className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onApprove(suggestion.id, approvePayload)}
            disabled={busy}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--editor-accent)] px-3 text-sm font-medium text-white transition hover:brightness-105 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            确认
          </button>
        </div>
      </div>

      {isTopicSuggestion && (
        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,220px)_1fr]">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">主题名称</span>
            <input
              value={topicTitle}
              onChange={(event) => setTopicTitle(event.target.value)}
              className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">主题摘要</span>
            <input
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              placeholder="可选：给公开主题页补一句说明"
              className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
            />
          </label>
        </div>
      )}
    </section>
  )
}

export function KnowledgeManager({ initialDashboard }: { initialDashboard: Dashboard }) {
  const [busyId, setBusyId] = useState<number | 'lint' | null>(null)
  const [message, setMessage] = useState('')
  const router = useRouter()

  const stats = useMemo(() => [
    { label: '公开主题', value: initialDashboard.stats.topics },
    { label: '待审核', value: initialDashboard.stats.pending },
    { label: '来源记录', value: initialDashboard.stats.sources },
    { label: '知识关系', value: initialDashboard.stats.relations },
  ], [initialDashboard.stats])

  const mutate = async (body: Record<string, unknown>, busy: number | 'lint') => {
    setBusyId(busy)
    setMessage('')
    try {
      const res = await fetch('/api/admin/knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({})) as { error?: string; created?: number }
      if (!res.ok) throw new Error(data.error || '操作失败')
      setMessage(body.action === 'lint' ? `检查完成，生成 ${data.created || 0} 条建议` : '已更新知识维护队列')
      router.refresh()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '操作失败')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-7">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-[var(--stone-gray)]">Knowledge Garden</p>
          <h1
            className="mt-1 text-3xl font-semibold tracking-tight text-[var(--editor-ink)]"
            style={{ fontFamily: 'Georgia, "Noto Serif SC", serif', fontWeight: 500 }}
          >
            知识维护
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--editor-muted)]">
            从 Obsidian 发布和文章内容中沉淀主题、来源与关系。确认后的主题会公开展示，来源和维护日志默认留在后台。
          </p>
        </div>
        <button
          type="button"
          onClick={() => mutate({ action: 'lint' }, 'lint')}
          disabled={busyId === 'lint'}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--editor-line)] bg-[var(--editor-panel)] px-4 py-2 text-sm font-medium text-[var(--editor-ink)] transition hover:border-[var(--editor-accent)]/35 hover:text-[var(--editor-accent)] disabled:opacity-50"
        >
          {busyId === 'lint' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          健康检查
        </button>
      </header>

      <div className="grid gap-3 sm:grid-cols-4">
        {stats.map((item) => (
          <div key={item.label} className="rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)] px-4 py-3">
            <div className="text-2xl font-semibold text-[var(--editor-ink)]">{item.value}</div>
            <div className="mt-1 text-xs text-[var(--stone-gray)]">{item.label}</div>
          </div>
        ))}
      </div>

      {message && (
        <div className="rounded-lg border border-[var(--editor-line)] bg-[var(--editor-panel)] px-4 py-2 text-sm text-[var(--editor-muted)]">
          {message}
        </div>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-[var(--editor-ink)]">待审核建议</h2>
          <span className="text-xs text-[var(--stone-gray)]">{initialDashboard.suggestions.length} 条</span>
        </div>
        {initialDashboard.suggestions.length > 0 ? (
          <div className="space-y-3">
            {initialDashboard.suggestions.map((suggestion) => (
              <SuggestionCard
                key={suggestion.id}
                suggestion={suggestion}
                busy={busyId === suggestion.id}
                onApprove={(id, payload) => mutate({ action: 'approve', id, payload }, id)}
                onIgnore={(id) => mutate({ action: 'ignore', id }, id)}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[var(--editor-line)] px-6 py-12 text-center">
            <p className="text-sm text-[var(--editor-muted)]">当前没有待审核建议。发布含有 Obsidian `[[wikilink]]` 的文章，或运行健康检查。</p>
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold text-[var(--editor-ink)]">维护日志</h2>
        <div className="rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)]">
          {initialDashboard.events.length > 0 ? (
            initialDashboard.events.map((event) => (
              <div key={event.id} className="flex items-center justify-between gap-4 border-b border-[var(--editor-line)] px-4 py-3 last:border-b-0">
                <div>
                  <div className="text-sm font-medium text-[var(--editor-ink)]">{event.event_type}</div>
                  <div className="text-xs text-[var(--stone-gray)]">{event.target_type || 'system'} {event.target_id || ''}</div>
                </div>
                <time className="shrink-0 text-xs text-[var(--stone-gray)]">{formatDate(event.created_at)}</time>
              </div>
            ))
          ) : (
            <div className="px-4 py-8 text-center text-sm text-[var(--editor-muted)]">暂无维护日志</div>
          )}
        </div>
      </section>
    </div>
  )
}
