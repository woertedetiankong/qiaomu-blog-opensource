CREATE TABLE IF NOT EXISTS knowledge_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER,
  url TEXT,
  title TEXT,
  obsidian_path TEXT,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('private', 'public')),
  frontmatter TEXT,
  outbound_links TEXT,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_knowledge_sources_post ON knowledge_sources(post_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_sources_url ON knowledge_sources(url);

CREATE TABLE IF NOT EXISTS knowledge_topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  tags TEXT,
  is_public INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  updated_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_knowledge_topics_public ON knowledge_topics(is_public, updated_at DESC);

CREATE TABLE IF NOT EXISTS knowledge_relations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_type TEXT NOT NULL CHECK(from_type IN ('post', 'topic', 'source')),
  from_id INTEGER NOT NULL,
  to_type TEXT NOT NULL CHECK(to_type IN ('post', 'topic', 'source')),
  to_id INTEGER NOT NULL,
  relation_type TEXT NOT NULL CHECK(relation_type IN ('mentions', 'source_of', 'supports', 'contradicts', 'related')),
  evidence TEXT,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  UNIQUE(from_type, from_id, to_type, to_id, relation_type)
);

CREATE INDEX IF NOT EXISTS idx_knowledge_relations_from ON knowledge_relations(from_type, from_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_relations_to ON knowledge_relations(to_type, to_id);

CREATE TABLE IF NOT EXISTS knowledge_suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'ignored')),
  dedupe_key TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  updated_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_knowledge_suggestions_status ON knowledge_suggestions(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_suggestions_dedupe ON knowledge_suggestions(dedupe_key, status);

CREATE TABLE IF NOT EXISTS knowledge_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  target_type TEXT,
  target_id INTEGER,
  payload TEXT,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_knowledge_events_created ON knowledge_events(created_at DESC);
