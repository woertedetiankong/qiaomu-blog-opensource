import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cookies } from 'next/headers'
import { COOKIE_NAME, isAdminAuthenticated } from '@/lib/admin-auth'
import { getAppCloudflareEnv } from '@/lib/cloudflare'
import {
  getPublicTopicBySlug,
  getPublicTopicNetwork,
  getPublicTopicPosts,
  getPublicTopicTimeline,
  getRelatedPublicTopics,
  getTopicPublicSources,
} from '@/lib/knowledge'
import { getSiteHeaderData } from '@/lib/site'
import { SiteHeader } from '@/components/SiteHeader'
import { SiteFooter } from '@/components/SiteFooter'
import type { KnowledgeTopicRelationType } from '@/lib/knowledge'

type PageProps = {
  params: Promise<{ slug: string }>
}

function formatDate(ts: number) {
  return new Date(ts * 1000).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

const relationGroups: Array<{ type: KnowledgeTopicRelationType; title: string; empty: string }> = [
  { type: 'mentions', title: '提及', empty: '还没有提及这个主题的公开文章。' },
  { type: 'supports', title: '支持', empty: '还没有支持这个主题的公开文章。' },
  { type: 'contradicts', title: '反驳', empty: '还没有反驳或修正这个主题的公开文章。' },
  { type: 'related', title: '相关', empty: '还没有间接相关的公开文章。' },
]

export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params
  try {
    const env = await getAppCloudflareEnv()
    if (!env?.DB) return {}
    const topic = await getPublicTopicBySlug(env.DB, slug)
    if (!topic) return {}
    return {
      title: topic.title,
      description: topic.summary || `关于 ${topic.title} 的文章和知识线索。`,
    }
  } catch {
    return {}
  }
}

export default async function TopicPage({ params }: PageProps) {
  const { slug } = await params
  const env = await getAppCloudflareEnv().catch(() => null)
  if (!env?.DB) notFound()

  const topic = await getPublicTopicBySlug(env.DB, slug)
  if (!topic) notFound()

  const cookieStore = await cookies()
  const adminToken = cookieStore.get(COOKIE_NAME)?.value

  const [posts, timeline, network, relatedTopics, sources, headerData, isAdmin] = await Promise.all([
    getPublicTopicPosts(env.DB, topic.id),
    getPublicTopicTimeline(env.DB, topic.id),
    getPublicTopicNetwork(env.DB, topic),
    getRelatedPublicTopics(env.DB, topic.id),
    getTopicPublicSources(env.DB, topic.id),
    getSiteHeaderData(env.DB),
    isAdminAuthenticated(adminToken),
  ])
  const postsByRelation = relationGroups.map((group) => ({
    ...group,
    posts: posts.filter((post) => post.relation_type === group.type),
  }))

  return (
    <div className="min-h-screen bg-[var(--background)] flex flex-col">
      <SiteHeader
        initialTheme={headerData.defaultTheme}
        navLinks={headerData.navLinks}
        categories={headerData.categories}
      />
      <main className="page-main mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <header className="mb-10 border-b border-[var(--editor-line)] pb-8">
          <Link href="/topics" className="text-sm text-[var(--editor-accent)] hover:underline">
            主题索引
          </Link>
          <h1
            className="mt-3 text-3xl font-semibold leading-tight text-[var(--editor-ink)] sm:text-5xl"
            style={{ fontFamily: 'Georgia, "Noto Serif SC", serif', fontWeight: 500 }}
          >
            {topic.title}
          </h1>
          {topic.summary && (
            <p className="mt-5 max-w-3xl text-base leading-7 text-[var(--editor-muted)]">
              {topic.summary}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-2 text-xs text-[var(--stone-gray)]">
            <span>{posts.length} 篇文章</span>
            {topic.tags.map((tag) => (
              <span key={tag} className="rounded-full border border-[var(--editor-accent)]/15 bg-[var(--editor-accent)]/8 px-2 py-0.5 text-[var(--editor-accent)]">
                {tag}
              </span>
            ))}
          </div>
          {isAdmin && (
            <div className="mt-6 flex flex-wrap gap-2">
              <Link
                href="/admin/knowledge"
                className="rounded-lg border border-[var(--editor-line)] bg-[var(--editor-panel)] px-3 py-2 text-sm text-[var(--editor-muted)] transition hover:border-[var(--editor-accent)]/35 hover:text-[var(--editor-accent)]"
              >
                编辑主题
              </Link>
              <Link
                href={`/admin/knowledge?type=topic_mention`}
                className="rounded-lg border border-[var(--editor-line)] bg-[var(--editor-panel)] px-3 py-2 text-sm text-[var(--editor-muted)] transition hover:border-[var(--editor-accent)]/35 hover:text-[var(--editor-accent)]"
              >
                查看知识建议
              </Link>
            </div>
          )}
        </header>

        <section>
          <h2 className="mb-3 text-lg font-semibold text-[var(--editor-ink)]">相关文章</h2>
          {posts.length > 0 ? (
            <div className="space-y-8">
              {postsByRelation
                .filter((group) => group.posts.length > 0)
                .map((group) => (
                  <section key={group.type}>
                    <div className="mb-2 flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[var(--editor-ink)]">{group.title}</h3>
                      <span className="rounded-full bg-[var(--editor-soft)] px-2 py-0.5 text-xs text-[var(--stone-gray)]">
                        {group.posts.length}
                      </span>
                    </div>
                    <div>
                      {group.posts.map((post) => (
                        <article key={`${group.type}:${post.slug}`} className="border-t border-[var(--editor-line)] first:border-t-0">
                          <Link href={`/${post.slug}`} className="block py-6 transition hover:bg-[var(--editor-panel)]">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--stone-gray)]">
                              <time>{formatDate(post.published_at)}</time>
                              {post.category && (
                                <>
                                  <span aria-hidden>·</span>
                                  <span>{post.category}</span>
                                </>
                              )}
                            </div>
                            <h4 className="mt-2 text-xl font-semibold leading-snug text-[var(--editor-ink)] hover:text-[var(--editor-accent)]">
                              {post.title}
                            </h4>
                            {post.description && (
                              <p className="mt-3 line-clamp-2 text-sm leading-6 text-[var(--editor-muted)]">
                                {post.description}
                              </p>
                            )}
                            {post.evidence && (
                              <p className="mt-3 line-clamp-2 border-l-2 border-[var(--editor-accent)]/25 pl-3 text-xs leading-5 text-[var(--stone-gray)]">
                                {post.evidence}
                              </p>
                            )}
                          </Link>
                        </article>
                      ))}
                    </div>
                  </section>
                ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--editor-line)] px-6 py-10 text-center text-sm text-[var(--editor-muted)]">
              这个主题还没有公开文章。
            </div>
          )}
        </section>

        <section className="mt-12 border-t border-[var(--editor-line)] pt-8">
          <h2 className="mb-4 text-lg font-semibold text-[var(--editor-ink)]">时间线</h2>
          {timeline.length > 0 ? (
            <div className="space-y-0 border-l border-[var(--editor-line)] pl-5">
              {timeline.map((post) => (
                <article key={`timeline:${post.slug}:${post.relation_type}`} className="relative pb-6 last:pb-0">
                  <span className="absolute -left-[25px] top-1 h-2.5 w-2.5 rounded-full border border-[var(--editor-accent)] bg-[var(--background)]" />
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--stone-gray)]">
                    <time>{formatDate(post.published_at)}</time>
                    <span className="rounded-full bg-[var(--editor-accent)]/8 px-2 py-0.5 text-[var(--editor-accent)]">
                      {relationGroups.find((group) => group.type === post.relation_type)?.title || '相关'}
                    </span>
                  </div>
                  <Link href={`/${post.slug}`} className="mt-1 inline-flex text-sm font-semibold text-[var(--editor-ink)] hover:text-[var(--editor-accent)]">
                    {post.title}
                  </Link>
                  {post.evidence && (
                    <p className="mt-2 max-w-2xl text-xs leading-5 text-[var(--editor-muted)]">{post.evidence}</p>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <p className="text-sm leading-6 text-[var(--editor-muted)]">还没有能形成时间线的公开文章。</p>
          )}
        </section>

        <section className="mt-12 border-t border-[var(--editor-line)] pt-8">
          <h2 className="mb-4 text-lg font-semibold text-[var(--editor-ink)]">相关主题网络</h2>
          {network.edges.length > 0 ? (
            <div className="rounded-xl border border-[var(--editor-line)] bg-[var(--editor-panel)] p-5">
              <div className="flex flex-wrap items-center gap-2">
                {network.nodes.map((node) => (
                  node.current ? (
                    <span key={node.id} className="rounded-full bg-[var(--editor-ink)] px-3 py-1.5 text-sm text-white">
                      {node.title}
                    </span>
                  ) : (
                    <Link
                      key={node.id}
                      href={`/topics/${node.slug}`}
                      className="rounded-full border border-[var(--editor-line)] bg-[var(--background)] px-3 py-1.5 text-sm text-[var(--editor-muted)] transition hover:border-[var(--editor-accent)]/35 hover:text-[var(--editor-accent)]"
                    >
                      {node.title}
                    </Link>
                  )
                ))}
              </div>
              <div className="mt-5 grid gap-2 sm:grid-cols-2">
                {network.edges.map((edge) => {
                  const target = network.nodes.find((node) => node.id === edge.to)
                  if (!target) return null
                  return (
                    <Link
                      key={`${edge.from}:${edge.to}`}
                      href={`/topics/${target.slug}`}
                      className="flex items-center justify-between gap-3 rounded-lg bg-[var(--background)] px-3 py-2 text-sm text-[var(--editor-muted)] transition hover:text-[var(--editor-accent)]"
                    >
                      <span className="truncate">{topic.title} / {target.title}</span>
                      <span className="shrink-0 rounded-full bg-[var(--editor-soft)] px-2 py-0.5 text-xs text-[var(--stone-gray)]">
                        {edge.shared_post_count} 篇共现
                      </span>
                    </Link>
                  )
                })}
              </div>
            </div>
          ) : (
            <p className="text-sm leading-6 text-[var(--editor-muted)]">还没有和其他公开主题形成稳定网络。</p>
          )}
        </section>

        <aside className="mt-12 grid gap-6 border-t border-[var(--editor-line)] pt-8 sm:grid-cols-2">
          <section>
            <h2 className="mb-3 text-lg font-semibold text-[var(--editor-ink)]">相关主题</h2>
            {relatedTopics.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {relatedTopics.map((item) => (
                    <Link
                      key={item.slug}
                      href={`/topics/${item.slug}`}
                      className="rounded-full border border-[var(--editor-line)] bg-[var(--editor-panel)] px-3 py-1.5 text-sm text-[var(--editor-muted)] transition hover:border-[var(--editor-accent)]/35 hover:text-[var(--editor-accent)]"
                    >
                      {item.title}
                    </Link>
                  ))}
                </div>
            ) : (
              <p className="text-sm leading-6 text-[var(--editor-muted)]">还没有通过共同文章连接到其他公开主题。</p>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-lg font-semibold text-[var(--editor-ink)]">公开来源</h2>
            {sources.length > 0 ? (
                <div className="space-y-2">
                  {sources.map((source) => (
                    source.url ? (
                      <a key={source.id} href={source.url} target="_blank" rel="noreferrer" className="block truncate text-sm text-[var(--editor-accent)] hover:underline">
                        {source.title || source.url}
                      </a>
                    ) : (
                      <div key={source.id} className="truncate text-sm text-[var(--editor-muted)]">
                        {source.title || source.obsidian_path}
                      </div>
                    )
                  ))}
                </div>
            ) : (
              <p className="text-sm leading-6 text-[var(--editor-muted)]">暂无公开来源。管理员可以在后台把可信来源设为公开。</p>
            )}
          </section>
        </aside>
      </main>
      <SiteFooter />
    </div>
  )
}
