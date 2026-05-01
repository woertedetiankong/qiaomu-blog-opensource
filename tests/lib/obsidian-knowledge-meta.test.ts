import { describe, expect, it } from 'vitest'
import {
  buildKnowledgePublishMeta,
  extractOutboundLinks,
  extractWikilinks,
  parseFrontmatter,
} from '../../ecosystem/obsidian-publisher/src/knowledge-meta'

describe('Obsidian knowledge metadata parser', () => {
  it('parses simple frontmatter scalars and arrays', () => {
    expect(parseFrontmatter(`---
title: Test Note
source_url: https://example.com/a
tags:
  - LLM
  - Wiki
---
# Body`)).toEqual({
      title: 'Test Note',
      source_url: 'https://example.com/a',
      tags: ['LLM', 'Wiki'],
    })
  })

  it('extracts non-media wikilinks and ignores embedded media', () => {
    expect(extractWikilinks('See [[LLM Wiki|wiki]] and ![[cover.png]] plus [[知识花园#索引]].')).toEqual([
      'LLM Wiki',
      '知识花园',
    ])
  })

  it('extracts markdown and raw outbound links', () => {
    expect(extractOutboundLinks('Read [source](https://example.com/a) and https://docs.example.com/b.')).toEqual([
      'https://example.com/a',
      'https://docs.example.com/b',
    ])
  })

  it('builds the combined publish metadata payload', () => {
    const meta = buildKnowledgePublishMeta(`---
title: Source Note
---
[[Concept]]
[Ref](https://example.com/ref)`)

    expect(meta.frontmatter).toEqual({ title: 'Source Note' })
    expect(meta.wikilinks).toEqual(['Concept'])
    expect(meta.outbound_links).toEqual(['https://example.com/ref'])
  })
})
