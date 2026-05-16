# 知识花园博客会话交接

日期：2026-04-27

## 当前目标

把 airobot blog 从普通文章发布系统升级为“Obsidian 优先的知识花园博客”。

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

已补齐后台维护查询与更新能力：

- 查询后台主题列表，包含文章数、公开状态、更新时间。
- 更新主题标题、slug、摘要、标签、公开 / 私有状态。
- 查询来源列表，包含 URL、Obsidian 路径、frontmatter、外链、公开状态、关联文章。
- 切换来源 `visibility` 为 `private` / `public`。
- 按建议类型、文章 ID、Obsidian 来源筛选待审核建议。
- 主题关系已支持 `mentions` / `supports` / `contradicts` / `related` 四种公开文章到主题关系。
- `source_of` 保持为来源到文章的归档关系。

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
- 按建议类型筛选。
- 按文章 ID 筛选。
- 只看 Obsidian 导入建议。
- 确认建议：创建或更新主题，并写入文章到主题的关系。
- 审核主题建议时可选择关系类型：
  - `mentions`：提及。
  - `supports`：支持。
  - `contradicts`：反驳 / 修正。
  - `related`：相关。
- 忽略建议。
- 运行健康检查：
  - 找出没有主题关系的公开文章。
  - 找出孤立主题。
  - 找出标题归一化后重复的公开主题。
  - 找出摘要为空或少于 20 字且已有相关文章的公开主题。
  - 找出没有来源记录的公开文章。
- 管理主题：
  - 修改标题、slug、摘要、标签。
  - 切换公开 / 私有。
- 管理来源：
  - 查看来源 URL、Obsidian 路径、frontmatter、外链、关联文章。
  - 切换来源公开状态。
- 管理关系：
  - 查看最近文章到主题的公开关系。
  - 单条修改关系类型和证据片段。
  - 检测同一文章和主题之间的多重关系。
  - 将重复关系合并为保留的一条关系。
- AI 维护设置：
  - 复用现有 `ai_provider_profiles`。
  - 支持选择知识维护专用模型。
  - 未选择时回退全局默认 AI profile。
  - 支持发布后自动生成 AI 建议开关，默认关闭。
  - 支持配置 24 小时自动触发上限，默认 20 次。
  - 支持配置失败重试次数，默认 1 次。
- 手动生成 AI 维护建议：
  - 可指定单篇文章 ID。
  - 也可批量处理最近 1 / 3 / 5 / 10 篇公开文章。
  - AI 建议仍进入待审核队列，不直接修改公开主题或关系。
- AI 语义健康检查：
  - 扫描最近公开文章和现有主题。
  - 生成重要概念未建页建议。
  - 生成潜在矛盾复核建议。
  - 生成陈旧摘要复核建议。
  - 语义检查结果仍进入待审核队列，不自动修改公开知识结构。
- 自动生成 AI 维护建议：
  - 仅对带知识元数据的发布 / 更新触发。
  - 自动生成仍进入待审核队列，不直接修改公开主题或关系。
  - 失败不阻塞文章保存。
- AI 建议质量提示：
  - 根据置信度、证据片段、理由、摘要、标签生成 `qualityScore`。
  - 建议卡片显示“质量高 / 需复核 / 谨慎确认”。
  - 缺少置信度、证据、理由、摘要偏薄等问题会显示为质量提示。
- 查看维护日志。

相关文件：

- `app/admin/(protected)/knowledge/page.tsx`
- `app/admin/(protected)/knowledge/KnowledgeManager.tsx`
- `app/api/admin/knowledge/route.ts`
- `app/admin/(protected)/layout.tsx`
- `lib/knowledge-ai.ts`

### 6. 前台知识花园展示

新增页面：

- `/topics`：公开主题索引。
- `/topics/[slug]`：主题详情页。

主题详情页已补充：

- 相关文章按关系类型分组展示：
  - 提及。
  - 支持。
  - 反驳。
  - 相关。
- 相关文章为空时显示明确空状态。
- 关系证据片段会在主题文章列表中展示。
- 相关主题为空时显示明确空状态。
- 公开来源为空时显示明确空状态。
- 管理员登录时显示“编辑主题 / 查看知识建议”入口。
- 时间线：按文章发布时间展示主题演化线索、关系类型和证据片段。
- 相关主题网络：按共同文章计算主题之间的连接强度，并以可访问的链接列表展示。

主题索引页已补充：

- 热门主题。
- 最近更新。
- 孤立主题。
- 主题簇：基于共同文章关系聚类，不依赖 Vectorize。

文章详情页新增：

- 相关主题，并显示这篇文章和主题之间的关系语义。
- 相关主题说明文案。
- 反向链接，并展示共同主题来源。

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
  写入 knowledge_relations（mentions / supports / contradicts / related）
  写入 approve 事件
        ↓
管理员可继续在 /admin/knowledge：
  编辑主题元数据和公开状态
  查看来源元数据并切换来源公开状态
  选择知识维护 AI 模型
  开启/关闭发布后自动 AI 建议
  手动生成 AI 维护建议
  批量调整文章到主题的关系
  合并重复主题
  把一次查询沉淀为待审核主题建议或草稿文章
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

- 26 个测试文件通过。
- 130 个测试通过。

新增测试：

- `tests/lib/knowledge.test.ts`
- `tests/lib/knowledge-ai.test.ts`
- `tests/lib/obsidian-knowledge-meta.test.ts`
- `tests/app/api/admin-knowledge.route.test.ts`
- 更新 `tests/app/api/search.route.test.ts`
- 更新关系类型相关测试：
  - AI 输出非法 `relationType` 时回退 `mentions`。
  - 审核建议时写入选定关系类型。
  - 主题页查询返回关系类型和证据片段。
  - 管理员审核 API 透传 `relationType` 覆盖值。
- 更新 AI 建议质量测试：
  - 高质量建议写入 `qualityScore` / `qualityLevel` / `qualityFlags`。
  - 信息不足的建议会标记缺少置信度、证据、理由和摘要。
- 更新自动触发 AI 建议测试：
  - 默认自动触发关闭。
  - 开启后发布含知识元数据的文章会调度自动 AI 建议。
  - 后台文章更新含知识元数据时会调度自动 AI 建议。
  - 达到 24 小时上限时跳过并写事件。
  - 同一文章 6 小时内已自动触发时跳过。
  - AI 调用失败时按配置重试，并写入失败事件。
  - 后台设置 API 可保存自动触发开关、上限和重试次数。
- 更新健康检查 lint 测试：
  - 重复主题生成 `lint_duplicate_topic`。
  - 摘要为空或过薄生成 `lint_thin_summary`。
  - 公开文章缺少来源生成 `lint_missing_source`。
  - 重复运行健康检查不会重复插入 pending 建议。
  - lint 事件记录分类计数。
  - 后台 API 筛选支持新增 lint 类型。
- 更新 AI 语义健康检查测试：
  - AI 输出重要概念时生成 `lint_missing_concept`。
  - AI 输出潜在矛盾时生成 `lint_potential_contradiction`。
  - AI 输出陈旧摘要时生成 `lint_stale_summary`。
  - 后台 API 可手动触发语义健康检查。
- 更新关系质量维护测试：
  - 后台 dashboard 返回关系列表和重复关系分组。
  - 可修改单条关系类型和证据片段。
  - 关系类型冲突时拒绝更新。
  - 可合并同一文章和主题之间的重复关系。
  - 后台 API 可调用关系更新和重复关系合并。
- 更新 P2/P3 测试：
  - 主题索引按热门、最近、孤立和主题簇分组。
  - 主题时间线按文章发布时间排序。
  - 主题网络按共同文章计算连接强度。
  - 确定性陈旧摘要 lint 生成 `lint_stale_summary`，且可在审核时应用建议摘要。
  - 后台可批量修改关系类型和证据片段。
  - 后台可把重复主题合并到主主题，并将重复主题设为私有。
  - 后台可把一次查询沉淀为主题建议或草稿文章。
  - 后台 API 覆盖 `batch_update_relations` / `merge_duplicate_topics` / `capture_query`。

未完全通过的检查：

```bash
npm run build
```

当前失败原因不是 TypeScript 编译错误，而是本机未登录 Wrangler：

```text
You must be logged in to use wrangler dev in remote mode.
```

沙箱中直接运行 `npm run build` 时可能先看到：

```text
Failed to start the remote proxy session: spawn EPERM
```

放开权限后会显示上面的 Wrangler 未登录错误。

另外：

```bash
npx tsc --noEmit
```

新增代码相关类型问题已处理完；剩余报错来自仓库既有测试文件：

- `tests/app/api/images.route.test.ts`
- `tests/lib/cache.test.ts`

## 已知限制

1. 知识建议目前是确定性生成，不是真正的 LLM 综合判断。

   确定性 ingest 仍主要基于：

   - Obsidian `[[wikilink]]`
   - `source_url`
   - `obsidian_path`
   - `frontmatter`
   - `outbound_links`

   另外已支持后台手动触发运行期 AI 维护建议；发布后自动 AI 建议也已支持，但默认关闭。

2. 主题摘要需要后台人工补充。

   审核主题建议和主题管理页都可以编辑摘要，但暂未接入 AI 自动生成主题摘要。

3. 来源默认私有。

   `knowledge_sources.visibility` 默认为 `private`。后台来源管理页已支持手动切换公开状态；前台主题页只展示 `public` 来源。

4. 关系类型已闭环到审核、入库和前台展示。

   已支持：

   - `mentions`
   - `supports`
   - `contradicts`
   - `related`
   - `source_of`

   已补充关系质量维护 v1：

   - 后台可查看文章到主题关系。
   - 后台可单条修改关系类型和证据片段。
   - 后台可发现并合并同一文章和主题之间的重复关系。
   - 后台可跨多篇文章批量修改关系类型和证据片段。
   - 前台主题页可展示基于共同文章的相关主题网络。

5. 健康检查 v1 已覆盖确定性问题。

   已支持：

   - 找出缺少主题关系的公开文章。
   - 找出孤立主题。
   - 找出标题归一化后重复的公开主题。
   - 找出摘要为空或少于 20 字且已有相关文章的公开主题。
   - 找出没有来源记录的公开文章。
   - 找出主题摘要早于最新相关文章 / 关系活动的陈旧摘要候选。
   - 重复主题可由管理员选择主主题后合并，重复主题会设为私有。

6. AI 语义健康检查已完成第一版，但仍需要人工复核。

   已支持：

   - 重要概念未建页建议。
   - 潜在矛盾复核建议。
   - 陈旧摘要复核建议。

   暂未支持：

   - 自动修复主题摘要。
   - 自动合并冲突关系。
   - 基于全库历史的深度矛盾追踪。
   - Vectorize 驱动的主题推荐和相似文章召回增强。

## 后续实现计划

### P0：让第一版闭环更可用（已完成）

- 后台知识维护页已增加筛选：
  - 按建议类型筛选。
  - 按文章 ID 筛选。
  - 只看 Obsidian 导入建议。
- 后台已支持编辑主题：
  - 修改标题、slug、摘要、标签。
  - 切换公开 / 私有。
- 后台已支持来源管理：
  - 查看来源 URL、Obsidian 路径、frontmatter、外链。
  - 切换来源公开状态。
- 主题详情页已增加空状态和管理入口：
  - 管理员登录时显示“编辑主题 / 查看建议”入口。

### P1：接入 AI 维护建议（已完成第一版）

- 后台已支持调用现有 AI provider/profile 生成更丰富的建议：
  - 推荐主题。
  - 主题摘要草稿。
  - 文章和已有主题的关系类型。
  - AI 理由。
  - 证据片段。
  - 可能缺失的概念页。
- AI 输出的 `relationType` 已规范化：
  - 只接受 `mentions` / `supports` / `contradicts` / `related`。
  - 非法值回退 `mentions`。
- 支持知识维护专用模型配置：
  - 使用 `site_settings.knowledge_ai_profile_id` 保存。
  - 未设置时回退全局默认 AI profile。
- 支持自动触发配置：
  - `site_settings.knowledge_ai_auto_enabled` 保存开关，默认关闭。
  - `site_settings.knowledge_ai_auto_daily_limit` 保存 24 小时上限，默认 20。
  - `site_settings.knowledge_ai_auto_retry_count` 保存失败重试次数，默认 1。
- 建议仍进入 `knowledge_suggestions`，保持人工审核。
- 后台建议卡片已显示 AI 理由、证据片段、模型来源和置信度。
- 后台建议卡片已支持审核前调整关系类型。
- 后台建议卡片已显示建议质量评分和质量提示。
- 当前支持手动触发和发布后自动触发；自动触发只覆盖带知识元数据的发布 / 更新，且默认关闭。

### P2：强化知识图谱体验（已完成）

- `/topics` 增加分组：
  - 热门主题。
  - 最近更新。
  - 孤立主题。
  - 主题簇。
- `/topics/[slug]` 已完成：
  - 按关系类型分区展示相关文章。
  - 展示证据片段。
  - 时间线。
  - 相关主题网络。
- 文章详情页已显示相关主题的关系语义。
- 文章详情页已补充：
  - “这篇文章连接到哪些长期主题”的说明文案。
  - 反向链接的共同主题解释。

### P3：完整 LLM Wiki 运维能力（已完成当前安全边界版）

- lint 报告页 v1 已完成：
  - 缺少主题关系的公开文章。
  - 孤立主题。
  - 重复主题提示。
  - 摘要为空 / 过薄提示。
  - 缺少来源提示。
  - 基于时间和文章变化的陈旧摘要候选。
- AI 语义健康检查第一版已完成：
  - 重要概念未建页。
  - 潜在矛盾。
  - 陈旧摘要复核。
- 关系质量维护 v1 已完成：
  - 关系列表。
  - 单条改关系类型 / 证据。
  - 重复关系合并。
  - 批量改关系类型 / 证据。
  - 重复主题合并到主主题，重复主题设为私有。
- 已实现“把一次查询沉淀为主题建议 / 文章草稿”的工作流：
  - 入口在 `/admin/knowledge`。
  - 主题建议进入待审核队列。
  - 草稿文章以 `draft` 状态创建。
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

继续强化知识运维能力：可选接入 Vectorize 做主题推荐 / 相似文章召回，并继续增强全库级矛盾追踪、自动摘要草稿和更深的查询沉淀工作流。
