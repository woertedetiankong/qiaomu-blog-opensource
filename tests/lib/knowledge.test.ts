import { describe, expect, it } from 'vitest'
import { buildKnowledgeSlug } from '@/lib/knowledge'

describe('knowledge helpers', () => {
  it('builds readable slugs for latin topic names', () => {
    expect(buildKnowledgeSlug('LLM Wiki Pattern')).toBe('llm-wiki-pattern')
  })

  it('falls back to a stable topic slug for non-latin names', () => {
    const slug = buildKnowledgeSlug('知识花园')
    expect(slug).toMatch(/^topic-[a-z0-9]+$/)
    expect(buildKnowledgeSlug('知识花园')).toBe(slug)
  })
})
