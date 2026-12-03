/**
 * Lightweight orchestration primitives used by the demo.
 *
 * The demo intentionally keeps the runtime dependency-free. These registries
 * mirror the boundaries that can later be backed by LangGraph, MCP or a
 * remote skill service without coupling business workflows to those systems.
 */

class Registry {
  constructor(kind) {
    this.kind = kind;
    this.items = new Map();
  }

  register(definition) {
    if (!definition?.name) throw new Error(`${this.kind.toUpperCase()}_NAME_REQUIRED`);
    this.items.set(definition.name, { ...definition });
    return this.items.get(definition.name);
  }

  get(name) {
    return this.items.get(name) || null;
  }

  has(name) {
    return this.items.has(name);
  }

  list() {
    return [...this.items.values()].map(item => ({ ...item }));
  }
}

function createPlanner({ extractRequest, detectIntent, planFor }) {
  return {
    name: 'atlas-planner',
    version: '2026-12-03-v1',
    plan(prompt, context = {}) {
      let intent = detectIntent(prompt);
      const productState = context.productState || context.state?.product_comparison || null;
      const pendingProductClarification = productState?.pending_intent === 'product_comparison'
        && (String(productState.clarify_stage || '').startsWith('missing_') || productState.clarify_stage === 'fallback_confirmation');
      const looksLikeProductReply = /^\s*\d+(?:\.\d+)?\s*(?:万|千|k|元)?\s*$/i.test(String(prompt || ''))
        || /(预算|以内|上限|允许备选|严格预算|放宽条件|京东|淘宝|天猫|手机|笔记本|耳机|平板|显示器|冰箱)/i.test(String(prompt || ''));
      const explicitDifferentWorkflow = ['financial_dashboard', 'app_generation'].includes(intent)
        || /(财报|年报|年度报告|经营看板|股票代码|A股|港股|美股)/i.test(String(prompt || ''));
      if (pendingProductClarification && !explicitDifferentWorkflow && intent === 'casual' && looksLikeProductReply) {
        intent = 'product_comparison';
      }
      const slots = extractRequest(prompt);
      const workflow = intent === 'financial_dashboard'
        ? 'financial_dashboard'
        : intent === 'product_comparison'
          ? 'product_comparison'
        : intent === 'data_analysis'
          ? 'data_analysis'
          : intent === 'rag_qa'
            ? 'rag_qa'
            : intent === 'app_generation'
              ? 'app_generation'
              : 'casual';
      const hasEntity = Boolean(slots.companyName || slots.stockCode);
      const confidence = intent === 'financial_dashboard' ? (hasEntity ? 0.96 : 0.78) : intent === 'product_comparison' ? 0.91 : 0.82;
      return {
        intent,
        workflow,
        slots,
        confidence,
        routingReason: pendingProductClarification && intent === 'product_comparison'
          ? 'conversation.product_comparison_clarification'
          : `prompt.intent.${intent}`,
        needsClarification: intent === 'financial_dashboard' && !hasEntity,
        steps: planFor(intent)
      };
    }
  };
}

function createAgentCatalog() {
  const skills = new Registry('skill');
  [
    {
      name: 'market-resolution-skill', version: '1.0.0', domain: 'financial',
      description: '识别市场、公司名称、股票代码和财报年度',
      tools: ['local_repository_lookup', 'web_search'], policy: 'official-first'
    },
    {
      name: 'query-rewrite-skill', version: '1.0.0', domain: 'financial',
      description: '在证据不足时重写财报检索请求',
      tools: ['web_search'], maxIterations: 3, policy: 'bounded-react'
    },
    {
      name: 'financial-report-skill', version: '1.0.0', domain: 'financial',
      description: '检索和解析年报中的财务事实与分部数据',
      tools: ['web_search', 'web_fetch', 'parse_financial_report'], policy: 'no-fabrication'
    },
    {
      name: 'evidence-validation-skill', version: '1.0.0', domain: 'financial',
      description: '校验来源、年份、单位、指标口径和证据覆盖率',
      tools: ['validate_evidence'], fallback: 'partial_result'
    },
    {
      name: 'financial-artifact-skill', version: '1.0.0', domain: 'financial',
      description: '将事实和派生指标渲染为表格、柱状图和分部饼图',
      tools: ['calculate_financial_metrics', 'render_dashboard']
    },
    {
      name: 'product-intent-skill', version: '1.0.0', domain: 'commerce',
      description: '抽取商品品类、预算、平台、硬约束和软偏好',
      tools: ['parse_product_request'], policy: 'clarify_missing_slots'
    },
    {
      name: 'product-normalization-skill', version: '1.0.0', domain: 'commerce',
      description: '规格标准化、unknown 标记、冲突检测和 SKU 去重',
      tools: ['normalize_product_spec', 'deduplicate_product_sku'], policy: 'no-llm-fill'
    },
    {
      name: 'value-scoring-skill', version: '1.0.0', domain: 'commerce',
      description: '使用可复现的确定性规则计算性价比',
      tools: ['calculate_value_score'], scoreVersion: 'value-score-v1'
    },
    {
      name: 'fallback-recommendation-skill', version: '1.0.0', domain: 'commerce',
      description: '严格预算无结果时执行同一级类目备选策略',
      tools: ['rank_products'], policy: 'explicit-confirmation'
    }
  ].forEach(skill => skills.register(skill));

  const tools = new Registry('tool');
  [
    ['local_repository_lookup', '本地 Repository 查询', 'local'],
    ['web_search', '可替换 WebSearch Adapter', 'external'],
    ['web_fetch', '网页/PDF 抓取', 'external'],
    ['parse_financial_report', '财报事实抽取', 'deterministic'],
    ['validate_evidence', '财务事实校验', 'deterministic'],
    ['calculate_financial_metrics', '派生指标计算', 'deterministic'],
    ['render_dashboard', '看板 artifact 生成', 'deterministic'],
    ['parse_product_request', '商品需求抽取和澄清', 'deterministic'],
    ['normalize_product_spec', '商品规格标准化', 'deterministic'],
    ['deduplicate_product_sku', '商品 SKU 去重', 'deterministic'],
    ['calculate_value_score', '性价比确定性评分', 'deterministic'],
    ['rank_products', '商品筛选、排序和兜底', 'deterministic'],
    ['search_marketplace', '统一平台搜索内部能力', 'external-internal-adapter']
  ].forEach(([name, description, kind]) => tools.register({ name, description, kind }));

  const workflows = new Registry('workflow');
  [
    { name: 'financial_dashboard', status: 'implemented', domain: 'financial', entryAgent: 'research-agent', description: '公司财报检索、解析、校验和经营看板' },
    { name: 'product_comparison', status: 'implemented', domain: 'commerce', entryAgent: 'product-research-agent', description: '京东/淘宝商品检索、规格校验、性价比排行和兜底' },
    { name: 'data_analysis', status: 'implemented', domain: 'general', entryAgent: 'analysis-agent', description: '确定性数据统计' },
    { name: 'rag_qa', status: 'implemented', domain: 'general', entryAgent: 'research-agent', description: '本地知识库问答' },
    { name: 'app_generation', status: 'demo-placeholder', domain: 'general', entryAgent: 'artifact-agent', description: '受控应用生成占位路由' },
  ].forEach(workflow => workflows.register(workflow));

  const agents = new Registry('agent');
  [
    { name: 'research-agent', role: 'research', description: '负责资料搜索、抓取和证据召回' },
    { name: 'validation-agent', role: 'validation', description: '负责来源、单位、年份和指标校验' },
    { name: 'artifact-agent', role: 'artifact', description: '负责表格、图表和最终结果组织' },
    { name: 'analysis-agent', role: 'analysis', description: '负责确定性数据分析' },
    { name: 'product-research-agent', role: 'product_research', description: '负责多平台商品检索、规格校验和排序' }
  ].forEach(agent => agents.register(agent));

  return { skills, tools, workflows, agents };
}

export { Registry, createPlanner, createAgentCatalog };
