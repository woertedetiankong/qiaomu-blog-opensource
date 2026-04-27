import { getAppCloudflareEnv } from '@/lib/cloudflare'
import { getKnowledgeAdminDashboard } from '@/lib/knowledge'
import { KnowledgeManager } from './KnowledgeManager'

export const metadata = { title: '知识维护' }

export default async function AdminKnowledgePage() {
  let dashboard: Awaited<ReturnType<typeof getKnowledgeAdminDashboard>> = {
    suggestions: [],
    events: [],
    stats: {
      topics: 0,
      pending: 0,
      sources: 0,
      relations: 0,
    },
  }

  try {
    const env = await getAppCloudflareEnv()
    if (env?.DB) {
      dashboard = await getKnowledgeAdminDashboard(env.DB)
    }
  } catch (error) {
    console.error('Failed to load knowledge dashboard:', error)
  }

  return <KnowledgeManager initialDashboard={dashboard} />
}
