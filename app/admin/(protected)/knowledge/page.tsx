import { getAppCloudflareEnv } from '@/lib/cloudflare'
import { getKnowledgeAdminDashboard, type KnowledgeSuggestionFilters, type KnowledgeSuggestionType } from '@/lib/knowledge'
import { getKnowledgeAiSettings, type KnowledgeAiSettings } from '@/lib/knowledge-ai'
import { KnowledgeManager } from './KnowledgeManager'

export const metadata = { title: '知识维护' }

type PageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

const suggestionTypes: KnowledgeSuggestionType[] = [
  'topic_mention',
  'source_link',
  'lint_missing_topic',
  'lint_orphan_topic',
  'lint_duplicate_topic',
]

function readSearchParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

export default async function AdminKnowledgePage({ searchParams }: PageProps) {
  const params = await searchParams
  const type = readSearchParam(params?.type) || 'all'
  const postId = Number(readSearchParam(params?.postId) || 0)
  const source = readSearchParam(params?.source) === 'obsidian' ? 'obsidian' : 'all'
  const filters: KnowledgeSuggestionFilters = {
    type: suggestionTypes.includes(type as KnowledgeSuggestionType) ? type as KnowledgeSuggestionType : 'all',
    postId: postId > 0 ? postId : undefined,
    source,
  }

  let dashboard: Awaited<ReturnType<typeof getKnowledgeAdminDashboard>> = {
    suggestions: [],
    topics: [],
    sources: [],
    events: [],
    stats: {
      topics: 0,
      pending: 0,
      sources: 0,
      relations: 0,
    },
  }
  let aiSettings: KnowledgeAiSettings = {
    profileId: null,
    activeProfile: null,
    profiles: [],
    autoEnabled: false,
    autoDailyLimit: 20,
    autoRetryCount: 1,
  }

  try {
    const env = await getAppCloudflareEnv()
    if (env?.DB) {
      ;[dashboard, aiSettings] = await Promise.all([
        getKnowledgeAdminDashboard(env.DB, filters),
        getKnowledgeAiSettings(env.DB, env),
      ])
    }
  } catch (error) {
    console.error('Failed to load knowledge dashboard:', error)
  }

  return <KnowledgeManager initialDashboard={dashboard} initialFilters={filters} initialAiSettings={aiSettings} />
}
