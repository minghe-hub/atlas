import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createProductRepository, createRepository } from './lib/repositories.js';
import { CompositeWebSearchAdapter, ConfiguredWebSearchAdapter, HttpWebFetchAdapter, LocalWebSearchAdapter, MockWebSearchAdapter, OfficialAStockSearchAdapter, extractPdfText, isAnnualReportCandidate } from './lib/web-adapters.js';
import { buildDashboardArtifact, normalize, parseCompanyFromText, parseFinancialReport, round } from './lib/financial.js';
import { createAgentCatalog, createPlanner } from './lib/agent-runtime.js';
import { createMarketplaceAdapters } from './lib/product-adapters.js';
import { buildComparisonArtifact, createProductState, parseProductRequest, productCacheKey, rankProducts, recommendationReason } from './lib/product.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 4173);
const BUILD_VERSION = '2026-12-03-financial-parser-v3';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const KNOWLEDGE_FILE = process.env.KNOWLEDGE_FILE || path.join(DATA_DIR, 'knowledge.json');
const RUNTIME_FILE = process.env.RUNTIME_FILE || path.join(DATA_DIR, 'runtime.json');
const RESEARCH_FILE = process.env.RESEARCH_FILE || path.join(DATA_DIR, 'research.json');
const PRODUCT_FILE = process.env.PRODUCT_FILE || path.join(DATA_DIR, 'products.json');
fs.mkdirSync(DATA_DIR, { recursive: true });

const legacyKnowledge = loadJson(KNOWLEDGE_FILE, []);
const repository = createRepository({ filePath: RESEARCH_FILE });
const productRepository = createProductRepository({ filePath: PRODUCT_FILE });
const webSearch = new CompositeWebSearchAdapter([new LocalWebSearchAdapter(repository), new OfficialAStockSearchAdapter(), new ConfiguredWebSearchAdapter(), new MockWebSearchAdapter()]);
const webFetch = new HttpWebFetchAdapter();
const marketplaceAdapters = createMarketplaceAdapters();
const marketplaceMockEnabled = Object.values(marketplaceAdapters).some(adapter => adapter.mockEnabled);
const defaultRuntime = {
  conversations: [{ id: 'conv-welcome', title: '欢迎使用 Atlas', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [{ id: 'msg-welcome', role: 'assistant', content: '你好，我是 Atlas。输入任意 A 股公司名称、股票代码和财务年度，我会根据已保存的公开资料生成经营看板；也可以先上传年报 PDF、JSON 或文本资料。', createdAt: new Date().toISOString(), sources: [] }] }],
  runs: []
};
let runtime = loadRuntime();
const activeRuns = new Map();

function loadJson(filePath, fallback) { try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return fallback; } }
function loadRuntime() {
  const value = loadJson(RUNTIME_FILE, null);
  if (!value || !Array.isArray(value.conversations)) { fs.writeFileSync(RUNTIME_FILE, JSON.stringify(defaultRuntime, null, 2)); return structuredClone(defaultRuntime); }
  return { conversations: value.conversations.map(conversation => ({ ...conversation, state: conversation.state || {} })), runs: Array.isArray(value.runs) ? value.runs : [] };
}
function saveRuntime() { fs.writeFileSync(RUNTIME_FILE, JSON.stringify(runtime, null, 2)); }
function id(prefix) { return `${prefix}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`; }
function now() { return new Date().toISOString(); }
function json(res, status, payload) { const body = JSON.stringify(payload); res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' }); res.end(body); }
function notFound(res) { json(res, 404, { error: 'NOT_FOUND', message: '资源不存在' }); }
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 12_000_000) { reject(new Error('REQUEST_TOO_LARGE')); req.destroy(); } });
    req.on('end', () => { if (!body) return resolve({}); try { resolve(JSON.parse(body)); } catch { reject(new Error('INVALID_JSON')); } });
    req.on('error', reject);
  });
}
function sendEvent(res, event) { res.write(`id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`); }
function appendEvent(run, type, data) {
  const event = { id: run.events.length + 1, type, data, createdAt: now() };
  run.events.push(event); for (const listener of run.listeners) listener(event); persistRun(run); return event;
}
function persistRun(run) {
  const saved = { id: run.id, conversationId: run.conversationId, prompt: run.prompt, intent: run.intent, workflow: run.workflow || null, plan: run.plan || null, status: run.status, startedAt: run.startedAt, finishedAt: run.finishedAt || null, traceId: run.traceId, events: run.events, result: run.result || null };
  const index = runtime.runs.findIndex(item => item.id === run.id); if (index === -1) runtime.runs.unshift(saved); else runtime.runs[index] = saved; saveRuntime();
}
function getConversation(conversationId) { return runtime.conversations.find(item => item.id === conversationId); }
function ensureConversation(conversationId, title = '新建会话') {
  let conversation = conversationId ? getConversation(conversationId) : null;
  if (!conversation) { conversation = { id: id('conv'), title, createdAt: now(), updatedAt: now(), messages: [], state: {} }; runtime.conversations.unshift(conversation); saveRuntime(); }
  if (!conversation.state) conversation.state = {};
  return conversation;
}
function addMessage(conversationId, message) {
  const conversation = ensureConversation(conversationId); conversation.messages.push({ id: id('msg'), createdAt: now(), ...message }); conversation.updatedAt = now();
  if (conversation.messages.filter(item => item.role === 'user').length === 1) conversation.title = message.content.slice(0, 30); saveRuntime();
}

function queryTerms(text) { return [...new Set(normalize(text).match(/[a-z0-9]+|[\u4e00-\u9fff]{2,}/g) || [])]; }
function searchLegacyKnowledge(query, limit = 5) {
  const terms = queryTerms(query);
  return legacyKnowledge.map(doc => { const haystack = normalize(`${doc.title} ${(doc.tags || []).join(' ')} ${doc.content}`); const score = terms.reduce((total, term) => total + (haystack.includes(term) ? (term.length > 2 ? 2 : 1) : 0), 0); return { ...doc, score }; }).filter(doc => doc.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map(({ content, ...doc }) => ({ ...doc, excerpt: String(content || '').slice(0, 180) }));
}
function extractRequest(prompt) {
  const parsed = parseCompanyFromText(prompt); const text = normalize(prompt);
  const stockCode = parsed.stockCode || text.match(/\b([036]\d{5})\b/)?.[1] || null;
  const fiscalYear = parsed.fiscalYear || Number(text.match(/(20\d{2})\s*(?:年|年度)/)?.[1] || 0) || null;
  const cleanCandidate = value => String(value || '').replace(/[（(]?\b[036]\d{5}\b[）)]?/g, '').replace(/[，。！？、：；（）()]/g, ' ').replace(/^(某家|一家|我上传的|根据|查询|分析|了解|生成|研究|A股|上市|企业)\s*/i, '').replace(/(公开资料|年度报告|年报|经营看板|财报看板|营业收入|营收|经营情况|的)$/i, '').trim();
  const candidates = [
    text.match(/(?:根据|查询|分析|了解|生成|研究)(?:一下|一个|一份)?\s*(.+?)(?=20\d{2}|年报|年度报告|公开资料|财报看板|经营看板|经营情况|营业收入|营收)/)?.[1],
    text.match(/([\u4e00-\u9fffA-Za-z0-9·]{2,30}?)(?:公司|集团|股份有限公司|股份)\s*(?:20\d{2}|年|的)/)?.[1],
    text.match(/^(.+?)(?=20\d{2}|年报|年度报告|营业收入|营收|净利润|经营看板)/)?.[1],
    parsed.companyName
  ].map(cleanCandidate);
  const companyName = candidates.find(value => value.length >= 2 && !/^(公开资料|经营看板|经营情况|企业资料|上传的|A股)$/i.test(value) && !/^\d{6}$/.test(value)) || null;
  return { companyName, stockCode, fiscalYear };
}
function isFinancialPrompt(prompt) { return /(财报|财务|经营看板|经营情况|营业收入|营业利润|利润|毛利|净利|现金流|资产负债|研发费用|分部收入|A股|股票|股票代码|股价|估值|市盈率|市净率|年度报告|年报|ROE|ROA|EBITDA|自由现金流)/i.test(prompt); }
function isProductPrompt(prompt) { return /(购买|买一|想买|商品|预算|性价比|排行|推荐|京东|淘宝|天猫|手机|笔记本|耳机|平板|显示器|冰箱|空气炸锅|相机)/i.test(prompt); }
function detectIntent(prompt) {
  const financial = isFinancialPrompt(prompt);
  const product = isProductPrompt(prompt);
  const strongFinancial = /(财报|年度报告|年报|经营看板|股票|股票代码|股价|估值|市盈率|市净率|营业收入|净利润|现金流|资产负债|ROE|ROA|EBITDA)/i.test(prompt);
  const strongProduct = /(购买|想买|预算|性价比|京东|淘宝|商品比价|同类商品)/i.test(prompt);
  if (financial && product && !strongFinancial && !strongProduct) return 'clarification';
  if (financial && (strongFinancial || !product) && /(生成|创建|看板|报告|分析|经营|财报|公开资料|公司)/i.test(prompt)) return 'financial_dashboard';
  if (product && (strongProduct || !financial)) return 'product_comparison';
  if (/(生成|创建|做一个|网页|应用|dashboard|app|页面|可视化)/i.test(prompt)) return 'app_generation';
  if (/(统计|平均|均值|中位数|最大|最小|增长率|同比|计算|数据分析)/i.test(prompt)) return 'data_analysis';
  if (/(资料|知识库|来源|什么是|介绍|企业|公司|行业|政策|根据公开|检索|查一下)/i.test(prompt)) return 'rag_qa';
  return 'casual';
}
function planFor(intent) {
  if (intent === 'financial_dashboard') return [
    { id: 'identity', label: '识别公司与财务年度', detail: '提取公司名称、股票代码和财年' },
    { id: 'coverage', label: '检查已保存财报资料', detail: '优先复用本地或 PostgreSQL Repository 中的事实' },
    { id: 'research', label: '搜索官方公开资料', detail: '缺少指标时调用可替换 WebSearch Adapter' },
    { id: 'parse', label: '解析年报与财务指标', detail: '支持 JSON、文本和 PDF 文本降级解析' },
    { id: 'validate', label: '校验口径并计算派生指标', detail: '保留单位、来源、公式和置信度' },
    { id: 'artifact', label: '生成表格与图表看板', detail: '渲染指标卡片、表格、柱状图和分部饼图' }
  ];
  if (intent === 'app_generation') return [{ id: 'intent', label: '识别应用生成需求', detail: '确认页面目标、数据来源和展示形式' }, { id: 'retrieve', label: '检索知识库', detail: '返回来源和可用事实' }, { id: 'artifact', label: '生成可预览应用', detail: '在沙盒中渲染受控 HTML' }];
  if (intent === 'data_analysis') return [{ id: 'intent', label: '识别数据分析需求', detail: '确认指标、数据和计算口径' }, { id: 'stats', label: '调用统计工具', detail: '执行确定性计算并校验结果' }, { id: 'answer', label: '整理分析结论', detail: '生成可读的指标解释' }];
  if (intent === 'rag_qa') return [{ id: 'rewrite', label: '重写检索问题', detail: '保留实体和时间条件，扩展关键词' }, { id: 'retrieve', label: '检索知识库', detail: '关键词召回本地资料' }, { id: 'answer', label: '生成带来源回答', detail: '检查证据充分性后组织答案' }];
  if (intent === 'product_comparison') return [
    { id: 'product_intent', label: '识别商品需求与预算', detail: '提取品类、预算、平台、硬约束和软偏好' },
    { id: 'clarify', label: '补齐必要筛选条件', detail: '多轮澄清并通过会话 State 持久化' },
    { id: 'product_search', label: '并行搜索商品平台', detail: '京东和淘宝独立超时、限流和降级' },
    { id: 'normalize', label: '标准化规格并去重', detail: 'unknown 不脑补，冲突字段标记风险' },
    { id: 'score', label: '确定性计算性价比', detail: '硬约束过滤，软偏好调整分数' },
    { id: 'recommend', label: '生成排行和兜底推荐', detail: '严格预算或允许备选模式' }
  ];
  if (intent === 'clarification') return [{ id: 'clarify', label: '确认用户意图', detail: '检测到财报与商品需求可能冲突' }];
  return [{ id: 'answer', label: '直接回答', detail: '使用当前对话上下文完成回答' }];
}

const agentCatalog = createAgentCatalog();
const planner = createPlanner({ extractRequest, detectIntent, planFor });

function inferMarket(prompt, stockCode = null) {
  const text = normalize(prompt);
  if (/(港股|港交所|HKEX|香港上市)/i.test(text)) return 'HK';
  if (/(美股|纳斯达克|纽交所|NASDAQ|NYSE|美股上市)/i.test(text)) return 'US';
  if (stockCode || /(A股|上交所|深交所|创业板|科创板|北交所)/i.test(text)) return 'CN';
  return 'CN';
}

function defaultFiscalYear(request) {
  const documents = repository.findDocuments({ companyName: request.companyName, stockCode: request.stockCode });
  const years = documents.map(document => Number(document.fiscalYear)).filter(Number.isFinite);
  return years.length ? Math.max(...years) : new Date().getFullYear() - 1;
}

function emitSkill(run, phase, skill, data = {}) {
  appendEvent(run, `skill.${phase}`, { skill, version: agentCatalog.skills.get(skill)?.version || null, ...data });
}

function emitAgent(run, phase, agent, data = {}) {
  appendEvent(run, `agent.${phase}`, { agent, role: agentCatalog.agents.get(agent)?.role || null, ...data });
}
function runStatistics(values) { const numbers = values.map(Number).filter(Number.isFinite); if (!numbers.length) throw new Error('NO_NUMERIC_VALUES'); const sorted = [...numbers].sort((a, b) => a - b); const sum = numbers.reduce((total, value) => total + value, 0); return { count: numbers.length, sum: round(sum), mean: round(sum / numbers.length), median: round(numbers.length % 2 ? sorted[Math.floor(numbers.length / 2)] : (sorted[numbers.length / 2 - 1] + sorted[numbers.length / 2]) / 2), min: sorted[0], max: sorted.at(-1) }; }
function sourceView(document) { return { id: document.id, title: document.title || document.reportTitle || '公开资料', source: document.source || '公开资料', url: document.url || null, score: document.score || 0, excerpt: String(document.content || '').slice(0, 180) }; }
function mergeSources(sources) { const result = new Map(); for (const source of sources || []) result.set(source.url || source.id || source.title, sourceView(source)); return [...result.values()]; }
function genericAnswer(intent, sources, stats) {
  if (intent === 'data_analysis') return `统计工具已完成计算：样本数 ${stats.count}，总和 ${stats.sum}，平均值 ${stats.mean}，中位数 ${stats.median}，最小值 ${stats.min}，最大值 ${stats.max}。`;
  if (intent === 'rag_qa') return sources.length ? `我从 ${sources.length} 份已保存资料中检索到相关内容：\n\n${sources.map(source => `- **${source.title}**：${source.excerpt}`).join('\n')}` : '当前知识库没有找到足够的相关资料，请上传文档后重试。';
  return '我目前支持两类主要任务：\n\n1. A 股公司财报经营看板；\n2. 京东 / 淘宝商品预算比价。\n\n你可以直接输入：\n- 根据贵州茅台 2024 年公开资料生成经营看板；\n- 预算 5000 元以内，帮我比较适合办公的笔记本。';
}

function runFailureAnswer(run) {
  if (run.workflow === 'product_comparison') {
    return '商品比价流程暂时没有完成。可能是平台搜索超时、平台暂不可用或规格数据不足；系统不会用未经验证的价格生成排行。你可以稍后重试，或补充商品品类、预算和平台条件。';
  }
  if (run.workflow === 'financial_dashboard') {
    return '财报看板流程暂时没有完成。系统没有使用未经验证的财务数据，你可以稍后重试，或上传该公司的年报 PDF、JSON 或文本资料。';
  }
  return '这次请求暂时没有完成，请稍后重试。';
}
function financialGapAnswer(request, reason = '当前没有找到足够可靠的公开资料') { const subject = request.companyName || (request.stockCode ? `股票代码 ${request.stockCode}` : '该公司'); return `我识别到你要查询的是“${subject}”${request.fiscalYear ? ` ${request.fiscalYear} 年` : ''}，但${reason}。\n\n请补充公司全称或股票代码，也可以上传该公司的年度报告 PDF、JSON 或文本资料后重试。系统不会用其他公司的演示数据替代当前结果。`; }

async function runFinancialResearch(run) {
  emitAgent(run, 'started', 'research-agent', { workflow: 'financial_dashboard' });
  emitSkill(run, 'started', 'market-resolution-skill');
  let request = { ...extractRequest(run.prompt), market: inferMarket(run.prompt) };
  if (!request.companyName && !request.stockCode && /(上传|已保存|知识库)/i.test(run.prompt)) {
    const latest = repository.findDocuments({})[0];
    if (latest) request = { companyName: latest.companyName || null, stockCode: latest.stockCode || null, fiscalYear: latest.fiscalYear || null, market: 'CN' };
  }
  if (request.companyName || request.stockCode) request.fiscalYear ||= defaultFiscalYear(request);
  emitSkill(run, 'completed', 'market-resolution-skill', { request });
  appendEvent(run, 'step.started', { node: 'identity', request });
  if (request.market !== 'CN') {
    appendEvent(run, 'knowledge.gap', { entity: request.companyName || request.stockCode, reason: `${request.market === 'HK' ? '港股' : '美股'}财报 Workflow 尚未启用，当前 Demo 先支持 A 股` });
    emitAgent(run, 'completed', 'research-agent', { status: 'degraded', reason: 'MARKET_NOT_IMPLEMENTED' });
    return { request, sources: [], facts: [], artifact: null, answer: financialGapAnswer(request, `${request.market === 'HK' ? '港股' : '美股'}市场路由已识别，但当前财报 Workflow 先支持 A 股`) };
  }
  if (!request.companyName && !request.stockCode) {
    appendEvent(run, 'knowledge.gap', { entity: '未识别公司', reason: '请提供公司名称或股票代码' });
    emitAgent(run, 'completed', 'research-agent', { status: 'degraded', reason: 'ENTITY_NOT_FOUND' });
    return { request, sources: [], facts: [], artifact: null, answer: financialGapAnswer(request, '无法从问题中识别公司名称或股票代码') };
  }
  appendEvent(run, 'step.completed', { node: 'identity', request });
  appendEvent(run, 'step.started', { node: 'coverage', request });
  let coverage = repository.coverage(request);
  // Re-parse cached reports once after a parser upgrade. This keeps the demo
  // self-healing without deleting the original source document.
  for (const document of coverage.documents) {
    if (!document.content || document.parserVersion === '2026-12-03-v3') continue;
    const parsed = parseFinancialReport({
      content: document.content,
      filename: document.title || 'cached-report.pdf',
      mimeType: document.parser === 'pdfjs-dist' ? 'application/pdf' : '',
      defaults: { companyName: document.companyName, stockCode: document.stockCode, fiscalYear: document.fiscalYear, title: document.title, parser: document.parser, source: { source: document.source, url: document.url } }
    });
    if (parsed.facts.length) repository.refreshDocument(document, parsed);
  }
  coverage = repository.coverage(request);
  let sources = coverage.documents.map(sourceView);
  let facts = coverage.facts;
  appendEvent(run, 'knowledge.coverage', { request, coverage: coverage.coverage, complete: coverage.complete, missing: coverage.missing, documentCount: coverage.documents.length });
  appendEvent(run, 'step.completed', { node: 'coverage', coverage: coverage.coverage });

  if (!coverage.covered) {
    emitAgent(run, 'started', 'research-agent', { phase: 'research' });
    emitSkill(run, 'started', 'query-rewrite-skill', { maxIterations: 3 });
    const queries = [
      run.prompt,
      `${request.companyName || request.stockCode} ${request.fiscalYear} 年年度报告 主要会计数据 财务指标`,
      `${request.companyName || request.stockCode} ${request.fiscalYear} 年报 现金流量表 资产负债表 分部收入`
    ];
    const seenUrls = new Set(sources.map(source => source.url).filter(Boolean));
    let iteration = 0;
    for (; iteration < queries.length && !coverage.covered; iteration += 1) {
      const query = queries[iteration];
      appendEvent(run, 'react.iteration', { iteration: iteration + 1, maxIterations: queries.length, query, reason: iteration === 0 ? '初始检索' : '上一轮证据不足，重写查询' });
      appendEvent(run, 'tool.started', { tool: 'web_search', iteration: iteration + 1, query });
      let searchResult;
      try {
        searchResult = await webSearch.search({ ...request, query, business: 'financial' });
      } catch (error) {
        searchResult = { results: [], errors: [{ adapter: 'web_search', error: error.message || 'WEB_SEARCH_FAILED' }] };
      }
      const rawResults = searchResult.results || [];
      const researchResults = rawResults.filter(result => result.adapter !== 'cninfo-official' || isAnnualReportCandidate(result, request.fiscalYear));
      appendEvent(run, 'tool.completed', { tool: 'web_search', adapterCount: webSearch.adapters.length, resultCount: researchResults.length, rawResultCount: rawResults.length, errors: searchResult.errors || [], iteration: iteration + 1 });
      if (researchResults.length < rawResults.length) appendEvent(run, 'tool.warning', { tool: 'web_search', errorCode: 'NON_TARGET_DOCUMENTS_FILTERED', filteredCount: rawResults.length - researchResults.length });
      if (searchResult.errors?.length) appendEvent(run, 'tool.warning', { tool: 'web_search', errorCode: 'SEARCH_PARTIAL_FAILURE', errors: searchResult.errors });

      for (const result of researchResults.slice(0, 5)) {
        if (result.url && seenUrls.has(result.url)) continue;
        if (result.url) seenUrls.add(result.url);
        appendEvent(run, 'tool.started', { tool: 'web_fetch', url: result.url || null });
        let fetched = result;
        if (result.url && !result.url.startsWith('local://')) {
          try { fetched = await webFetch.fetch(result); }
          catch (error) { appendEvent(run, 'tool.warning', { tool: 'web_fetch', url: result.url, errorCode: error.message }); continue; }
        }
        appendEvent(run, 'tool.completed', { tool: 'web_fetch', url: fetched.url || result.url || null, bytes: fetched.bytes || 0 });
        const parsed = parseFinancialReport({
          content: fetched.content || '',
          filename: fetched.title || '',
          mimeType: fetched.mimeType || '',
          defaults: { companyName: request.companyName || fetched.companyName, stockCode: request.stockCode || fetched.stockCode, fiscalYear: request.fiscalYear || fetched.fiscalYear, title: fetched.title, parser: fetched.parser, source: { source: fetched.source, url: fetched.url } }
        });
        appendEvent(run, 'research.document', { title: fetched.title, url: fetched.url, bytes: fetched.bytes || 0, contentChars: String(fetched.content || '').length, parser: parsed.parser, parseStatus: parsed.parseStatus, factCount: parsed.facts.length, parseWarning: fetched.parseWarning || null, iteration: iteration + 1 });
        if (fetched.parseWarning) appendEvent(run, 'tool.warning', { tool: 'pdf_parser', url: fetched.url, errorCode: fetched.parseWarning });
        if (!parsed.facts.length) continue;
        const document = repository.saveDocument({ id: fetched.id || id('doc'), title: parsed.reportTitle, source: fetched.source || '公开资料', url: fetched.url || `local://${fetched.id || id('source')}`, content: fetched.content || '', companyName: parsed.companyName, stockCode: parsed.stockCode, fiscalYear: parsed.fiscalYear, parser: parsed.parser, parserVersion: parsed.parserVersion, parseStatus: parsed.parseStatus, segments: parsed.segments });
        const savedFacts = repository.saveFacts(parsed.facts, document);
        facts.push(...savedFacts);
        sources.push(sourceView(document));
      }
      coverage = repository.coverage(request);
      facts = coverage.facts;
      sources = mergeSources([...sources, ...coverage.documents]);
      appendEvent(run, 'react.observation', { iteration: iteration + 1, factCount: facts.length, coverage: coverage.coverage, complete: coverage.complete, missing: coverage.missing });
    }
    emitSkill(run, 'completed', 'query-rewrite-skill', { iterations: iteration, covered: coverage.covered, maxIterations: queries.length });
    appendEvent(run, 'react.completed', { iterations: iteration, covered: coverage.covered, factCount: facts.length, maxIterations: queries.length });
  }

  if (!facts.length) {
    emitSkill(run, 'failed', 'financial-report-skill', { errorCode: 'NO_VERIFIED_FACTS' });
    appendEvent(run, 'knowledge.gap', { entity: request.companyName || request.stockCode, reason: '没有识别到可验证的财务指标' });
    emitAgent(run, 'completed', 'research-agent', { status: 'degraded', reason: 'NO_VERIFIED_FACTS' });
    return { request, sources, facts: [], artifact: null, answer: financialGapAnswer(request) };
  }

  emitAgent(run, 'completed', 'research-agent', { status: 'completed', factCount: facts.length });
  emitAgent(run, 'started', 'validation-agent', { workflow: 'financial_dashboard' });
  emitSkill(run, 'started', 'evidence-validation-skill', { factCount: facts.length });
  appendEvent(run, 'step.started', { node: 'parse', factCount: facts.length });
  appendEvent(run, 'tool.completed', { tool: 'financial_fact_store', factCount: facts.length });
  appendEvent(run, 'step.completed', { node: 'parse', factCount: facts.length });
  appendEvent(run, 'step.started', { node: 'validate', factCount: facts.length });
  const report = { companyName: request.companyName || facts[0].companyName, stockCode: request.stockCode || facts[0].stockCode, fiscalYear: request.fiscalYear || facts[0].fiscalYear, market: request.market, facts, segments: coverage.documents.flatMap(document => document.segments || []) };
  appendEvent(run, 'step.completed', { node: 'validate', factCount: facts.length, missing: coverage.missing });
  emitSkill(run, 'completed', 'evidence-validation-skill', { factCount: facts.length, missing: coverage.missing });
  emitAgent(run, 'completed', 'validation-agent', { status: 'completed', factCount: facts.length });

  emitAgent(run, 'started', 'artifact-agent', { workflow: 'financial_dashboard' });
  emitSkill(run, 'started', 'financial-artifact-skill');
  appendEvent(run, 'step.started', { node: 'artifact' });
  appendEvent(run, 'tool.started', { tool: 'render_dashboard' });
  const artifact = buildDashboardArtifact(report, sources);
  appendEvent(run, 'tool.completed', { tool: 'render_dashboard', metrics: artifact.metrics.length });
  appendEvent(run, 'artifact.generated', { title: artifact.title, type: artifact.type, metrics: artifact.metrics.length, charts: artifact.dashboard.charts });
  appendEvent(run, 'step.completed', { node: 'artifact' });
  emitSkill(run, 'completed', 'financial-artifact-skill', { metrics: artifact.metrics.length });
  emitAgent(run, 'completed', 'artifact-agent', { status: 'completed', artifactType: artifact.type });
  const essential = ['revenue', 'reportedNetProfit', 'operatingCashFlow', 'totalAssets', 'totalLiabilities'];
  const missing = essential.filter(metric => !facts.some(fact => fact.metric === metric));
  const answer = `已根据 ${sources.length} 份公开资料生成“${artifact.title}”。当前识别到 ${facts.length} 个指标，其中包含 ${artifact.dashboard.charts.bar.length} 个可视化数值指标；${missing.length ? `仍缺少部分核心字段：${missing.join('、')}，看板已按部分完成展示。` : '核心字段已覆盖。'}${sources.some(source => source.url?.startsWith('local://')) ? ' 当前使用本地 Repository 中已保存的资料。' : ''}`;
  return { request, sources, facts, artifact, answer };
}

function productSourceView(offer) {
  return { id: offer.offerId, title: offer.title, source: offer.source, url: offer.url, excerpt: `${offer.platform} · ¥${offer.price.amount ?? 'unknown'} · ${offer.capturedAt}` };
}

function productClarificationAnswer(filters, missing) {
  if (missing.includes('category') && missing.includes('budget')) return '我可以帮你做商品比价。请先补充商品品类和预算，例如：预算 5000 元以内购买一台适合办公的笔记本。';
  if (missing.includes('category')) return '请告诉我想购买的商品品类，例如手机、笔记本、耳机或冰箱。';
  if (missing.includes('budget')) return '请告诉我预算上限或预算区间；如果预算不限，也可以直接说“预算不限”。';
  return '请补充商品品类、预算或关键筛选条件后重试。';
}

async function runProductComparison(run) {
  const conversation = getConversation(run.conversationId) || ensureConversation(run.conversationId);
  const previousState = createProductState(conversation.state?.product_comparison || {});
  const parsed = parseProductRequest(run.prompt, previousState);
  const state = createProductState(previousState);
  state.pending_intent = 'product_comparison';
  state.collected_filters = parsed.filters;
  state.clarify_stage = parsed.missing.length ? `missing_${parsed.missing.join('_')}` : 'ready';
  const filtersChanged = parsed.changed || JSON.stringify(previousState.collected_filters) !== JSON.stringify(parsed.filters);
  if (parsed.resetState) appendEvent(run, 'product.state.reset', { reason: 'new_purchase_request', preserved: ['fallbackMode'] });
  if (filtersChanged) {
    state.query_generation = previousState.query_generation + 1;
    state.candidate_cache = [];
    state.candidate_cache_key = null;
    appendEvent(run, 'product.cache.invalidated', { reason: 'filters_changed', queryGeneration: state.query_generation });
  } else if (!state.query_generation) {
    state.query_generation = 1;
  }
  state.updated_at = now();
  conversation.state.product_comparison = state;
  saveRuntime();
  appendEvent(run, 'product.state.updated', { pending_intent: state.pending_intent, clarify_stage: state.clarify_stage, query_generation: state.query_generation, fallbackMode: parsed.filters.fallbackMode, collected_filters: parsed.filters });

  if (parsed.missing.length) {
    appendEvent(run, 'workflow.clarification_required', { workflow: 'product_comparison', missing: parsed.missing, clarify_stage: state.clarify_stage });
    return { request: parsed.filters, workflowState: state, sources: [], facts: [], artifact: null, comparison: null, answer: productClarificationAnswer(parsed.filters, parsed.missing) };
  }

  emitAgent(run, 'started', 'product-research-agent', { workflow: 'product_comparison' });
  emitSkill(run, 'started', 'product-intent-skill', { filters: parsed.filters });
  appendEvent(run, 'step.started', { node: 'product_intent', filters: parsed.filters });
  appendEvent(run, 'step.completed', { node: 'product_intent' });
  emitSkill(run, 'completed', 'product-intent-skill', { filters: parsed.filters });
  appendEvent(run, 'step.started', { node: 'product_search', platforms: parsed.filters.platforms, business: 'product_comparison' });

  const selectedPlatforms = parsed.filters.platforms.filter(platform => marketplaceAdapters[platform]);
  const platformStatuses = [];
  const allOffers = [];
  const searches = selectedPlatforms.map(async platform => {
    const adapter = marketplaceAdapters[platform];
    const started = Date.now();
    appendEvent(run, 'tool.started', { tool: 'search_marketplace', business: 'product_comparison', platform, queryGeneration: state.query_generation });
    try {
      const offers = await adapter.search(parsed.filters);
      platformStatuses.push({ platform, status: 'success', sourceMode: adapter.mockEnabled ? 'demo' : 'live', resultCount: offers.length, latencyMs: Date.now() - started });
      allOffers.push(...offers);
      appendEvent(run, 'tool.completed', { tool: 'search_marketplace', business: 'product_comparison', platform, sourceMode: adapter.mockEnabled ? 'demo' : 'live', resultCount: offers.length, latencyMs: Date.now() - started });
      return offers;
    } catch (error) {
      platformStatuses.push({ platform, status: 'degraded', resultCount: 0, latencyMs: Date.now() - started, errorCode: error.message || 'MARKETPLACE_SEARCH_FAILED' });
      appendEvent(run, 'tool.warning', { tool: 'search_marketplace', business: 'product_comparison', platform, errorCode: error.message || 'MARKETPLACE_SEARCH_FAILED' });
      return [];
    }
  });
  await Promise.allSettled(searches);
  state.last_search = { platformStatuses, capturedAt: now(), business: 'product_comparison' };
  appendEvent(run, 'step.completed', { node: 'product_search', platformStatuses, totalOffers: allOffers.length });
  appendEvent(run, 'step.started', { node: 'normalize', candidateCount: allOffers.length });
  emitSkill(run, 'started', 'product-normalization-skill', { candidateCount: allOffers.length });
  appendEvent(run, 'tool.completed', { tool: 'normalize_product_spec', candidateCount: allOffers.length });
  const ranked = rankProducts(allOffers, parsed.filters);
  emitSkill(run, 'completed', 'product-normalization-skill', { uniqueCandidates: ranked.all.length, conflictCount: ranked.all.filter(product => product.conflictFields.length).length });
  appendEvent(run, 'step.completed', { node: 'normalize', uniqueCandidates: ranked.all.length, conflictCount: ranked.all.filter(product => product.conflictFields.length).length });

  state.candidate_cache_key = productCacheKey(parsed.filters, state.query_generation);
  state.candidate_cache = ranked.all.slice(0, 30);
  conversation.state.product_comparison = state;
  saveRuntime();
  try {
    productRepository.saveComparisonRun({ runId: run.id, conversationId: run.conversationId, queryGeneration: state.query_generation, categoryGroup: parsed.filters.categoryGroup, filters: parsed.filters, fallbackMode: parsed.filters.fallbackMode, scoreVersion: 'value-score-v1', status: 'ranked' });
    productRepository.saveOffers(run.id, ranked.all);
    productRepository.savePlatformMetrics(run.id, platformStatuses.map(status => ({ business: 'product_comparison', platform: status.platform, status: status.status, resultCount: status.resultCount, latencyMs: status.latencyMs, errorCode: status.errorCode || null })));
  } catch (error) {
    appendEvent(run, 'tool.warning', { tool: 'product_repository', errorCode: error.message || 'PRODUCT_REPOSITORY_UNAVAILABLE' });
  }

  if (!ranked.inBudget.length) {
    const notConfigured = platformStatuses.length > 0 && platformStatuses.every(status => status.status === 'degraded' && /_SEARCH_NOT_CONFIGURED$/.test(status.errorCode || ''));
    const hasPlatformFailure = platformStatuses.some(status => status.status === 'degraded' && !/_SEARCH_NOT_CONFIGURED$/.test(status.errorCode || ''));
    if (!allOffers.length) {
      state.clarify_stage = 'search_degraded';
      conversation.state.product_comparison = state;
      saveRuntime();
      appendEvent(run, 'product.search.unavailable', { reason: notConfigured ? 'PLATFORM_NOT_CONFIGURED' : hasPlatformFailure ? 'PLATFORM_FAILURE' : 'NO_PLATFORM_RESULTS' });
      emitAgent(run, 'completed', 'product-research-agent', { status: 'degraded', reason: notConfigured ? 'PLATFORM_NOT_CONFIGURED' : 'NO_PLATFORM_RESULTS' });
      const reason = notConfigured
        ? '暂时没有拿到可验证的商品报价，当前无法生成可靠的性价比排行'
        : hasPlatformFailure
          ? '商品报价检索暂时失败或超时，当前无法生成可靠的性价比排行'
          : '当前没有拿到可验证的商品报价';
      return { request: parsed.filters, workflowState: state, sources: [], facts: [], artifact: null, comparison: { ranked, platformStatuses }, answer: `${reason}。请稍后重试。` };
    }
    if (parsed.filters.fallbackMode === 'strict') {
      state.clarify_stage = 'fallback_confirmation';
      conversation.state.product_comparison = state;
      saveRuntime();
      appendEvent(run, 'product.fallback.required', { mode: 'strict', reason: allOffers.length ? 'NO_IN_BUDGET_MATCH' : 'NO_PLATFORM_RESULTS', alternativeCount: ranked.alternatives.length });
      emitAgent(run, 'completed', 'product-research-agent', { status: 'needs_confirmation', reason: allOffers.length ? 'NO_IN_BUDGET_MATCH' : 'NO_PLATFORM_RESULTS' });
      const reason = allOffers.length
        ? '在预算和硬性条件内没有找到可验证商品'
        : '当前没有拿到可验证的商品报价';
      return { request: parsed.filters, workflowState: state, sources: allOffers.map(productSourceView), facts: [], artifact: null, comparison: { ranked, platformStatuses }, answer: `${reason}。当前处于严格预算模式，不会自动降低规格或上浮预算。\n\n如果你允许同一级品类的备选方案，请回复“允许备选”，我会继续提供预算外或降规格选项。` };
    }
    appendEvent(run, 'product.fallback.applied', { mode: 'allow_alternative', reason: allOffers.length ? 'NO_IN_BUDGET_MATCH' : 'NO_PLATFORM_RESULTS', alternativeCount: ranked.alternatives.length });
  }

  appendEvent(run, 'step.started', { node: 'score', scoreVersion: 'value-score-v1' });
  emitSkill(run, 'started', 'value-scoring-skill', { scoreVersion: 'value-score-v1' });
  appendEvent(run, 'tool.completed', { tool: 'calculate_value_score', scoreVersion: 'value-score-v1', rankedCount: ranked.inBudget.length });
  emitSkill(run, 'completed', 'value-scoring-skill', { scoreVersion: 'value-score-v1', rankedCount: ranked.inBudget.length });
  appendEvent(run, 'step.completed', { node: 'score', rankedCount: ranked.inBudget.length });
  appendEvent(run, 'step.started', { node: 'recommend' });
  emitSkill(run, 'started', 'fallback-recommendation-skill', { fallbackMode: parsed.filters.fallbackMode });
  const artifact = buildComparisonArtifact({ filters: parsed.filters, ranked, platformStatuses, title: `${parsed.filters.category} 商品性价比排行` });
  const primary = ranked.inBudget.slice(0, 5);
  const alternatives = parsed.filters.fallbackMode === 'allow_alternative' ? ranked.alternatives.slice(0, 3) : [];
  state.clarify_stage = 'completed';
  state.updated_at = now();
  conversation.state.product_comparison = state;
  saveRuntime();
  emitSkill(run, 'completed', 'fallback-recommendation-skill', { primaryCount: primary.length, alternativeCount: alternatives.length });
  emitAgent(run, 'completed', 'product-research-agent', { status: 'completed', primaryCount: primary.length, alternativeCount: alternatives.length });
  appendEvent(run, 'artifact.generated', { title: artifact.title, type: artifact.type, rows: artifact.comparison.rows.length, scoreVersion: 'value-score-v1' });
  appendEvent(run, 'step.completed', { node: 'recommend', primaryCount: primary.length, alternativeCount: alternatives.length });
  const answer = primary.length
    ? `已在 ${parsed.filters.platforms.join('、')} 搜索 ${parsed.filters.category}，找到 ${primary.length} 个预算内候选。当前排行由确定性评分规则 value-score-v1 计算，LLM 仅负责解释推荐理由。${alternatives.length ? `另有 ${alternatives.length} 个同类预算外备选。` : ''}`
    : '当前没有预算内候选，已返回同一级类目的备选商品。';
  return { request: parsed.filters, workflowState: state, sources: [...primary, ...alternatives].map(productSourceView), facts: [], artifact, comparison: { filters: parsed.filters, ranked, platformStatuses, primary, alternatives, scoreVersion: 'value-score-v1' }, answer };
}

async function executeRun(run) {
  const started = Date.now();
  const conversation = getConversation(run.conversationId) || ensureConversation(run.conversationId);
  const plan = planner.plan(run.prompt, {
    productState: conversation.state?.product_comparison || null,
    conversationState: conversation.state || {}
  });
  plan.slots = { ...plan.slots, market: inferMarket(run.prompt, plan.slots.stockCode) };
  run.intent = plan.intent;
  run.workflow = plan.workflow;
  run.plan = plan;
  appendEvent(run, 'plan.created', { ...plan, traceId: run.traceId, planner: planner.name, plannerVersion: planner.version });
  appendEvent(run, 'workflow.selected', { workflow: plan.workflow, status: agentCatalog.workflows.get(plan.workflow)?.status || 'unknown', routeReason: plan.routingReason || `intent=${plan.intent}`, slots: plan.slots });
  let result;
  if (run.workflow === 'financial_dashboard') result = await runFinancialResearch(run);
  else if (run.workflow === 'product_comparison') result = await runProductComparison(run);
  else if (run.intent === 'clarification') result = { answer: '你的问题同时包含财报分析和商品购买语义。请确认你想做的是：公司财报经营看板，还是商品预算比价？', sources: [], stats: null, artifact: null };
  else { const sources = searchLegacyKnowledge(run.prompt); const stats = run.intent === 'data_analysis' && /\d/.test(run.prompt) ? runStatistics([...run.prompt.matchAll(/-?\d+(?:\.\d+)?/g)].map(match => match[0])) : null; if (sources.length) appendEvent(run, 'tool.completed', { tool: 'knowledge_search', resultCount: sources.length }); result = { answer: genericAnswer(run.intent, sources, stats), sources, stats, artifact: null }; }
  for (const chunk of result.answer.match(/.{1,28}/gu) || [result.answer]) { appendEvent(run, 'message.delta', { text: chunk }); await new Promise(resolve => setTimeout(resolve, 12)); }
  run.status = 'completed'; run.finishedAt = now(); run.result = { answer: result.answer, sources: result.sources || [], stats: result.stats || null, artifact: result.artifact || null, facts: result.facts || [], request: result.request || null, comparison: result.comparison || null, workflowState: result.workflowState || null, latencyMs: Date.now() - started };
  addMessage(run.conversationId, { role: 'assistant', content: run.result.answer, sources: run.result.sources, artifact: run.result.artifact }); appendEvent(run, 'run.completed', run.result); for (const listener of run.listeners) listener(null); run.listeners.clear(); persistRun(run);
}
function createRun(conversationId, prompt) { const conversation = ensureConversation(conversationId); addMessage(conversation.id, { role: 'user', content: prompt, sources: [] }); const run = { id: id('run'), traceId: id('trace'), conversationId: conversation.id, prompt, intent: null, workflow: null, plan: null, status: 'running', startedAt: now(), events: [], listeners: new Set(), result: null }; activeRuns.set(run.id, run); persistRun(run); executeRun(run).catch(error => { run.status = 'failed'; run.finishedAt = now(); run.result = { errorCode: error.message || 'INTERNAL_ERROR', message: runFailureAnswer(run) }; appendEvent(run, 'run.failed', run.result); for (const listener of run.listeners) listener(null); run.listeners.clear(); persistRun(run); }); return run; }
function getRun(runId) { return activeRuns.get(runId) || runtime.runs.find(run => run.id === runId); }
function serveStatic(req, res, pathname) { const requested = pathname === '/' ? '/index.html' : pathname; const filePath = path.normalize(path.join(PUBLIC_DIR, requested)); if (!filePath.startsWith(PUBLIC_DIR)) return notFound(res); fs.readFile(filePath, (error, content) => { if (error) return notFound(res); const ext = path.extname(filePath); const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }; res.writeHead(200, { 'Content-Type': `${types[ext] || 'application/octet-stream'}; charset=utf-8`, 'Cache-Control': 'no-store' }); res.end(content); }); }

async function handle(req, res) {
  const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`); const pathname = parsed.pathname;
  if (req.method === 'GET' && pathname === '/api/health') return json(res, 200, { ok: true, buildVersion: BUILD_VERSION, pid: process.pid, officialSearchConfigured: true, mockExternalEnabled: /^(1|true|yes)$/i.test(process.env.MOCK_EXTERNALS || ''), marketplaceMockEnabled, marketplaceAdapters: Object.keys(marketplaceAdapters), planner: planner.name, workflows: agentCatalog.workflows.list().filter(item => item.status !== 'planned').map(item => item.name), skills: agentCatalog.skills.list().map(item => item.name) });
  if (req.method === 'GET' && pathname === '/api/bootstrap') return json(res, 200, { conversations: runtime.conversations, knowledge: [...legacyKnowledge.map(({ content, ...doc }) => ({ ...doc, excerpt: String(content || '').slice(0, 120) })), ...repository.listDocuments()], capabilities: ['financial.research', 'financial.facts', 'official.astock.search', 'web.search.adapter', 'web.fetch.adapter', 'planner', 'workflow.financial_dashboard', 'workflow.product_comparison', 'marketplace.search.internal', 'product.state.checkpoint', 'product.parallel.search', 'product.deterministic.score', 'product.fallback', 'skill.registry', 'agent.trace', 'statistics', 'artifact.table', 'artifact.bar_chart', 'artifact.pie_chart'], registries: { workflows: agentCatalog.workflows.list(), skills: agentCatalog.skills.list(), tools: agentCatalog.tools.list(), agents: agentCatalog.agents.list() }, repositoryMode: repository.mode || 'local', productRepositoryMode: productRepository.mode || 'local', officialSearchConfigured: true, webSearchConfigured: Boolean(process.env.WEB_SEARCH_ENDPOINT), marketplaceMockEnabled, mockExternalEnabled: /^(1|true|yes)$/i.test(process.env.MOCK_EXTERNALS || ''), buildVersion: BUILD_VERSION });
  if (req.method === 'POST' && pathname === '/api/conversations') { const body = await readBody(req); return json(res, 201, ensureConversation(null, body.title || '新建会话')); }
  const conversationMatch = pathname.match(/^\/api\/conversations\/([^/]+)$/); if (req.method === 'GET' && conversationMatch) { const conversation = getConversation(conversationMatch[1]); return conversation ? json(res, 200, conversation) : notFound(res); }
  const productStateMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/product-state$/);
  if (req.method === 'POST' && productStateMatch) {
    const conversation = getConversation(productStateMatch[1]);
    if (!conversation) return notFound(res);
    const body = await readBody(req);
    if (body.fallbackMode && !['strict', 'allow_alternative'].includes(body.fallbackMode)) return json(res, 400, { error: 'INVALID_FALLBACK_MODE', message: 'fallbackMode 只能是 strict 或 allow_alternative' });
    const state = createProductState(conversation.state?.product_comparison || {});
    if (body.fallbackMode) state.collected_filters.fallbackMode = body.fallbackMode;
    state.updated_at = now();
    conversation.state.product_comparison = state;
    saveRuntime();
    return json(res, 200, { ok: true, state });
  }
  if (req.method === 'POST' && pathname === '/api/runs') { const body = await readBody(req); if (!body.prompt || typeof body.prompt !== 'string') return json(res, 400, { error: 'INVALID_PROMPT', message: 'prompt 不能为空' }); const run = createRun(body.conversationId, body.prompt.trim()); return json(res, 201, { runId: run.id, traceId: run.traceId, conversationId: run.conversationId }); }
  const eventsMatch = pathname.match(/^\/api\/runs\/([^/]+)\/events$/); if (req.method === 'GET' && eventsMatch) { const run = getRun(eventsMatch[1]); if (!run) return notFound(res); res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }); for (const event of run.events) sendEvent(res, event); if (run.status !== 'running') return res.end(); const listener = event => { if (event) sendEvent(res, event); else res.end(); }; run.listeners.add(listener); req.on('close', () => run.listeners.delete(listener)); return; }
  const runMatch = pathname.match(/^\/api\/runs\/([^/]+)$/); if (req.method === 'GET' && runMatch) { const run = getRun(runMatch[1]); if (!run) return notFound(res); return json(res, 200, { ...run, listeners: undefined }); }
  if (req.method === 'POST' && pathname === '/api/tools/statistics') { const body = await readBody(req); try { return json(res, 200, { ok: true, result: runStatistics(Array.isArray(body.values) ? body.values : []) }); } catch (error) { return json(res, 400, { ok: false, errorCode: error.message }); } }
  if (req.method === 'POST' && pathname === '/api/knowledge/check') { const body = await readBody(req); const query = typeof body.query === 'string' ? body.query : ''; const request = extractRequest(query); const coverage = request.companyName || request.stockCode ? repository.coverage(request) : { covered: false, complete: false, facts: [], documents: [], missing: [] }; return json(res, 200, { ok: true, entity: request, covered: coverage.covered, complete: coverage.complete, coverage: coverage.coverage, sources: coverage.documents.map(sourceView), missing: coverage.missing, nextActions: coverage.covered ? [] : ['upload_document', 'enable_web_search'] }); }
  if (req.method === 'GET' && pathname === '/api/knowledge/documents') return json(res, 200, { ok: true, documents: repository.listDocuments() });
  if (req.method === 'POST' && pathname === '/api/knowledge/documents') {
    const body = await readBody(req); const filename = String(body.filename || body.title || 'uploaded-document'); const mimeType = String(body.mimeType || ''); let content = typeof body.content === 'string' ? body.content : '';
    if (body.contentBase64) { const buffer = Buffer.from(body.contentBase64, 'base64'); content = filename.toLowerCase().endsWith('.pdf') || mimeType.includes('pdf') ? await extractPdfText(buffer) : buffer.toString('utf8'); }
    if (!content.trim()) return json(res, 400, { ok: false, errorCode: 'INVALID_DOCUMENT', message: '文档内容为空或 PDF 文本解析失败，请提供可复制文本或结构化 JSON' });
    const metadata = { ...parseCompanyFromText(`${body.title || ''} ${content.slice(0, 2000)}`), companyName: body.companyName || undefined, stockCode: body.stockCode || undefined, fiscalYear: body.fiscalYear || undefined };
    const parsedReport = parseFinancialReport({ content, filename, mimeType, defaults: { ...metadata, title: body.title || filename, unit: body.unit, source: { source: body.source || '用户上传资料', url: body.url || `local://${filename}` } } });
    const document = repository.saveDocument({ id: id('doc-upload'), title: parsedReport.reportTitle, source: body.source || '用户上传资料', url: body.url || `local://${filename}`, content, companyName: parsedReport.companyName, stockCode: parsedReport.stockCode, fiscalYear: parsedReport.fiscalYear, parser: parsedReport.parser, parserVersion: parsedReport.parserVersion, parseStatus: parsedReport.parseStatus, segments: parsedReport.segments });
    const facts = repository.saveFacts(parsedReport.facts, document); return json(res, 201, { ok: true, document: sourceView(document), facts, parsed: { companyName: parsedReport.companyName, stockCode: parsedReport.stockCode, fiscalYear: parsedReport.fiscalYear, factCount: facts.length, parser: parsedReport.parser, parseStatus: parsedReport.parseStatus } });
  }
  if (req.method === 'GET') return serveStatic(req, res, pathname); return notFound(res);
}

const server = http.createServer((req, res) => { handle(req, res).catch(error => json(res, 500, { error: error.message || 'INTERNAL_ERROR', message: '服务端发生未处理错误' })); });
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) server.listen(PORT, '127.0.0.1', () => console.log(`Atlas AI Workspace ${BUILD_VERSION} running at http://127.0.0.1:${PORT}`));
export { agentCatalog, createRun, extractRequest, handle, isFinancialPrompt, marketplaceAdapters, planner, productRepository, repository, server };
