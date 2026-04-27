import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/repositories/schema', () => ({
  ensureSchema: vi.fn(),
}))

import {
  approveKnowledgeSuggestion,
  buildKnowledgeSlug,
  getKnowledgeAdminDashboard,
  getPublicTopicPosts,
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
    if (this.sql.includes('FROM knowledge_sources WHERE id = ?')) {
      return { id: this.binds[0] } as T
    }
    if (this.sql.includes('FROM knowledge_suggestions') && this.sql.includes("status = 'pending'")) {
      const suggestion = this.db.suggestions.find((item) => item.id === Number(this.binds[0]) && item.status === 'pending')
      return (suggestion || null) as T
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
    if (this.sql.includes('SELECT posts.*, rel.relation_type, rel.evidence')) {
      return { results: this.db.topicPosts as T[] }
    }
    return { results: [] as T[] }
  }

  async run() {
    this.db.queries.push({ sql: this.sql, binds: this.binds })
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
    }
    return { meta: { changes: 1, last_row_id: 1 } }
  }
}

class FakeDb {
  queries: Query[] = []
  updatedTopic: Array<string | number | null> = []
  updatedSource: Array<string | number | null> = []
  slugConflict: { id: number } | null = null
  topicChanges = 1
  sourceChanges = 1
  suggestions: KnowledgeSuggestion[] = []
  topics: Array<{ id: number; slug: string }> = []
  insertedRelation: Array<string | number | null> = []
  topicPosts: Array<Post & { relation_type: string; evidence: string | null }> = []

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
})
