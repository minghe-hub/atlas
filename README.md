# Atlas AI Workspace

一个面向面试演示的通用检索 Agent Demo。它提供类似 Atoms 的自然语言交互、Agent 规划、工具调用、来源追踪和可视化结果生成能力，并在同一套底座上实现两套相互独立的业务 Workflow：

1. 上市公司财报分析：识别公司、市场和财年，优先检索官方公开资料，抽取可验证财务事实，生成经营看板。
2. 商品比价与性价比推荐：通过多轮澄清收集品类、预算和筛选条件，并行检索平台报价，完成规格校验、SKU 去重和确定性评分。

本项目的设计目标是：在不硬编码业务答案、不把未经验证的数据交给用户的前提下，用有限的 Planner / Executor、Workflow、Skill 和 Tool 边界快速构建一个可运行、可追踪、可解释的 Agent 原型。

> 当前版本是可运行的 Demo，不是生产级爬虫或完整的企业级 LangGraph 部署。真实商品搜索需要配置合规的商品 Provider；Mock 数据必须显式开启。

## 1. 项目简介

### 1.1 通用检索 Agent 底座

Atlas 的通用底座负责把用户自然语言请求转化为可观测的 Agent Run：

```text
用户自然语言
    ↓
Planner：意图识别、槽位抽取、Workflow 路由
    ↓
Workflow：业务流程编排
    ↓
Skill：领域能力组合
    ↓
MCP / Adapter 原子工具：搜索、抓取、解析、校验、计算、渲染
    ↓
State / Repository：状态、缓存、来源、事实和运行记录持久化
    ↓
SSE：实时返回规划、工具调用、告警和结果
    ↓
Artifact：表格、柱状图、饼图或商品排行看板
```

底座已经提供或预留以下通用能力：

| 能力 | 当前状态 | 说明 |
|---|---|---|
| Web Search | 已接入 Adapter 边界 | A 股官方披露搜索、可配置外部搜索和 Mock 搜索 |
| Web Fetch | 已接入 HTTP Adapter | 支持网页/PDF 抓取接口，解析失败保留降级状态 |
| 来源追踪 | 已实现 | 文档、URL、来源名称、摘要、发布时间和解析状态随结果保存 |
| 证据校验 | 已实现 | 财务事实保留单位、口径、来源、置信度和缺失字段 |
| 缓存 / 持久化 | 已实现 Demo 版 | 本地 Repository 保存文档、事实、运行记录、商品报价和候选缓存 |
| SSE 流式 | 已实现 | `/api/runs/:id/events` 推送计划、步骤、工具和最终结果 |
| ReAct / 查询重写 | 已实现有限循环 | 财报检索最多 3 轮，证据不足时重写查询，不允许无限循环 |
| 超时 / 故障隔离 | 已实现 Adapter 级边界 | 商品平台使用独立搜索 Promise，单平台失败不阻塞另一平台 |
| 重试 / 熔断 | 生产化扩展点 | 当前 Demo 通过超时、错误码、降级和持久化状态保证可解释失败；生产版应接入统一 Retry/Circuit Breaker |
| 评测 Harness | 已实现基础版 | 财报冒烟测试、商品 Workflow 测试、Gateway 合同测试 |

### 1.2 当前已完成的 Agent 结构

当前运行时使用轻量零依赖编排实现，接口边界按照后续替换为 LangGraph / MCP 的方向设计：

- Planner：识别财报分析、商品比价、统计、RAG 问答等意图，并选择 Workflow。
- Workflow Registry：登记财报、商品比价、统计、RAG 问答和应用生成路由。
- Skill Registry：登记市场识别、查询改写、财报解析、证据校验、商品意图、规格标准化、性价比评分等 Skill。
- Agent Trace：记录 Research、Validation、Artifact、Product Research 等逻辑 Agent 的生命周期。
- 有限 ReAct：主要用于财报场景的查询重写和证据覆盖检查。
- Repository：本地 JSON Repository，同时保留 PostgreSQL / pgvector / full-text search 的生产化边界。

## 2. 快速启动

### 2.1 环境要求

- Node.js 18 或更高版本；
- 浏览器；
- 默认不需要数据库或外部 API Key 即可启动 Demo；
- PDF 解析依赖项目中的 `pdfjs-dist`，文本和 JSON 可直接上传。

### 2.2 安装与启动

```bash
cd /Users/minghe/Documents/Codex/2026-12-02/f
npm install
npm start
```

浏览器打开：

```text
http://localhost:4173
```

### 2.3 运行测试

```bash
npm test
```

当前测试包括：

```text
financial dashboard smoke tests passed
product-comparison passed: 11 / 11
marketplace gateway tests passed
```

## 3. 整体架构设计

### 3.1 分层架构

```text
Browser UI
  ├── 会话列表和新建会话
  ├── 自然语言输入框
  ├── 财报 PDF / JSON / 文本上传
  ├── SSE Agent 执行时间线
  └── HTML Sandbox Live Preview
        ↓
HTTP API
  ├── /api/conversations
  ├── /api/runs
  ├── /api/runs/:id/events
  ├── /api/knowledge/check
  ├── /api/knowledge/documents
  └── /api/tools/statistics
        ↓
Planner / Agent Runtime
  ├── 意图识别和冲突路由
  ├── Financial Dashboard Workflow
  ├── Product Comparison Workflow
  ├── Skill Registry / Tool Registry / Agent Registry
  ├── 有限 ReAct 查询重写
  └── 运行事件和 trace_id 持久化
        ↓
Atomic Tools / Adapters
  ├── local_repository_lookup
  ├── web_search
  ├── web_fetch
  ├── parse_financial_report
  ├── validate_evidence
  ├── search_marketplace
  ├── normalize_product_spec
  ├── calculate_value_score
  └── render_dashboard
        ↓
Repository Boundary
  ├── LocalRepository → data/research.json
  ├── LocalProductRepository → data/products.json
  └── PostgreSQL / pgvector Schema → db/schema.sql
```

### 3.2 MCP 原子工具分层

MCP Tool 只承载最小、可复用、可授权的原子能力，不直接把完整业务流程封装成一个大 Tool。

```text
原子 Tool
  ├── 搜索：web_search / search_marketplace
  ├── 抓取：web_fetch
  ├── 解析：parse_financial_report / normalize_product_spec
  ├── 校验：validate_evidence / conflict detection
  ├── 计算：calculate_financial_metrics / calculate_value_score
  └── 输出：render_dashboard

Workflow
  ├── 财报 Workflow：多 Tool 编排
  └── 商品 Workflow：多 Tool 编排
```

这样做的好处是：

- Tool 可以被多个 Workflow 复用；
- 权限可以按 Tool 和 Skill 粒度控制；
- 失败可以定位到具体节点，而不是只得到“整个 Agent 失败”；
- 业务变化时只修改 Workflow 编排，不需要重写底层 Tool；
- 后续可以把本地函数替换为 MCP Server，而不改变上层业务协议。

### 3.3 Planner 与 Workflow 路由

Planner 根据用户自然语言进行意图识别：

```text
财报关键词 / 公司 / 股票代码 / 年报
    → financial_dashboard

购买 / 商品 / 预算 / 性价比 / 平台
    → product_comparison

统计 / 平均值 / 中位数 / 最大值
    → data_analysis

资料 / 知识库 / 来源 / 介绍
    → rag_qa 或通用检索回答
```

当多个意图同时出现时，Planner 使用显式冲突规则。例如：

```text
“不要买手机了，帮我看贵州茅台财报”
    → 允许显式切换到 financial_dashboard
```

商品多轮澄清时，Planner 会读取当前会话 State：

```text
第一轮：我想买一台手机
    → pending_intent = product_comparison
    → clarify_stage = missing_budget

第二轮：5000
    → 读取上一轮品类
    → 将纯数字识别为预算上限
    → 继续 product_comparison Workflow
```

### 3.4 State 设计与会话隔离

每个会话拥有独立的 `conversationId` 和业务 State。商品比价 State 的核心字段包括：

```json
{
  "pending_intent": "product_comparison",
  "collected_filters": {
    "category": "手机",
    "categoryGroup": "phone",
    "budget": {
      "min": null,
      "max": 5000,
      "currency": "CNY",
      "type": "max_price"
    },
    "platforms": ["jd", "taobao"],
    "fallbackMode": "strict"
  },
  "clarify_stage": "missing_budget",
  "query_generation": 1,
  "candidate_cache_key": null,
  "candidate_cache": [],
  "last_search": null
}
```

状态策略：

- `pending_intent`：记录用户正在完成哪一类任务；
- `collected_filters`：保存已经收集到的业务参数；
- `clarify_stage`：记录当前等待品类、预算、兜底确认或搜索恢复；
- `query_generation`：每次用户修改筛选条件时递增；
- `candidate_cache`：保存候选商品，但条件变化时自动清空；
- 新一轮购买请求不会继承上一轮预算、品牌和规格；
- `fallbackMode` 是会话级配置，可以保留 `strict` 或 `allow_alternative`。

财报和商品数据使用不同 Repository、缓存 key、运行指标和评测数据，避免商品高频搜索挤占财报检索资源。

### 3.5 流量、缓存与故障隔离

财报和商品比价共享底层的 Adapter 思路，但不共享业务缓存命名空间：

```text
financial:company:stockCode:fiscalYear:query
product:queryGeneration:category:budget:platforms:brands
```

商品平台搜索使用 `Promise.allSettled` 并行执行：

- 京东超时不会阻塞淘宝；
- 淘宝返回空结果不会丢弃京东结果；
- 单平台记录 status、latency、resultCount 和 errorCode；
- 没有原始商品报价时不会伪造排行，也不会继续生成“预算外备选”；
- 真实 Provider 失败不会静默替换为 Mock；
- 只有显式打开 Mock，才会使用内置演示商品。

### 3.6 SSE 与运行追踪

每次 Agent Run 都会生成：

- `run_id`：运行记录 ID；
- `trace_id`：链路追踪 ID；
- `workflow`：选中的业务 Workflow；
- `plan`：Planner 生成的步骤；
- `agent.*`：Agent 开始、完成、降级事件；
- `skill.*`：Skill 开始、完成、失败事件；
- `tool.*`：工具开始、完成、告警事件；
- `step.*`：Workflow 节点状态；
- `knowledge.*`：资料覆盖和知识缺口；
- `artifact.generated`：看板或商品排行生成事件；
- `run.completed` / `run.failed`：最终状态。

前端通过以下接口订阅事件：

```text
GET /api/runs/:id/events
```

最终结果会写入 `data/runtime.json`，因此 SSE 断开后仍可以通过 Run API 查询最终状态。生产版可以继续接入 heartbeat、断线重连、轮询兜底和 OpenTelemetry。

### 3.7 Harness 评测体系

当前 Harness 采用确定性测试和合同测试相结合的方式：

财报场景覆盖：

- JSON / 文本 / PDF 文本降级解析；
- 指标单位和财务事实抽取；
- 毛利、毛利率、自由现金流等派生指标；
- 官方搜索 Adapter 的年度报告筛选；
- 财报 Planner 和 Workflow 路由。

商品场景覆盖：

- 缺预算时是否正确澄清；
- 纯数字预算是否继承当前会话品类；
- 新一轮请求是否清空旧预算；
- 规格冲突是否保留并降权；
- SKU 去重是否正确；
- 硬约束过滤和确定性评分是否可复现；
- 平台未配置是否区别于真实空结果；
- Gateway 是否正确注入 Provider API Key；
- Provider 响应格式是否符合合同。

后续可以在统一 Harness 中增加：意图识别准确率、澄清轮次、来源覆盖率、商品 SKU 去重准确率、平台成功率、空结果兜底触发率和用户反馈回流。

## 4. Workflow 一：上市公司财报分析

### 4.1 功能说明

财报 Workflow 的目标是：用户自然语言输入一个公司、股票代码和可选年份，系统自动完成市场识别、资料检索、年报解析、财务事实校验和可视化经营看板生成。

当前优先支持 A 股。港股、美股的市场识别路由已预留，但当前 Demo 对应财报抽取 Workflow 尚未完整启用；小众标的或来源解析失败时只返回缺口提示，不编造财务数据。

执行链路：

```text
用户问题
  → 公司名称 / 股票代码 / 财年识别
  → 市场路由
  → Local Repository 覆盖检查
  → 官方 A 股披露搜索
  → Web Search / Web Fetch Adapter
  → PDF / 文本 / JSON 解析
  → 财务事实校验
  → 派生指标计算
  → 表格、柱状图、分部饼图
```

### 4.2 支持的指标

当前财报解析和看板围绕以下指标设计：

- 营业收入、营业成本、毛利、毛利率；
- 分部收入和业务结构；
- 营业利润、税前利润；
- IFRS / 归母净利润、Non-IFRS / 扣非净利润；
- 净利率、研发费用、销售及市场费用、一般及行政费用；
- ROE、ROA、EBIT、EBITDA；
- 经营活动、投资活动、筹资活动现金流；
- 自由现金流 FCF；
- 总资产、总负债、净资产、资产负债率；
- 现金及现金等价物；
- 联营企业投资、合营企业投资。

指标会保留单位、来源和计算口径。无法可靠识别的字段保持缺失，不使用其他公司或其他年份填充。

### 4.3 示例 Prompt

```text
根据贵州茅台（600519）2024 年公开资料生成经营看板
```

```text
帮我分析宁德时代 2025 年年报，生成收入、利润、现金流和资产负债率看板
```

```text
根据我上传的年度报告生成经营看板，并标出缺失指标和来源
```

```text
查询一家 A 股公司的公开财报，自动识别股票代码和最近可用年度
```

### 4.4 财报能力边界

- 当前 Demo 的官方检索重点是 A 股公开披露；
- 网络、官方搜索入口或 PDF 解析失败时，会降级为资料缺口提示；
- PDF 图片表格、扫描件 OCR 和复杂跨页表格不是当前 Demo 的生产级解析能力；
- 不能保证所有公司的年报都能自动抽取全部指标；
- 生成看板前必须存在可验证事实；
- 事实不足时不生成看似完整的财务数字；
- 结果用于技术演示和研究辅助，不构成投资建议。

## 5. Workflow 二：商品比价与性价比推荐

### 5.1 功能说明

商品 Workflow 支持用户使用自然语言表达购买意图，例如“我想买一台手机”。系统会先识别商品品类；如果缺少预算，会在同一会话中继续追问；预算补齐后，按照硬约束、软偏好、平台结果和确定性规则生成排行。

执行链路：

```text
自然语言购买需求
  → 抽取品类、预算、品牌、平台、硬约束和软偏好
  → State 持久化
  → 缺少关键参数时多轮澄清
  → 京东 / 淘宝并行搜索
  → 规格标准化和 unknown 标记
  → 搜索页 / 详情页冲突检测
  → SKU 去重
  → 硬约束过滤
  → 软偏好加权
  → value-score-v1 确定性评分
  → strict / allow_alternative 兜底
  → 商品排行 Artifact
```

### 5.2 参数和评分规则

硬性约束包括：

- 预算上限或区间；
- 品类；
- 指定品牌；
- 内存、存储等明确规格下限；
- 全新、非二手等条件。

软偏好包括：

- 轻薄便携；
- 办公；
- 游戏；
- 拍照和影像；
- 续航；
- 降噪等。

规格缺失保留为 `unknown`，禁止 LLM 脑补。搜索结果和详情页规格冲突时保留商品、标记风险并降低可信度，不直接丢弃。

性价比分数由确定性代码计算，使用版本标识：

```text
value-score-v1
```

LLM 或上层 Agent 只负责解释结果，不直接计算分数，保证相同输入下结果可复现。

### 5.3 示例 Prompt

```text
我想买一台手机
```

系统会询问：

```text
请告诉我预算上限或预算区间；如果预算不限，也可以直接说“预算不限”。
```

继续输入：

```text
5000
```

或者一次性输入：

```text
预算 5000 元以内，帮我比较适合办公的轻薄笔记本
```

指定平台：

```text
预算 3000 元以内，帮我在京东比较手机，优先续航和拍照
```

允许同类备选：

```text
预算 2000 元以内买耳机，允许备选，优先主动降噪
```

### 5.4 真实搜索与演示 Mock

真实商品搜索通过独立 Gateway 接入：

```text
Atlas Adapter
  → marketplace-gateway
  → 合规商品 Provider / 数据服务
```

启动 Gateway：

```bash
export JD_PROVIDER_ENDPOINT="https://your-provider.example/search"
export TAOBAO_PROVIDER_ENDPOINT="https://your-provider.example/search"
export MARKETPLACE_PROVIDER_API_KEY="服务端密钥"
npm run gateway
```

启动 Atlas 并指向 Gateway：

```bash
export JD_SEARCH_ENDPOINT="http://127.0.0.1:4180/search"
export TAOBAO_SEARCH_ENDPOINT="http://127.0.0.1:4180/search"
export MARKETPLACE_DEMO_FALLBACK=0
npm start
```

演示模式必须显式打开：

```bash
MOCK_MARKETPLACES=1 npm start
```

或：

```bash
MOCK_EXTERNALS=1 npm start
```

Mock 商品会标记为“演示商品样例”，不会被描述成实时京东/淘宝价格。真实 Provider 失败时不会静默替换为 Mock。

### 5.5 商品能力边界

- 当前项目实现的是平台 Adapter 和 Gateway 合同，不内置京东/淘宝真实账号或平台爬虫；
- 真实数据需要配置合规商品 Provider、搜索聚合服务或企业内部数据接口；
- 平台登录态、Cookie、签名、验证码、反爬和服务条款由 Provider 负责；
- 价格必须带采集时间，并区分标价、促销价和券后价；
- 搜索失败、平台未配置和真实空结果会分别记录错误码；
- 没有原始商品报价时，不生成性价比排行，也不自动放宽条件；
- 预算内无结果时，严格模式先询问是否允许同一级类目备选；
- 不跨一级品类推荐，不承诺价格与最终下单页完全一致。

## 6. 为什么本 Demo 不新增 RAG 知识库 Workflow

本 Demo 当前不新增一个独立的“RAG 知识库 Workflow”，而是把知识检索作为通用底座能力和原子 Tool，复用到财报分析、商品信息检索以及后续可能的百科问答中。

原因是：当前 Demo 的核心目标是验证“Planner → Workflow → 多 Tool 编排 → 可视化结果”的完整闭环。财报看板和商品比价已经是两条边界清晰的业务 Workflow；如果此时再把 RAG 单独扩展成一个完整 Workflow，需要额外引入知识库建库、chunk 切分、embedding、向量召回、关键词召回、重排、上下文拼接、引用校验和通用问答生成等链路，会扩大实现范围，却不能直接提升当前两条核心业务链路的演示价值。

因此当前采用以下选型：

- `local_repository_lookup`、`knowledge.search`、`knowledge.get_document` 等作为可复用的知识检索原子能力；
- 财报 Workflow 负责自己的公司、财年、来源校验和财务事实抽取；
- 商品 Workflow 负责自己的商品规格、平台结果和价格证据；
- 后续如果要支持独立的百科问答、企业知识库问答或跨文档问答，再在现有 Tool 和 Repository 边界上新增 `rag_qa` Workflow；
- 数据库层保留 PostgreSQL、pgvector 和全文检索接口，但不为了“看起来有 RAG”而在当前 Demo 中虚构一条未完成的知识库产品链路。

这个选型保留了后续演进空间，同时让当前 Demo 的业务边界、证据边界和演示重点更加清晰。

## 7. 兜底策略与演示约束

### 7.1 通用降级原则

- 不用其他公司、其他年份或未经验证的商品替换当前请求；
- 缺数据时说明缺口原因，不把“接口未配置”伪装成“搜索无结果”；
- 工具失败记录 `tool.warning` 和错误码；
- 节点失败时保留已经落盘的文档、事实和运行事件；
- 允许部分完成，但不输出无法验证的完整数字；
- SSE 断开后可以通过运行记录查询最终状态；
- 生产版继续补充 heartbeat、断线重连、轮询兜底、重试和熔断。

### 7.2 财报降级

财报搜索或解析失败时：

```text
没有找到足够可靠的公开资料。
请补充公司全称或股票代码，也可以上传年度报告 PDF、JSON 或文本资料。
```

系统不会用其他公司财报填充指标。

### 7.3 商品降级

商品缺少品类或预算时先澄清；平台搜索单独失败时，其他平台继续执行；两个平台都没有可验证报价时：

```text
暂时没有拿到可验证的商品报价，当前无法生成可靠的性价比排行。请稍后重试。
```

预算内没有商品但存在同类预算外候选时：

- `strict`：先询问用户是否允许备选；
- `allow_alternative`：仅在同一级品类内返回备选；
- 不自动降低规格、不自动上浮预算、不跨大类推荐。

### 7.4 面试演示建议

财报演示：

```text
根据贵州茅台（600519）2024 年公开资料生成经营看板
```

商品演示：

```bash
MOCK_MARKETPLACES=1 npm start
```

然后输入：

```text
我想买一台手机
5000
```

演示时应明确说明：商品 Mock 用于展示 Workflow、并行搜索、规格校验和确定性评分，不代表实时电商价格。

## 8. 合规与安全声明

- 本 Demo 仅用于技术演示、架构验证和研究辅助，不构成投资、消费或购买建议；
- 财报来源优先使用公司公告、交易所和官方披露；
- 商品真实搜索应使用合规数据服务，遵守目标平台服务条款、访问频率限制和数据使用政策；
- 不在前端、Git 仓库或源码中硬编码 API Key；
- Provider 密钥只通过服务端环境变量注入；
- 不开放任意 Shell、任意文件写入和任意代码执行；
- Artifact 使用 Sandbox iframe 预览；
- 价格结果必须展示采集时间，并区分标价、促销价、券后价和预售状态；
- 未验证字段使用 `unknown` 或缺失状态，不让模型猜测；
- 正式版应按 Skill 白名单、会话权限和参数校验控制 Function Calling。

## 9. 后续迭代 Roadmap

### P0：真实链路和可观测性

- 接入合规的京东、淘宝商品 Provider；
- 完善 `marketplace-gateway` 的 Provider 注册、健康检查和平台级限流；
- 增加 Retry、Circuit Breaker、指数退避和故障恢复；
- SSE heartbeat、断线重连、轮询兜底和超时终态；
- 使用 OpenTelemetry 接入 Trace、Metric 和 Log；
- 增加每个平台的成功率、延迟、空结果率、反爬失败率和数据新鲜度指标。

### P1：生产化 Workflow 编排

- 用 LangGraph.js 替换当前轻量状态编排；
- 使用 PostgreSQL Checkpointer 持久化 State；
- Planner 配置化意图优先级和冲突规则；
- 将 Skill 白名单、工具权限和 Function Calling 参数校验接入统一策略层；
- 增加多 Agent 协作：Planner、Research、Validation、Artifact、Product Research。

### P1：财报能力增强

- 支持港股和美股独立市场路由；
- 接入更多官方披露源和企业官网来源；
- 增强 PDF 表格解析、图片表格 OCR 和跨页表格合并；
- 增加财务指标口径映射、单位校验和跨年度异常检测；
- 生成经营结论时强化证据引用和页码定位。

### P2：独立 RAG Workflow

- 在原子知识检索 Tool 之上新增真正的 RAG Workflow；
- PostgreSQL + pgvector 向量检索与全文检索混合召回；
- chunk、embedding、rerank 和引用覆盖率评测；
- 支持企业知识库、百科问答和跨文档问答；
- 通过 Harness 评估召回率、答案正确率、引用准确率和幻觉率。

### P2：商品比价增强

- 商品详情页二次校验和价格历史；
- 品牌、型号和规格标准化词典；
- 优惠券、会员价、预售、库存和配送费用拆分；
- 用户反馈写入 PostgreSQL，回流 badcase 和排序评测；
- 增加跨平台同款识别和价格异常检测。

## 10. 目录结构

| 路径 | 作用 |
|---|---|
| `server.js` | HTTP API、Planner、Workflow 执行、SSE 和上传入口 |
| `lib/agent-runtime.js` | Registry、Planner、Workflow、Skill、Tool、Agent 元数据 |
| `lib/financial.js` | 财报指标注册、解析、派生指标和看板 Artifact |
| `lib/product.js` | 商品需求抽取、State、硬约束、评分、排行和 Artifact |
| `lib/product-adapters.js` | 京东 / 淘宝 Adapter、Mock 和商品 Schema |
| `lib/web-adapters.js` | A 股官方搜索、可配置 WebSearch、WebFetch 和 PDF 文本入口 |
| `lib/repositories.js` | Local Repository 和 PostgreSQL Repository 边界 |
| `marketplace-gateway.js` | 商品 Provider Gateway |
| `db/schema.sql` | PostgreSQL / pgvector 生产化表结构草案 |
| `public/` | 类豆包聊天 UI、SSE 时间线和 Artifact 预览 |
| `data/research.json` | 财报文档、事实和来源本地存储 |
| `data/products.json` | 商品运行、报价和平台指标本地存储 |
| `data/runtime.json` | 会话、State、Run、事件和消息本地存储 |
| `tests/smoke.test.js` | 财报和通用运行时冒烟测试 |
| `tests/product-harness.test.js` | 商品 Workflow Harness |
| `tests/gateway.test.js` | Marketplace Gateway 合同测试 |
| `docs/architecture.md` | 架构细节 |
| `docs/marketplace-gateway.md` | 真实商品 Provider 接入说明 |
| `docs/demo-script.md` | 面试演示脚本 |

## 11. 一句话总结

Atlas AI Workspace 是一个以通用检索 Agent 底座为核心、以 Workflow 编排业务、以原子 Tool 提供能力、以 State 保证多轮上下文、以证据和来源约束输出、以 Artifact 呈现结果的可运行 Demo。当前重点验证的是两条完整链路：上市公司财报分析，以及商品比价性价比推荐；RAG、真实电商 Provider、生产级 LangGraph、OpenTelemetry 和完整熔断体系保留为清晰的后续演进方向。
