import { generateAiJsonObject, getAiRuntimeEnv } from '@/lib/ai'
import {
  ensureAiConfigInfrastructure,
  mapProfileRow,
  resolveAiConfigSecret,
  type AIProviderProfileRow,
} from '@/lib/ai-provider-profiles'
import {
  buildKnowledgeSlug,
  ensureKnowledgeSchema,
  normalizeKnowledgeTopicRelationType,
  type KnowledgeSuggestionType,
  type KnowledgeTopicRelationType,
} from '@/lib/knowledge'
import { getSetting, setSetting } from '@/lib/repositories/settings'
import { ensureSchema, type Database } from '@/lib/repositories/schema'

const KNOWLEDGE_AI_PROFILE_SETTING = 'knowledge_ai_profile_id'
const KNOWLEDGE_AI_AUTO_ENABLED_SETTING = 'knowledge_ai_auto_enabled'
const KNOWLEDGE_AI_AUTO_DAILY_LIMIT_SETTING = 'knowledge_ai_auto_daily_limit'
const KNOWLEDGE_AI_AUTO_RETRY_COUNT_SETTING = 'knowledge_ai_auto_retry_count'
const DEFAULT_AUTO_DAILY_LIMIT = 20
const DEFAULT_AUTO_RETRY_COUNT = 1
const AUTO_DEDUPE_SECONDS = 6 * 60 * 60
const AUTO_LIMIT_SECONDS = 24 * 60 * 60

interface KnowledgeAiPost {
  id: number
  slug: string
  title: string
  content: string
  html: string
  description: string | null
  published_at: number
}

interface KnowledgeAiSource {
  url: string | null
  obsidian_path: string | null
  frontmatter: string | null
  outbound_links: string | null
}

interface KnowledgeAiTopicSeed {
  title: string
  slug: string
  summary: string | null
  tags: string | null
}

export interface KnowledgeAiProfileOption {
  id: number
  name: string
  provider: string
  provider_name: string
  model: string
  is_default: number
}

export interface KnowledgeAiSettings {
  profileId: number | null
  activeProfile: KnowledgeAiProfileOption | null
  profiles: KnowledgeAiProfileOption[]
  autoEnabled: boolean
  autoDailyLimit: number
  autoRetryCount: number
}

interface NormalizedAiSuggestion {
  topicTitle: string
  topicSlug: string
  summary: string
  tags: string[]
  evidence: string
  aiReason: string
  confidence: number | null
  relationType: KnowledgeTopicRelationType
}

interface SuggestionQuality {
  score: number
  level: 'high' | 'medium' | 'low'
  flags: string[]
}

function stripText(value: string, limit: number) {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit)
}

function readJsonArray(value: string | null | undefined): unknown[] {
  if (!value) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function readJsonObject(value: string | null | undefined): Record<string, unknown> {
  if (!value) return {}
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function normalizeStringArray(value: unknown, limit = 8): string[] {
  if (!Array.isArray(value)) return []
  const result: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    const normalized = typeof item === 'string' ? item.trim().replace(/\s+/g, ' ') : ''
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    result.push(normalized)
    if (result.length >= limit) break
  }
  return result
}

function normalizeConfidence(value: unknown): number | null {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return null
  return Math.max(0, Math.min(1, numeric > 1 ? numeric / 100 : numeric))
}

function normalizeBoundedInteger(value: unknown, fallback: number, min: number, max: number) {
  if (value === null || value === undefined || value === '') return fallback
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.max(min, Math.min(max, Math.floor(numeric)))
}

function roundQualityScore(value: number) {
  return Math.round(Math.max(0, Math.min(1, value)) * 100) / 100
}

function evaluateSuggestionQuality(suggestion: NormalizedAiSuggestion): SuggestionQuality {
  const flags: string[] = []
  let score = 0.25

  if (suggestion.confidence === null) {
    flags.push('missing_confidence')
    score += 0.1
  } else {
    score += suggestion.confidence * 0.35
    if (suggestion.confidence < 0.5) flags.push('low_confidence')
  }

  if (suggestion.evidence.length >= 8) {
    score += 0.2
  } else {
    flags.push('missing_evidence')
  }

  if (suggestion.aiReason.length >= 8) {
    score += 0.15
  } else {
    flags.push('missing_reason')
  }

  if (suggestion.summary.length >= 12) {
    score += 0.1
  } else {
    flags.push('thin_summary')
  }

  if (suggestion.tags.length > 0) {
    score += 0.05
  }

  const normalized = roundQualityScore(score)
  return {
    score: normalized,
    level: normalized >= 0.75 ? 'high' : normalized >= 0.5 ? 'medium' : 'low',
    flags,
  }
}

function profileOption(row: AIProviderProfileRow): KnowledgeAiProfileOption {
  const profile = mapProfileRow(row)
  return {
    id: profile.id,
    name: profile.name,
    provider: profile.provider,
    provider_name: profile.provider_name,
    model: profile.model,
    is_default: profile.is_default,
  }
}

async function listKnowledgeAiProfiles(db: Database, env?: Partial<CloudflareEnv> | null) {
  const secret = resolveAiConfigSecret(env as Record<string, unknown> | undefined)
  await ensureSchema(db)
  await ensureAiConfigInfrastructure(db, secret)

  const { results } = await db.prepare(`
    SELECT id, name, provider, provider_name, provider_type, provider_category, api_key_url,
           base_url, model, temperature, max_tokens, api_key_masked, is_default,
           created_at, updated_at
    FROM ai_provider_profiles
    ORDER BY is_default DESC, updated_at DESC, id DESC
  `).all<AIProviderProfileRow>()

  return (results || []).map(profileOption)
}

export async function getKnowledgeAiSettings(
  db: Database,
  env?: Partial<CloudflareEnv> | null,
): Promise<KnowledgeAiSettings> {
  const profiles = await listKnowledgeAiProfiles(db, env)
  const [profileSetting, autoEnabledSetting, autoDailyLimitSetting, autoRetryCountSetting] = await Promise.all([
    getSetting(db, KNOWLEDGE_AI_PROFILE_SETTING),
    getSetting(db, KNOWLEDGE_AI_AUTO_ENABLED_SETTING),
    getSetting(db, KNOWLEDGE_AI_AUTO_DAILY_LIMIT_SETTING),
    getSetting(db, KNOWLEDGE_AI_AUTO_RETRY_COUNT_SETTING),
  ])
  const storedId = Number(profileSetting || '')
  const profileId = Number.isFinite(storedId) && storedId > 0 ? storedId : null
  const defaultProfile = profiles.find((profile) => profile.is_default === 1) || profiles[0] || null
  const selected = profileId ? profiles.find((profile) => profile.id === profileId) || null : null

  return {
    profileId: selected ? selected.id : null,
    activeProfile: selected || defaultProfile,
    profiles,
    autoEnabled: autoEnabledSetting === '1',
    autoDailyLimit: normalizeBoundedInteger(autoDailyLimitSetting, DEFAULT_AUTO_DAILY_LIMIT, 1, 200),
    autoRetryCount: normalizeBoundedInteger(autoRetryCountSetting, DEFAULT_AUTO_RETRY_COUNT, 0, 3),
  }
}

export async function updateKnowledgeAiSettings(
  db: Database,
  profileId: number | null,
  options?: {
    autoEnabled?: boolean
    autoDailyLimit?: number
    autoRetryCount?: number
  },
  env?: Partial<CloudflareEnv> | null,
) {
  const profiles = await listKnowledgeAiProfiles(db, env)
  if (profileId) {
    const exists = profiles.some((profile) => profile.id === profileId)
    if (!exists) throw new Error('Knowledge AI profile not found')
  }

  await setSetting(db, KNOWLEDGE_AI_PROFILE_SETTING, profileId ? String(profileId) : '')
  if (options) {
    await Promise.all([
      setSetting(db, KNOWLEDGE_AI_AUTO_ENABLED_SETTING, options.autoEnabled ? '1' : ''),
      setSetting(
        db,
        KNOWLEDGE_AI_AUTO_DAILY_LIMIT_SETTING,
        String(normalizeBoundedInteger(options.autoDailyLimit, DEFAULT_AUTO_DAILY_LIMIT, 1, 200)),
      ),
      setSetting(
        db,
        KNOWLEDGE_AI_AUTO_RETRY_COUNT_SETTING,
        String(normalizeBoundedInteger(options.autoRetryCount, DEFAULT_AUTO_RETRY_COUNT, 0, 3)),
      ),
    ])
  }
}

async function insertKnowledgeEvent(
  db: Database,
  eventType: string,
  targetType: string | null,
  targetId: number | null,
  payload?: Record<string, unknown>,
) {
  await db.prepare(
    `INSERT INTO knowledge_events (event_type, target_type, target_id, payload)
     VALUES (?, ?, ?, ?)`,
  ).bind(eventType, targetType, targetId, payload ? JSON.stringify(payload) : null).run()
}

async function countRecentAutoAttempts(db: Database) {
  const row = await db.prepare(
    `SELECT count(*) as count
     FROM knowledge_events
     WHERE event_type IN ('ai_auto_suggestions', 'ai_auto_failed')
       AND created_at >= strftime('%s', 'now') - ?`,
  ).bind(AUTO_LIMIT_SECONDS).first<{ count: number }>()

  return row?.count || 0
}

async function hasRecentAutoAttemptForPost(db: Database, postId: number) {
  const row = await db.prepare(
    `SELECT id
     FROM knowledge_events
     WHERE event_type IN ('ai_auto_suggestions', 'ai_auto_failed')
       AND target_type = 'post'
       AND target_id = ?
       AND created_at >= strftime('%s', 'now') - ?
     LIMIT 1`,
  ).bind(postId, AUTO_DEDUPE_SECONDS).first<{ id: number }>()

  return Boolean(row)
}

async function insertSuggestionIfMissing(
  db: Database,
  postId: number,
  type: KnowledgeSuggestionType,
  dedupeKey: string,
  payload: Record<string, unknown>,
) {
  const existing = await db.prepare(
    `SELECT id FROM knowledge_suggestions
     WHERE dedupe_key = ? AND status = 'pending'
     LIMIT 1`,
  ).bind(dedupeKey).first<{ id: number }>()

  if (existing) return false

  await db.prepare(
    `INSERT INTO knowledge_suggestions (post_id, type, payload, dedupe_key)
     VALUES (?, ?, ?, ?)`,
  ).bind(postId, type, JSON.stringify(payload), dedupeKey).run()

  return true
}

async function getTargetPosts(db: Database, postId?: number, limit = 5) {
  if (postId && postId > 0) {
    const post = await db.prepare(
      `SELECT id, slug, title, content, html, description, published_at
       FROM posts
       WHERE id = ?
         AND status = 'published'
         AND password IS NULL
         AND is_hidden = 0
         AND deleted_at IS NULL
       LIMIT 1`,
    ).bind(postId).first<KnowledgeAiPost>()
    return post ? [post] : []
  }

  const boundedLimit = Math.max(1, Math.min(10, Math.floor(limit)))
  const { results } = await db.prepare(
    `SELECT id, slug, title, content, html, description, published_at
     FROM posts
     WHERE status = 'published'
       AND password IS NULL
       AND is_hidden = 0
       AND deleted_at IS NULL
     ORDER BY published_at DESC
     LIMIT ?`,
  ).bind(boundedLimit).all<KnowledgeAiPost>()

  return results || []
}

async function getPostSources(db: Database, postId: number) {
  const { results } = await db.prepare(
    `SELECT url, obsidian_path, frontmatter, outbound_links
     FROM knowledge_sources
     WHERE post_id = ?
     ORDER BY created_at DESC
     LIMIT 5`,
  ).bind(postId).all<KnowledgeAiSource>()

  return results || []
}

async function getExistingTopics(db: Database) {
  const { results } = await db.prepare(
    `SELECT title, slug, summary, tags
     FROM knowledge_topics
     WHERE is_public = 1
     ORDER BY updated_at DESC
     LIMIT 80`,
  ).all<KnowledgeAiTopicSeed>()

  return results || []
}

function normalizeAiSuggestions(value: Record<string, unknown>): NormalizedAiSuggestion[] {
  const candidates = [
    value.topics,
    value.recommendedTopics,
    value.suggestions,
    value.missingConcepts,
  ].flatMap((item) => (Array.isArray(item) ? item : []))

  const result: NormalizedAiSuggestion[] = []
  const seen = new Set<string>()

  for (const item of candidates) {
    if (!item || typeof item !== 'object') continue
    const candidate = item as Record<string, unknown>
    const rawTitle = candidate.topicTitle || candidate.title || candidate.name || candidate.concept
    const topicTitle = typeof rawTitle === 'string' ? rawTitle.trim().replace(/\s+/g, ' ') : ''
    if (!topicTitle) continue

    const topicSlug = buildKnowledgeSlug(topicTitle)
    if (seen.has(topicSlug)) continue
    seen.add(topicSlug)

    result.push({
      topicTitle,
      topicSlug,
      summary: typeof candidate.summary === 'string'
        ? candidate.summary.trim()
        : typeof candidate.suggestedSummary === 'string'
          ? candidate.suggestedSummary.trim()
          : '',
      tags: normalizeStringArray(candidate.tags || candidate.suggestedTags, 8),
      evidence: typeof candidate.evidence === 'string'
        ? candidate.evidence.trim()
        : typeof candidate.quote === 'string'
          ? candidate.quote.trim()
          : '',
      aiReason: typeof candidate.reason === 'string'
        ? candidate.reason.trim()
        : typeof candidate.aiReason === 'string'
          ? candidate.aiReason.trim()
          : '',
      confidence: normalizeConfidence(candidate.confidence),
      relationType: normalizeKnowledgeTopicRelationType(candidate.relationType),
    })
  }

  return result.slice(0, 8)
}

function buildPrompt(post: KnowledgeAiPost, sources: KnowledgeAiSource[], topics: KnowledgeAiTopicSeed[]) {
  const sourceSummary = sources.map((source) => ({
    url: source.url,
    obsidianPath: source.obsidian_path,
    frontmatter: readJsonObject(source.frontmatter),
    outboundLinks: readJsonArray(source.outbound_links).slice(0, 10),
  }))

  const topicSummary = topics.map((topic) => ({
    title: topic.title,
    slug: topic.slug,
    summary: topic.summary || '',
    tags: readJsonArray(topic.tags).slice(0, 8),
  }))

  return [
    {
      role: 'system' as const,
      content: `你是知识花园维护助手。请只返回 JSON，不要 Markdown。
目标：为博客文章生成待人工审核的知识维护建议。
规则：
- 不要直接声称已经修改知识库。
- 优先复用已有主题；确实缺失时再建议新主题。
- 每个建议都要有简短理由和来自文章的证据片段。
- relationType 只能是 mentions、supports、contradicts、related 之一。
- 返回格式：
{
  "topics": [
    {
      "title": "主题名",
      "summary": "主题页摘要草稿",
      "tags": ["标签"],
      "relationType": "mentions",
      "evidence": "文章中的短证据片段",
      "reason": "为什么建议关联这个主题",
      "confidence": 0.0
    }
  ],
  "missingConcepts": []
}`,
    },
    {
      role: 'user' as const,
      content: JSON.stringify({
        post: {
          id: post.id,
          slug: post.slug,
          title: post.title,
          description: post.description || '',
          content: stripText(post.content || post.html || '', 5000),
        },
        sources: sourceSummary,
        existingTopics: topicSummary,
      }),
    },
  ]
}

export async function generateKnowledgeMaintenanceSuggestions({
  db,
  env,
  postId,
  limit = 5,
}: {
  db: Database
  env?: Partial<CloudflareEnv> | null
  postId?: number
  limit?: number
}) {
  await ensureKnowledgeSchema(db)
  const settings = await getKnowledgeAiSettings(db, env)
  const posts = await getTargetPosts(db, postId, limit)
  if (posts.length === 0) {
    return { created: 0, posts: 0, profile: settings.activeProfile }
  }

  const topics = await getExistingTopics(db)
  let created = 0

  for (const post of posts) {
    const sources = await getPostSources(db, post.id)
    const aiObject = await generateAiJsonObject(
      buildPrompt(post, sources, topics),
      {
        db: db as D1Database,
        env: getAiRuntimeEnv(env),
        profileId: settings.profileId || undefined,
        temperature: 0.3,
        maxTokens: 2000,
      },
    )

    if (!aiObject) {
      await insertKnowledgeEvent(db, 'ai_suggestions_empty', 'post', post.id, {
        profileId: settings.profileId,
      })
      continue
    }

    const suggestions = normalizeAiSuggestions(aiObject)
    for (const suggestion of suggestions) {
      const quality = evaluateSuggestionQuality(suggestion)
      const inserted = await insertSuggestionIfMissing(
        db,
        post.id,
        'topic_mention',
        `ai:topic:${suggestion.topicSlug}:post:${post.id}`,
        {
          topicTitle: suggestion.topicTitle,
          topicSlug: suggestion.topicSlug,
          postId: post.id,
          postTitle: post.title,
          postSlug: post.slug,
          summary: suggestion.summary,
          tags: suggestion.tags,
          suggestedSummary: suggestion.summary,
          suggestedTags: suggestion.tags,
          evidence: suggestion.evidence,
          aiReason: suggestion.aiReason,
          confidence: suggestion.confidence,
          relationType: suggestion.relationType,
          qualityScore: quality.score,
          qualityLevel: quality.level,
          qualityFlags: quality.flags,
          modelProfileId: settings.activeProfile?.id || null,
          modelProfileName: settings.activeProfile?.name || '',
          model: settings.activeProfile?.model || '',
        },
      )
      if (inserted) created += 1
    }

    await insertKnowledgeEvent(db, 'ai_suggestions', 'post', post.id, {
      created: suggestions.length,
      inserted: created,
      profileId: settings.activeProfile?.id || null,
      model: settings.activeProfile?.model || '',
    })
  }

  return { created, posts: posts.length, profile: settings.activeProfile }
}

export async function maybeGenerateKnowledgeAutoSuggestions({
  db,
  env,
  postId,
}: {
  db: Database
  env?: Partial<CloudflareEnv> | null
  postId: number
}) {
  await ensureKnowledgeSchema(db)
  const settings = await getKnowledgeAiSettings(db, env)

  if (!settings.autoEnabled) {
    return { skipped: true, reason: 'disabled', created: 0, posts: 0 }
  }

  const attempts = await countRecentAutoAttempts(db)
  if (attempts >= settings.autoDailyLimit) {
    await insertKnowledgeEvent(db, 'ai_auto_skipped', 'post', postId, {
      reason: 'daily_limit',
      attempts,
      limit: settings.autoDailyLimit,
    })
    return { skipped: true, reason: 'daily_limit', created: 0, posts: 0 }
  }

  if (await hasRecentAutoAttemptForPost(db, postId)) {
    await insertKnowledgeEvent(db, 'ai_auto_skipped', 'post', postId, {
      reason: 'recent_post_attempt',
      windowSeconds: AUTO_DEDUPE_SECONDS,
    })
    return { skipped: true, reason: 'recent_post_attempt', created: 0, posts: 0 }
  }

  const maxAttempts = settings.autoRetryCount + 1
  let lastError = ''
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const result = await generateKnowledgeMaintenanceSuggestions({
        db,
        env,
        postId,
        limit: 1,
      })
      if (result.posts === 0) {
        await insertKnowledgeEvent(db, 'ai_auto_skipped', 'post', postId, {
          reason: 'not_public_post',
          attempt,
        })
        return { skipped: true, reason: 'not_public_post', created: 0, posts: 0 }
      }
      await insertKnowledgeEvent(db, 'ai_auto_suggestions', 'post', postId, {
        attempt,
        created: result.created,
        posts: result.posts,
        profileId: result.profile?.id || null,
        model: result.profile?.model || '',
      })
      return { skipped: false, reason: '', ...result }
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'AI auto suggestion generation failed'
      if (attempt >= maxAttempts) break
    }
  }

  await insertKnowledgeEvent(db, 'ai_auto_failed', 'post', postId, {
    error: lastError,
    attempts: maxAttempts,
  })
  return { skipped: true, reason: 'failed', created: 0, posts: 0 }
}
