# Atlas AI Workspace：财报与商品比价 Workflow 架构

## 当前可运行模块

```text
Browser UI
  ├── Conversation list
  ├── Chat composer + PDF/JSON/text upload
  ├── SSE event timeline
  └── Sandboxed financial dashboard / product comparison preview
        ↓
HTTP API
  ├── /api/conversations
  ├── /api/runs
  ├── /api/runs/:id/events
  ├── /api/tools/statistics
  ├── /api/knowledge/check
  └── /api/knowledge/documents
        ↓
Agent Runtime
  ├── Planner：意图、槽位、市场和 Workflow 路由
  ├── Workflow Registry：财报 / 商品比价 / RAG / 统计 / 应用生成路由
  ├── Skill Registry：财报与商品领域 Skill
  ├── Agent trace：Research / Validation / Artifact / Product Research 逻辑 Agent
  ├── Bounded ReAct：财报检索最多 3 轮，证据不足时查询重写
  ├── A 股公司与财年识别
  ├── Knowledge coverage gate
  ├── FinancialResearchSkill
  │     ├── OfficialAStockSearchAdapter → 巨潮资讯官方披露
  │     ├── WebSearchAdapter
  │     ├── WebFetchAdapter
  │     ├── FinancialFactExtractor
  │     └── FactValidator
  ├── Statistics tool: deterministic calculations
  ├── Artifact generator: table + bar chart + segment pie chart
  └── ProductComparisonWorkflow：多轮澄清、并行平台搜索、SKU 去重、确定性评分和兜底
        ↓
Repository boundary
  ├── LocalRepository → data/research.json
  ├── LocalProductRepository → data/products.json
  └── PostgresRepository / PostgresProductRepository → PostgreSQL + pgvector
```

## 资料和事实分层

```text
原始网页 / PDF
      ↓
documents：来源、报告年份、哈希、解析状态
      ↓
financial_facts：指标、单位、口径、来源页码、置信度
      ↓
Artifact：指标卡、表格、柱状图、业务分部饼图
```

当前 Demo 的财报事实由本地 Repository 保存，商品比价运行、候选报价和平台指标保存到独立的商品 Repository；生产环境可切换到 PostgreSQL。两类业务的数据模型、缓存命名空间和评测数据相互隔离。

## 生产化替换点

### 当前已落地的编排边界

```text
Planner
  → workflow.selected
  → financial_dashboard Workflow
      → Research Agent
          → market-resolution-skill
          → query-rewrite-skill（最多 3 轮）
          → web_search / web_fetch / parse_financial_report
      → Validation Agent
          → evidence-validation-skill
      → Artifact Agent
          → financial-artifact-skill
          → render_dashboard
```

当前仍然是零依赖的轻量编排实现，事件协议和注册表边界已经预留给后续 LangGraph / MCP 替换。

### 商品比价 Workflow

```text
Planner
  → product_comparison Workflow
      → checkpoint State：pending_intent / collected_filters / clarify_stage
      → product-intent-skill：补齐品类、预算、平台和约束
      → search_marketplace（内部统一能力）
          ├── 京东 Adapter
          └── 淘宝 Adapter
      → Promise.allSettled：平台独立超时、限流、降级
      → product-normalization-skill：unknown、conflict、SKU 去重
      → hard constraints 过滤 + soft preferences 加权
      → value-score-v1 确定性评分
      → strict / allow_alternative 兜底
      → Product Comparison Artifact
```

平台 Adapter 默认不作为独立 MCP Tool 暴露；外部统一能力是 `search_marketplace`，内部按平台记录成功率、延迟、结果数和错误码。真实数据通过独立 `marketplace-gateway` 转发到合规 Provider，见 `docs/marketplace-gateway.md`。`MOCK_MARKETPLACES=1`、`MOCK_EXTERNALS=1` 或 `MARKETPLACE_DEMO_FALLBACK=1` 时才使用完整 `product-offer-v1` Mock schema；真实 Provider 失败不会静默替换为 Mock。

- `/api/health` 返回 Planner、已实现 Workflow 和 Skill 列表。
- `/api/bootstrap` 返回 workflows、skills、tools、agents 四类 Registry 元数据。
- 每次运行的 `runtime.json` 会保存 `workflow`、`plan`、`trace_id` 以及 `agent.*`、`skill.*`、`tool.*`、`react.*` 事件。
- ReAct 只用于财报研究环节的有限查询重写，不允许无限循环，也不会用其他公司的资料补齐。

- `LocalRepository` → PostgreSQL + pgvector + PostgreSQL full-text search。
- `OfficialAStockSearchAdapter` → 巨潮资讯网公开披露搜索；接口异常时进入可配置搜索或 Mock/资料上传降级。
- `ConfiguredWebSearchAdapter` → 官方来源优先的搜索服务或企业内部搜索 API。
- `MockWebSearchAdapter` → 仅在 `MOCK_EXTERNALS=1` 开启，并且只对测试公司生效，避免误用模拟数据。
- `HttpWebFetchAdapter` → 支持 ETag、Range、断点续传、PDF/OCR 队列和 checksum 校验的异步抓取服务。
- 当前 PDF 解析是零依赖文本提取降级；生产版应替换为 PDF 文本层解析、表格解析和 OCR 多级策略。
- `FinancialResearchSkill` → LangGraph.js 节点和持久化 checkpointer；当前零依赖 Demo 使用有限状态编排。
- `financial_facts.query` / `knowledge.search` / `knowledge.get_document` → 可提供 MCP Adapter，支持跨 Agent 复用和权限控制。
- `runtime.json` → PostgreSQL；运行日志可接 OpenTelemetry。
- `data/products.json` / `LocalProductRepository` → PostgreSQL 的 `product_comparison_runs`、`product_offers`、`product_platform_metrics`、`product_eval_cases` 和 `product_feedback_events`。
- 商品价格保存 `capturedAt`、`priceType`、标价、券后价、预售和促销字段，不承诺与最终下单页一致。

## 安全边界

- 只开放知识库读取、受控文档上传、统计和受控页面生成。
- 不开放任意 Shell、任意文件写入和任意代码执行。
- 生成结果使用 sandbox iframe 预览。
- 正式版按 skill 白名单、会话权限和参数校验三层控制 Function Calling。

## 可靠性边界

- 每次运行有 `run_id` 和 `trace_id`。
- SSE 只负责传递事件，最终状态持久化在运行记录中。
- 节点失败时保留已保存文档和事实，允许部分看板完成；不使用其他公司的数据补齐。
- 生产版建议保留 heartbeat、断线重连、轮询兜底、工具超时、一次重试和熔断。
- Agent 采用有限步骤，避免无限 ReAct；当前财报路径是 identity → coverage → research → parse → validate → artifact。
