import Link from 'next/link'
import { getAppCloudflareEnv } from '@/lib/cloudflare'
import { getPublicTopicIndexSections } from '@/lib/knowledge'
import { getSiteHeaderData } from '@/lib/site'
import { SiteHeader } from '@/components/SiteHeader'
import { SiteFooter } from '@/components/SiteFooter'

export const metadata = {
  title: '主题索引',
  description: '按主题浏览博客里的知识花园。',
}

export default async function TopicsPage() {
  let sections: Awaited<ReturnType<typeof getPublicTopicIndexSections>> = {
    popular: [],
    recent: [],
    orphan: [],
    clusters: [],
    all: [],
  }
  let headerData: Awaited<ReturnType<typeof getSiteHeaderData>> = {
    navLinks: [],
    categories: [],
    defaultTheme: 'default',
  }

  try {
    const env = await getAppCloudflareEnv()
    if (env?.DB) {
      ;[sections, headerData] = await Promise.all([
        getPublicTopicIndexSections(env.DB),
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

        {sections.all.length > 0 ? (
          <div className="space-y-12">
            {sections.popular.length > 0 && (
              <TopicSection title="热门主题" note="文章连接最多的长期主题。" topics={sections.popular} />
            )}
            {sections.clusters.length > 0 && (
              <section>
                <div className="mb-4 flex items-end justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold text-[var(--editor-ink)]">主题簇</h2>
                    <p className="mt-1 text-sm text-[var(--editor-muted)]">由共同文章自然连接起来的主题组。</p>
                  </div>
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                  {sections.clusters.map((cluster) => (
                    <div key={cluster.key} className="rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)] p-5">
                      <div className="mb-4 flex items-center justify-between gap-3 text-xs text-[var(--stone-gray)]">
                        <span>{cluster.topics.length} 个主题</span>
                        <span>{cluster.post_count} 次文章连接</span>
                      </div>
                      <h3 className="text-base font-semibold text-[var(--editor-ink)]">{cluster.title}</h3>
                      <div className="mt-4 flex flex-wrap gap-2">
                        {cluster.topics.map((topic) => (
                          <Link
                            key={topic.slug}
                            href={`/topics/${topic.slug}`}
                            className="rounded-full border border-[var(--editor-line)] bg-[var(--background)] px-3 py-1.5 text-sm text-[var(--editor-muted)] transition hover:border-[var(--editor-accent)]/35 hover:text-[var(--editor-accent)]"
                          >
                            {topic.title}
                          </Link>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
            <div className="grid gap-6 lg:grid-cols-2">
              <TopicSection title="最近更新" note="近期被维护或新增连接的主题。" topics={sections.recent} compact />
              <TopicSection title="孤立主题" note="还没有公开文章关系，适合继续整理。" topics={sections.orphan} compact emptyText="当前没有孤立主题。" />
            </div>
            <TopicSection title="全部主题" note="完整公开主题索引。" topics={sections.all} />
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

function TopicSection({
  title,
  note,
  topics,
  compact = false,
  emptyText = '暂无主题。',
}: {
  title: string
  note: string
  topics: Awaited<ReturnType<typeof getPublicTopicIndexSections>>['all']
  compact?: boolean
  emptyText?: string
}) {
  return (
    <section>
      <div className="mb-4">
        <h2 className="text-xl font-semibold text-[var(--editor-ink)]">{title}</h2>
        <p className="mt-1 text-sm text-[var(--editor-muted)]">{note}</p>
      </div>
      {topics.length > 0 ? (
        <div className={compact ? 'grid gap-3' : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3'}>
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
              <h3 className="text-lg font-semibold leading-snug text-[var(--editor-ink)] group-hover:text-[var(--editor-accent)]">
                {topic.title}
              </h3>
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
        <div className="rounded-xl border border-dashed border-[var(--editor-line)] px-4 py-8 text-center text-sm text-[var(--editor-muted)]">
          {emptyText}
        </div>
      )}
    </section>
  )
}
