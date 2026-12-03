# 面试演示脚本：财报看板与商品比价

## 30 秒定位

“这是一个 Mini Atoms / AI Workspace。Planner 根据自然语言请求路由到财报或商品比价 Workflow。财报场景会检索、解析并生成可验证看板；商品场景会先多轮补齐品类和预算，再并行搜索京东、淘宝，完成规格校验、SKU 去重、确定性评分和预算兜底。”

## 2 分钟演示

1. 直接输入“根据贵州茅台（600519）2024 年公开资料生成经营看板”，让系统尝试通过巨潮资讯官方披露搜索入口获取年报。
2. 如果当前网络或官方搜索入口不可用，再点击输入框左下角 `＋`，上传一份结构化 JSON、文本年报或 PDF 作为离线兜底。
3. 展示右侧执行链路：公司识别、知识覆盖检查、财报解析、事实校验、Artifact 生成。
4. 展示指标卡片：营业收入、毛利、归母净利润、经营现金流等。
5. 展示指标明细表，说明每个指标保留了单位、类型和计算公式。
6. 展示柱状图；如果资料披露了分部收入，再展示业务结构饼图。
7. 重复查询同一公司和年度，说明系统优先从本地 Repository 读取已保存事实，不必重复解析资料。
8. 输入一个没有资料的公司，展示通用缺口提示：补充公司全称、股票代码或上传年报；系统不会套用其他公司的数据。

## 商品比价演示

1. 面试演示时显式使用 `MOCK_EXTERNALS=1 npm start`，同时为京东和淘宝 Adapter 开启完整 schema Mock；真实链路见 `docs/marketplace-gateway.md`，不把演示数据误称为实时价格。
2. 输入“我想买一台适合办公的笔记本”，展示 `pending_intent / collected_filters / clarify_stage` 会话状态，并要求补充预算。
3. 继续输入“预算 5000 元，允许备选，优先轻薄”，展示同一会话恢复上下文并进入 `query_generation=2`。
4. 展示京东、淘宝并行搜索的独立状态、候选商品、SKU 去重、规格字段和 `value-score-v1` 排名。
5. 输入严格条件，例如“预算 1000 元以内，笔记本，内存 64GB，严格预算”，展示系统不会静默放宽条件，而是请求用户确认是否允许备选。

用户也可以通过 `POST /api/conversations/:id/product-state` 设置会话级 `fallbackMode`：`strict` 或 `allow_alternative`。

## 推荐上传 JSON

```json
{
  "companyName": "示例上市公司",
  "stockCode": "600000",
  "fiscalYear": 2024,
  "unit": "亿元",
  "metrics": {
    "revenue": 1000,
    "operatingCost": 620,
    "reportedNetProfit": 210,
    "operatingCashFlow": 270,
    "totalAssets": 1800,
    "totalLiabilities": 720
  },
  "segments": [
    { "name": "主营业务", "value": 820, "unit": "亿元" },
    { "name": "其他业务", "value": 180, "unit": "亿元" }
  ]
}
```

## 架构解释

“当前版本采用单主 Agent + 有限 Planner/Executor + 确定性财务事实工具。官方 A 股搜索、Repository、WebSearch 和 WebFetch 都是可替换接口。外部搜索不需要把密钥写进代码；第三方服务通过环境变量接入，`MOCK_EXTERNALS=1` 才启用测试 Mock。数字不是由模型直接编造，而是先进入 financial_facts，再由统一 Artifact Schema 渲染成表格和图表。”

## 后续扩展

“当前 Demo 已经提供商品比价的本地 Repository 和 PostgreSQL Schema 边界。下一步可以接入合规的京东/淘宝数据服务、LangGraph checkpointer、PostgreSQL、OpenTelemetry 和统一 Harness 评测回流。”
