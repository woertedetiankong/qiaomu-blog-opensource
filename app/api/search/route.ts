import { NextRequest, NextResponse } from 'next/server'
import { getAppCloudflareEnv } from '@/lib/cloudflare'
import { searchPostsWithStrategy } from '@/lib/related-content'
import { searchPublicTopics } from '@/lib/knowledge'

export async function GET(req: NextRequest) {
  try {
    const query = req.nextUrl.searchParams.get('q')

    if (!query || !query.trim()) {
      return NextResponse.json({ results: [] })
    }

    const env = await getAppCloudflareEnv()

    if (!env?.DB) {
      return NextResponse.json({ results: [] })
    }

    const [result, topics] = await Promise.all([
      searchPostsWithStrategy(env.DB, env, query.trim(), { limit: 50 }),
      searchPublicTopics(env.DB, query.trim(), 12),
    ])

    return NextResponse.json({
      strategy: result.strategy,
      source: result.source,
      results: [
        ...topics.map((topic) => ({
          slug: `topics/${topic.slug}`,
          title: topic.title,
          description: topic.summary,
          category: '主题',
          published_at: topic.updated_at,
          password: false,
        })),
        ...result.results.map((p) => ({
          slug: p.slug,
          title: p.title,
          description: p.description,
          category: p.category,
          published_at: p.published_at,
          password: !!p.password,
        })),
      ],
    })
  } catch (error) {
    console.error('Search error:', error)
    return NextResponse.json({ results: [] })
  }
}
