import Link from 'next/link'
import { getAppCloudflareEnv } from '@/lib/cloudflare'
import { getPublicTopics } from '@/lib/knowledge'
import { getSiteHeaderData } from '@/lib/site'
import { SiteHeader } from '@/components/SiteHeader'
import { SiteFooter } from '@/components/SiteFooter'

export const metadata = {
  title: '主题索引',
  description: '按主题浏览博客里的知识花园。',
}

export default async function TopicsPage() {
  let topics: Awaited<ReturnType<typeof getPublicTopics>> = []
  let headerData: Awaited<ReturnType<typeof getSiteHeaderData>> = {
    navLinks: [],
    categories: [],
    defaultTheme: 'default',
  }

  try {
    const env = await getAppCloudflareEnv()
    if (env?.DB) {
      ;[topics, headerData] = await Promise.all([
        getPublicTopics(env.DB),
        getSiteHeaderData(env.DB),
      ])
    }
  } catch (error) {
    console.error('Topics page error:', error)
  }

  return (
    <div className="min-h-screen bg-[var(--background)] flex flex-col">
      <SiteHeader
        initialTheme={headerData.defaultTheme}
        navLinks={headerData.navLinks}
        categories={headerData.categories}
      />
      <main className="page-main mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <header className="mb-10 border-b border-[var(--editor-line)] pb-8">
          <p className="text-sm text-[var(--stone-gray)]">Knowledge Garden</p>
          <h1
            className="mt-2 text-3xl font-semibold text-[var(--editor-ink)] sm:text-4xl"
            style={{ fontFamily: 'Georgia, "Noto Serif SC", serif', fontWeight: 500 }}
          >
            主题索引
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--editor-muted)]">
            这里收拢被确认过的概念、问题和长期线索。它们不是一次性标签，而是会随文章持续更新的知识页面。
          </p>
        </header>

        {topics.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {topics.map((topic) => (
              <Link
                key={topic.slug}
                href={`/topics/${topic.slug}`}
                className="group rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)] p-5 transition hover:border-[var(--editor-accent)]/35 hover:bg-[var(--editor-panel)]/80"
              >
                <div className="mb-4 flex items-center justify-between gap-3 text-xs text-[var(--stone-gray)]">
                  <span>{topic.post_count || 0} 篇文章</span>
                  <span>主题</span>
                </div>
                <h2 className="text-lg font-semibold leading-snug text-[var(--editor-ink)] group-hover:text-[var(--editor-accent)]">
                  {topic.title}
                </h2>
                {topic.summary && (
                  <p className="mt-3 line-clamp-3 text-sm leading-6 text-[var(--editor-muted)]">
                    {topic.summary}
                  </p>
                )}
                {topic.tags.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {topic.tags.slice(0, 4).map((tag) => (
                      <span key={tag} className="rounded-full bg-[var(--editor-accent)]/8 px-2 py-0.5 text-xs text-[var(--editor-accent)]">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </Link>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[var(--editor-line)] px-6 py-14 text-center">
            <p className="text-sm text-[var(--editor-muted)]">还没有公开主题。到后台“知识维护”确认建议后，这里会自动出现主题页。</p>
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  )
}
