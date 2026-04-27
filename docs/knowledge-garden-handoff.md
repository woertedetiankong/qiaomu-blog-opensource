# 知识花园博客会话交接

日期：2026-04-27

## 当前目标

把 Qiaomu Blog 从普通文章发布系统升级为“Obsidian 优先的知识花园博客”。

第一版定位不是完整 RAG 问答系统，而是先落地 LLM Wiki 的核心结构：

- 持久 wiki 层：主题页和关系表长期存在，不在每次查询时临时生成。
- 人工审核 ingest：Obsidian / Clipper 发布后生成待审核建议，管理员确认后进入公开知识结构。
- index + log：主题表承担索引能力，事件表记录知识库演化。
- 混合可见性：公开主题和文章关系，来源、建议、维护日志默认留在后台。

## 已实现内容

### 1. 数据层

新增知识花园仓库模块：

- `lib/knowledge.ts`

新增数据库结构：

- `knowledge_sources`：保存来源 URL、Obsidian 路径、frontmatter、外链等来源元数据。
- `knowledge_topics`：保存公开主题页。
- `knowledge_relations`：保存文章、主题、来源之间的关系。
- `knowledge_suggestions`：保存待审核知识维护建议。
- `knowledge_events`：保存导入、审核、忽略、健康检查等事件日志。

相关文件：

- `db/schema.sql`
- `db/migrations/005_add_knowledge_garden.sql`

### 2. 发布接口扩展

`/api/posts` 已兼容新增知识元数据：

- `source_url`
- `obsidian_path`
- `frontmatter`
- `wikilinks`
- `outbound_links`

旧 payload 仍然可用，不传这些字段时继续按普通文章保存。

收到知识元数据后，接口不会直接改公开主题，而是调用 `createKnowledgeIngestSuggestions()` 生成待审核建议。

相关文件：

- `app/api/posts/route.ts`
- `app/api/admin/posts/[slug]/route.ts`

### 3. Obsidian 发布增强

Obsidian publisher 现在会解析：

- YAML frontmatter
- 普通 `[[wikilink]]`
- 外链 URL
- 当前 Obsidian 文件路径

并随 `/api/posts` payload 一起提交给博客。

注意：图片 wikilink 仍按原逻辑处理为媒体上传，不会作为知识主题。

相关文件：

- `ecosystem/obsidian-publisher/src/knowledge-meta.ts`
- `ecosystem/obsidian-publisher/src/main.ts`

### 4. Chrome Clipper 增强

Chrome clipper 现在会把当前网页地址传为：

- `source_url`
- `outbound_links: [pageUrl]`

相关文件：

- `ecosystem/chrome-clipper/background.js`

### 5. 后台知识维护

新增后台页面：

- `/admin/knowledge`

能力：

- 查看待审核建议。
- 确认建议：创建或更新主题，并写入文章到主题的 `mentions` 关系。
- 忽略建议。
- 运行健康检查：找出没有主题关系的公开文章，并生成建议。
- 查看维护日志。

相关文件：

- `app/admin/(protected)/knowledge/page.tsx`
- `app/admin/(protected)/knowledge/KnowledgeManager.tsx`
- `app/api/admin/knowledge/route.ts`
- `app/admin/(protected)/layout.tsx`

### 6. 前台知识花园展示

新增页面：

- `/topics`：公开主题索引。
- `/topics/[slug]`：主题详情页。

文章详情页新增：

- 相关主题。
- 反向链接。

搜索新增：

- `/api/search` 会把公开主题结果排在文章结果前。
- `/search` 页面会展示匹配到的主题区块。

相关文件：

- `app/topics/page.tsx`
- `app/topics/[slug]/page.tsx`
- `app/[slug]/page.tsx`
- `app/api/search/route.ts`
- `app/search/page.tsx`
- `components/SiteHeader.tsx`
- `db/seed-template.sql`

## 当前数据流

```text
Obsidian / Chrome Clipper / 后台编辑
        ↓
/api/posts 或 /api/admin/posts/[slug]
        ↓
保存文章到 posts
        ↓
如果 payload 含知识元数据：
  保存来源到 knowledge_sources
  生成待审核建议到 knowledge_suggestions
  写入 ingest 事件到 knowledge_events
        ↓
管理员进入 /admin/knowledge 审核
        ↓
确认后：
  创建/更新 knowledge_topics
  写入 knowledge_relations
  写入 approve 事件
        ↓
前台 /topics、文章详情、搜索展示公开知识结构
```

## 验证结果

已通过：

```bash
npm run lint
npm run test:run
```

测试结果：

- 24 个测试文件通过。
- 86 个测试通过。

新增测试：

- `tests/lib/knowledge.test.ts`
- `tests/lib/obsidian-knowledge-meta.test.ts`
- 更新 `tests/app/api/search.route.test.ts`

未完全通过的检查：

```bash
npm run build
```

当前失败原因不是 TypeScript 编译错误，而是本机未登录 Wrangler：

```text
You must be logged in to use wrangler dev in remote mode.
```

另外：

```bash
npx tsc --noEmit
```

新增代码相关类型问题已处理完；剩余报错来自仓库既有测试文件：

- `tests/app/api/images.route.test.ts`
- `tests/lib/cache.test.ts`

## 已知限制

1. 知识建议目前是确定性生成，不是真正的 LLM 综合判断。

   当前主要基于：

   - Obsidian `[[wikilink]]`
   - `source_url`
   - `obsidian_path`
   - `frontmatter`
   - `outbound_links`

2. 主题摘要需要后台人工补充。

   审核主题建议时可以编辑摘要，但暂未接入 AI 自动生成主题摘要。

3. 来源默认私有。

   `knowledge_sources.visibility` 默认为 `private`。当前前台主题页只展示 `public` 来源，但还没有后台开关把来源改成公开。

4. 关系类型已建模，但第一版主要使用：

   - `mentions`
   - `source_of`

   `supports`、`contradicts`、`related` 还没有完整 UI 和生成流程。

5. 健康检查目前是轻量版。

   已支持：

   - 找出缺少主题关系的公开文章。
   - 找出孤立主题。

   暂未支持：

   - 重复主题合并。
   - 潜在矛盾检测。
   - 缺失来源提示。
   - 重要概念未建页检测。

## 后续实现计划

### P0：让第一版闭环更可用

- 后台知识维护页增加筛选：
  - 按建议类型筛选。
  - 按文章筛选。
  - 只看 Obsidian 导入建议。
- 后台支持编辑主题：
  - 修改标题、slug、摘要、标签。
  - 切换公开 / 私有。
- 后台支持来源管理：
  - 查看来源 URL、Obsidian 路径、frontmatter、外链。
  - 切换来源公开状态。
- 主题详情页增加空状态和管理入口：
  - 管理员登录时显示“编辑主题 / 查看建议”入口。

### P1：接入 AI 维护建议

- 在文章保存或 Obsidian 发布后，调用现有 AI provider 生成更丰富的建议：
  - 推荐主题。
  - 主题摘要草稿。
  - 文章和已有主题的关系。
  - 可能的冲突点。
  - 可能缺失的概念页。
- 建议仍进入 `knowledge_suggestions`，保持人工审核。
- 后台建议卡片显示 AI 理由和证据片段。

### P2：强化知识图谱体验

- `/topics` 增加分组：
  - 热门主题。
  - 最近更新。
  - 孤立主题。
  - 主题簇。
- `/topics/[slug]` 增加：
  - 时间线。
  - 相关主题网络。
  - 支持 / 反驳 / 延伸阅读分区。
- 文章详情页增加：
  - “这篇文章连接到哪些长期主题”的说明。
  - 更清晰的反向链接来源。

### P3：完整 LLM Wiki 运维能力

- 实现 lint 报告页：
  - 孤立页面。
  - 重复主题。
  - 陈旧摘要。
  - 潜在矛盾。
  - 缺少来源。
  - 重要概念未建页。
- 实现“把一次查询沉淀为主题页/文章草稿”的工作流。
- 可选接入 Vectorize：
  - 用于主题推荐。
  - 用于相似文章召回。
  - 不替代现有持久 wiki 层。

## 下一位实现者建议入口

优先阅读：

1. `lib/knowledge.ts`
2. `app/api/posts/route.ts`
3. `app/admin/(protected)/knowledge/KnowledgeManager.tsx`
4. `app/topics/[slug]/page.tsx`
5. `ecosystem/obsidian-publisher/src/knowledge-meta.ts`

推荐下一步：

先做 P0 的“主题编辑 + 来源公开开关”。这会让已经落地的知识结构真正可管理，也能验证当前 schema 是否足够稳定。
