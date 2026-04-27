import { ensureSchema, type Database } from '@/lib/repositories/schema'
import { mapPostWithTags } from '@/lib/repositories/post-mappers'
import type { Post, PostWithTags } from '@/lib/repositories/types'

export type KnowledgeRelationType = 'mentions' | 'source_of' | 'supports' | 'contradicts' | 'related'
export type KnowledgeTopicRelationType = Exclude<KnowledgeRelationType, 'source_of'>
export type KnowledgeSuggestionStatus = 'pending' | 'approved' | 'ignored'
export type KnowledgeSuggestionType =
  | 'topic_mention'
  | 'source_link'
  | 'lint_missing_topic'
  | 'lint_orphan_topic'
  | 'lint_duplicate_topic'
  | 'lint_thin_summary'
  | 'lint_missing_source'
  | 'lint_missing_concept'
  | 'lint_potential_contradiction'
  | 'lint_stale_summary'

const topicRelationTypes: KnowledgeTopicRelationType[] = ['mentions', 'supports', 'contradicts', 'related']

export interface KnowledgeTopic {
  id: number
  slug: string
  title: string
  summary: string | null
  tags: string | null
  is_public: number
  created_at: number
  updated_at: number
  post_count?: number
}

export interface KnowledgeTopicWithTags extends Omit<KnowledgeTopic, 'tags'> {
  tags: string[]
}

export interface KnowledgeSuggestion {
  id: number
  post_id: number | null
  type: KnowledgeSuggestionType
  payload: string
  status: KnowledgeSuggestionStatus
  dedupe_key: string
  created_at: number
  updated_at: number
}

export interface KnowledgeSuggestionView extends Omit<KnowledgeSuggestion, 'payload'> {
  payload: Record<string, unknown>
}

export interface KnowledgeSuggestionFilters {
  type?: KnowledgeSuggestionType | 'all'
  postId?: number
  source?: 'obsidian' | 'all'
}

export interface KnowledgeEvent {
  id: number
  event_type: string
  target_type: string | null
  target_id: number | null
  payload: string | null
  created_at: number
}

export interface KnowledgeSource {
  id: number
  post_id: number | null
  url: string | null
  title: string | null
  obsidian_path: string | null
  visibility: 'private' | 'public'
  frontmatter: string | null
  outbound_links: string | null
  created_at: number
}

export interface KnowledgeSourceView extends Omit<KnowledgeSource, 'frontmatter' | 'outbound_links'> {
  frontmatter: Record<string, unknown>
  outbound_links: string[]
  post_title: string | null
  post_slug: string | null
}

export interface KnowledgeAdminTopic extends KnowledgeTopicWithTags {
  post_count: number
}

export interface KnowledgeTopicPost extends PostWithTags {
  relation_type: KnowledgeTopicRelationType
  evidence: string | null
}

export interface KnowledgeTopicWithRelation extends KnowledgeTopicWithTags {
  relation_type: KnowledgeTopicRelationType
  evidence: string | null
}

export interface KnowledgeAdminRelation {
  id: number
  post_id: number
  post_title: string
  post_slug: string
  topic_id: number
  topic_title: string
  topic_slug: string
  relation_type: KnowledgeTopicRelationType
  evidence: string | null
  created_at: number
}

export interface KnowledgeDuplicateRelationGroup {
  key: string
  post_id: number
  post_title: string
  post_slug: string
  topic_id: number
  topic_title: string
  topic_slug: string
  relations: Array<{
    id: number
    relation_type: KnowledgeTopicRelationType
    evidence: string | null
    created_at: number
  }>
}

type KnowledgeIngestInput = {
  postId: number
  postTitle: string
  sourceUrl?: string
  obsidianPath?: string
  frontmatter?: Record<string, unknown>
  wikilinks?: string[]
  outboundLinks?: string[]
}

type ApproveSuggestionInput = {
  id: number
  payload?: Record<string, unknown>
}

type UpdateTopicInput = {
  id: number
  title: string
  slug: string
  summary?: string | null
  tags?: string[]
  isPublic: boolean
}

type UpdateRelationInput = {
  id: number
  relationType: KnowledgeTopicRelationType
  evidence?: string | null
}

type MergeDuplicateRelationsInput = {
  postId: number
  topicId: number
  keepRelationId: number
}

let knowledgeSchemaInitialized = false

function readJsonObject(value: string | null | undefined): Record<string, unknown> {
  if (!value) return {}
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function readJsonArray(value: string | null | undefined): string[] {
  if (!value) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? normalizeStringArray(parsed) : []
  } catch {
    return []
  }
}

function normalizeStringArray(value: unknown, limit = 40): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const normalized = item.trim().replace(/\s+/g, ' ')
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    result.push(normalized)
    if (result.length >= limit) break
  }
  return result
}

function normalizeUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : ''
  } catch {
    return ''
  }
}

function stableHash(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

function normalizeTopicTitleFingerprint(value: string): string {
  return value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_'"“”‘’`.,，。:：;；!?！？()[\]{}（）【】《》<>/\\|]+/g, '')
}

export function buildKnowledgeSlug(title: string): string {
  const base = title
    .trim()
    .toLowerCase()
    .replace(/['"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')

  return base || `topic-${stableHash(title.trim())}`
}

export function normalizeKnowledgeTopicRelationType(value: unknown): KnowledgeTopicRelationType {
  return topicRelationTypes.includes(value as KnowledgeTopicRelationType)
    ? value as KnowledgeTopicRelationType
    : 'mentions'
}

function mapTopic(row: KnowledgeTopic): KnowledgeTopicWithTags {
  return {
    ...row,
    tags: readJsonArray(row.tags),
  }
}

function suggestionPayload(row: KnowledgeSuggestion): KnowledgeSuggestionView {
  return {
    ...row,
    payload: readJsonObject(row.payload),
  }
}

function mapSourceView(row: KnowledgeSource & { post_title: string | null; post_slug: string | null }): KnowledgeSourceView {
  return {
    ...row,
    frontmatter: readJsonObject(row.frontmatter),
    outbound_links: readJsonArray(row.outbound_links),
  }
}

function mapAdminRelation(row: KnowledgeAdminRelation & { relation_type: KnowledgeRelationType }): KnowledgeAdminRelation {
  return {
    ...row,
    relation_type: normalizeKnowledgeTopicRelationType(row.relation_type),
    evidence: row.evidence || null,
  }
}

async function insertKnowledgeEvent(
  db: Database,
  eventType: string,
  targetType: string | null,
  targetId: number | null,
  payload?: Record<string, unknown>,
) {
  await db
    .prepare(
      `INSERT INTO knowledge_events (event_type, target_type, target_id, payload)
       VALUES (?, ?, ?, ?)`,
    )
    .bind(eventType, targetType, targetId, payload ? JSON.stringify(payload) : null)
    .run()
}

export async function ensureKnowledgeSchema(db: Database) {
  await ensureSchema(db)
  if (knowledgeSchemaInitialized) return

  const statements = [
    `CREATE TABLE IF NOT EXISTS knowledge_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER,
      url TEXT,
      title TEXT,
      obsidian_path TEXT,
      visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('private', 'public')),
      frontmatter TEXT,
      outbound_links TEXT,
      created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
    )`,
    'CREATE INDEX IF NOT EXISTS idx_knowledge_sources_post ON knowledge_sources(post_id)',
    'CREATE INDEX IF NOT EXISTS idx_knowledge_sources_url ON knowledge_sources(url)',
    `CREATE TABLE IF NOT EXISTS knowledge_topics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        summary TEXT,
        tags TEXT,
        is_public INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
        updated_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
      )`,
    'CREATE INDEX IF NOT EXISTS idx_knowledge_topics_public ON knowledge_topics(is_public, updated_at DESC)',
    `CREATE TABLE IF NOT EXISTS knowledge_relations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        from_type TEXT NOT NULL CHECK(from_type IN ('post', 'topic', 'source')),
        from_id INTEGER NOT NULL,
        to_type TEXT NOT NULL CHECK(to_type IN ('post', 'topic', 'source')),
        to_id INTEGER NOT NULL,
        relation_type TEXT NOT NULL CHECK(relation_type IN ('mentions', 'source_of', 'supports', 'contradicts', 'related')),
        evidence TEXT,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
        UNIQUE(from_type, from_id, to_type, to_id, relation_type)
      )`,
    'CREATE INDEX IF NOT EXISTS idx_knowledge_relations_from ON knowledge_relations(from_type, from_id)',
    'CREATE INDEX IF NOT EXISTS idx_knowledge_relations_to ON knowledge_relations(to_type, to_id)',
    `CREATE TABLE IF NOT EXISTS knowledge_suggestions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id INTEGER,
        type TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'ignored')),
        dedupe_key TEXT NOT NULL,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
        updated_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
      )`,
    'CREATE INDEX IF NOT EXISTS idx_knowledge_suggestions_status ON knowledge_suggestions(status, created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_knowledge_suggestions_dedupe ON knowledge_suggestions(dedupe_key, status)',
    `CREATE TABLE IF NOT EXISTS knowledge_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        target_type TEXT,
        target_id INTEGER,
        payload TEXT,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
      )`,
    'CREATE INDEX IF NOT EXISTS idx_knowledge_events_created ON knowledge_events(created_at DESC)',
  ]

  for (const sql of statements) {
    await db.prepare(sql).run()
  }

  knowledgeSchemaInitialized = true
}

async function insertSuggestionIfMissing(
  db: Database,
  postId: number | null,
  type: KnowledgeSuggestionType,
  dedupeKey: string,
  payload: Record<string, unknown>,
) {
  const existing = await db
    .prepare(
      `SELECT id FROM knowledge_suggestions
       WHERE dedupe_key = ? AND status = 'pending'
       LIMIT 1`,
    )
    .bind(dedupeKey)
    .first<{ id: number }>()

  if (existing) return { id: existing.id, inserted: false }

  const result = await db
    .prepare(
      `INSERT INTO knowledge_suggestions (post_id, type, payload, dedupe_key)
       VALUES (?, ?, ?, ?)`,
    )
    .bind(postId, type, JSON.stringify(payload), dedupeKey)
    .run()

  return { id: result.meta.last_row_id, inserted: true }
}

async function upsertKnowledgeSource(db: Database, input: KnowledgeIngestInput): Promise<number | null> {
  const sourceUrl = normalizeUrl(input.sourceUrl)
  const obsidianPath = input.obsidianPath?.trim() || ''
  const outboundLinks = normalizeStringArray(input.outboundLinks, 80)
  const frontmatter = input.frontmatter && typeof input.frontmatter === 'object' ? input.frontmatter : {}

  if (!sourceUrl && !obsidianPath && outboundLinks.length === 0 && Object.keys(frontmatter).length === 0) {
    return null
  }

  const existing = await db
    .prepare(
      `SELECT id FROM knowledge_sources
       WHERE post_id = ?
         AND coalesce(url, '') = ?
         AND coalesce(obsidian_path, '') = ?
       LIMIT 1`,
    )
    .bind(input.postId, sourceUrl, obsidianPath)
    .first<{ id: number }>()

  if (existing) {
    await db
      .prepare(
        `UPDATE knowledge_sources
         SET title = ?, frontmatter = ?, outbound_links = ?
         WHERE id = ?`,
      )
      .bind(
        input.postTitle,
        JSON.stringify(frontmatter),
        JSON.stringify(outboundLinks),
        existing.id,
      )
      .run()
    return existing.id
  }

  const result = await db
    .prepare(
      `INSERT INTO knowledge_sources
        (post_id, url, title, obsidian_path, visibility, frontmatter, outbound_links)
       VALUES (?, ?, ?, ?, 'private', ?, ?)`,
    )
    .bind(
      input.postId,
      sourceUrl || null,
      input.postTitle,
      obsidianPath || null,
      JSON.stringify(frontmatter),
      JSON.stringify(outboundLinks),
    )
    .run()

  return result.meta.last_row_id
}

export async function createKnowledgeIngestSuggestions(db: Database, input: KnowledgeIngestInput) {
  await ensureKnowledgeSchema(db)

  const sourceId = await upsertKnowledgeSource(db, input)
  const wikilinks = normalizeStringArray(input.wikilinks, 40)
  const outboundLinks = normalizeStringArray(input.outboundLinks, 80)
  const frontmatter = input.frontmatter && typeof input.frontmatter === 'object' ? input.frontmatter : {}

  let created = 0

  if (sourceId) {
    const suggestion = await insertSuggestionIfMissing(
      db,
      input.postId,
      'source_link',
      `source:${sourceId}:post:${input.postId}`,
      {
        sourceId,
        postId: input.postId,
        postTitle: input.postTitle,
        sourceUrl: normalizeUrl(input.sourceUrl),
        obsidianPath: input.obsidianPath?.trim() || '',
        outboundLinks,
      },
    )
    if (suggestion.inserted) created += 1
  }

  for (const title of wikilinks) {
    const topicSlug = buildKnowledgeSlug(title)
    const suggestion = await insertSuggestionIfMissing(
      db,
      input.postId,
      'topic_mention',
      `topic:${topicSlug}:post:${input.postId}`,
      {
        topicTitle: title,
        topicSlug,
        postId: input.postId,
        postTitle: input.postTitle,
        summary: '',
        tags: [],
      },
    )
    if (suggestion.inserted) created += 1
  }

  if (sourceId || wikilinks.length > 0 || Object.keys(frontmatter).length > 0) {
    await insertKnowledgeEvent(db, 'ingest', 'post', input.postId, {
      postTitle: input.postTitle,
      sourceId,
      wikilinks,
      sourceUrl: normalizeUrl(input.sourceUrl),
      obsidianPath: input.obsidianPath?.trim() || '',
    })
  }

  return created
}

async function approveTopicSuggestion(
  db: Database,
  suggestion: KnowledgeSuggestionView,
  overridePayload?: Record<string, unknown>,
) {
  const payload = {
    ...suggestion.payload,
    ...(overridePayload || {}),
  }

  const topicTitle = typeof payload.topicTitle === 'string' ? payload.topicTitle.trim() : ''
  const topicSlug = typeof payload.topicSlug === 'string' ? buildKnowledgeSlug(payload.topicSlug) : buildKnowledgeSlug(topicTitle)
  const summary = typeof payload.summary === 'string' ? payload.summary.trim() : ''
  const tags = normalizeStringArray(payload.tags, 12)
  const postId = Number(payload.postId || suggestion.post_id || 0)
  const relationType = normalizeKnowledgeTopicRelationType(payload.relationType)

  if (!topicTitle || !topicSlug || !postId) {
    throw new Error('Invalid topic suggestion payload')
  }

  await db
    .prepare(
      `INSERT INTO knowledge_topics (slug, title, summary, tags, is_public)
       VALUES (?, ?, ?, ?, 1)
       ON CONFLICT(slug) DO UPDATE SET
         title = excluded.title,
         summary = CASE WHEN excluded.summary IS NOT NULL AND excluded.summary != '' THEN excluded.summary ELSE knowledge_topics.summary END,
         tags = CASE WHEN excluded.tags IS NOT NULL AND excluded.tags != '[]' THEN excluded.tags ELSE knowledge_topics.tags END,
         updated_at = strftime('%s', 'now')`,
    )
    .bind(topicSlug, topicTitle, summary || null, JSON.stringify(tags),)
    .run()

  const topic = await db
    .prepare('SELECT id FROM knowledge_topics WHERE slug = ?')
    .bind(topicSlug)
    .first<{ id: number }>()

  if (!topic) throw new Error('Topic was not created')

  await db
    .prepare(
      `INSERT OR IGNORE INTO knowledge_relations
        (from_type, from_id, to_type, to_id, relation_type, evidence)
       VALUES ('post', ?, 'topic', ?, ?, ?)`,
    )
    .bind(postId, topic.id, relationType, typeof payload.evidence === 'string' ? payload.evidence : null)
    .run()

  await insertKnowledgeEvent(db, 'approve_topic', 'topic', topic.id, {
    suggestionId: suggestion.id,
    postId,
    topicTitle,
    topicSlug,
    relationType,
  })
}

async function approveSourceSuggestion(db: Database, suggestion: KnowledgeSuggestionView) {
  const sourceId = Number(suggestion.payload.sourceId || 0)
  const postId = Number(suggestion.payload.postId || suggestion.post_id || 0)
  if (!sourceId || !postId) throw new Error('Invalid source suggestion payload')

  await db
    .prepare(
      `INSERT OR IGNORE INTO knowledge_relations
        (from_type, from_id, to_type, to_id, relation_type, evidence)
       VALUES ('source', ?, 'post', ?, 'source_of', ?)`,
    )
    .bind(sourceId, postId, typeof suggestion.payload.sourceUrl === 'string' ? suggestion.payload.sourceUrl : null)
    .run()

  await insertKnowledgeEvent(db, 'approve_source', 'source', sourceId, {
    suggestionId: suggestion.id,
    postId,
  })
}

export async function approveKnowledgeSuggestion(db: Database, input: ApproveSuggestionInput) {
  await ensureKnowledgeSchema(db)

  const row = await db
    .prepare("SELECT * FROM knowledge_suggestions WHERE id = ? AND status = 'pending'")
    .bind(input.id)
    .first<KnowledgeSuggestion>()

  if (!row) throw new Error('Suggestion not found')
  const suggestion = suggestionPayload(row)

  if (
    suggestion.type === 'topic_mention' ||
    suggestion.type === 'lint_missing_topic' ||
    suggestion.type === 'lint_missing_concept'
  ) {
    await approveTopicSuggestion(db, suggestion, input.payload)
  } else if (suggestion.type === 'source_link') {
    await approveSourceSuggestion(db, suggestion)
  } else {
    await insertKnowledgeEvent(db, 'approve_lint', null, null, {
      suggestionId: suggestion.id,
      type: suggestion.type,
      payload: suggestion.payload,
    })
  }

  await db
    .prepare("UPDATE knowledge_suggestions SET status = 'approved', updated_at = strftime('%s', 'now') WHERE id = ?")
    .bind(input.id)
    .run()
}

export async function ignoreKnowledgeSuggestion(db: Database, id: number) {
  await ensureKnowledgeSchema(db)
  await db
    .prepare("UPDATE knowledge_suggestions SET status = 'ignored', updated_at = strftime('%s', 'now') WHERE id = ?")
    .bind(id)
    .run()
  await insertKnowledgeEvent(db, 'ignore_suggestion', 'suggestion', id)
}

export async function runKnowledgeLint(db: Database): Promise<number> {
  await ensureKnowledgeSchema(db)

  const counts = {
    missingTopic: 0,
    orphanTopic: 0,
    duplicateTopic: 0,
    thinSummary: 0,
    missingSource: 0,
  }

  const postRows = await db
    .prepare(
      `SELECT posts.id, posts.title, posts.slug
       FROM posts
       LEFT JOIN knowledge_relations rel
         ON rel.from_type = 'post'
        AND rel.from_id = posts.id
        AND rel.to_type = 'topic'
        AND rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
       WHERE posts.status = 'published'
         AND posts.password IS NULL
         AND posts.is_hidden = 0
         AND posts.deleted_at IS NULL
       GROUP BY posts.id
       HAVING count(rel.id) = 0
       ORDER BY posts.published_at DESC
       LIMIT 50`,
    )
    .all<{ id: number; title: string; slug: string }>()

  let created = 0
  for (const post of postRows.results) {
    const topicTitle = post.title
    const topicSlug = buildKnowledgeSlug(topicTitle)
    const suggestion = await insertSuggestionIfMissing(
      db,
      post.id,
      'lint_missing_topic',
      `lint:missing-topic:post:${post.id}`,
      {
        postId: post.id,
        postTitle: post.title,
        postSlug: post.slug,
        topicTitle,
        topicSlug,
        summary: '',
        tags: [],
      },
    )
    if (suggestion.inserted) {
      counts.missingTopic += 1
      created += 1
    }
  }

  const orphanTopics = await db
    .prepare(
      `SELECT topics.id, topics.title, topics.slug
       FROM knowledge_topics topics
       LEFT JOIN knowledge_relations rel
         ON rel.to_type = 'topic'
        AND rel.to_id = topics.id
        AND rel.from_type = 'post'
        AND rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
       WHERE topics.is_public = 1
       GROUP BY topics.id
       HAVING count(rel.id) = 0
       LIMIT 50`,
    )
    .all<{ id: number; title: string; slug: string }>()

  for (const topic of orphanTopics.results) {
    const suggestion = await insertSuggestionIfMissing(
      db,
      null,
      'lint_orphan_topic',
      `lint:orphan-topic:${topic.id}`,
      topic,
    )
    if (suggestion.inserted) {
      counts.orphanTopic += 1
      created += 1
    }
  }

  const publicTopics = await db
    .prepare(
      `SELECT topics.*,
              count(DISTINCT posts.id) as post_count
       FROM knowledge_topics topics
       LEFT JOIN knowledge_relations rel
         ON rel.to_type = 'topic'
        AND rel.to_id = topics.id
        AND rel.from_type = 'post'
        AND rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
       LEFT JOIN posts
         ON posts.id = rel.from_id
        AND posts.status = 'published'
        AND posts.password IS NULL
        AND posts.is_hidden = 0
        AND posts.deleted_at IS NULL
       WHERE topics.is_public = 1
       GROUP BY topics.id
       ORDER BY topics.title ASC
       LIMIT 500`,
    )
    .all<KnowledgeTopic & { post_count: number }>()

  const duplicateGroups = new Map<string, Array<KnowledgeTopic & { post_count: number }>>()
  for (const topic of publicTopics.results) {
    const fingerprint = normalizeTopicTitleFingerprint(topic.title)
    if (!fingerprint) continue
    const group = duplicateGroups.get(fingerprint) || []
    group.push(topic)
    duplicateGroups.set(fingerprint, group)
  }

  for (const [fingerprint, topics] of duplicateGroups.entries()) {
    if (topics.length < 2) continue
    const sortedTopics = topics.sort((left, right) => (right.post_count || 0) - (left.post_count || 0))
    const suggestion = await insertSuggestionIfMissing(
      db,
      null,
      'lint_duplicate_topic',
      `lint:duplicate-topic:${fingerprint}`,
      {
        fingerprint,
        topicTitle: sortedTopics.map((topic) => topic.title).join(' / '),
        topics: sortedTopics.map((topic) => ({
          id: topic.id,
          title: topic.title,
          slug: topic.slug,
          postCount: topic.post_count || 0,
        })),
      },
    )
    if (suggestion.inserted) {
      counts.duplicateTopic += 1
      created += 1
    }
  }

  const thinSummaryTopics = await db
    .prepare(
      `SELECT topics.id, topics.title, topics.slug, topics.summary,
              count(DISTINCT posts.id) as post_count
       FROM knowledge_topics topics
       JOIN knowledge_relations rel
         ON rel.to_type = 'topic'
        AND rel.to_id = topics.id
        AND rel.from_type = 'post'
        AND rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
       JOIN posts
         ON posts.id = rel.from_id
        AND posts.status = 'published'
        AND posts.password IS NULL
        AND posts.is_hidden = 0
        AND posts.deleted_at IS NULL
       WHERE topics.is_public = 1
         AND length(trim(coalesce(topics.summary, ''))) < 20
       GROUP BY topics.id
       ORDER BY post_count DESC, topics.updated_at DESC
       LIMIT 50`,
    )
    .all<{ id: number; title: string; slug: string; summary: string | null; post_count: number }>()

  for (const topic of thinSummaryTopics.results) {
    const suggestion = await insertSuggestionIfMissing(
      db,
      null,
      'lint_thin_summary',
      `lint:thin-summary:topic:${topic.id}`,
      {
        topicId: topic.id,
        topicTitle: topic.title,
        topicSlug: topic.slug,
        summary: topic.summary || '',
        postCount: topic.post_count || 0,
      },
    )
    if (suggestion.inserted) {
      counts.thinSummary += 1
      created += 1
    }
  }

  const missingSourcePosts = await db
    .prepare(
      `SELECT posts.id, posts.title, posts.slug
       FROM posts
       LEFT JOIN knowledge_sources sources
         ON sources.post_id = posts.id
       WHERE posts.status = 'published'
         AND posts.password IS NULL
         AND posts.is_hidden = 0
         AND posts.deleted_at IS NULL
       GROUP BY posts.id
       HAVING count(sources.id) = 0
       ORDER BY posts.published_at DESC
       LIMIT 50`,
    )
    .all<{ id: number; title: string; slug: string }>()

  for (const post of missingSourcePosts.results) {
    const suggestion = await insertSuggestionIfMissing(
      db,
      post.id,
      'lint_missing_source',
      `lint:missing-source:post:${post.id}`,
      {
        postId: post.id,
        postTitle: post.title,
        postSlug: post.slug,
      },
    )
    if (suggestion.inserted) {
      counts.missingSource += 1
      created += 1
    }
  }

  await insertKnowledgeEvent(db, 'lint', null, null, { created, counts })
  return created
}

async function getAdminSuggestions(db: Database, filters: KnowledgeSuggestionFilters) {
  const where = ["status = 'pending'"]
  const binds: Array<string | number> = []

  if (filters.type && filters.type !== 'all') {
    where.push('type = ?')
    binds.push(filters.type)
  }

  if (filters.postId && filters.postId > 0) {
    where.push('post_id = ?')
    binds.push(filters.postId)
  }

  if (filters.source === 'obsidian') {
    where.push(
      `EXISTS (
        SELECT 1 FROM knowledge_sources sources
        WHERE sources.post_id = knowledge_suggestions.post_id
          AND coalesce(sources.obsidian_path, '') != ''
      )`,
    )
  }

  const statement = db.prepare(
    `SELECT * FROM knowledge_suggestions
     WHERE ${where.join(' AND ')}
     ORDER BY created_at ASC
     LIMIT 100`,
  )
  const suggestions = binds.length > 0
    ? await statement.bind(...binds).all<KnowledgeSuggestion>()
    : await statement.all<KnowledgeSuggestion>()

  return suggestions.results.map(suggestionPayload)
}

export async function getKnowledgeAdminTopics(db: Database): Promise<KnowledgeAdminTopic[]> {
  await ensureKnowledgeSchema(db)
  const { results } = await db
    .prepare(
      `SELECT topics.*,
              count(DISTINCT posts.id) as post_count
       FROM knowledge_topics topics
       LEFT JOIN knowledge_relations rel
         ON rel.to_type = 'topic'
        AND rel.to_id = topics.id
        AND rel.from_type = 'post'
        AND rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
       LEFT JOIN posts
         ON posts.id = rel.from_id
        AND posts.deleted_at IS NULL
       GROUP BY topics.id
       ORDER BY topics.updated_at DESC, topics.title ASC`,
    )
    .all<KnowledgeTopic & { post_count: number }>()

  return results.map((topic) => ({
    ...mapTopic(topic),
    post_count: topic.post_count || 0,
  }))
}

export async function getKnowledgeAdminSources(db: Database): Promise<KnowledgeSourceView[]> {
  await ensureKnowledgeSchema(db)
  const { results } = await db
    .prepare(
      `SELECT sources.*,
              posts.title as post_title,
              posts.slug as post_slug
       FROM knowledge_sources sources
       LEFT JOIN posts ON posts.id = sources.post_id
       ORDER BY sources.created_at DESC
       LIMIT 200`,
    )
    .all<KnowledgeSource & { post_title: string | null; post_slug: string | null }>()

  return results.map(mapSourceView)
}

export async function getKnowledgeAdminRelations(db: Database): Promise<KnowledgeAdminRelation[]> {
  await ensureKnowledgeSchema(db)
  const { results } = await db
    .prepare(
      `SELECT rel.id,
              rel.from_id as post_id,
              posts.title as post_title,
              posts.slug as post_slug,
              rel.to_id as topic_id,
              topics.title as topic_title,
              topics.slug as topic_slug,
              rel.relation_type,
              rel.evidence,
              rel.created_at
       FROM knowledge_relations rel
       JOIN posts ON posts.id = rel.from_id
       JOIN knowledge_topics topics ON topics.id = rel.to_id
       WHERE rel.from_type = 'post'
         AND rel.to_type = 'topic'
         AND rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
         AND posts.deleted_at IS NULL
       ORDER BY rel.created_at DESC
       LIMIT 300`,
    )
    .all<KnowledgeAdminRelation & { relation_type: KnowledgeRelationType }>()

  return results.map(mapAdminRelation)
}

export function getKnowledgeDuplicateRelationGroups(relations: KnowledgeAdminRelation[]): KnowledgeDuplicateRelationGroup[] {
  const groups = new Map<string, KnowledgeAdminRelation[]>()
  for (const relation of relations) {
    const key = `${relation.post_id}:${relation.topic_id}`
    const current = groups.get(key) || []
    current.push(relation)
    groups.set(key, current)
  }

  return Array.from(groups.entries())
    .flatMap(([key, items]) => {
      if (items.length < 2) return []
      const first = items[0]
      return [{
        key,
        post_id: first.post_id,
        post_title: first.post_title,
        post_slug: first.post_slug,
        topic_id: first.topic_id,
        topic_title: first.topic_title,
        topic_slug: first.topic_slug,
        relations: items
          .sort((left, right) => left.created_at - right.created_at)
          .map((item) => ({
            id: item.id,
            relation_type: item.relation_type,
            evidence: item.evidence,
            created_at: item.created_at,
          })),
      }]
    })
}

export async function updateKnowledgeTopic(db: Database, input: UpdateTopicInput) {
  await ensureKnowledgeSchema(db)

  const title = input.title.trim()
  const slug = buildKnowledgeSlug(input.slug || title)
  const summary = input.summary?.trim() || null
  const tags = normalizeStringArray(input.tags, 12)
  const isPublic = input.isPublic ? 1 : 0

  if (!input.id || !title || !slug) {
    throw new Error('Invalid topic payload')
  }

  const existing = await db
    .prepare('SELECT id FROM knowledge_topics WHERE id = ? LIMIT 1')
    .bind(input.id)
    .first<{ id: number }>()

  if (!existing) {
    throw new Error('Topic not found')
  }

  const conflict = await db
    .prepare('SELECT id FROM knowledge_topics WHERE slug = ? AND id != ? LIMIT 1')
    .bind(slug, input.id)
    .first<{ id: number }>()

  if (conflict) {
    throw new Error('Topic slug already exists')
  }

  await db
    .prepare(
      `UPDATE knowledge_topics
       SET title = ?,
           slug = ?,
           summary = ?,
           tags = ?,
           is_public = ?,
           updated_at = strftime('%s', 'now')
       WHERE id = ?`,
    )
    .bind(title, slug, summary, JSON.stringify(tags), isPublic, input.id)
    .run()

  await insertKnowledgeEvent(db, 'update_topic', 'topic', input.id, {
    title,
    slug,
    isPublic: Boolean(isPublic),
  })
}

export async function updateKnowledgeRelation(db: Database, input: UpdateRelationInput) {
  await ensureKnowledgeSchema(db)

  const relationType = normalizeKnowledgeTopicRelationType(input.relationType)
  const evidence = input.evidence?.trim() || null
  if (!input.id) throw new Error('Invalid relation payload')

  const relation = await db
    .prepare(
      `SELECT id, from_id, to_id
       FROM knowledge_relations
       WHERE id = ?
         AND from_type = 'post'
         AND to_type = 'topic'
         AND relation_type IN ('mentions', 'supports', 'contradicts', 'related')
       LIMIT 1`,
    )
    .bind(input.id)
    .first<{ id: number; from_id: number; to_id: number }>()

  if (!relation) throw new Error('Relation not found')

  const conflict = await db
    .prepare(
      `SELECT id
       FROM knowledge_relations
       WHERE from_type = 'post'
         AND from_id = ?
         AND to_type = 'topic'
         AND to_id = ?
         AND relation_type = ?
         AND id != ?
       LIMIT 1`,
    )
    .bind(relation.from_id, relation.to_id, relationType, input.id)
    .first<{ id: number }>()

  if (conflict) {
    throw new Error('Relation type already exists for this post and topic')
  }

  await db
    .prepare(
      `UPDATE knowledge_relations
       SET relation_type = ?, evidence = ?
       WHERE id = ?`,
    )
    .bind(relationType, evidence, input.id)
    .run()

  await insertKnowledgeEvent(db, 'update_relation', 'relation', input.id, {
    postId: relation.from_id,
    topicId: relation.to_id,
    relationType,
    evidence,
  })
}

export async function mergeDuplicateKnowledgeRelations(db: Database, input: MergeDuplicateRelationsInput) {
  await ensureKnowledgeSchema(db)

  if (!input.postId || !input.topicId || !input.keepRelationId) {
    throw new Error('Invalid relation merge payload')
  }

  const { results } = await db
    .prepare(
      `SELECT id, relation_type
       FROM knowledge_relations
       WHERE from_type = 'post'
         AND from_id = ?
         AND to_type = 'topic'
         AND to_id = ?
         AND relation_type IN ('mentions', 'supports', 'contradicts', 'related')
       ORDER BY created_at ASC`,
    )
    .bind(input.postId, input.topicId)
    .all<{ id: number; relation_type: KnowledgeRelationType }>()

  if (results.length < 2) throw new Error('No duplicate relations found')
  if (!results.some((relation) => relation.id === input.keepRelationId)) {
    throw new Error('Kept relation is not part of the duplicate group')
  }

  const deleteIds = results
    .map((relation) => relation.id)
    .filter((id) => id !== input.keepRelationId)

  for (const id of deleteIds) {
    await db
      .prepare(
        `DELETE FROM knowledge_relations
         WHERE id = ?
           AND from_type = 'post'
           AND to_type = 'topic'`,
      )
      .bind(id)
      .run()
  }

  await insertKnowledgeEvent(db, 'merge_duplicate_relations', 'relation', input.keepRelationId, {
    postId: input.postId,
    topicId: input.topicId,
    keepRelationId: input.keepRelationId,
    deletedRelationIds: deleteIds,
  })

  return deleteIds.length
}

export async function updateKnowledgeSourceVisibility(
  db: Database,
  id: number,
  visibility: KnowledgeSource['visibility'],
) {
  await ensureKnowledgeSchema(db)

  if (!id || (visibility !== 'private' && visibility !== 'public')) {
    throw new Error('Invalid source visibility')
  }

  const existing = await db
    .prepare('SELECT id FROM knowledge_sources WHERE id = ? LIMIT 1')
    .bind(id)
    .first<{ id: number }>()

  if (!existing) {
    throw new Error('Source not found')
  }

  await db
    .prepare('UPDATE knowledge_sources SET visibility = ? WHERE id = ?')
    .bind(visibility, id)
    .run()

  await insertKnowledgeEvent(db, 'update_source_visibility', 'source', id, { visibility })
}

export async function getKnowledgeAdminDashboard(db: Database, filters: KnowledgeSuggestionFilters = {}) {
  await ensureKnowledgeSchema(db)

  const [suggestions, topics, sources, relations, events, stats] = await Promise.all([
    getAdminSuggestions(db, filters),
    getKnowledgeAdminTopics(db),
    getKnowledgeAdminSources(db),
    getKnowledgeAdminRelations(db),
    db
      .prepare(
        `SELECT * FROM knowledge_events
         ORDER BY created_at DESC
         LIMIT 30`,
      )
      .all<KnowledgeEvent>(),
    Promise.all([
      db.prepare('SELECT count(*) as count FROM knowledge_topics').first<{ count: number }>(),
      db.prepare("SELECT count(*) as count FROM knowledge_suggestions WHERE status = 'pending'").first<{ count: number }>(),
      db.prepare('SELECT count(*) as count FROM knowledge_sources').first<{ count: number }>(),
      db.prepare('SELECT count(*) as count FROM knowledge_relations').first<{ count: number }>(),
    ]),
  ])

  return {
    suggestions,
    topics,
    sources,
    relations,
    duplicateRelations: getKnowledgeDuplicateRelationGroups(relations),
    events: events.results.map((event) => ({
      ...event,
      payload: readJsonObject(event.payload),
    })),
    stats: {
      topics: stats[0]?.count || 0,
      pending: stats[1]?.count || 0,
      sources: stats[2]?.count || 0,
      relations: stats[3]?.count || 0,
    },
  }
}

export async function getPublicTopics(db: Database): Promise<KnowledgeTopicWithTags[]> {
  await ensureKnowledgeSchema(db)
  const { results } = await db
    .prepare(
      `SELECT topics.*,
              count(DISTINCT posts.id) as post_count
       FROM knowledge_topics topics
       LEFT JOIN knowledge_relations rel
         ON rel.to_type = 'topic'
        AND rel.to_id = topics.id
        AND rel.from_type = 'post'
        AND rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
       LEFT JOIN posts
         ON posts.id = rel.from_id
        AND posts.status = 'published'
        AND posts.password IS NULL
        AND posts.is_hidden = 0
        AND posts.deleted_at IS NULL
       WHERE topics.is_public = 1
       GROUP BY topics.id
       ORDER BY post_count DESC, topics.updated_at DESC`,
    )
    .all<KnowledgeTopic>()

  return results.map(mapTopic)
}

export async function getPublicTopicBySlug(db: Database, slug: string): Promise<KnowledgeTopicWithTags | null> {
  await ensureKnowledgeSchema(db)
  const topic = await db
    .prepare("SELECT * FROM knowledge_topics WHERE slug = ? AND is_public = 1")
    .bind(slug)
    .first<KnowledgeTopic>()

  return topic ? mapTopic(topic) : null
}

export async function getPublicTopicPosts(db: Database, topicId: number): Promise<KnowledgeTopicPost[]> {
  await ensureKnowledgeSchema(db)
  const { results } = await db
    .prepare(
      `SELECT posts.*, rel.relation_type, rel.evidence
       FROM knowledge_relations rel
       JOIN posts ON posts.id = rel.from_id
       WHERE rel.from_type = 'post'
         AND rel.to_type = 'topic'
         AND rel.to_id = ?
         AND rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
         AND posts.status = 'published'
         AND posts.password IS NULL
         AND posts.is_hidden = 0
         AND posts.deleted_at IS NULL
       ORDER BY
         CASE rel.relation_type
           WHEN 'mentions' THEN 0
           WHEN 'supports' THEN 1
           WHEN 'contradicts' THEN 2
           ELSE 3
         END,
         posts.published_at DESC`,
    )
    .bind(topicId)
    .all<Post & { relation_type: KnowledgeRelationType; evidence: string | null }>()

  return results.map((post) => ({
    ...mapPostWithTags(post),
    relation_type: normalizeKnowledgeTopicRelationType(post.relation_type),
    evidence: post.evidence || null,
  }))
}

export async function getRelatedPublicTopics(db: Database, topicId: number): Promise<KnowledgeTopicWithTags[]> {
  await ensureKnowledgeSchema(db)
  const { results } = await db
    .prepare(
      `SELECT related.*,
              count(DISTINCT rel_post.from_id) as post_count
       FROM knowledge_relations rel_current
       JOIN knowledge_relations rel_post
        ON rel_post.from_type = 'post'
        AND rel_post.from_id = rel_current.from_id
        AND rel_post.to_type = 'topic'
        AND rel_post.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
       JOIN knowledge_topics related ON related.id = rel_post.to_id
       WHERE rel_current.to_type = 'topic'
         AND rel_current.to_id = ?
         AND rel_current.from_type = 'post'
         AND rel_current.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
         AND related.id != ?
         AND related.is_public = 1
       GROUP BY related.id
       ORDER BY post_count DESC, related.updated_at DESC
       LIMIT 12`,
    )
    .bind(topicId, topicId)
    .all<KnowledgeTopic>()

  return results.map(mapTopic)
}

export async function getTopicPublicSources(db: Database, topicId: number): Promise<KnowledgeSource[]> {
  await ensureKnowledgeSchema(db)
  const { results } = await db
    .prepare(
      `SELECT DISTINCT sources.*
       FROM knowledge_relations topic_rel
       JOIN knowledge_sources sources ON sources.post_id = topic_rel.from_id
       WHERE topic_rel.to_type = 'topic'
         AND topic_rel.to_id = ?
         AND topic_rel.from_type = 'post'
         AND sources.visibility = 'public'
       ORDER BY sources.created_at DESC
       LIMIT 20`,
    )
    .bind(topicId)
    .all<KnowledgeSource>()

  return results
}

export async function getPostKnowledgeContext(db: Database, postId: number) {
  await ensureKnowledgeSchema(db)

  const [topics, backlinks] = await Promise.all([
    db
      .prepare(
        `SELECT topics.*, rel.relation_type, rel.evidence
         FROM knowledge_relations rel
         JOIN knowledge_topics topics ON topics.id = rel.to_id
         WHERE rel.from_type = 'post'
           AND rel.from_id = ?
           AND rel.to_type = 'topic'
           AND rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
           AND topics.is_public = 1
         ORDER BY
           CASE rel.relation_type
             WHEN 'mentions' THEN 0
             WHEN 'supports' THEN 1
             WHEN 'contradicts' THEN 2
             ELSE 3
           END,
           topics.title ASC`,
      )
      .bind(postId)
      .all<KnowledgeTopic & { relation_type: KnowledgeRelationType; evidence: string | null }>(),
    db
      .prepare(
        `SELECT DISTINCT posts.*
         FROM knowledge_relations current_rel
         JOIN knowledge_relations other_rel
           ON other_rel.to_type = 'topic'
          AND other_rel.to_id = current_rel.to_id
          AND other_rel.from_type = 'post'
          AND other_rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
         JOIN posts ON posts.id = other_rel.from_id
         WHERE current_rel.from_type = 'post'
           AND current_rel.from_id = ?
           AND current_rel.to_type = 'topic'
           AND current_rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
           AND posts.id != ?
           AND posts.status = 'published'
           AND posts.password IS NULL
           AND posts.is_hidden = 0
           AND posts.deleted_at IS NULL
         ORDER BY posts.published_at DESC
         LIMIT 8`,
      )
      .bind(postId, postId)
      .all<Post>(),
  ])

  return {
    topics: topics.results.map((topic) => ({
      ...mapTopic(topic),
      relation_type: normalizeKnowledgeTopicRelationType(topic.relation_type),
      evidence: topic.evidence || null,
    })),
    backlinks: backlinks.results.map(mapPostWithTags),
  }
}

export async function searchPublicTopics(db: Database, query: string, limit = 20): Promise<KnowledgeTopicWithTags[]> {
  await ensureKnowledgeSchema(db)
  const trimmed = query.trim()
  if (!trimmed) return []

  const pattern = `%${trimmed}%`
  const { results } = await db
    .prepare(
      `SELECT topics.*,
              count(DISTINCT posts.id) as post_count
       FROM knowledge_topics topics
       LEFT JOIN knowledge_relations rel
         ON rel.to_type = 'topic'
        AND rel.to_id = topics.id
        AND rel.from_type = 'post'
        AND rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')
       LEFT JOIN posts
         ON posts.id = rel.from_id
        AND posts.status = 'published'
        AND posts.password IS NULL
        AND posts.is_hidden = 0
        AND posts.deleted_at IS NULL
       WHERE topics.is_public = 1
         AND (topics.title LIKE ? OR topics.summary LIKE ? OR topics.tags LIKE ?)
       GROUP BY topics.id
       ORDER BY post_count DESC, topics.updated_at DESC
       LIMIT ?`,
    )
    .bind(pattern, pattern, pattern, limit)
    .all<KnowledgeTopic>()

  return results.map(mapTopic)
}
