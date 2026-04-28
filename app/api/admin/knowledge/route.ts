import { isAdminAuthenticated, COOKIE_NAME } from '@/lib/admin-auth'
import { getRouteEnvWithDb, jsonError, jsonOk, parseJsonBody } from '@/lib/server/route-helpers'
import {
  approveKnowledgeSuggestion,
  batchUpdateKnowledgeRelations,
  captureKnowledgeQuery,
  getKnowledgeAdminDashboard,
  ignoreKnowledgeSuggestion,
  mergeDuplicateKnowledgeRelations,
  mergeDuplicateKnowledgeTopics,
  runKnowledgeLint,
  updateKnowledgeRelation,
  updateKnowledgeSourceVisibility,
  updateKnowledgeTopic,
  type KnowledgeSuggestionFilters,
  type KnowledgeSuggestionType,
  type KnowledgeTopicRelationType,
} from '@/lib/knowledge'
import {
  generateKnowledgeMaintenanceSuggestions,
  generateKnowledgeSemanticLintSuggestions,
  updateKnowledgeAiSettings,
} from '@/lib/knowledge-ai'
import { cookies } from 'next/headers'
import type { NextRequest } from 'next/server'

async function checkAdmin() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  return isAdminAuthenticated(token)
}

const suggestionTypes: KnowledgeSuggestionType[] = [
  'topic_mention',
  'source_link',
  'lint_missing_topic',
  'lint_orphan_topic',
  'lint_duplicate_topic',
  'lint_thin_summary',
  'lint_missing_source',
  'lint_missing_concept',
  'lint_potential_contradiction',
  'lint_stale_summary',
]

function parseFilters(req: NextRequest): KnowledgeSuggestionFilters {
  const type = req.nextUrl.searchParams.get('type') || 'all'
  const postId = Number(req.nextUrl.searchParams.get('postId') || 0)
  const source = req.nextUrl.searchParams.get('source') === 'obsidian' ? 'obsidian' : 'all'

  return {
    type: suggestionTypes.includes(type as KnowledgeSuggestionType) ? type as KnowledgeSuggestionType : 'all',
    postId: postId > 0 ? postId : undefined,
    source,
  }
}

export async function GET(req: NextRequest) {
  if (!(await checkAdmin())) return jsonError('Unauthorized', 401)

  const route = await getRouteEnvWithDb('DB unavailable')
  if (!route.ok) return route.response

  return jsonOk(await getKnowledgeAdminDashboard(route.db, parseFilters(req)))
}

export async function POST(req: NextRequest) {
  if (!(await checkAdmin())) return jsonError('Unauthorized', 401)

  const route = await getRouteEnvWithDb('DB unavailable')
  if (!route.ok) return route.response

  const body = await parseJsonBody<{
    action?:
      | 'approve'
      | 'ignore'
      | 'lint'
      | 'update_topic'
      | 'update_source_visibility'
      | 'update_ai_settings'
      | 'generate_ai_suggestions'
      | 'generate_semantic_lint'
      | 'update_relation'
      | 'merge_duplicate_relations'
      | 'batch_update_relations'
      | 'merge_duplicate_topics'
      | 'capture_query'
    id?: number
    payload?: Record<string, unknown>
    visibility?: 'private' | 'public'
    relationType?: string
    evidence?: string
    postId?: number
    topicId?: number
    keepRelationId?: number
    canonicalTopicId?: number
    duplicateTopicIds?: number[]
    relationIds?: number[]
    profileId?: number | null
    autoEnabled?: boolean
    autoDailyLimit?: number
    autoRetryCount?: number
    limit?: number
    mode?: 'topic_suggestion' | 'draft_post'
    query?: string
    notes?: string
    conclusion?: string
    topicTitle?: string
  }>(req)

  if (body.action === 'lint') {
    const created = await runKnowledgeLint(route.db)
    return jsonOk({ success: true, created })
  }

  if (body.action === 'update_ai_settings') {
    try {
      const profileId = Number(body.profileId || 0)
      await updateKnowledgeAiSettings(
        route.db,
        profileId > 0 ? profileId : null,
        {
          autoEnabled: Boolean(body.autoEnabled),
          autoDailyLimit: Number(body.autoDailyLimit || 20),
          autoRetryCount: Number(body.autoRetryCount || 1),
        },
        route.env,
      )
      return jsonOk({ success: true })
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : 'AI settings update failed', 400)
    }
  }

  if (body.action === 'generate_ai_suggestions') {
    try {
      const result = await generateKnowledgeMaintenanceSuggestions({
        db: route.db,
        env: route.env,
        postId: Number(body.postId || 0) || undefined,
        limit: Number(body.limit || 5),
      })
      return jsonOk({ success: true, ...result })
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : 'AI suggestion generation failed', 400)
    }
  }

  if (body.action === 'generate_semantic_lint') {
    try {
      const result = await generateKnowledgeSemanticLintSuggestions({
        db: route.db,
        env: route.env,
        limit: Number(body.limit || 10),
      })
      return jsonOk({ success: true, ...result })
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : 'AI semantic lint failed', 400)
    }
  }

  if (body.action === 'update_topic') {
    const payload = body.payload || {}
    try {
      await updateKnowledgeTopic(route.db, {
        id: Number(payload.id || body.id || 0),
        title: typeof payload.title === 'string' ? payload.title : '',
        slug: typeof payload.slug === 'string' ? payload.slug : '',
        summary: typeof payload.summary === 'string' ? payload.summary : null,
        tags: Array.isArray(payload.tags) ? payload.tags.filter((tag): tag is string => typeof tag === 'string') : [],
        isPublic: Boolean(payload.isPublic),
      })
      return jsonOk({ success: true })
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : 'Topic update failed', 400)
    }
  }

  if (body.action === 'update_source_visibility') {
    if (body.visibility !== 'private' && body.visibility !== 'public') {
      return jsonError('Invalid source visibility', 400)
    }
    try {
      await updateKnowledgeSourceVisibility(route.db, Number(body.id || 0), body.visibility)
      return jsonOk({ success: true })
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : 'Source update failed', 400)
    }
  }

  if (body.action === 'update_relation') {
    try {
      await updateKnowledgeRelation(route.db, {
        id: Number(body.id || 0),
        relationType: body.relationType as KnowledgeTopicRelationType,
        evidence: typeof body.evidence === 'string' ? body.evidence : null,
      })
      return jsonOk({ success: true })
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : 'Relation update failed', 400)
    }
  }

  if (body.action === 'merge_duplicate_relations') {
    try {
      const deleted = await mergeDuplicateKnowledgeRelations(route.db, {
        postId: Number(body.postId || 0),
        topicId: Number(body.topicId || 0),
        keepRelationId: Number(body.keepRelationId || 0),
      })
      return jsonOk({ success: true, deleted })
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : 'Relation merge failed', 400)
    }
  }

  if (body.action === 'batch_update_relations') {
    try {
      const result = await batchUpdateKnowledgeRelations(route.db, {
        ids: Array.isArray(body.relationIds) ? body.relationIds.map(Number) : [],
        relationType: body.relationType as KnowledgeTopicRelationType,
        evidence: typeof body.evidence === 'string' ? body.evidence : null,
      })
      return jsonOk({ success: true, ...result })
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : 'Batch relation update failed', 400)
    }
  }

  if (body.action === 'merge_duplicate_topics') {
    try {
      const result = await mergeDuplicateKnowledgeTopics(route.db, {
        canonicalTopicId: Number(body.canonicalTopicId || 0),
        duplicateTopicIds: Array.isArray(body.duplicateTopicIds) ? body.duplicateTopicIds.map(Number) : [],
      })
      return jsonOk({ success: true, ...result })
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : 'Duplicate topic merge failed', 400)
    }
  }

  if (body.action === 'capture_query') {
    try {
      const result = await captureKnowledgeQuery(route.db, {
        mode: body.mode === 'draft_post' ? 'draft_post' : 'topic_suggestion',
        query: typeof body.query === 'string' ? body.query : '',
        notes: typeof body.notes === 'string' ? body.notes : '',
        conclusion: typeof body.conclusion === 'string' ? body.conclusion : '',
        topicTitle: typeof body.topicTitle === 'string' ? body.topicTitle : '',
      })
      return jsonOk({ success: true, ...result })
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : 'Query capture failed', 400)
    }
  }

  const id = Number(body.id || 0)
  if (!id) return jsonError('Missing suggestion id', 400)

  if (body.action === 'approve') {
    await approveKnowledgeSuggestion(route.db, {
      id,
      payload: body.payload,
    })
    return jsonOk({ success: true })
  }

  if (body.action === 'ignore') {
    await ignoreKnowledgeSuggestion(route.db, id)
    return jsonOk({ success: true })
  }

  return jsonError('Unknown action', 400)
}
