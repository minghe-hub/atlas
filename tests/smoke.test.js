import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalRepository } from '../lib/repositories.js';
import { buildDashboardArtifact, normalizeUnit, parseFinancialReport } from '../lib/financial.js';
import { MockWebSearchAdapter, OfficialAStockSearchAdapter, isAnnualReportCandidate } from '../lib/web-adapters.js';
import { createAgentCatalog, createPlanner } from '../lib/agent-runtime.js';
import { createMarketplaceAdapters } from '../lib/product-adapters.js';
import { createProductState, parseProductRequest, rankProducts } from '../lib/product.js';

const filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-demo-')), 'research.json');
const repository = new LocalRepository(filePath);
const sourcePayload = {
  companyName: '示例上市公司',
  stockCode: '600000',
  fiscalYear: 2024,
  reportTitle: '示例上市公司 2024 年年度报告',
  unit: '亿元',
  source: { source: '官方年度报告（测试资料）', url: 'local://official-report-2024' },
  metrics: {
    revenue: 1000,
    operatingCost: 620,
    operatingProfit: 240,
    profitBeforeTax: 250,
    reportedNetProfit: 210,
    adjustedNetProfit: 198,
    rdExpense: 45,
    sellingExpense: 35,
    adminExpense: 52,
    operatingCashFlow: 270,
    investingCashFlow: -90,
    financingCashFlow: -40,
    capex: 80,
    totalAssets: 1800,
    totalLiabilities: 720,
    equity: 1080,
    cash: 360,
    associateInvestment: 88,
    jointVentureInvestment: 42
  },
  segments: [
    { name: '主营业务', value: 820, unit: '亿元' },
    { name: '其他业务', value: 180, unit: '亿元' }
  ]
};

const report = parseFinancialReport({ filename: 'official-report.json', mimeType: 'application/json', content: JSON.stringify(sourcePayload) });
assert.equal(report.companyName, '示例上市公司');
assert.ok(report.facts.some(fact => fact.metric === 'revenue'));
assert.ok(report.facts.some(fact => fact.metric === 'grossProfit'));
assert.ok(report.facts.some(fact => fact.metric === 'grossMargin'));
assert.ok(report.facts.some(fact => fact.metric === 'freeCashFlow'));

const document = repository.saveDocument({ id: 'doc-test', title: report.reportTitle, source: '官方年度报告（测试资料）', url: 'local://official-report-2024', content: JSON.stringify(sourcePayload), companyName: report.companyName, stockCode: report.stockCode, fiscalYear: report.fiscalYear, segments: report.segments });
const facts = repository.saveFacts(report.facts, document);
assert.ok(facts.length >= 10);

const coverage = repository.coverage({ companyName: '示例上市公司', stockCode: '600000', fiscalYear: 2024 });
assert.equal(coverage.covered, true);
assert.equal(coverage.complete, true);
assert.equal(coverage.documents.length, 1);

const artifact = buildDashboardArtifact({ companyName: report.companyName, stockCode: report.stockCode, fiscalYear: report.fiscalYear, facts, segments: report.segments }, [{ title: document.title, source: document.source, url: document.url }]);
assert.equal(artifact.type, 'html');
assert.ok(artifact.html.includes('指标明细'));
assert.ok(artifact.html.includes('业务收入结构'));
assert.ok(artifact.dashboard.charts.bar.length >= 3);
assert.equal(artifact.dashboard.charts.pie.length, 2);

assert.equal(normalizeUnit('千元'), '千元');
assert.equal(normalizeUnit('万元'), '万元');
assert.equal(normalizeUnit('unknown'), '报告原始单位');

const pdfTextLikeReport = parseFinancialReport({
  filename: 'annual-report.pdf',
  mimeType: 'application/pdf',
  content: '公司名称：宁德时代新能源科技股份有限公司\n2025 年年度报告\n单位：千元\n营业收入 423,701,834\n营业成本 40 312,383,297\n归属于上市公司股东 的净利润 72,201,282\n归属于上市公司股东 的扣除非经常性损益 的净利润 64,507,864\n经营活动产生的现金流量净额 133,219,982\n购建固定资产、无形资产和其他长期资产支付的现金 42,344,558'
});
assert.equal(pdfTextLikeReport.facts.find(fact => fact.metric === 'revenue')?.unit, '千元');
assert.equal(pdfTextLikeReport.facts.find(fact => fact.metric === 'adjustedNetProfit')?.value, 64507864);
assert.equal(pdfTextLikeReport.facts.find(fact => fact.metric === 'freeCashFlow')?.value, 90875424);
assert.ok(pdfTextLikeReport.facts.every(fact => fact.unit !== 'unknown'));

const mockSearch = new MockWebSearchAdapter({ enabled: true });
const mockResults = await mockSearch.search({ companyName: '示例上市公司', fiscalYear: 2024 });
assert.equal(mockResults.length, 1);
assert.equal(mockResults[0].source, 'Mock 官方来源');
assert.deepEqual(await mockSearch.search({ companyName: '任意真实公司', fiscalYear: 2024 }), []);

assert.equal(isAnnualReportCandidate({ title: '贵州茅台：2024年年度报告', url: 'https://static.cninfo.com.cn/report.pdf' }, 2024), true);
assert.equal(isAnnualReportCandidate({ title: '贵州茅台：2024年半年度报告', url: 'https://static.cninfo.com.cn/report.pdf' }, 2024), false);
assert.equal(isAnnualReportCandidate({ title: '贵州茅台：2026年度董事会决议公告', url: 'https://static.cninfo.com.cn/notice.pdf' }, 2024), false);

let officialSearchCalls = 0;
const officialSearch = new OfficialAStockSearchAdapter({
  fetchImpl: async (_url, options = {}) => {
    officialSearchCalls += 1;
    const body = String(options.body || '');
    const isYearKeywordRetry = body.includes('%E5%B9%B4%E5%BA%A6%E6%8A%A5%E5%91%8A') || body.includes('年度报告');
    const rows = isYearKeywordRetry && officialSearchCalls > 1
      ? [{ announcementId: 'annual-2024', announcementTitle: '贵州茅台：2024年年度报告', adjunctUrl: '/finalpage/2025-04-02/annual-2024.PDF', secName: '贵州茅台', secCode: '600519', announcementTime: '2025-04-02' }]
      : [{ announcementId: 'notice-2026', announcementTitle: '贵州茅台：2026年度董事会决议公告', adjunctUrl: '/finalpage/2026-11-28/notice-2026.PDF', secName: '贵州茅台', secCode: '600519', announcementTime: '2026-11-28' }];
    return { ok: true, json: async () => ({ announcements: rows }) };
  }
});
const officialResults = await officialSearch.search({ companyName: '贵州茅台', stockCode: '600519', fiscalYear: 2024 });
assert.equal(officialResults.length, 1);
assert.equal(officialResults[0].title, '贵州茅台：2024年年度报告');
assert.ok(officialSearchCalls >= 2);

const textReport = parseFinancialReport({
  filename: 'report.txt',
  content: '公司名称：测试科技股份有限公司\n2024 年年度报告（单位：亿元）\n营业收入 500 亿元，同比增长 12.5%；营业成本 300 亿元；归属于上市公司股东的净利润 80 亿元；经营活动产生的现金流量净额 95 亿元；资产总计 900 亿元；负债合计 360 亿元。'
});
assert.ok(textReport.facts.some(fact => fact.metric === 'revenue'));
assert.ok(textReport.facts.some(fact => fact.metric === 'reportedNetProfit'));

const catalog = createAgentCatalog();
assert.equal(catalog.workflows.get('financial_dashboard').status, 'implemented');
assert.equal(catalog.workflows.get('product_comparison').status, 'implemented');
assert.ok(catalog.skills.get('query-rewrite-skill').maxIterations <= 3);
assert.ok(catalog.tools.get('web_search'));
assert.ok(catalog.agents.get('validation-agent'));
const planner = createPlanner({
  extractRequest: () => ({ companyName: '示例上市公司', stockCode: '600000', fiscalYear: 2024 }),
  detectIntent: () => 'financial_dashboard',
  planFor: () => [{ id: 'identity' }]
});
const plan = planner.plan('帮我生成示例上市公司经营看板');
assert.equal(plan.workflow, 'financial_dashboard');
assert.equal(plan.slots.stockCode, '600000');
assert.equal(plan.needsClarification, false);

const continuationPlanner = createPlanner({
  extractRequest: () => ({}),
  detectIntent: prompt => /财报/.test(prompt) ? 'financial_dashboard' : 'casual',
  planFor: () => []
});
const pendingProductPlan = continuationPlanner.plan('5000', {
  productState: {
    pending_intent: 'product_comparison',
    clarify_stage: 'missing_budget',
    collected_filters: { category: '手机', categoryGroup: 'phone' }
  }
});
assert.equal(pendingProductPlan.workflow, 'product_comparison');
assert.equal(pendingProductPlan.routingReason, 'conversation.product_comparison_clarification');

const explicitFinancialPlan = continuationPlanner.plan('不要买手机了，帮我看贵州茅台财报', {
  productState: {
    pending_intent: 'product_comparison',
    clarify_stage: 'missing_budget',
    collected_filters: { category: '手机', categoryGroup: 'phone' }
  }
});
assert.equal(explicitFinancialPlan.workflow, 'financial_dashboard');

const productState = createProductState();
const missingBudget = parseProductRequest('我想买一台适合办公的笔记本', productState);
assert.deepEqual(missingBudget.missing, ['budget']);
const productRequest = parseProductRequest('预算 5000 元以内，允许备选，优先轻薄', createProductState({ collected_filters: missingBudget.filters }));
assert.equal(productRequest.filters.categoryGroup, 'laptop');
assert.equal(productRequest.filters.budget.max, 5000);
assert.equal(productRequest.filters.fallbackMode, 'allow_alternative');
const marketplaceAdapters = createMarketplaceAdapters({ mockEnabled: true });
const [jdOffers, taobaoOffers] = await Promise.all([
  marketplaceAdapters.jd.search(productRequest.filters),
  marketplaceAdapters.taobao.search(productRequest.filters)
]);
assert.ok(jdOffers.every(offer => offer.adapterMeta.schemaVersion === 'product-offer-v1'));
const rankedProducts = rankProducts([...jdOffers, ...taobaoOffers], productRequest.filters);
assert.ok(rankedProducts.inBudget.length >= 1);
assert.ok(rankedProducts.inBudget.every(product => product.hardConstraint.ok));
assert.ok(rankedProducts.inBudget.every(product => typeof product.score === 'number'));

console.log('financial dashboard smoke tests passed');
