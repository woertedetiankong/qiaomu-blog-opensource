import { isAdminAuthenticated, COOKIE_NAME } from '@/lib/admin-auth'
import { getRouteEnvWithDb, jsonError, jsonOk, parseJsonBody } from '@/lib/server/route-helpers'
import {
  approveKnowledgeSuggestion,
  getKnowledgeAdminDashboard,
  ignoreKnowledgeSuggestion,
  runKnowledgeLint,
} from '@/lib/knowledge'
import { cookies } from 'next/headers'
import type { NextRequest } from 'next/server'

async function checkAdmin() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  return isAdminAuthenticated(token)
}

export async function GET() {
  if (!(await checkAdmin())) return jsonError('Unauthorized', 401)

  const route = await getRouteEnvWithDb('DB unavailable')
  if (!route.ok) return route.response

  return jsonOk(await getKnowledgeAdminDashboard(route.db))
}

export async function POST(req: NextRequest) {
  if (!(await checkAdmin())) return jsonError('Unauthorized', 401)

  const route = await getRouteEnvWithDb('DB unavailable')
  if (!route.ok) return route.response

  const body = await parseJsonBody<{
    action?: 'approve' | 'ignore' | 'lint'
    id?: number
    payload?: Record<string, unknown>
  }>(req)

  if (body.action === 'lint') {
    const created = await runKnowledgeLint(route.db)
    return jsonOk({ success: true, created })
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
