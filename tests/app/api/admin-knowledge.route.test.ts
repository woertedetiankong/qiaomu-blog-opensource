import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  approveKnowledgeSuggestion: vi.fn(),
  batchUpdateKnowledgeRelations: vi.fn(),
  captureKnowledgeQuery: vi.fn(),
  getKnowledgeAdminDashboard: vi.fn(),
  ignoreKnowledgeSuggestion: vi.fn(),
  mergeDuplicateKnowledgeRelations: vi.fn(),
  mergeDuplicateKnowledgeTopics: vi.fn(),
  runKnowledgeLint: vi.fn(),
  updateKnowledgeRelation: vi.fn(),
  updateKnowledgeSourceVisibility: vi.fn(),
  updateKnowledgeTopic: vi.fn(),
  generateKnowledgeMaintenanceSuggestions: vi.fn(),
  generateKnowledgeSemanticLintSuggestions: vi.fn(),
  updateKnowledgeAiSettings: vi.fn(),
  isAdminAuthenticated: vi.fn(),
  getRouteEnvWithDb: vi.fn(),
  parseJsonBody: vi.fn(),
  cookies: vi.fn(),
}))

vi.mock('@/lib/knowledge', () => ({
  approveKnowledgeSuggestion: mocks.approveKnowledgeSuggestion,
  batchUpdateKnowledgeRelations: mocks.batchUpdateKnowledgeRelations,
  captureKnowledgeQuery: mocks.captureKnowledgeQuery,
  getKnowledgeAdminDashboard: mocks.getKnowledgeAdminDashboard,
  ignoreKnowledgeSuggestion: mocks.ignoreKnowledgeSuggestion,
  mergeDuplicateKnowledgeRelations: mocks.mergeDuplicateKnowledgeRelations,
  mergeDuplicateKnowledgeTopics: mocks.mergeDuplicateKnowledgeTopics,
  runKnowledgeLint: mocks.runKnowledgeLint,
  updateKnowledgeRelation: mocks.updateKnowledgeRelation,
  updateKnowledgeSourceVisibility: mocks.updateKnowledgeSourceVisibility,
  updateKnowledgeTopic: mocks.updateKnowledgeTopic,
}))

vi.mock('@/lib/knowledge-ai', () => ({
  generateKnowledgeMaintenanceSuggestions: mocks.generateKnowledgeMaintenanceSuggestions,
  generateKnowledgeSemanticLintSuggestions: mocks.generateKnowledgeSemanticLintSuggestions,
  updateKnowledgeAiSettings: mocks.updateKnowledgeAiSettings,
}))

vi.mock('@/lib/admin-auth', () => ({
  COOKIE_NAME: 'qmblog_admin',
  isAdminAuthenticated: mocks.isAdminAuthenticated,
}))

vi.mock('@/lib/server/route-helpers', () => ({
  getRouteEnvWithDb: mocks.getRouteEnvWithDb,
  jsonError: (message: string, status = 500) => Response.json({ error: message }, { status }),
  jsonOk: (data: unknown, status = 200) => Response.json(data, { status }),
  parseJsonBody: mocks.parseJsonBody,
}))

vi.mock('next/headers', () => ({
  cookies: mocks.cookies,
}))

import { GET, POST } from '@/app/api/admin/knowledge/route'

describe('/api/admin/knowledge route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.cookies.mockResolvedValue({
      get: vi.fn(() => ({ value: 'admin-token' })),
    })
    mocks.isAdminAuthenticated.mockResolvedValue(true)
    mocks.getRouteEnvWithDb.mockResolvedValue({
      ok: true,
      db: { kind: 'db' },
      env: {},
    })
    mocks.getKnowledgeAdminDashboard.mockResolvedValue({
      suggestions: [],
      topics: [],
      sources: [],
      relations: [],
      duplicateRelations: [],
      events: [],
      stats: { topics: 0, pending: 0, sources: 0, relations: 0 },
    })
    mocks.runKnowledgeLint.mockResolvedValue(2)
    mocks.mergeDuplicateKnowledgeRelations.mockResolvedValue(2)
    mocks.batchUpdateKnowledgeRelations.mockResolvedValue({ updated: 2, relationIds: [12, 13] })
    mocks.mergeDuplicateKnowledgeTopics.mockResolvedValue({ canonicalTopicId: 1, duplicateTopicIds: [2], movedRelations: 3, deletedRelations: 3 })
    mocks.captureKnowledgeQuery.mockResolvedValue({ mode: 'topic_suggestion', suggestionId: 15 })
    mocks.generateKnowledgeMaintenanceSuggestions.mockResolvedValue({ created: 3, posts: 1 })
    mocks.generateKnowledgeSemanticLintSuggestions.mockResolvedValue({ created: 2, posts: 5, topics: 8 })
  })

  it('rejects unauthorized writes before reading the database', async () => {
    mocks.isAdminAuthenticated.mockResolvedValue(false)

    const response = await POST({} as never)

    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(mocks.getRouteEnvWithDb).not.toHaveBeenCalled()
  })

  it('passes GET filters to the dashboard loader', async () => {
    const response = await GET({
      nextUrl: new URL('http://test.local/api/admin/knowledge?type=source_link&postId=7&source=obsidian'),
    } as never)

    expect(response.status).toBe(200)
    expect(mocks.getKnowledgeAdminDashboard).toHaveBeenCalledWith(
      { kind: 'db' },
      { type: 'source_link', postId: 7, source: 'obsidian' },
    )
  })

  it('accepts new lint suggestion filters', async () => {
    const missingSourceResponse = await GET({
      nextUrl: new URL('http://test.local/api/admin/knowledge?type=lint_missing_source'),
    } as never)
    expect(missingSourceResponse.status).toBe(200)

    const thinSummaryResponse = await GET({
      nextUrl: new URL('http://test.local/api/admin/knowledge?type=lint_thin_summary'),
    } as never)
    expect(thinSummaryResponse.status).toBe(200)

    const contradictionResponse = await GET({
      nextUrl: new URL('http://test.local/api/admin/knowledge?type=lint_potential_contradiction'),
    } as never)
    expect(contradictionResponse.status).toBe(200)

    expect(mocks.getKnowledgeAdminDashboard).toHaveBeenNthCalledWith(
      1,
      { kind: 'db' },
      { type: 'lint_missing_source', postId: undefined, source: 'all' },
    )
    expect(mocks.getKnowledgeAdminDashboard).toHaveBeenNthCalledWith(
      2,
      { kind: 'db' },
      { type: 'lint_thin_summary', postId: undefined, source: 'all' },
    )
    expect(mocks.getKnowledgeAdminDashboard).toHaveBeenNthCalledWith(
      3,
      { kind: 'db' },
      { type: 'lint_potential_contradiction', postId: undefined, source: 'all' },
    )
  })

  it('updates a topic through the admin action endpoint', async () => {
    mocks.parseJsonBody.mockResolvedValue({
      action: 'update_topic',
      payload: {
        id: 4,
        title: 'LLM Wiki',
        slug: 'llm-wiki',
        summary: 'Persistent wiki layer',
        tags: ['AI', 'Wiki'],
        isPublic: true,
      },
    })

    const response = await POST({} as never)

    expect(mocks.updateKnowledgeTopic).toHaveBeenCalledWith(
      { kind: 'db' },
      {
        id: 4,
        title: 'LLM Wiki',
        slug: 'llm-wiki',
        summary: 'Persistent wiki layer',
        tags: ['AI', 'Wiki'],
        isPublic: true,
      },
    )
    await expect(response.json()).resolves.toEqual({ success: true })
  })

  it('rejects invalid source visibility values', async () => {
    mocks.parseJsonBody.mockResolvedValue({
      action: 'update_source_visibility',
      id: 8,
      visibility: 'shared',
    })

    const response = await POST({} as never)

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({ error: 'Invalid source visibility' })
    expect(mocks.updateKnowledgeSourceVisibility).not.toHaveBeenCalled()
  })

  it('keeps the existing lint and approve actions working', async () => {
    mocks.parseJsonBody.mockResolvedValueOnce({ action: 'lint' })
    const lintResponse = await POST({} as never)
    await expect(lintResponse.json()).resolves.toEqual({ success: true, created: 2 })

    mocks.parseJsonBody.mockResolvedValueOnce({ action: 'approve', id: 9, payload: { summary: 'ok', relationType: 'supports' } })
    const approveResponse = await POST({} as never)
    await expect(approveResponse.json()).resolves.toEqual({ success: true })

    expect(mocks.runKnowledgeLint).toHaveBeenCalledWith({ kind: 'db' })
    expect(mocks.approveKnowledgeSuggestion).toHaveBeenCalledWith(
      { kind: 'db' },
      { id: 9, payload: { summary: 'ok', relationType: 'supports' } },
    )
  })

  it('stores the dedicated knowledge AI profile', async () => {
    mocks.parseJsonBody.mockResolvedValue({
      action: 'update_ai_settings',
      profileId: 12,
      autoEnabled: true,
      autoDailyLimit: 12,
      autoRetryCount: 2,
    })

    const response = await POST({} as never)

    expect(mocks.updateKnowledgeAiSettings).toHaveBeenCalledWith(
      { kind: 'db' },
      12,
      {
        autoEnabled: true,
        autoDailyLimit: 12,
        autoRetryCount: 2,
      },
      {},
    )
    await expect(response.json()).resolves.toEqual({ success: true })
  })

  it('triggers AI suggestion generation', async () => {
    mocks.parseJsonBody.mockResolvedValue({
      action: 'generate_ai_suggestions',
      postId: 7,
      limit: 1,
    })

    const response = await POST({} as never)

    expect(mocks.generateKnowledgeMaintenanceSuggestions).toHaveBeenCalledWith({
      db: { kind: 'db' },
      env: {},
      postId: 7,
      limit: 1,
    })
    await expect(response.json()).resolves.toEqual({ success: true, created: 3, posts: 1 })
  })

  it('triggers AI semantic lint generation', async () => {
    mocks.parseJsonBody.mockResolvedValue({
      action: 'generate_semantic_lint',
      limit: 5,
    })

    const response = await POST({} as never)

    expect(mocks.generateKnowledgeSemanticLintSuggestions).toHaveBeenCalledWith({
      db: { kind: 'db' },
      env: {},
      limit: 5,
    })
    await expect(response.json()).resolves.toEqual({ success: true, created: 2, posts: 5, topics: 8 })
  })

  it('updates and merges knowledge relations', async () => {
    mocks.parseJsonBody.mockResolvedValueOnce({
      action: 'update_relation',
      id: 12,
      relationType: 'contradicts',
      evidence: '修正旧观点',
    })
    const updateResponse = await POST({} as never)
    await expect(updateResponse.json()).resolves.toEqual({ success: true })

    mocks.parseJsonBody.mockResolvedValueOnce({
      action: 'merge_duplicate_relations',
      postId: 7,
      topicId: 2,
      keepRelationId: 12,
    })
    const mergeResponse = await POST({} as never)
    await expect(mergeResponse.json()).resolves.toEqual({ success: true, deleted: 2 })

    expect(mocks.updateKnowledgeRelation).toHaveBeenCalledWith(
      { kind: 'db' },
      { id: 12, relationType: 'contradicts', evidence: '修正旧观点' },
    )
    expect(mocks.mergeDuplicateKnowledgeRelations).toHaveBeenCalledWith(
      { kind: 'db' },
      { postId: 7, topicId: 2, keepRelationId: 12 },
    )
  })

  it('handles batch relation updates, duplicate topic merge, and query capture', async () => {
    mocks.parseJsonBody.mockResolvedValueOnce({
      action: 'batch_update_relations',
      relationIds: [12, '13'],
      relationType: 'related',
      evidence: '共同证据',
    })
    const batchResponse = await POST({} as never)
    await expect(batchResponse.json()).resolves.toEqual({ success: true, updated: 2, relationIds: [12, 13] })

    mocks.parseJsonBody.mockResolvedValueOnce({
      action: 'merge_duplicate_topics',
      canonicalTopicId: 1,
      duplicateTopicIds: [2],
    })
    const mergeTopicResponse = await POST({} as never)
    await expect(mergeTopicResponse.json()).resolves.toEqual({
      success: true,
      canonicalTopicId: 1,
      duplicateTopicIds: [2],
      movedRelations: 3,
      deletedRelations: 3,
    })

    mocks.parseJsonBody.mockResolvedValueOnce({
      action: 'capture_query',
      mode: 'topic_suggestion',
      query: '知识花园怎么维护',
      topicTitle: '知识花园维护',
      notes: '保留上下文',
      conclusion: '进入审核队列',
    })
    const captureResponse = await POST({} as never)
    await expect(captureResponse.json()).resolves.toEqual({ success: true, mode: 'topic_suggestion', suggestionId: 15 })

    expect(mocks.batchUpdateKnowledgeRelations).toHaveBeenCalledWith(
      { kind: 'db' },
      { ids: [12, 13], relationType: 'related', evidence: '共同证据' },
    )
    expect(mocks.mergeDuplicateKnowledgeTopics).toHaveBeenCalledWith(
      { kind: 'db' },
      { canonicalTopicId: 1, duplicateTopicIds: [2] },
    )
    expect(mocks.captureKnowledgeQuery).toHaveBeenCalledWith(
      { kind: 'db' },
      {
        mode: 'topic_suggestion',
        query: '知识花园怎么维护',
        topicTitle: '知识花园维护',
        notes: '保留上下文',
        conclusion: '进入审核队列',
      },
    )
  })
})
