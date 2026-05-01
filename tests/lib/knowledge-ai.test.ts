import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  generateAiJsonObject: vi.fn(),
}))

vi.mock('@/lib/ai', () => ({
  generateAiJsonObject: mocks.generateAiJsonObject,
  getAiRuntimeEnv: (env: unknown) => env || {},
}))

vi.mock('@/lib/ai-provider-profiles', () => ({
  ensureAiConfigInfrastructure: vi.fn(),
  mapProfileRow: (row: unknown) => row,
  resolveAiConfigSecret: vi.fn(() => 'secret'),
}))

vi.mock('@/lib/repositories/schema', () => ({
  ensureSchema: vi.fn(),
}))

import {
  generateKnowledgeMaintenanceSuggestions,
  generateKnowledgeSemanticLintSuggestions,
  getKnowledgeAiSettings,
  maybeGenerateKnowledgeAutoSuggestions,
  updateKnowledgeAiSettings,
} from '@/lib/knowledge-ai'
import type { Database } from '@/lib/repositories/schema'

type BindValue = string | number | null

class FakeStatement {
  binds: BindValue[] = []

  constructor(
    private db: FakeDb,
    private sql: string,
  ) {}

  bind(...values: BindValue[]) {
    this.binds = values
    return this
  }

  async first<T>() {
    if (this.sql.includes('FROM site_settings')) {
      return this.db.settings.has(String(this.binds[0]))
        ? { value: this.db.settings.get(String(this.binds[0])) } as T
        : null as T
    }
    if (this.sql.includes('FROM posts') && this.sql.includes('WHERE id = ?')) {
      const post = this.db.posts.find((item) => item.id === Number(this.binds[0]))
      return (post || null) as T
    }
    if (this.sql.includes('FROM knowledge_suggestions')) {
      const existing = this.db.suggestions.find((item) => item.dedupe_key === this.binds[0] && item.status === 'pending')
      return (existing ? { id: existing.id } : null) as T
    }
    if (this.sql.includes('count(*) as count') && this.sql.includes('FROM knowledge_events')) {
      return { count: this.db.autoAttemptCount } as T
    }
    if (this.sql.includes('FROM knowledge_events')) {
      return (this.db.hasRecentAutoAttempt ? { id: 1 } : null) as T
    }
    return null as T
  }

  async all<T>() {
    if (this.sql.includes('FROM ai_provider_profiles')) {
      return { results: this.db.profiles as T[] }
    }
    if (this.sql.includes('FROM posts')) {
      return { results: this.db.posts.slice(0, Number(this.binds[0] || 5)) as T[] }
    }
    if (this.sql.includes('FROM knowledge_sources')) {
      return { results: this.db.sources.filter((item) => item.post_id === Number(this.binds[0])) as T[] }
    }
    if (this.sql.includes('FROM knowledge_topics')) {
      return { results: this.db.topics as T[] }
    }
    return { results: [] as T[] }
  }

  async run() {
    if (this.sql.includes('INSERT OR REPLACE INTO site_settings')) {
      this.db.settings.set(String(this.binds[0]), String(this.binds[1] || ''))
    }
    if (this.sql.includes('INSERT INTO knowledge_suggestions')) {
      this.db.suggestions.push({
        id: this.db.suggestions.length + 1,
        post_id: this.binds[0] === null ? null : Number(this.binds[0]),
        type: String(this.binds[1]),
        payload: String(this.binds[2]),
        dedupe_key: String(this.binds[3]),
        status: 'pending',
      })
    }
    if (this.sql.includes('INSERT INTO knowledge_events')) {
      this.db.events.push({
        event_type: String(this.binds[0]),
        target_type: this.binds[1] ? String(this.binds[1]) : null,
        target_id: this.binds[2] ? Number(this.binds[2]) : null,
        payload: this.binds[3] ? String(this.binds[3]) : null,
      })
    }
    return { meta: { last_row_id: 1 } }
  }
}

class FakeDb {
  settings = new Map<string, string>()
  profiles = [
    {
      id: 1,
      name: '默认模型',
      provider: 'openrouter',
      provider_name: 'OpenRouter',
      provider_type: 'openai_compatible',
      provider_category: '海外聚合',
      api_key_url: '',
      base_url: 'https://openrouter.ai/api/v1',
      model: 'openai/gpt-4o-mini',
      temperature: 0.7,
      max_tokens: 2000,
      api_key_masked: 'sk...test',
      is_default: 1,
      created_at: 1,
      updated_at: 1,
    },
    {
      id: 2,
      name: '知识模型',
      provider: 'deepseek',
      provider_name: 'DeepSeek',
      provider_type: 'openai_compatible',
      provider_category: '国内大模型',
      api_key_url: '',
      base_url: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      temperature: 0.3,
      max_tokens: 2000,
      api_key_masked: 'sk...test',
      is_default: 0,
      created_at: 1,
      updated_at: 2,
    },
  ]
  posts = [
    {
      id: 7,
      slug: 'llm-wiki',
      title: 'LLM Wiki Pattern',
      content: '知识花园需要持久主题页和人工审核队列。',
      html: '<p>知识花园需要持久主题页和人工审核队列。</p>',
      description: '一篇知识花园文章',
      published_at: 1720000000,
    },
  ]
  sources = [
    {
      post_id: 7,
      url: 'https://example.com/wiki',
      obsidian_path: 'Garden/LLM Wiki.md',
      frontmatter: JSON.stringify({ aliases: ['LLM Wiki'] }),
      outbound_links: JSON.stringify(['https://example.com/wiki']),
    },
  ]
  topics = [
    {
      id: 1,
      title: '知识花园',
      slug: 'topic-knowledge-garden',
      summary: '长期维护的知识结构',
      tags: JSON.stringify(['wiki']),
      updated_at: 1,
      post_count: 2,
    },
  ]
  suggestions: Array<{
    id: number
    post_id: number | null
    type: string
    payload: string
    dedupe_key: string
    status: string
  }> = []
  events: Array<{
    event_type: string
    target_type: string | null
    target_id: number | null
    payload: string | null
  }> = []
  autoAttemptCount = 0
  hasRecentAutoAttempt = false

  prepare(sql: string) {
    return new FakeStatement(this, sql)
  }

  asDatabase() {
    return this as unknown as Database
  }
}

describe('knowledge AI maintenance', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('falls back to the default profile when no dedicated profile is set', async () => {
    const db = new FakeDb()

    const settings = await getKnowledgeAiSettings(db.asDatabase(), {})

    expect(settings.profileId).toBeNull()
    expect(settings.activeProfile?.id).toBe(1)
    expect(settings.autoEnabled).toBe(false)
    expect(settings.autoDailyLimit).toBe(20)
    expect(settings.autoRetryCount).toBe(1)
  })

  it('uses the dedicated knowledge profile when configured', async () => {
    const db = new FakeDb()
    await updateKnowledgeAiSettings(db.asDatabase(), 2)
    mocks.generateAiJsonObject.mockResolvedValue({ topics: [] })

    await generateKnowledgeMaintenanceSuggestions({ db: db.asDatabase(), env: {}, postId: 7 })

    expect(mocks.generateAiJsonObject).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ profileId: 2 }),
    )
  })

  it('parses AI JSON into pending suggestion payloads', async () => {
    const db = new FakeDb()
    mocks.generateAiJsonObject.mockResolvedValue({
      topics: [
        {
          title: 'LLM Wiki',
          summary: '持久化的 LLM 知识层',
          tags: ['AI', 'Wiki'],
          evidence: '持久主题页和人工审核队列',
          reason: '文章讨论了 LLM Wiki 的核心结构',
          confidence: 0.91,
        },
      ],
    })

    const result = await generateKnowledgeMaintenanceSuggestions({ db: db.asDatabase(), env: {}, postId: 7 })
    const payload = JSON.parse(db.suggestions[0].payload) as Record<string, unknown>

    expect(result.created).toBe(1)
    expect(payload).toEqual(expect.objectContaining({
      topicTitle: 'LLM Wiki',
      topicSlug: 'llm-wiki',
      aiReason: '文章讨论了 LLM Wiki 的核心结构',
      evidence: '持久主题页和人工审核队列',
      confidence: 0.91,
      relationType: 'mentions',
      qualityScore: 1,
      qualityLevel: 'high',
      qualityFlags: [],
      modelProfileName: '默认模型',
    }))
  })

  it('falls back to mentions for invalid AI relation types', async () => {
    const db = new FakeDb()
    mocks.generateAiJsonObject.mockResolvedValue({
      topics: [{ title: 'LLM Wiki', relationType: 'expands' }],
    })

    await generateKnowledgeMaintenanceSuggestions({ db: db.asDatabase(), env: {}, postId: 7 })
    const payload = JSON.parse(db.suggestions[0].payload) as Record<string, unknown>

    expect(payload.relationType).toBe('mentions')
  })

  it('adds quality flags for thin AI suggestions', async () => {
    const db = new FakeDb()
    mocks.generateAiJsonObject.mockResolvedValue({
      topics: [{ title: 'LLM Wiki' }],
    })

    await generateKnowledgeMaintenanceSuggestions({ db: db.asDatabase(), env: {}, postId: 7 })
    const payload = JSON.parse(db.suggestions[0].payload) as Record<string, unknown>

    expect(payload.qualityLevel).toBe('low')
    expect(payload.qualityScore).toBe(0.35)
    expect(payload.qualityFlags).toEqual([
      'missing_confidence',
      'missing_evidence',
      'missing_reason',
      'thin_summary',
    ])
  })

  it('does not create suggestions for empty or invalid AI output', async () => {
    const db = new FakeDb()
    mocks.generateAiJsonObject.mockResolvedValue(null)

    const result = await generateKnowledgeMaintenanceSuggestions({ db: db.asDatabase(), env: {}, postId: 7 })

    expect(result.created).toBe(0)
    expect(db.suggestions).toHaveLength(0)
  })

  it('deduplicates repeated AI suggestions while pending', async () => {
    const db = new FakeDb()
    mocks.generateAiJsonObject.mockResolvedValue({
      topics: [{ title: 'LLM Wiki', confidence: 1 }],
    })

    await generateKnowledgeMaintenanceSuggestions({ db: db.asDatabase(), env: {}, postId: 7 })
    await generateKnowledgeMaintenanceSuggestions({ db: db.asDatabase(), env: {}, postId: 7 })

    expect(db.suggestions).toHaveLength(1)
  })

  it('generates semantic lint suggestions for missing concepts, contradictions, and stale summaries', async () => {
    const db = new FakeDb()
    mocks.generateAiJsonObject.mockResolvedValue({
      missingConcepts: [{
        title: 'Review Queue',
        summary: 'A human review workflow for knowledge garden AI suggestions',
        tags: ['knowledge ops'],
        postId: 7,
        evidence: 'human review queue',
        reason: 'The post treats review as a core structure, but no topic exists yet',
        confidence: 0.86,
      }],
      potentialContradictions: [{
        topicTitle: '知识花园',
        topicSlug: 'topic-knowledge-garden',
        postId: 7,
        claim: 'The current summary underplays the review queue',
        evidence: 'persistent topic pages and human review queue',
        reason: 'The existing summary focuses on structure, while the new post stresses review',
        confidence: 0.72,
      }],
      staleSummaries: [{
        topicTitle: '知识花园',
        topicSlug: 'topic-knowledge-garden',
        postId: 7,
        currentSummary: '长期维护的知识结构',
        suggestedSummary: 'A durable knowledge structure maintained through human-reviewed suggestions',
        evidence: 'persistent topic pages and human review queue',
        reason: 'The new post adds review as an important maintenance mechanism',
        confidence: 0.81,
      }],
    })

    const result = await generateKnowledgeSemanticLintSuggestions({ db: db.asDatabase(), env: {}, limit: 5 })

    expect(result).toEqual(expect.objectContaining({ created: 3, posts: 1, topics: 1 }))
    expect(db.suggestions.map((item) => item.type)).toEqual([
      'lint_missing_concept',
      'lint_potential_contradiction',
      'lint_stale_summary',
    ])
    const missingConcept = JSON.parse(db.suggestions[0].payload) as Record<string, unknown>
    expect(missingConcept).toEqual(expect.objectContaining({
      topicTitle: 'Review Queue',
      postId: 7,
      relationType: 'mentions',
      qualityLevel: 'high',
      modelProfileName: '默认模型',
    }))
    expect(missingConcept.topicSlug).toBe('review-queue')
    const event = db.events.find((item) => item.event_type === 'ai_semantic_lint')
    expect(event?.payload ? JSON.parse(event.payload) : null).toEqual(expect.objectContaining({
      created: 3,
      suggested: 3,
      counts: {
        missingConcept: 1,
        potentialContradiction: 1,
        staleSummary: 1,
      },
    }))
  })

  it('skips automatic generation while the auto trigger is disabled', async () => {
    const db = new FakeDb()
    mocks.generateAiJsonObject.mockResolvedValue({ topics: [{ title: 'LLM Wiki' }] })

    const result = await maybeGenerateKnowledgeAutoSuggestions({ db: db.asDatabase(), env: {}, postId: 7 })

    expect(result).toEqual(expect.objectContaining({ skipped: true, reason: 'disabled' }))
    expect(mocks.generateAiJsonObject).not.toHaveBeenCalled()
  })

  it('automatically generates suggestions when enabled', async () => {
    const db = new FakeDb()
    await updateKnowledgeAiSettings(db.asDatabase(), null, {
      autoEnabled: true,
      autoDailyLimit: 20,
      autoRetryCount: 1,
    })
    mocks.generateAiJsonObject.mockResolvedValue({ topics: [{ title: 'LLM Wiki', confidence: 0.8 }] })

    const result = await maybeGenerateKnowledgeAutoSuggestions({ db: db.asDatabase(), env: {}, postId: 7 })

    expect(result).toEqual(expect.objectContaining({ skipped: false, created: 1, posts: 1 }))
    expect(db.events.some((event) => event.event_type === 'ai_auto_suggestions')).toBe(true)
  })

  it('skips automatic generation after reaching the daily limit', async () => {
    const db = new FakeDb()
    db.autoAttemptCount = 20
    await updateKnowledgeAiSettings(db.asDatabase(), null, {
      autoEnabled: true,
      autoDailyLimit: 20,
      autoRetryCount: 1,
    })

    const result = await maybeGenerateKnowledgeAutoSuggestions({ db: db.asDatabase(), env: {}, postId: 7 })

    expect(result).toEqual(expect.objectContaining({ skipped: true, reason: 'daily_limit' }))
    expect(mocks.generateAiJsonObject).not.toHaveBeenCalled()
    expect(db.events.some((event) => event.event_type === 'ai_auto_skipped')).toBe(true)
  })

  it('skips automatic generation when the same post was recently attempted', async () => {
    const db = new FakeDb()
    db.hasRecentAutoAttempt = true
    await updateKnowledgeAiSettings(db.asDatabase(), null, {
      autoEnabled: true,
      autoDailyLimit: 20,
      autoRetryCount: 1,
    })

    const result = await maybeGenerateKnowledgeAutoSuggestions({ db: db.asDatabase(), env: {}, postId: 7 })

    expect(result).toEqual(expect.objectContaining({ skipped: true, reason: 'recent_post_attempt' }))
    expect(mocks.generateAiJsonObject).not.toHaveBeenCalled()
    expect(db.events.some((event) => event.event_type === 'ai_auto_skipped')).toBe(true)
  })

  it('retries failed automatic generation and records the final failure', async () => {
    const db = new FakeDb()
    await updateKnowledgeAiSettings(db.asDatabase(), null, {
      autoEnabled: true,
      autoDailyLimit: 20,
      autoRetryCount: 1,
    })
    mocks.generateAiJsonObject.mockRejectedValue(new Error('provider unavailable'))

    const result = await maybeGenerateKnowledgeAutoSuggestions({ db: db.asDatabase(), env: {}, postId: 7 })

    expect(result).toEqual(expect.objectContaining({ skipped: true, reason: 'failed' }))
    expect(mocks.generateAiJsonObject).toHaveBeenCalledTimes(2)
    expect(db.events.some((event) => event.event_type === 'ai_auto_failed')).toBe(true)
  })
})
