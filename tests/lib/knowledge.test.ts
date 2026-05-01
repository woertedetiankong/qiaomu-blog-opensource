import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/repositories/schema', () => ({
  ensureSchema: vi.fn(),
}))

import {
  approveKnowledgeSuggestion,
  batchUpdateKnowledgeRelations,
  buildKnowledgeSlug,
  captureKnowledgeQuery,
  getKnowledgeAdminDashboard,
  getKnowledgeDuplicateRelationGroups,
  getPublicTopicIndexSections,
  getPublicTopicNetwork,
  getPublicTopicPosts,
  getPublicTopicTimeline,
  mergeDuplicateKnowledgeTopics,
  mergeDuplicateKnowledgeRelations,
  runKnowledgeLint,
  updateKnowledgeRelation,
  updateKnowledgeSourceVisibility,
  updateKnowledgeTopic,
  type KnowledgeSuggestion,
} from '@/lib/knowledge'
import type { Post } from '@/lib/repositories/types'
import type { Database } from '@/lib/repositories/schema'

type Query = {
  sql: string
  binds: Array<string | number | null>
}

class FakeStatement {
  binds: Array<string | number | null> = []

  constructor(
    private db: FakeDb,
    private sql: string,
  ) {}

  bind(...values: Array<string | number | null>) {
    this.binds = values
    return this
  }

  async first<T>() {
    this.db.queries.push({ sql: this.sql, binds: this.binds })
    if (this.sql.includes('WHERE dedupe_key = ?')) {
      const suggestion = this.db.suggestions.find((item) => item.dedupe_key === this.binds[0] && item.status === 'pending')
      return (suggestion ? { id: suggestion.id } : null) as T
    }
    if (this.sql.includes('WHERE slug = ? AND id != ?')) {
      return this.db.slugConflict as T
    }
    if (this.sql.includes('FROM knowledge_topics WHERE id = ?')) {
      return { id: this.binds[0] } as T
    }
    if (this.sql.includes('SELECT id FROM knowledge_topics WHERE slug = ?')) {
      const topic = this.db.topics.find((item) => item.slug === this.binds[0])
      return (topic ? { id: topic.id } : null) as T
    }
    if (this.sql.includes('SELECT id, slug, title FROM knowledge_topics WHERE id = ?')) {
      const topic = this.db.topicRows.find((item) => item.id === Number(this.binds[0]))
      return (topic ? { id: topic.id, slug: topic.slug, title: topic.title } : null) as T
    }
    if (this.sql.includes('FROM knowledge_sources WHERE id = ?')) {
      return { id: this.binds[0] } as T
    }
    if (this.sql.includes('FROM knowledge_suggestions') && this.sql.includes("status = 'pending'")) {
      const suggestion = this.db.suggestions.find((item) => item.id === Number(this.binds[0]) && item.status === 'pending')
      return (suggestion || null) as T
    }
    if (this.sql.includes('FROM knowledge_relations') && this.sql.includes('WHERE id = ?')) {
      const relation = this.db.relationRows.find((item) => item.id === Number(this.binds[0]))
      return (relation ? { id: relation.id, from_id: relation.from_id, to_id: relation.to_id } : null) as T
    }
    if (this.sql.includes('FROM knowledge_relations') && this.sql.includes('relation_type = ?') && this.sql.includes('id != ?')) {
      const conflict = this.db.relationRows.find((item) => (
        item.from_id === Number(this.binds[0]) &&
        item.to_id === Number(this.binds[1]) &&
        item.relation_type === this.binds[2] &&
        item.id !== Number(this.binds[3])
      ))
      return (conflict ? { id: conflict.id } : null) as T
    }
    if (this.sql.includes('count(*) as count')) {
      return { count: 0 } as T
    }
    return null as T
  }

  async all<T>() {
    this.db.queries.push({ sql: this.sql, binds: this.binds })
    if (this.sql.includes('FROM knowledge_suggestions')) {
      return { results: this.db.suggestions as T[] }
    }
    if (this.sql.includes('left_topic.id as left_id')) {
      return { results: this.db.topicPairs as T[] }
    }
    if (this.sql.includes('shared_post_count') && this.sql.includes('JOIN knowledge_topics related')) {
      return { results: this.db.networkRows as T[] }
    }
    if (this.sql.includes('SELECT posts.*, rel.relation_type, rel.evidence')) {
      return { results: this.db.topicPosts as T[] }
    }
    if (this.sql.includes('FROM posts') && this.sql.includes('HAVING count(rel.id) = 0')) {
      return { results: this.db.missingTopicPosts as T[] }
    }
    if (this.sql.includes('FROM knowledge_topics topics') && this.sql.includes('HAVING count(rel.id) = 0')) {
      return { results: this.db.orphanTopics as T[] }
    }
    if (this.sql.includes('ORDER BY topics.title ASC')) {
      return { results: this.db.publicTopics as T[] }
    }
    if (this.sql.includes("length(trim(coalesce(topics.summary, ''))) < 20")) {
      return { results: this.db.thinSummaryTopics as T[] }
    }
    if (this.sql.includes('ORDER BY post_count DESC, topics.updated_at DESC')) {
      return { results: this.db.publicTopics as T[] }
    }
    if (this.sql.includes('latest.latest_post_at')) {
      return { results: this.db.staleSummaryTopics as T[] }
    }
    if (this.sql.includes('SELECT id, slug, title') && this.sql.includes('WHERE id IN')) {
      return { results: this.db.topicRows.filter((item) => this.binds.includes(item.id)) as T[] }
    }
    if (this.sql.includes('SELECT from_type, from_id, relation_type, evidence')) {
      return { results: this.db.topicRelationMoves.filter((item) => item.to_id === Number(this.binds[0])) as T[] }
    }
    if (this.sql.includes('FROM posts') && this.sql.includes('HAVING count(sources.id) = 0')) {
      return { results: this.db.missingSourcePosts as T[] }
    }
    if (this.sql.includes('FROM knowledge_relations rel') && this.sql.includes('JOIN knowledge_topics topics')) {
      return { results: this.db.adminRelations as T[] }
    }
    if (this.sql.includes('SELECT id, relation_type') && this.sql.includes('FROM knowledge_relations')) {
      return { results: this.db.relationRows.filter((item) => item.from_id === Number(this.binds[0]) && item.to_id === Number(this.binds[1])) as T[] }
    }
    return { results: [] as T[] }
  }

  async run() {
    this.db.queries.push({ sql: this.sql, binds: this.binds })
    if (this.sql.includes('INSERT INTO knowledge_suggestions')) {
      const suggestion: KnowledgeSuggestion = {
        id: this.db.nextSuggestionId,
        post_id: typeof this.binds[0] === 'number' ? this.binds[0] : null,
        type: String(this.binds[1]) as KnowledgeSuggestion['type'],
        payload: String(this.binds[2]),
        status: 'pending',
        dedupe_key: String(this.binds[3]),
        created_at: 1,
        updated_at: 1,
      }
      this.db.suggestions.push(suggestion)
      this.db.nextSuggestionId += 1
      return { meta: { changes: 1, last_row_id: suggestion.id } }
    }
    if (this.sql.includes('INSERT INTO posts')) {
      this.db.insertedPost = this.binds
      return { meta: { changes: 1, last_row_id: this.db.nextPostId++ } }
    }
    if (this.sql.includes('INSERT INTO knowledge_events')) {
      this.db.insertedEvents.push({
        eventType: String(this.binds[0]),
        targetType: this.binds[1] === null ? null : String(this.binds[1]),
        targetId: this.binds[2] === null ? null : Number(this.binds[2]),
        payload: this.binds[3] ? JSON.parse(String(this.binds[3])) as Record<string, unknown> : null,
      })
      return { meta: { changes: 1, last_row_id: this.db.insertedEvents.length } }
    }
    if (this.sql.includes('SET is_public = 0')) {
      this.db.hiddenTopicIds = this.binds.map(Number)
      return { meta: { changes: this.binds.length } }
    }
    if (this.sql.includes('UPDATE knowledge_topics')) {
      this.db.updatedTopic = this.binds
      return { meta: { changes: this.db.topicChanges } }
    }
    if (this.sql.includes('UPDATE knowledge_sources')) {
      this.db.updatedSource = this.binds
      return { meta: { changes: this.db.sourceChanges } }
    }
    if (this.sql.includes('INSERT INTO knowledge_topics')) {
      const slug = String(this.binds[0])
      const existing = this.db.topics.find((item) => item.slug === slug)
      if (!existing) {
        this.db.topics.push({ id: this.db.topics.length + 1, slug })
      }
    }
    if (this.sql.includes('INSERT OR IGNORE INTO knowledge_relations')) {
      this.db.insertedRelation = this.binds
      this.db.insertedRelations.push(this.binds)
    }
    if (this.sql.includes('UPDATE knowledge_relations')) {
      this.db.updatedRelation = this.binds
    }
    if (this.sql.includes('DELETE FROM knowledge_relations')) {
      this.db.deletedRelations.push(Number(this.binds[0]))
      return { meta: { changes: 1, last_row_id: 1 } }
    }
    return { meta: { changes: 1, last_row_id: 1 } }
  }
}

class FakeDb {
  queries: Query[] = []
  nextSuggestionId = 1
  nextPostId = 100
  updatedTopic: Array<string | number | null> = []
  updatedSource: Array<string | number | null> = []
  insertedPost: Array<string | number | null> = []
  slugConflict: { id: number } | null = null
  topicChanges = 1
  sourceChanges = 1
  suggestions: KnowledgeSuggestion[] = []
  topics: Array<{ id: number; slug: string }> = []
  topicRows: Array<{ id: number; slug: string; title: string }> = []
  insertedRelation: Array<string | number | null> = []
  insertedRelations: Array<Array<string | number | null>> = []
  updatedRelation: Array<string | number | null> = []
  deletedRelations: number[] = []
  hiddenTopicIds: number[] = []
  topicPosts: Array<Post & { relation_type: string; evidence: string | null }> = []
  adminRelations: Array<{
    id: number
    post_id: number
    post_title: string
    post_slug: string
    topic_id: number
    topic_title: string
    topic_slug: string
    relation_type: string
    evidence: string | null
    created_at: number
  }> = []
  relationRows: Array<{ id: number; from_id: number; to_id: number; relation_type: string }> = []
  missingTopicPosts: Array<{ id: number; title: string; slug: string }> = []
  orphanTopics: Array<{ id: number; title: string; slug: string }> = []
  publicTopics: Array<{
    id: number
    slug: string
    title: string
    summary: string | null
    tags: string | null
    is_public: number
    created_at: number
    updated_at: number
    post_count: number
  }> = []
  thinSummaryTopics: Array<{ id: number; title: string; slug: string; summary: string | null; post_count: number }> = []
  staleSummaryTopics: Array<{
    id: number
    title: string
    slug: string
    summary: string | null
    updated_at: number
    latest_post_id: number
    latest_post_title: string
    latest_post_slug: string
    latest_post_at: number
    latest_relation_at: number
  }> = []
  missingSourcePosts: Array<{ id: number; title: string; slug: string }> = []
  topicPairs: Array<{ left_id: number; right_id: number; shared_post_count: number }> = []
  networkRows: Array<{ id: number; slug: string; title: string; shared_post_count: number }> = []
  topicRelationMoves: Array<{ to_id: number; from_type: string; from_id: number; relation_type: string; evidence: string | null }> = []
  insertedEvents: Array<{
    eventType: string
    targetType: string | null
    targetId: number | null
    payload: Record<string, unknown> | null
  }> = []

  prepare(sql: string) {
    return new FakeStatement(this, sql)
  }

  asDatabase() {
    return this as unknown as Database
  }
}

describe('knowledge helpers', () => {
  it('builds readable slugs for latin topic names', () => {
    expect(buildKnowledgeSlug('LLM Wiki Pattern')).toBe('llm-wiki-pattern')
  })

  it('falls back to a stable topic slug for non-latin names', () => {
    const slug = buildKnowledgeSlug('知识花园')
    expect(slug).toMatch(/^topic-[a-z0-9]+$/)
    expect(buildKnowledgeSlug('知识花园')).toBe(slug)
  })

  it('updates topic fields and serializes tags', async () => {
    const db = new FakeDb()

    await updateKnowledgeTopic(db.asDatabase(), {
      id: 3,
      title: '  LLM Wiki  ',
      slug: 'LLM Wiki',
      summary: '  持久知识层  ',
      tags: [' ai ', '', 'wiki'],
      isPublic: false,
    })

    expect(db.updatedTopic).toEqual([
      'LLM Wiki',
      'llm-wiki',
      '持久知识层',
      JSON.stringify(['ai', 'wiki']),
      0,
      3,
    ])
  })

  it('rejects duplicate topic slugs before updating', async () => {
    const db = new FakeDb()
    db.slugConflict = { id: 9 }

    await expect(updateKnowledgeTopic(db.asDatabase(), {
      id: 3,
      title: 'LLM Wiki',
      slug: 'llm-wiki',
      summary: '',
      tags: [],
      isPublic: true,
    })).rejects.toThrow('Topic slug already exists')

    expect(db.updatedTopic).toEqual([])
  })

  it('updates source visibility', async () => {
    const db = new FakeDb()

    await updateKnowledgeSourceVisibility(db.asDatabase(), 12, 'public')

    expect(db.updatedSource).toEqual(['public', 12])
  })

  it('applies admin suggestion filters for type, post, and obsidian source', async () => {
    const db = new FakeDb()

    await getKnowledgeAdminDashboard(db.asDatabase(), {
      type: 'source_link',
      postId: 7,
      source: 'obsidian',
    })

    const suggestionQuery = db.queries.find((query) => query.sql.includes('FROM knowledge_suggestions'))
    expect(suggestionQuery?.sql).toContain('type = ?')
    expect(suggestionQuery?.sql).toContain('post_id = ?')
    expect(suggestionQuery?.sql).toContain('knowledge_sources sources')
    expect(suggestionQuery?.binds).toEqual(['source_link', 7])
  })

  it('approves topic suggestions with the selected relation type', async () => {
    const db = new FakeDb()
    db.suggestions = [{
      id: 1,
      post_id: 7,
      type: 'topic_mention',
      payload: JSON.stringify({
        postId: 7,
        topicTitle: 'LLM Wiki',
        topicSlug: 'llm-wiki',
        evidence: '持久主题页',
      }),
      status: 'pending',
      dedupe_key: 'topic:llm-wiki:post:7',
      created_at: 1,
      updated_at: 1,
    }]

    await approveKnowledgeSuggestion(db.asDatabase(), {
      id: 1,
      payload: { relationType: 'supports' },
    })

    expect(db.insertedRelation).toEqual([7, 1, 'supports', '持久主题页'])
  })

  it('returns public topic posts with relation metadata', async () => {
    const db = new FakeDb()
    db.topicPosts = [{
      id: 7,
      slug: 'llm-wiki',
      title: 'LLM Wiki Pattern',
      content: '',
      html: '',
      description: null,
      category: null,
      tags: JSON.stringify(['wiki']),
      status: 'published',
      password: null,
      is_pinned: 0,
      is_hidden: 0,
      cover_image: null,
      deleted_at: null,
      published_at: 1,
      updated_at: 1,
      view_count: 0,
      relation_type: 'contradicts',
      evidence: '修正了旧摘要',
    }]

    const posts = await getPublicTopicPosts(db.asDatabase(), 2)
    const query = db.queries.find((item) => item.sql.includes('SELECT posts.*, rel.relation_type, rel.evidence'))

    expect(query?.sql).toContain("rel.relation_type IN ('mentions', 'supports', 'contradicts', 'related')")
    expect(posts[0]).toEqual(expect.objectContaining({
      relation_type: 'contradicts',
      evidence: '修正了旧摘要',
      tags: ['wiki'],
    }))
  })

  it('groups duplicate post-topic relations for admin review', () => {
    const groups = getKnowledgeDuplicateRelationGroups([
      {
        id: 1,
        post_id: 7,
        post_title: 'Post',
        post_slug: 'post',
        topic_id: 2,
        topic_title: 'Topic',
        topic_slug: 'topic',
        relation_type: 'mentions',
        evidence: null,
        created_at: 2,
      },
      {
        id: 2,
        post_id: 7,
        post_title: 'Post',
        post_slug: 'post',
        topic_id: 2,
        topic_title: 'Topic',
        topic_slug: 'topic',
        relation_type: 'supports',
        evidence: 'evidence',
        created_at: 1,
      },
    ])

    expect(groups).toEqual([expect.objectContaining({
      key: '7:2',
      relations: [
        expect.objectContaining({ id: 2, relation_type: 'supports' }),
        expect.objectContaining({ id: 1, relation_type: 'mentions' }),
      ],
    })])
  })

  it('updates relation type and evidence', async () => {
    const db = new FakeDb()
    db.relationRows = [{ id: 4, from_id: 7, to_id: 2, relation_type: 'mentions' }]

    await updateKnowledgeRelation(db.asDatabase(), {
      id: 4,
      relationType: 'supports',
      evidence: ' 支持证据 ',
    })

    expect(db.updatedRelation).toEqual(['supports', '支持证据', 4])
    expect(db.insertedEvents.some((event) => event.eventType === 'update_relation')).toBe(true)
  })

  it('rejects relation updates that would duplicate an existing relation type', async () => {
    const db = new FakeDb()
    db.relationRows = [
      { id: 4, from_id: 7, to_id: 2, relation_type: 'mentions' },
      { id: 5, from_id: 7, to_id: 2, relation_type: 'supports' },
    ]

    await expect(updateKnowledgeRelation(db.asDatabase(), {
      id: 4,
      relationType: 'supports',
      evidence: '',
    })).rejects.toThrow('Relation type already exists')
  })

  it('merges duplicate relation rows by keeping one relation', async () => {
    const db = new FakeDb()
    db.relationRows = [
      { id: 4, from_id: 7, to_id: 2, relation_type: 'mentions' },
      { id: 5, from_id: 7, to_id: 2, relation_type: 'supports' },
      { id: 6, from_id: 7, to_id: 2, relation_type: 'related' },
    ]

    await expect(mergeDuplicateKnowledgeRelations(db.asDatabase(), {
      postId: 7,
      topicId: 2,
      keepRelationId: 5,
    })).resolves.toBe(2)

    expect(db.deletedRelations).toEqual([4, 6])
    expect(db.insertedEvents.some((event) => event.eventType === 'merge_duplicate_relations')).toBe(true)
  })

  it('creates expanded lint suggestions with category counts and dedupes repeated runs', async () => {
    const db = new FakeDb()
    db.missingTopicPosts = [{ id: 7, title: '无主题文章', slug: 'missing-topic-post' }]
    db.orphanTopics = [{ id: 11, title: '孤立主题', slug: 'orphan-topic' }]
    db.publicTopics = [
      {
        id: 21,
        title: 'LLM Wiki',
        slug: 'llm-wiki',
        summary: '持久知识层',
        tags: null,
        is_public: 1,
        created_at: 1,
        updated_at: 1,
        post_count: 3,
      },
      {
        id: 22,
        title: 'llm-wiki',
        slug: 'llm-wiki-copy',
        summary: '重复主题',
        tags: null,
        is_public: 1,
        created_at: 1,
        updated_at: 1,
        post_count: 1,
      },
    ]
    db.thinSummaryTopics = [{ id: 31, title: '摘要偏薄主题', slug: 'thin-summary-topic', summary: '', post_count: 2 }]
    db.missingSourcePosts = [{ id: 41, title: '缺少来源文章', slug: 'missing-source-post' }]

    await expect(runKnowledgeLint(db.asDatabase())).resolves.toBe(5)

    expect(db.suggestions.map((item) => item.type)).toEqual([
      'lint_missing_topic',
      'lint_orphan_topic',
      'lint_duplicate_topic',
      'lint_thin_summary',
      'lint_missing_source',
    ])

    const duplicatePayload = JSON.parse(db.suggestions.find((item) => item.type === 'lint_duplicate_topic')?.payload || '{}') as {
      topics?: Array<{ slug: string }>
    }
    expect(duplicatePayload.topics?.map((topic) => topic.slug)).toEqual(['llm-wiki', 'llm-wiki-copy'])

    const lintEvent = db.insertedEvents.find((event) => event.eventType === 'lint')
    expect(lintEvent?.payload).toEqual({
      created: 5,
      counts: {
        missingTopic: 1,
        orphanTopic: 1,
        duplicateTopic: 1,
        thinSummary: 1,
        missingSource: 1,
        staleSummary: 0,
      },
    })

    await expect(runKnowledgeLint(db.asDatabase())).resolves.toBe(0)
    expect(db.suggestions).toHaveLength(5)
    expect(db.insertedEvents.at(-1)?.payload).toEqual({
      created: 0,
      counts: {
        missingTopic: 0,
        orphanTopic: 0,
        duplicateTopic: 0,
        thinSummary: 0,
        missingSource: 0,
        staleSummary: 0,
      },
    })
  })

  it('builds public topic index sections and clusters from shared posts', async () => {
    const db = new FakeDb()
    db.publicTopics = [
      { id: 1, slug: 'alpha', title: 'Alpha', summary: null, tags: '[]', is_public: 1, created_at: 1, updated_at: 5, post_count: 4 },
      { id: 2, slug: 'beta', title: 'Beta', summary: null, tags: '[]', is_public: 1, created_at: 1, updated_at: 3, post_count: 2 },
      { id: 3, slug: 'orphan', title: 'Orphan', summary: null, tags: '[]', is_public: 1, created_at: 1, updated_at: 4, post_count: 0 },
    ]
    db.topicPairs = [{ left_id: 1, right_id: 2, shared_post_count: 2 }]

    const sections = await getPublicTopicIndexSections(db.asDatabase())

    expect(sections.popular.map((topic) => topic.slug)).toEqual(['alpha', 'beta'])
    expect(sections.recent.map((topic) => topic.slug)).toEqual(['alpha', 'orphan', 'beta'])
    expect(sections.orphan.map((topic) => topic.slug)).toEqual(['orphan'])
    expect(sections.clusters[0]).toEqual(expect.objectContaining({ key: 'alpha:beta', post_count: 6 }))
  })

  it('returns topic timeline and network data', async () => {
    const db = new FakeDb()
    db.topicPosts = [
      {
        id: 7,
        slug: 'old',
        title: 'Old',
        content: '',
        html: '',
        description: null,
        category: null,
        tags: null,
        status: 'published',
        password: null,
        is_pinned: 0,
        is_hidden: 0,
        cover_image: null,
        deleted_at: null,
        published_at: 1,
        updated_at: 1,
        view_count: 0,
        relation_type: 'mentions',
        evidence: null,
      },
      {
        id: 8,
        slug: 'new',
        title: 'New',
        content: '',
        html: '',
        description: null,
        category: null,
        tags: null,
        status: 'published',
        password: null,
        is_pinned: 0,
        is_hidden: 0,
        cover_image: null,
        deleted_at: null,
        published_at: 5,
        updated_at: 5,
        view_count: 0,
        relation_type: 'supports',
        evidence: '证据',
      },
    ]
    db.networkRows = [{ id: 2, slug: 'beta', title: 'Beta', shared_post_count: 3 }]

    const timeline = await getPublicTopicTimeline(db.asDatabase(), 1)
    const network = await getPublicTopicNetwork(db.asDatabase(), {
      id: 1,
      slug: 'alpha',
      title: 'Alpha',
      summary: null,
      tags: [],
      is_public: 1,
      created_at: 1,
      updated_at: 1,
      post_count: 2,
    })

    expect(timeline.map((post) => post.slug)).toEqual(['new', 'old'])
    expect(network.nodes).toEqual([
      expect.objectContaining({ id: 1, current: true }),
      expect.objectContaining({ id: 2, current: false, post_count: 3 }),
    ])
    expect(network.edges).toEqual([{ from: 1, to: 2, shared_post_count: 3 }])
  })

  it('creates stale summary lint suggestions and can approve a suggested summary', async () => {
    const db = new FakeDb()
    db.staleSummaryTopics = [{
      id: 9,
      title: '旧摘要主题',
      slug: 'old-summary',
      summary: '旧摘要',
      updated_at: 1,
      latest_post_id: 7,
      latest_post_title: '新文章',
      latest_post_slug: 'new-post',
      latest_post_at: 10,
      latest_relation_at: 8,
    }]

    await expect(runKnowledgeLint(db.asDatabase())).resolves.toBe(1)
    expect(db.suggestions[0].type).toBe('lint_stale_summary')

    await approveKnowledgeSuggestion(db.asDatabase(), {
      id: db.suggestions[0].id,
      payload: { suggestedSummary: '新摘要' },
    })

    expect(db.updatedTopic).toEqual(['新摘要', 9])
    expect(db.insertedEvents.some((event) => event.eventType === 'approve_stale_summary')).toBe(true)
  })

  it('batch updates relations and logs the batch event', async () => {
    const db = new FakeDb()
    db.relationRows = [
      { id: 4, from_id: 7, to_id: 2, relation_type: 'mentions' },
      { id: 5, from_id: 8, to_id: 3, relation_type: 'mentions' },
    ]

    await expect(batchUpdateKnowledgeRelations(db.asDatabase(), {
      ids: [4, 5],
      relationType: 'related',
      evidence: '共同证据',
    })).resolves.toEqual({ updated: 2, relationIds: [4, 5] })

    expect(db.updatedRelation).toEqual(['related', '共同证据', 5])
    expect(db.insertedEvents.some((event) => event.eventType === 'batch_update_relations')).toBe(true)
  })

  it('merges duplicate topics by moving relations and hiding duplicates', async () => {
    const db = new FakeDb()
    db.topicRows = [
      { id: 1, slug: 'alpha', title: 'Alpha' },
      { id: 2, slug: 'alpha-copy', title: 'Alpha Copy' },
    ]
    db.topicRelationMoves = [
      { to_id: 2, from_type: 'post', from_id: 7, relation_type: 'mentions', evidence: '证据' },
    ]

    await expect(mergeDuplicateKnowledgeTopics(db.asDatabase(), {
      canonicalTopicId: 1,
      duplicateTopicIds: [2],
    })).resolves.toEqual(expect.objectContaining({
      canonicalTopicId: 1,
      duplicateTopicIds: [2],
      movedRelations: 1,
    }))

    expect(db.insertedRelations.at(-1)).toEqual(['post', 7, 1, 'mentions', '证据'])
    expect(db.hiddenTopicIds).toEqual([2])
    expect(db.insertedEvents.some((event) => event.eventType === 'merge_duplicate_topics')).toBe(true)
  })

  it('captures a query as a topic suggestion or draft post', async () => {
    const db = new FakeDb()

    const suggestion = await captureKnowledgeQuery(db.asDatabase(), {
      mode: 'topic_suggestion',
      query: '如何维护知识花园',
      conclusion: '需要人工审核队列',
      topicTitle: '知识花园维护',
    })
    expect(suggestion).toEqual({ mode: 'topic_suggestion', suggestionId: 1 })
    expect(db.suggestions[0].type).toBe('topic_mention')

    const draft = await captureKnowledgeQuery(db.asDatabase(), {
      mode: 'draft_post',
      query: '知识花园复盘',
      notes: '保留为草稿',
    })
    expect(draft).toEqual(expect.objectContaining({ mode: 'draft_post', postId: 100 }))
    expect(db.insertedPost[7]).toBe('draft')
    expect(db.insertedEvents.some((event) => event.eventType === 'capture_query_draft_post')).toBe(true)
  })
})
