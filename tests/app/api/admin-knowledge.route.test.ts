import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  approveKnowledgeSuggestion: vi.fn(),
  getKnowledgeAdminDashboard: vi.fn(),
  ignoreKnowledgeSuggestion: vi.fn(),
  runKnowledgeLint: vi.fn(),
  updateKnowledgeSourceVisibility: vi.fn(),
  updateKnowledgeTopic: vi.fn(),
  generateKnowledgeMaintenanceSuggestions: vi.fn(),
  updateKnowledgeAiSettings: vi.fn(),
  isAdminAuthenticated: vi.fn(),
  getRouteEnvWithDb: vi.fn(),
  parseJsonBody: vi.fn(),
  cookies: vi.fn(),
}))

vi.mock('@/lib/knowledge', () => ({
  approveKnowledgeSuggestion: mocks.approveKnowledgeSuggestion,
  getKnowledgeAdminDashboard: mocks.getKnowledgeAdminDashboard,
  ignoreKnowledgeSuggestion: mocks.ignoreKnowledgeSuggestion,
  runKnowledgeLint: mocks.runKnowledgeLint,
  updateKnowledgeSourceVisibility: mocks.updateKnowledgeSourceVisibility,
  updateKnowledgeTopic: mocks.updateKnowledgeTopic,
}))

vi.mock('@/lib/knowledge-ai', () => ({
  generateKnowledgeMaintenanceSuggestions: mocks.generateKnowledgeMaintenanceSuggestions,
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
      events: [],
      stats: { topics: 0, pending: 0, sources: 0, relations: 0 },
    })
    mocks.runKnowledgeLint.mockResolvedValue(2)
    mocks.generateKnowledgeMaintenanceSuggestions.mockResolvedValue({ created: 3, posts: 1 })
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
})
