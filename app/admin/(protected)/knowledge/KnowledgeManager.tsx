'use client'

import { FormEvent, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  BookOpen,
  Bot,
  Check,
  Database,
  Eye,
  EyeOff,
  Filter,
  FilePlus,
  GitBranch,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  Save,
  SearchCheck,
  Sparkles,
  X,
} from 'lucide-react'
import { useToast } from '@/components/Toast'
import type {
  getKnowledgeAdminDashboard,
  KnowledgeSuggestionFilters,
  KnowledgeSuggestionType,
  KnowledgeTopicRelationType,
} from '@/lib/knowledge'
import type { KnowledgeAiSettings } from '@/lib/knowledge-ai'

type Dashboard = Awaited<ReturnType<typeof getKnowledgeAdminDashboard>>
type Suggestion = Dashboard['suggestions'][number]
type Topic = Dashboard['topics'][number]
type Source = Dashboard['sources'][number]
type Relation = Dashboard['relations'][number]
type DuplicateRelation = Dashboard['duplicateRelations'][number]
type TabKey = 'suggestions' | 'topics' | 'sources' | 'relations'

const suggestionTypeOptions: Array<{ value: KnowledgeSuggestionType | 'all'; label: string }> = [
  { value: 'all', label: '全部建议' },
  { value: 'topic_mention', label: '主题关联' },
  { value: 'source_link', label: '来源归档' },
  { value: 'lint_missing_topic', label: '缺少主题' },
  { value: 'lint_orphan_topic', label: '孤立主题' },
  { value: 'lint_duplicate_topic', label: '重复主题' },
  { value: 'lint_thin_summary', label: '摘要过薄' },
  { value: 'lint_missing_source', label: '缺少来源' },
  { value: 'lint_missing_concept', label: '重要概念未建页' },
  { value: 'lint_potential_contradiction', label: '潜在矛盾' },
  { value: 'lint_stale_summary', label: '陈旧摘要' },
]

const relationTypeOptions: Array<{ value: KnowledgeTopicRelationType; label: string; hint: string }> = [
  { value: 'mentions', label: '提及', hint: '文章连接到这个主题' },
  { value: 'supports', label: '支持', hint: '文章为主题提供证据' },
  { value: 'contradicts', label: '反驳', hint: '文章挑战或修正主题' },
  { value: 'related', label: '相关', hint: '文章与主题有间接关系' },
]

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
  if (type === 'lint_thin_summary') return '摘要过薄'
  if (type === 'lint_missing_source') return '缺少来源'
  if (type === 'lint_missing_concept') return '重要概念未建页'
  if (type === 'lint_potential_contradiction') return '潜在矛盾'
  if (type === 'lint_stale_summary') return '陈旧摘要'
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

function payloadNumber(payload: Record<string, unknown>, key: string) {
  const value = payload[key]
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : null
}

function payloadStringArray(payload: Record<string, unknown>, key: string) {
  const value = payload[key]
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function payloadTopicItems(payload: Record<string, unknown>) {
  const value = payload.topics
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const topic = item as Record<string, unknown>
    const title = typeof topic.title === 'string' ? topic.title : ''
    const slug = typeof topic.slug === 'string' ? topic.slug : ''
    const id = Number(topic.id || 0)
    const postCount = Number(topic.postCount || 0)
    return title && slug ? [{ id: Number.isFinite(id) ? id : 0, title, slug, postCount: Number.isFinite(postCount) ? postCount : 0 }] : []
  })
}

function normalizeRelationType(value: string): KnowledgeTopicRelationType {
  return relationTypeOptions.some((option) => option.value === value)
    ? value as KnowledgeTopicRelationType
    : 'mentions'
}

function relationLabel(type: string) {
  return relationTypeOptions.find((option) => option.value === type)?.label || '提及'
}

function qualityLabel(level: string) {
  if (level === 'high') return '质量高'
  if (level === 'medium') return '需复核'
  if (level === 'low') return '谨慎确认'
  return '未评分'
}

function qualityClass(level: string) {
  if (level === 'high') return 'border-emerald-500/15 bg-emerald-500/10 text-emerald-700'
  if (level === 'medium') return 'border-amber-500/15 bg-amber-500/10 text-amber-700'
  if (level === 'low') return 'border-rose-500/15 bg-rose-500/10 text-rose-700'
  return 'border-[var(--editor-line)] bg-[var(--editor-soft)] text-[var(--editor-muted)]'
}

function qualityFlagLabel(flag: string) {
  if (flag === 'missing_confidence') return '缺少置信度'
  if (flag === 'low_confidence') return '置信度低'
  if (flag === 'missing_evidence') return '缺少证据'
  if (flag === 'missing_reason') return '缺少理由'
  if (flag === 'thin_summary') return '摘要偏薄'
  return flag
}

function lintDescription(suggestion: Suggestion) {
  const postCount = payloadNumber(suggestion.payload, 'postCount')
  if (suggestion.type === 'lint_orphan_topic') {
    return '这个公开主题还没有公开文章关系。可以检查是否需要补充关系，或先设为私有。'
  }
  if (suggestion.type === 'lint_duplicate_topic') {
    return '这些公开主题标题归一化后相同。建议后续合并重复主题，或保留一个主主题。'
  }
  if (suggestion.type === 'lint_thin_summary') {
    return `这个公开主题已有 ${postCount || 0} 篇文章，但摘要为空或少于 20 字。建议补写更稳定的主题摘要。`
  }
  if (suggestion.type === 'lint_missing_source') {
    return '这篇公开文章还没有来源记录。建议通过 Obsidian / Clipper 重新发布，或补充可信来源。'
  }
  if (suggestion.type === 'lint_missing_concept') {
    return 'AI 认为这篇文章里有值得沉淀为长期主题页的重要概念。确认后会创建主题并关联文章。'
  }
  if (suggestion.type === 'lint_potential_contradiction') {
    return 'AI 认为这个主题下可能存在互相冲突或需要修正的说法。请人工复核证据后决定是否调整主题或关系。'
  }
  if (suggestion.type === 'lint_stale_summary') {
    return 'AI 认为这个主题摘要可能已经被新文章补充或修正。请人工比较当前摘要和建议摘要。'
  }
  return ''
}

function parseTags(value: string) {
  return value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 12)
}

function AiMaintenancePanel({
  settings,
  busyId,
  onMutate,
}: {
  settings: KnowledgeAiSettings
  busyId: number | string | null
  onMutate: (body: Record<string, unknown>, busy: number | string, successMessage: string) => Promise<void>
}) {
  const [profileId, setProfileId] = useState(settings.profileId ? String(settings.profileId) : '')
  const [autoEnabled, setAutoEnabled] = useState(settings.autoEnabled)
  const [autoDailyLimit, setAutoDailyLimit] = useState(String(settings.autoDailyLimit))
  const [autoRetryCount, setAutoRetryCount] = useState(String(settings.autoRetryCount))
  const normalizedDailyLimit = Math.max(1, Math.min(200, Number(autoDailyLimit || 20)))
  const normalizedRetryCount = Math.max(0, Math.min(3, Number(autoRetryCount || 1)))

  return (
    <section className="rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)] p-4 sm:p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-[var(--editor-accent)]/8 px-2.5 py-1 text-xs font-medium text-[var(--editor-accent)]">
            <Bot className="h-3.5 w-3.5" />
            AI 维护设置
          </div>
          <h2 className="text-lg font-semibold text-[var(--editor-ink)]">知识维护模型</h2>
          <p className="mt-1 text-sm leading-6 text-[var(--editor-muted)]">
            当前使用：{settings.activeProfile ? `${settings.activeProfile.name} · ${settings.activeProfile.model}` : '尚未配置 AI 模型'}
          </p>
          <p className="mt-1 text-sm leading-6 text-[var(--editor-muted)]">
            自动触发：{autoEnabled ? `已开启，24 小时最多 ${normalizedDailyLimit} 次` : '默认关闭，仅手动生成'}
          </p>
        </div>
        <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(220px,1fr)_auto] lg:w-[520px]">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">模型配置</span>
            <select
              value={profileId}
              onChange={(event) => setProfileId(event.target.value)}
              className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
            >
              <option value="">使用全局默认模型</option>
              {settings.profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name} · {profile.provider_name || profile.provider} · {profile.model}{profile.is_default ? '（默认）' : ''}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => onMutate({
              action: 'update_ai_settings',
              profileId: profileId ? Number(profileId) : null,
              autoEnabled,
              autoDailyLimit: normalizedDailyLimit,
              autoRetryCount: normalizedRetryCount,
            }, 'ai-settings', 'AI 维护模型已保存')}
            disabled={busyId === 'ai-settings'}
            className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-lg bg-[var(--editor-ink)] px-4 text-sm font-medium text-white transition hover:brightness-110 disabled:opacity-50"
          >
            {busyId === 'ai-settings' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            保存
          </button>
        </div>
      </div>
      <div className="mt-4 grid gap-3 rounded-lg bg-[var(--editor-soft)] p-3 md:grid-cols-[minmax(180px,1fr)_minmax(120px,160px)_minmax(120px,160px)]">
        <label className="inline-flex min-h-10 items-center gap-2 text-sm text-[var(--editor-muted)]">
          <input
            type="checkbox"
            checked={autoEnabled}
            onChange={(event) => setAutoEnabled(event.target.checked)}
            className="h-4 w-4 accent-[var(--editor-accent)]"
          />
          发布含知识元数据的文章后自动生成 AI 建议
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">24 小时上限</span>
          <input
            inputMode="numeric"
            value={autoDailyLimit}
            onChange={(event) => setAutoDailyLimit(event.target.value.replace(/[^\d]/g, ''))}
            className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">失败重试</span>
          <select
            value={String(normalizedRetryCount)}
            onChange={(event) => setAutoRetryCount(event.target.value)}
            className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
          >
            <option value="0">不重试</option>
            <option value="1">重试 1 次</option>
            <option value="2">重试 2 次</option>
            <option value="3">重试 3 次</option>
          </select>
        </label>
      </div>
      {settings.profiles.length === 0 && (
        <p className="mt-3 rounded-lg bg-[var(--editor-soft)] px-3 py-2 text-xs text-[var(--editor-muted)]">
          还没有 AI provider profile。请先到后台设置里添加 AI 供应商配置。
        </p>
      )}
    </section>
  )
}

function GenerateAiSuggestionsBar({
  busyId,
  disabled,
  onMutate,
}: {
  busyId: number | string | null
  disabled: boolean
  onMutate: (body: Record<string, unknown>, busy: number | string, successMessage: string) => Promise<void>
}) {
  const [postId, setPostId] = useState('')
  const [limit, setLimit] = useState('5')
  const busy = busyId === 'ai-generate'

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onMutate({
          action: 'generate_ai_suggestions',
          postId: postId ? Number(postId) : undefined,
          limit: Number(limit),
        }, 'ai-generate', 'AI 建议已生成')
      }}
      className="mb-4 flex flex-col gap-3 rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)] p-4 lg:flex-row lg:items-end"
    >
      <div className="min-w-0 flex-1">
        <label className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">单篇文章 ID</label>
        <input
          inputMode="numeric"
          value={postId}
          onChange={(event) => setPostId(event.target.value.replace(/[^\d]/g, ''))}
          placeholder="留空则处理最近文章"
          className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
        />
      </div>
      <div className="min-w-0 lg:w-40">
        <label className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">最近文章数</label>
        <select
          value={limit}
          onChange={(event) => setLimit(event.target.value)}
          disabled={Boolean(postId)}
          className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)] disabled:opacity-50"
        >
          <option value="1">1 篇</option>
          <option value="3">3 篇</option>
          <option value="5">5 篇</option>
          <option value="10">10 篇</option>
        </select>
      </div>
      <button
        type="submit"
        disabled={busy || disabled}
        className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[var(--editor-accent)] px-4 text-sm font-medium text-white transition hover:brightness-105 disabled:opacity-50"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        生成 AI 建议
      </button>
    </form>
  )
}

function SemanticLintBar({
  busyId,
  disabled,
  onMutate,
}: {
  busyId: number | string | null
  disabled: boolean
  onMutate: (body: Record<string, unknown>, busy: number | string, successMessage: string) => Promise<void>
}) {
  const [limit, setLimit] = useState('10')
  const busy = busyId === 'semantic-lint'

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onMutate({
          action: 'generate_semantic_lint',
          limit: Number(limit),
        }, 'semantic-lint', 'AI 语义检查已完成')
      }}
      className="mb-4 flex flex-col gap-3 rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)] p-4 lg:flex-row lg:items-end"
    >
      <div className="min-w-0 flex-1">
        <div className="mb-1 text-xs font-medium text-[var(--stone-gray)]">AI 语义健康检查</div>
        <p className="text-sm leading-6 text-[var(--editor-muted)]">
          扫描最近公开文章和现有主题，生成潜在矛盾、陈旧摘要、重要概念未建页建议。
        </p>
      </div>
      <div className="min-w-0 lg:w-40">
        <label className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">最近文章数</label>
        <select
          value={limit}
          onChange={(event) => setLimit(event.target.value)}
          className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
        >
          <option value="3">3 篇</option>
          <option value="5">5 篇</option>
          <option value="10">10 篇</option>
        </select>
      </div>
      <button
        type="submit"
        disabled={busy || disabled}
        className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[var(--editor-ink)] px-4 text-sm font-medium text-white transition hover:brightness-110 disabled:opacity-50"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <SearchCheck className="h-4 w-4" />}
        运行语义检查
      </button>
    </form>
  )
}

function QueryCapturePanel({
  busyId,
  onMutate,
}: {
  busyId: number | string | null
  onMutate: (body: Record<string, unknown>, busy: number | string, successMessage: string) => Promise<void>
}) {
  const [mode, setMode] = useState<'topic_suggestion' | 'draft_post'>('topic_suggestion')
  const [query, setQuery] = useState('')
  const [topicTitle, setTopicTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [conclusion, setConclusion] = useState('')
  const busy = busyId === 'query-capture'

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onMutate({
          action: 'capture_query',
          mode,
          query,
          topicTitle,
          notes,
          conclusion,
        }, 'query-capture', mode === 'draft_post' ? '查询已沉淀为草稿' : '查询已沉淀为主题建议')
      }}
      className="mb-4 rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)] p-4"
    >
      <div className="mb-3 flex flex-col gap-3 lg:flex-row lg:items-end">
        <div className="min-w-0 flex-1">
          <div className="mb-1 text-xs font-medium text-[var(--stone-gray)]">查询沉淀</div>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="这次查询、问题或整理线索"
            className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
          />
        </div>
        <div className="min-w-0 lg:w-48">
          <label className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">沉淀方式</label>
          <select
            value={mode}
            onChange={(event) => setMode(event.target.value === 'draft_post' ? 'draft_post' : 'topic_suggestion')}
            className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
          >
            <option value="topic_suggestion">主题建议</option>
            <option value="draft_post">文章草稿</option>
          </select>
        </div>
        <button
          type="submit"
          disabled={busy || !query.trim()}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[var(--editor-ink)] px-4 text-sm font-medium text-white transition hover:brightness-110 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FilePlus className="h-4 w-4" />}
          沉淀
        </button>
      </div>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,220px)_1fr_1fr]">
        <input
          value={topicTitle}
          onChange={(event) => setTopicTitle(event.target.value)}
          placeholder="主题/草稿标题，可留空"
          className="rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
        />
        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={2}
          placeholder="笔记或上下文"
          className="resize-y rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
        />
        <textarea
          value={conclusion}
          onChange={(event) => setConclusion(event.target.value)}
          rows={2}
          placeholder="初步结论或可沉淀摘要"
          className="resize-y rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
        />
      </div>
    </form>
  )
}

function FilterBar({
  filters,
  onApply,
}: {
  filters: KnowledgeSuggestionFilters
  onApply: (filters: KnowledgeSuggestionFilters) => void
}) {
  const [type, setType] = useState<KnowledgeSuggestionType | 'all'>(filters.type || 'all')
  const [postId, setPostId] = useState(filters.postId ? String(filters.postId) : '')
  const [obsidianOnly, setObsidianOnly] = useState(filters.source === 'obsidian')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const nextPostId = Number(postId || 0)
    onApply({
      type,
      postId: nextPostId > 0 ? nextPostId : undefined,
      source: obsidianOnly ? 'obsidian' : 'all',
    })
  }

  return (
    <form onSubmit={submit} className="mb-4 flex flex-col gap-3 rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)] p-4 lg:flex-row lg:items-end">
      <div className="min-w-0 flex-1">
        <label className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">建议类型</label>
        <select
          value={type}
          onChange={(event) => setType(event.target.value as KnowledgeSuggestionType | 'all')}
          className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
        >
          {suggestionTypeOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </div>
      <div className="min-w-0 flex-1">
        <label className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">文章 ID</label>
        <input
          inputMode="numeric"
          value={postId}
          onChange={(event) => setPostId(event.target.value.replace(/[^\d]/g, ''))}
          placeholder="留空查看全部"
          className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
        />
      </div>
      <label className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 text-sm text-[var(--editor-muted)]">
        <input
          type="checkbox"
          checked={obsidianOnly}
          onChange={(event) => setObsidianOnly(event.target.checked)}
          className="h-4 w-4 accent-[var(--editor-accent)]"
        />
        只看 Obsidian 导入
      </label>
      <button
        type="submit"
        className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[var(--editor-ink)] px-4 text-sm font-medium text-white transition hover:brightness-110"
      >
        <Filter className="h-4 w-4" />
        筛选
      </button>
    </form>
  )
}

function SuggestionCard({
  suggestion,
  busy,
  onApprove,
  onIgnore,
  onMergeTopics,
}: {
  suggestion: Suggestion
  busy: boolean
  onApprove: (id: number, payload?: Record<string, unknown>) => void
  onIgnore: (id: number) => void
  onMergeTopics: (suggestion: Suggestion, canonicalTopicId: number, duplicateTopicIds: number[]) => void
}) {
  const [topicTitle, setTopicTitle] = useState(payloadText(suggestion.payload, 'topicTitle'))
  const [summary, setSummary] = useState(payloadText(suggestion.payload, 'summary'))
  const [tags, setTags] = useState(payloadStringArray(suggestion.payload, 'tags').join(', '))
  const [relationType, setRelationType] = useState<KnowledgeTopicRelationType>(
    normalizeRelationType(payloadText(suggestion.payload, 'relationType')),
  )
  const isTopicSuggestion = suggestion.type === 'topic_mention' || suggestion.type === 'lint_missing_topic' || suggestion.type === 'lint_missing_concept'
  const aiReason = payloadText(suggestion.payload, 'aiReason')
  const evidence = payloadText(suggestion.payload, 'evidence')
  const model = payloadText(suggestion.payload, 'model')
  const modelProfileName = payloadText(suggestion.payload, 'modelProfileName')
  const confidence = payloadNumber(suggestion.payload, 'confidence')
  const qualityScore = payloadNumber(suggestion.payload, 'qualityScore')
  const qualityLevel = payloadText(suggestion.payload, 'qualityLevel')
  const qualityFlags = payloadStringArray(suggestion.payload, 'qualityFlags')
  const lintText = lintDescription(suggestion)
  const duplicateTopics = payloadTopicItems(suggestion.payload)
  const claim = payloadText(suggestion.payload, 'claim')
  const currentSummary = payloadText(suggestion.payload, 'currentSummary')
  const suggestedSummary = payloadText(suggestion.payload, 'suggestedSummary')
  const [canonicalTopicId, setCanonicalTopicId] = useState(duplicateTopics[0]?.id || 0)

  const approvePayload = isTopicSuggestion
    ? {
        topicTitle,
        topicSlug: payloadText(suggestion.payload, 'topicSlug'),
        summary,
        tags: parseTags(tags),
        evidence,
        relationType,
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
            {isTopicSuggestion && (
              <span className="inline-flex items-center rounded-full bg-[var(--editor-soft)] px-2.5 py-1 text-xs font-medium text-[var(--editor-muted)]">
                {relationLabel(relationType)}
              </span>
            )}
            {qualityScore !== null && (
              <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium ${qualityClass(qualityLevel)}`}>
                {qualityLabel(qualityLevel)} · {Math.round(qualityScore * 100)}%
              </span>
            )}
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
          {payloadText(suggestion.payload, 'postSlug') && (
            <p className="mt-1 font-mono text-xs text-[var(--stone-gray)]">/{payloadText(suggestion.payload, 'postSlug')}</p>
          )}
          {payloadText(suggestion.payload, 'topicSlug') && !isTopicSuggestion && (
            <p className="mt-1 font-mono text-xs text-[var(--stone-gray)]">/topics/{payloadText(suggestion.payload, 'topicSlug')}</p>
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

      {lintText && (
        <div className="mt-4 rounded-lg bg-[var(--editor-soft)] px-3 py-3 text-sm leading-6 text-[var(--editor-muted)]">
          <p>{lintText}</p>
          {duplicateTopics.length > 0 && (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap gap-2">
                {duplicateTopics.map((topic) => (
                  <a
                    key={topic.slug}
                    href={`/topics/${topic.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-full border border-[var(--editor-line)] bg-[var(--background)] px-2.5 py-1 text-xs text-[var(--editor-muted)] transition hover:border-[var(--editor-accent)]/35 hover:text-[var(--editor-accent)]"
                  >
                    {topic.title} · {topic.postCount} 篇
                  </a>
                ))}
              </div>
              {suggestion.type === 'lint_duplicate_topic' && duplicateTopics.some((topic) => topic.id > 0) && (
                <div className="flex flex-col gap-2 rounded-lg bg-[var(--background)] p-3 sm:flex-row sm:items-end">
                  <label className="min-w-0 flex-1">
                    <span className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">保留为主主题</span>
                    <select
                      value={String(canonicalTopicId)}
                      onChange={(event) => setCanonicalTopicId(Number(event.target.value))}
                      className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
                    >
                      {duplicateTopics.filter((topic) => topic.id > 0).map((topic) => (
                        <option key={topic.id} value={topic.id}>{topic.title}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => onMergeTopics(
                      suggestion,
                      canonicalTopicId,
                      duplicateTopics.map((topic) => topic.id).filter((id) => id > 0 && id !== canonicalTopicId),
                    )}
                    disabled={busy || !canonicalTopicId}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[var(--editor-ink)] px-3 text-sm font-medium text-white transition hover:brightness-110 disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    合并重复主题
                  </button>
                </div>
              )}
            </div>
          )}
          {claim && (
            <p className="mt-3 rounded-lg bg-[var(--background)] px-3 py-2 text-xs leading-5 text-[var(--editor-muted)]">
              可能冲突说法：{claim}
            </p>
          )}
          {(currentSummary || suggestedSummary) && (
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              <p className="rounded-lg bg-[var(--background)] px-3 py-2 text-xs leading-5 text-[var(--editor-muted)]">
                当前摘要：{currentSummary || '无'}
              </p>
              <p className="rounded-lg bg-[var(--background)] px-3 py-2 text-xs leading-5 text-[var(--editor-muted)]">
                建议摘要：{suggestedSummary || '无'}
              </p>
            </div>
          )}
        </div>
      )}

      {isTopicSuggestion && (
        <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,190px)_minmax(0,160px)_1fr_minmax(0,190px)]">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">主题名称</span>
            <input
              value={topicTitle}
              onChange={(event) => setTopicTitle(event.target.value)}
              className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">关系类型</span>
            <select
              value={relationType}
              onChange={(event) => setRelationType(normalizeRelationType(event.target.value))}
              className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
            >
              {relationTypeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} · {option.hint}
                </option>
              ))}
            </select>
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
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">标签</span>
            <input
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder="用英文逗号分隔"
              className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
            />
          </label>
        </div>
      )}

      {(aiReason || evidence || model || qualityScore !== null) && (
        <div className="mt-4 grid gap-3 rounded-lg bg-[var(--editor-soft)] px-3 py-3 text-xs text-[var(--editor-muted)] sm:grid-cols-4">
          {aiReason && (
            <div>
              <div className="mb-1 font-medium text-[var(--editor-ink)]">AI 理由</div>
              <p className="line-clamp-3 leading-5">{aiReason}</p>
            </div>
          )}
          {evidence && (
            <div>
              <div className="mb-1 font-medium text-[var(--editor-ink)]">证据片段</div>
              <p className="line-clamp-3 leading-5">{evidence}</p>
            </div>
          )}
          {(model || confidence !== null) && (
            <div>
              <div className="mb-1 font-medium text-[var(--editor-ink)]">模型与置信度</div>
              <p className="line-clamp-2 leading-5">{modelProfileName || model || 'AI 模型'}</p>
              {confidence !== null && <p className="mt-1 tabular-nums">{Math.round(confidence * 100)}%</p>}
            </div>
          )}
          {qualityScore !== null && (
            <div>
              <div className="mb-1 font-medium text-[var(--editor-ink)]">建议质量</div>
              <p className="tabular-nums">{qualityLabel(qualityLevel)} · {Math.round(qualityScore * 100)}%</p>
              {qualityFlags.length > 0 && (
                <p className="mt-1 line-clamp-2 leading-5">
                  {qualityFlags.map(qualityFlagLabel).join('、')}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function TopicRow({
  topic,
  busy,
  onSave,
}: {
  topic: Topic
  busy: boolean
  onSave: (topic: Topic, values: { title: string; slug: string; summary: string; tags: string; isPublic: boolean }) => void
}) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(topic.title)
  const [slug, setSlug] = useState(topic.slug)
  const [summary, setSummary] = useState(topic.summary || '')
  const [tags, setTags] = useState(topic.tags.join(', '))
  const [isPublic, setIsPublic] = useState(Boolean(topic.is_public))

  const reset = () => {
    setTitle(topic.title)
    setSlug(topic.slug)
    setSummary(topic.summary || '')
    setTags(topic.tags.join(', '))
    setIsPublic(Boolean(topic.is_public))
    setEditing(false)
  }

  return (
    <div className="grid gap-3 border-b border-[var(--editor-line)] px-4 py-4 last:border-b-0 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] lg:items-start">
      <div className="min-w-0">
        {editing ? (
          <div className="space-y-2">
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm font-medium text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
            />
            <input
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
              className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 font-mono text-xs text-[var(--editor-muted)] outline-none focus:border-[var(--editor-accent)]"
            />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-[var(--editor-ink)]">{topic.title}</h3>
              <span className={`rounded-full px-2 py-0.5 text-xs ${topic.is_public ? 'bg-emerald-500/10 text-emerald-600' : 'bg-[var(--editor-soft)] text-[var(--stone-gray)]'}`}>
                {topic.is_public ? '公开' : '私有'}
              </span>
            </div>
            <p className="mt-1 break-all font-mono text-xs text-[var(--stone-gray)]">/topics/{topic.slug}</p>
          </>
        )}
      </div>

      <div className="min-w-0">
        {editing ? (
          <div className="space-y-2">
            <textarea
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              rows={2}
              placeholder="主题摘要"
              className="w-full resize-y rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
            />
            <input
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder="标签，用英文逗号分隔"
              className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
            />
            <label className="inline-flex items-center gap-2 text-sm text-[var(--editor-muted)]">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(event) => setIsPublic(event.target.checked)}
                className="h-4 w-4 accent-[var(--editor-accent)]"
              />
              公开展示
            </label>
          </div>
        ) : (
          <>
            <p className="line-clamp-2 text-sm leading-6 text-[var(--editor-muted)]">{topic.summary || '暂无摘要'}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="rounded-full bg-[var(--editor-soft)] px-2 py-0.5 text-xs text-[var(--stone-gray)]">{topic.post_count} 篇文章</span>
              {topic.tags.map((tag) => (
                <span key={tag} className="rounded-full bg-[var(--editor-accent)]/8 px-2 py-0.5 text-xs text-[var(--editor-accent)]">{tag}</span>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="flex items-center justify-end gap-2">
        {editing ? (
          <>
            <button
              type="button"
              onClick={() => onSave(topic, { title, slug, summary, tags, isPublic })}
              disabled={busy || !title.trim() || !slug.trim()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--editor-ink)] px-3 text-xs font-medium text-white transition hover:brightness-110 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              保存
            </button>
            <button type="button" onClick={reset} className="inline-flex h-8 items-center rounded-lg px-3 text-xs text-[var(--stone-gray)] hover:bg-[var(--editor-soft)]">
              取消
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--editor-line)] px-3 text-xs text-[var(--editor-muted)] transition hover:border-[var(--editor-accent)]/35 hover:text-[var(--editor-accent)]"
          >
            <Pencil className="h-3.5 w-3.5" />
            编辑
          </button>
        )}
      </div>
    </div>
  )
}

function SourceRow({
  source,
  busy,
  onToggle,
}: {
  source: Source
  busy: boolean
  onToggle: (source: Source) => void
}) {
  const frontmatterPreview = Object.keys(source.frontmatter).length > 0
    ? JSON.stringify(source.frontmatter)
    : ''

  return (
    <div className="grid gap-3 border-b border-[var(--editor-line)] px-4 py-4 last:border-b-0 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] lg:items-start">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="truncate text-sm font-semibold text-[var(--editor-ink)]">{source.title || source.post_title || '未命名来源'}</h3>
          <span className={`rounded-full px-2 py-0.5 text-xs ${source.visibility === 'public' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-[var(--editor-soft)] text-[var(--stone-gray)]'}`}>
            {source.visibility === 'public' ? '公开' : '私有'}
          </span>
        </div>
        {source.url && (
          <a href={source.url} target="_blank" rel="noreferrer" className="mt-1 block break-all text-xs text-[var(--editor-accent)] hover:underline">
            {source.url}
          </a>
        )}
        {source.obsidian_path && (
          <p className="mt-1 break-all font-mono text-xs text-[var(--stone-gray)]">{source.obsidian_path}</p>
        )}
        {source.post_slug && (
          <a href={`/${source.post_slug}`} target="_blank" rel="noreferrer" className="mt-2 inline-flex text-xs text-[var(--editor-muted)] hover:text-[var(--editor-accent)]">
            关联文章：{source.post_title || source.post_slug}
          </a>
        )}
      </div>

      <div className="min-w-0 space-y-2 text-xs text-[var(--editor-muted)]">
        {frontmatterPreview ? (
          <p className="line-clamp-2 break-all rounded-lg bg-[var(--editor-soft)] px-3 py-2 font-mono">{frontmatterPreview}</p>
        ) : (
          <p className="rounded-lg bg-[var(--editor-soft)] px-3 py-2">无 frontmatter</p>
        )}
        {source.outbound_links.length > 0 ? (
          <p className="line-clamp-2 break-all">外链：{source.outbound_links.join('、')}</p>
        ) : (
          <p>暂无外链记录</p>
        )}
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => onToggle(source)}
          disabled={busy}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--editor-line)] px-3 text-xs text-[var(--editor-muted)] transition hover:border-[var(--editor-accent)]/35 hover:text-[var(--editor-accent)] disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : source.visibility === 'public' ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          {source.visibility === 'public' ? '设为私有' : '公开来源'}
        </button>
      </div>
    </div>
  )
}

function RelationRow({
  relation,
  busy,
  onSave,
  selected,
  onSelect,
}: {
  relation: Relation
  busy: boolean
  onSave: (relation: Relation, values: { relationType: KnowledgeTopicRelationType; evidence: string }) => void
  selected: boolean
  onSelect: (relation: Relation, selected: boolean) => void
}) {
  const [editing, setEditing] = useState(false)
  const [relationType, setRelationType] = useState<KnowledgeTopicRelationType>(relation.relation_type)
  const [evidence, setEvidence] = useState(relation.evidence || '')

  const reset = () => {
    setRelationType(relation.relation_type)
    setEvidence(relation.evidence || '')
    setEditing(false)
  }

  return (
    <div className="grid gap-3 border-b border-[var(--editor-line)] px-4 py-4 last:border-b-0 lg:grid-cols-[auto_minmax(0,1.2fr)_minmax(0,1fr)_auto] lg:items-start">
      <label className="pt-1">
        <input
          type="checkbox"
          checked={selected}
          onChange={(event) => onSelect(relation, event.target.checked)}
          className="h-4 w-4 accent-[var(--editor-accent)]"
          aria-label={`选择关系 ${relation.id}`}
        />
      </label>
      <div className="min-w-0">
        <a href={`/${relation.post_slug}`} target="_blank" rel="noreferrer" className="text-sm font-semibold text-[var(--editor-ink)] hover:text-[var(--editor-accent)]">
          {relation.post_title}
        </a>
        <p className="mt-1 break-all font-mono text-xs text-[var(--stone-gray)]">/{relation.post_slug}</p>
        <a href={`/topics/${relation.topic_slug}`} target="_blank" rel="noreferrer" className="mt-2 inline-flex text-xs text-[var(--editor-accent)] hover:underline">
          主题：{relation.topic_title}
        </a>
      </div>

      <div className="min-w-0">
        {editing ? (
          <div className="space-y-2">
            <select
              value={relationType}
              onChange={(event) => setRelationType(normalizeRelationType(event.target.value))}
              className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
            >
              {relationTypeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} · {option.hint}
                </option>
              ))}
            </select>
            <textarea
              value={evidence}
              onChange={(event) => setEvidence(event.target.value)}
              rows={2}
              placeholder="证据片段，可留空"
              className="w-full resize-y rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
            />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[var(--editor-accent)]/8 px-2 py-0.5 text-xs text-[var(--editor-accent)]">
                {relationLabel(relation.relation_type)}
              </span>
              <span className="text-xs text-[var(--stone-gray)]">{formatDate(relation.created_at)}</span>
            </div>
            <p className="mt-2 line-clamp-2 text-sm leading-6 text-[var(--editor-muted)]">
              {relation.evidence || '暂无证据片段'}
            </p>
          </>
        )}
      </div>

      <div className="flex items-center justify-end gap-2">
        {editing ? (
          <>
            <button
              type="button"
              onClick={() => onSave(relation, { relationType, evidence })}
              disabled={busy}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--editor-ink)] px-3 text-xs font-medium text-white transition hover:brightness-110 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              保存
            </button>
            <button type="button" onClick={reset} className="inline-flex h-8 items-center rounded-lg px-3 text-xs text-[var(--stone-gray)] hover:bg-[var(--editor-soft)]">
              取消
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--editor-line)] px-3 text-xs text-[var(--editor-muted)] transition hover:border-[var(--editor-accent)]/35 hover:text-[var(--editor-accent)]"
          >
            <Pencil className="h-3.5 w-3.5" />
            编辑
          </button>
        )}
      </div>
    </div>
  )
}

function DuplicateRelationCard({
  group,
  busy,
  onMerge,
}: {
  group: DuplicateRelation
  busy: boolean
  onMerge: (group: DuplicateRelation, keepRelationId: number) => void
}) {
  const [keepRelationId, setKeepRelationId] = useState(group.relations[0]?.id || 0)

  return (
    <section className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700">
            <GitBranch className="h-3.5 w-3.5" />
            重复关系
          </div>
          <h3 className="text-sm font-semibold text-[var(--editor-ink)]">
            {group.post_title} → {group.topic_title}
          </h3>
          <p className="mt-1 break-all font-mono text-xs text-[var(--stone-gray)]">
            /{group.post_slug} · /topics/{group.topic_slug}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onMerge(group, keepRelationId)}
          disabled={busy || !keepRelationId}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--editor-ink)] px-3 text-xs font-medium text-white transition hover:brightness-110 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          合并为所选关系
        </button>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        {group.relations.map((relation) => (
          <label key={relation.id} className="flex gap-2 rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-muted)]">
            <input
              type="radio"
              name={`keep-relation-${group.key}`}
              checked={keepRelationId === relation.id}
              onChange={() => setKeepRelationId(relation.id)}
              className="mt-1 h-4 w-4 shrink-0 accent-[var(--editor-accent)]"
            />
            <span className="min-w-0">
              <span className="font-medium text-[var(--editor-ink)]">{relationLabel(relation.relation_type)}</span>
              <span className="ml-2 text-xs text-[var(--stone-gray)]">{formatDate(relation.created_at)}</span>
              <span className="mt-1 block line-clamp-2 text-xs leading-5">{relation.evidence || '暂无证据片段'}</span>
            </span>
          </label>
        ))}
      </div>
    </section>
  )
}

function BatchRelationBar({
  selectedCount,
  busy,
  onSubmit,
  onClear,
}: {
  selectedCount: number
  busy: boolean
  onSubmit: (values: { relationType: KnowledgeTopicRelationType; evidence: string }) => void
  onClear: () => void
}) {
  const [relationType, setRelationType] = useState<KnowledgeTopicRelationType>('mentions')
  const [evidence, setEvidence] = useState('')

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit({ relationType, evidence })
      }}
      className="mb-4 flex flex-col gap-3 rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)] p-4 lg:flex-row lg:items-end"
    >
      <div className="min-w-0 flex-1">
        <div className="mb-1 text-xs font-medium text-[var(--stone-gray)]">批量维护</div>
        <p className="text-sm leading-6 text-[var(--editor-muted)]">已选择 {selectedCount} 条关系。</p>
      </div>
      <div className="min-w-0 lg:w-48">
        <label className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">新关系类型</label>
        <select
          value={relationType}
          onChange={(event) => setRelationType(normalizeRelationType(event.target.value))}
          className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
        >
          {relationTypeOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label} · {option.hint}</option>
          ))}
        </select>
      </div>
      <div className="min-w-0 flex-1">
        <label className="mb-1 block text-xs font-medium text-[var(--stone-gray)]">共享证据片段</label>
        <input
          value={evidence}
          onChange={(event) => setEvidence(event.target.value)}
          placeholder="留空会清空所选关系证据"
          className="w-full rounded-lg border border-[var(--editor-line)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-ink)] outline-none focus:border-[var(--editor-accent)]"
        />
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onClear}
          disabled={busy || selectedCount === 0}
          className="inline-flex h-10 items-center justify-center rounded-lg border border-[var(--editor-line)] px-3 text-sm text-[var(--editor-muted)] transition hover:bg-[var(--editor-soft)] disabled:opacity-50"
        >
          清空
        </button>
        <button
          type="submit"
          disabled={busy || selectedCount === 0}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[var(--editor-ink)] px-4 text-sm font-medium text-white transition hover:brightness-110 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          批量更新
        </button>
      </div>
    </form>
  )
}

export function KnowledgeManager({
  initialDashboard,
  initialFilters,
  initialAiSettings,
}: {
  initialDashboard: Dashboard
  initialFilters: KnowledgeSuggestionFilters
  initialAiSettings: KnowledgeAiSettings
}) {
  const [activeTab, setActiveTab] = useState<TabKey>('suggestions')
  const [busyId, setBusyId] = useState<number | string | null>(null)
  const [selectedRelationIds, setSelectedRelationIds] = useState<number[]>([])
  const router = useRouter()
  const toast = useToast()

  const stats = useMemo(() => [
    { label: '公开主题', value: initialDashboard.stats.topics, icon: BookOpen },
    { label: '待审核', value: initialDashboard.stats.pending, icon: SearchCheck },
    { label: '来源记录', value: initialDashboard.stats.sources, icon: Database },
    { label: '知识关系', value: initialDashboard.stats.relations, icon: GitBranch },
  ], [initialDashboard.stats])

  const mutate = async (body: Record<string, unknown>, busy: number | string, successMessage: string) => {
    setBusyId(busy)
    try {
      const res = await fetch('/api/admin/knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({})) as { error?: string; created?: number; posts?: number; topics?: number }
      if (!res.ok) throw new Error(data.error || '操作失败')
      const message = body.action === 'lint'
        ? `检查完成，生成 ${data.created || 0} 条建议`
        : body.action === 'generate_ai_suggestions'
          ? `AI 处理 ${data.posts || 0} 篇文章，新增 ${data.created || 0} 条建议`
          : body.action === 'generate_semantic_lint'
            ? `AI 检查 ${data.posts || 0} 篇文章、${data.topics || 0} 个主题，新增 ${data.created || 0} 条建议`
            : successMessage
      toast.success(message)
      router.refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '操作失败')
    } finally {
      setBusyId(null)
    }
  }

  const applyFilters = (filters: KnowledgeSuggestionFilters) => {
    const params = new URLSearchParams()
    if (filters.type && filters.type !== 'all') params.set('type', filters.type)
    if (filters.postId) params.set('postId', String(filters.postId))
    if (filters.source === 'obsidian') params.set('source', 'obsidian')
    const query = params.toString()
    router.push(query ? `/admin/knowledge?${query}` : '/admin/knowledge')
  }

  const toggleRelationSelection = (relation: Relation, selected: boolean) => {
    setSelectedRelationIds((current) => selected
      ? Array.from(new Set([...current, relation.id]))
      : current.filter((id) => id !== relation.id))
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
            审核建议、整理主题，并决定哪些来源可以公开展示。
          </p>
        </div>
        <button
          type="button"
          onClick={() => mutate({ action: 'lint' }, 'lint', '健康检查完成')}
          disabled={busyId === 'lint'}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--editor-line)] bg-[var(--editor-panel)] px-4 py-2 text-sm font-medium text-[var(--editor-ink)] transition hover:border-[var(--editor-accent)]/35 hover:text-[var(--editor-accent)] disabled:opacity-50"
        >
          {busyId === 'lint' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          健康检查
        </button>
      </header>

      <div className="grid gap-3 sm:grid-cols-4">
        {stats.map((item) => {
          const Icon = item.icon
          return (
            <div key={item.label} className="rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)] px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="text-2xl font-semibold text-[var(--editor-ink)]">{item.value}</div>
                <Icon className="h-4 w-4 text-[var(--stone-gray)]" />
              </div>
              <div className="mt-1 text-xs text-[var(--stone-gray)]">{item.label}</div>
            </div>
          )
        })}
      </div>

      <AiMaintenancePanel settings={initialAiSettings} busyId={busyId} onMutate={mutate} />

      <div className="flex flex-wrap gap-2 border-b border-[var(--editor-line)]">
        {[
          { key: 'suggestions' as const, label: '待审核建议', count: initialDashboard.suggestions.length },
          { key: 'topics' as const, label: '主题管理', count: initialDashboard.topics.length },
          { key: 'sources' as const, label: '来源管理', count: initialDashboard.sources.length },
          { key: 'relations' as const, label: '关系管理', count: initialDashboard.relations.length },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-medium transition ${
              activeTab === tab.key
                ? 'border-[var(--editor-accent)] text-[var(--editor-accent)]'
                : 'border-transparent text-[var(--editor-muted)] hover:text-[var(--editor-ink)]'
            }`}
          >
            {tab.label}
            <span className="rounded-full bg-[var(--editor-soft)] px-2 py-0.5 text-xs text-[var(--stone-gray)]">{tab.count}</span>
          </button>
        ))}
      </div>

      {activeTab === 'suggestions' && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-[var(--editor-ink)]">待审核建议</h2>
            <span className="text-xs text-[var(--stone-gray)]">{initialDashboard.suggestions.length} 条</span>
          </div>
          <GenerateAiSuggestionsBar
            busyId={busyId}
            disabled={initialAiSettings.profiles.length === 0}
            onMutate={mutate}
          />
          <SemanticLintBar
            busyId={busyId}
            disabled={initialAiSettings.profiles.length === 0}
            onMutate={mutate}
          />
          <QueryCapturePanel busyId={busyId} onMutate={mutate} />
          <FilterBar filters={initialFilters} onApply={applyFilters} />
          {initialDashboard.suggestions.length > 0 ? (
            <div className="space-y-3">
              {initialDashboard.suggestions.map((suggestion) => (
                <SuggestionCard
                  key={suggestion.id}
                  suggestion={suggestion}
                  busy={busyId === suggestion.id}
                  onApprove={(id, payload) => mutate({ action: 'approve', id, payload }, id, '已更新知识维护队列')}
                  onIgnore={(id) => mutate({ action: 'ignore', id }, id, '已忽略建议')}
                  onMergeTopics={(item, canonicalTopicId, duplicateTopicIds) => mutate({
                    action: 'merge_duplicate_topics',
                    canonicalTopicId,
                    duplicateTopicIds,
                  }, item.id, '重复主题已合并')}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--editor-line)] px-6 py-12 text-center">
              <p className="text-sm text-[var(--editor-muted)]">当前筛选条件下没有待审核建议。</p>
            </div>
          )}
        </section>
      )}

      {activeTab === 'topics' && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-[var(--editor-ink)]">主题管理</h2>
            <span className="text-xs text-[var(--stone-gray)]">{initialDashboard.topics.length} 个主题</span>
          </div>
          <div className="overflow-hidden rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)]">
            {initialDashboard.topics.length > 0 ? (
              initialDashboard.topics.map((topic) => (
                <TopicRow
                  key={topic.id}
                  topic={topic}
                  busy={busyId === `topic:${topic.id}`}
                  onSave={(item, values) => mutate({
                    action: 'update_topic',
                    payload: {
                      id: item.id,
                      title: values.title,
                      slug: values.slug,
                      summary: values.summary,
                      tags: parseTags(values.tags),
                      isPublic: values.isPublic,
                    },
                  }, `topic:${item.id}`, '主题已更新')}
                />
              ))
            ) : (
              <div className="px-6 py-12 text-center text-sm text-[var(--editor-muted)]">暂无主题。确认主题建议后，这里会出现可维护的主题页。</div>
            )}
          </div>
        </section>
      )}

      {activeTab === 'sources' && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-[var(--editor-ink)]">来源管理</h2>
            <span className="text-xs text-[var(--stone-gray)]">{initialDashboard.sources.length} 条来源</span>
          </div>
          <div className="overflow-hidden rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)]">
            {initialDashboard.sources.length > 0 ? (
              initialDashboard.sources.map((source) => (
                <SourceRow
                  key={source.id}
                  source={source}
                  busy={busyId === `source:${source.id}`}
                  onToggle={(item) => mutate({
                    action: 'update_source_visibility',
                    id: item.id,
                    visibility: item.visibility === 'public' ? 'private' : 'public',
                  }, `source:${item.id}`, item.visibility === 'public' ? '来源已设为私有' : '来源已公开')}
                />
              ))
            ) : (
              <div className="px-6 py-12 text-center text-sm text-[var(--editor-muted)]">暂无来源。通过 Obsidian 或 Clipper 发布后，这里会记录来源信息。</div>
            )}
          </div>
        </section>
      )}

      {activeTab === 'relations' && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-[var(--editor-ink)]">关系管理</h2>
            <span className="text-xs text-[var(--stone-gray)]">{initialDashboard.relations.length} 条关系</span>
          </div>
          {initialDashboard.duplicateRelations.length > 0 && (
            <div className="mb-4 space-y-3">
              <div className="text-sm font-medium text-[var(--editor-ink)]">需要合并的重复关系</div>
              {initialDashboard.duplicateRelations.map((group) => (
                <DuplicateRelationCard
                  key={group.key}
                  group={group}
                  busy={busyId === `merge:${group.key}`}
                  onMerge={(item, keepRelationId) => mutate({
                    action: 'merge_duplicate_relations',
                    postId: item.post_id,
                    topicId: item.topic_id,
                    keepRelationId,
                  }, `merge:${item.key}`, '重复关系已合并')}
                />
              ))}
            </div>
          )}
          <BatchRelationBar
            selectedCount={selectedRelationIds.length}
            busy={busyId === 'batch-relations'}
            onClear={() => setSelectedRelationIds([])}
            onSubmit={(values) => mutate({
              action: 'batch_update_relations',
              relationIds: selectedRelationIds,
              relationType: values.relationType,
              evidence: values.evidence,
            }, 'batch-relations', '关系已批量更新')}
          />
          <div className="overflow-hidden rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)]">
            {initialDashboard.relations.length > 0 ? (
              initialDashboard.relations.map((relation) => (
                <RelationRow
                  key={relation.id}
                  relation={relation}
                  busy={busyId === `relation:${relation.id}`}
                  selected={selectedRelationIds.includes(relation.id)}
                  onSelect={toggleRelationSelection}
                  onSave={(item, values) => mutate({
                    action: 'update_relation',
                    id: item.id,
                    relationType: values.relationType,
                    evidence: values.evidence,
                  }, `relation:${item.id}`, '关系已更新')}
                />
              ))
            ) : (
              <div className="px-6 py-12 text-center text-sm text-[var(--editor-muted)]">暂无文章到主题的公开关系。</div>
            )}
          </div>
        </section>
      )}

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
