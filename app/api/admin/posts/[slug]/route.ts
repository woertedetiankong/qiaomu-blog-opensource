import { deletePost, getPostBySlug, updatePost } from '@/lib/db'
import { isAdminAuthenticated, COOKIE_NAME } from '@/lib/admin-auth'
import { invalidatePublicContentCache } from '@/lib/cache'
import { buildAutoDescription, normalizePostSlug } from '@/lib/post-utils'
import { enqueueBackgroundJob } from '@/lib/background-jobs'
import { createKnowledgeIngestSuggestions } from '@/lib/knowledge'
import { maybeGenerateKnowledgeAutoSuggestions } from '@/lib/knowledge-ai'
import { getRouteContextWithDb, jsonError, jsonOk, parseJsonBody } from '@/lib/server/route-helpers'
import type { NextRequest } from 'next/server'

async function checkAuth(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get(COOKIE_NAME)?.value
  return isAdminAuthenticated(token)
}

type Ctx = { params: Promise<{ slug: string }> }

function hasKnowledgeMetadata(payload: Record<string, unknown>): boolean {
  return Boolean(
    (typeof payload.source_url === 'string' && payload.source_url.trim()) ||
    (typeof payload.obsidian_path === 'string' && payload.obsidian_path.trim()) ||
    (payload.frontmatter && typeof payload.frontmatter === 'object' && !Array.isArray(payload.frontmatter)) ||
    (Array.isArray(payload.wikilinks) && payload.wikilinks.length > 0) ||
    (Array.isArray(payload.outbound_links) && payload.outbound_links.length > 0)
  )
}

// 获取单篇文章（编辑用）
export async function GET(req: NextRequest, { params }: Ctx) {
  if (!(await checkAuth(req))) {
    return jsonError('Unauthorized', 401)
  }

  const { slug } = await params
  const route = await getRouteContextWithDb('DB not configured')
  if (!route.ok) return route.response

  const post = await getPostBySlug(route.db, slug)
  if (!post) return jsonError('文章不存在', 404)

  return jsonOk(post)
}

// 更新文章
export async function PUT(req: NextRequest, { params }: Ctx) {
  if (!(await checkAuth(req))) {
    return jsonError('Unauthorized', 401)
  }

  const { slug } = await params
  const route = await getRouteContextWithDb('DB not configured')
  if (!route.ok) return route.response
  const { env, db, ctx } = route

  const post = await getPostBySlug(db, slug)
  if (!post) return jsonError('文章不存在', 404)

  try {
    const {
      slug: nextSlugRaw,
      title,
      content,
      html,
      category,
      status,
      password,
      is_pinned,
      is_hidden,
      cover_image,
      tags,
      description,
      source_url,
      obsidian_path,
      frontmatter,
      wikilinks,
      outbound_links,
    } = await parseJsonBody<{
      slug?: string
      title?: string
      content?: string
      html?: string
      category?: string
      status?: 'draft' | 'published' | 'deleted'
      password?: string | null
      is_pinned?: number
      is_hidden?: number
      cover_image?: string | null
      tags?: string[]
      description?: string
      source_url?: string
      obsidian_path?: string
      frontmatter?: Record<string, unknown>
      wikilinks?: string[]
      outbound_links?: string[]
    }>(req)
    const nextSlug = typeof nextSlugRaw === 'string' ? normalizePostSlug(nextSlugRaw) : ''
    const normalizedDescription = typeof description === 'string' && description.trim()
      ? description.trim()
      : buildAutoDescription(typeof content === 'string' ? content : '')

    await updatePost(db, post.id, {
      slug: nextSlug || undefined,
      title,
      content,
      html,
      category,
      status,
      password,
      is_pinned,
      is_hidden,
      cover_image,
      tags,
      description: normalizedDescription,
    })

    // 清除 KV 缓存（失败不影响保存结果）
    const knowledgePayload = {
      source_url,
      obsidian_path,
      frontmatter,
      wikilinks,
      outbound_links,
    }
    if (hasKnowledgeMetadata(knowledgePayload)) {
      const task = (async () => {
        await createKnowledgeIngestSuggestions(db, {
          postId: post.id,
          postTitle: title || post.title,
          sourceUrl: source_url,
          obsidianPath: obsidian_path,
          frontmatter,
          wikilinks: Array.isArray(wikilinks) ? wikilinks : [],
          outboundLinks: Array.isArray(outbound_links) ? outbound_links : [],
        })
        await maybeGenerateKnowledgeAutoSuggestions({ db, env, postId: post.id })
      })().catch((error) => {
        console.error('Knowledge suggestion task failed:', error)
      })
      if (ctx?.waitUntil) {
        ctx.waitUntil(task)
      } else {
        await task
      }
    }

    try {
      await invalidatePublicContentCache(env)
    } catch (cacheErr) {
      console.warn('Cache invalidation failed:', cacheErr)
    }

    await enqueueBackgroundJob(
      env,
      {
        type: 'sync-post-related-index',
        postId: post.id,
      },
      {
        waitUntil: ctx?.waitUntil?.bind(ctx),
      },
    )

    return jsonOk({ success: true, slug: nextSlug || slug })
  } catch (err) {
    if (err instanceof Error && /UNIQUE constraint failed: posts\.slug/i.test(err.message)) {
      return jsonError('slug 已存在，请换一个', 409)
    }
    console.error('PUT /api/admin/posts/[slug] error:', err)
    return jsonError(err instanceof Error ? err.message : '保存失败', 500)
  }
}

// 删除文章
export async function DELETE(req: NextRequest, { params }: Ctx) {
  if (!(await checkAuth(req))) {
    return jsonError('Unauthorized', 401)
  }

  const { slug } = await params
  const route = await getRouteContextWithDb('DB not configured')
  if (!route.ok) return route.response
  const { env, db, ctx } = route

  try {
    const post = await getPostBySlug(db, slug)
    if (!post) {
      return jsonError('文章不存在', 404)
    }

    await deletePost(db, slug)

    // 清除 KV 缓存（失败不影响删除结果）
    try {
      await invalidatePublicContentCache(env)
    } catch (cacheErr) {
      console.warn('Cache invalidation failed:', cacheErr)
    }

    await enqueueBackgroundJob(
      env,
      {
        type: 'delete-post-related-index',
        postId: post.id,
      },
      {
        waitUntil: ctx?.waitUntil?.bind(ctx),
      },
    )

    return jsonOk({ success: true })
  } catch (error) {
    console.error('Delete post failed:', error)
    return jsonOk(
      {
        success: false,
        error: error instanceof Error ? error.message : '删除失败，请重试',
      },
      500,
    )
  }
}
