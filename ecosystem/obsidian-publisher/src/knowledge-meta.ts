const MEDIA_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'bmp',
  'ico',
  'mp3',
  'wav',
  'ogg',
  'm4a',
  'flac',
  'aac',
  'mp4',
  'webm',
  'mov',
  'avi',
  'mkv',
  'pdf',
  'zip',
])

export interface KnowledgePublishMeta {
  frontmatter: Record<string, unknown>
  wikilinks: string[]
  outbound_links: string[]
}

function unique(values: string[], limit = 80): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const normalized = value.trim().replace(/\s+/g, ' ')
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    result.push(normalized)
    if (result.length >= limit) break
  }
  return result
}

function parseScalar(value: string): unknown {
  const trimmed = value.trim()
  if (!trimmed) return ''
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1)
  }
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  if (/^\[[\s\S]*\]$/.test(trimmed)) {
    return trimmed
      .slice(1, -1)
      .split(',')
      .map((item) => String(parseScalar(item)))
      .filter(Boolean)
  }
  return trimmed
}

export function parseFrontmatter(content: string): Record<string, unknown> {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match) return {}

  const result: Record<string, unknown> = {}
  const lines = match[1].split(/\r?\n/)
  let activeArrayKey = ''

  for (const line of lines) {
    const arrayItem = line.match(/^\s*-\s+(.+)$/)
    if (arrayItem && activeArrayKey) {
      const current = Array.isArray(result[activeArrayKey]) ? result[activeArrayKey] as unknown[] : []
      result[activeArrayKey] = [...current, parseScalar(arrayItem[1])]
      continue
    }

    const pair = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!pair) continue

    activeArrayKey = ''
    const key = pair[1]
    const value = pair[2]
    if (!value.trim()) {
      result[key] = []
      activeArrayKey = key
    } else {
      result[key] = parseScalar(value)
    }
  }

  return result
}

function isMediaTarget(target: string): boolean {
  const clean = target.split('#')[0].split('|')[0].trim()
  const extension = clean.split('.').pop()?.toLowerCase() || ''
  return MEDIA_EXTENSIONS.has(extension)
}

export function extractWikilinks(content: string): string[] {
  const result: string[] = []
  const regex = /(^|[^!])\[\[([^\]]+)\]\]/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(content)) !== null) {
    const raw = match[2].split('|')[0].split('#')[0].trim()
    if (!raw || isMediaTarget(raw)) continue
    result.push(raw)
  }
  return unique(result, 60)
}

export function extractOutboundLinks(content: string): string[] {
  const result: string[] = []
  const markdownLink = /!?\[[^\]]*]\((https?:\/\/[^)\s]+)\)/g
  let match: RegExpExecArray | null
  while ((match = markdownLink.exec(content)) !== null) {
    result.push(match[1])
  }

  const rawUrl = /(^|[\s(])(https?:\/\/[^\s)]+)/g
  while ((match = rawUrl.exec(content)) !== null) {
    result.push(match[2].replace(/[.,;!?]+$/, ''))
  }

  return unique(result, 100)
}

export function buildKnowledgePublishMeta(content: string): KnowledgePublishMeta {
  return {
    frontmatter: parseFrontmatter(content),
    wikilinks: extractWikilinks(content),
    outbound_links: extractOutboundLinks(content),
  }
}
