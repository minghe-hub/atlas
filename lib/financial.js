const METRICS = {
  revenue: { label: '营业收入', aliases: ['营业收入', '营业总收入', '主营业务收入'], group: 'income', kind: 'reported' },
  operatingCost: { label: '营业成本', aliases: ['营业成本'], group: 'income', kind: 'reported' },
  grossProfit: { label: '毛利', aliases: ['毛利', '毛利润'], group: 'income', kind: 'reported' },
  operatingProfit: { label: '营业利润', aliases: ['营业利润'], group: 'income', kind: 'reported' },
  profitBeforeTax: { label: '利润总额', aliases: ['利润总额', '税前利润'], group: 'income', kind: 'reported' },
  reportedNetProfit: { label: '归母净利润', aliases: ['归属于上市公司股东的净利润', '归母净利润'], group: 'income', kind: 'reported' },
  adjustedNetProfit: { label: '扣非归母净利润', aliases: ['归属于上市公司股东的扣除非经常性损益的净利润', '扣除非经常性损益后的净利润', '扣非净利润', '扣非归母净利润'], group: 'income', kind: 'reported' },
  rdExpense: { label: '研发费用', aliases: ['研发费用', '研发投入', '研究与开发费用'], group: 'expense', kind: 'reported' },
  sellingExpense: { label: '销售费用', aliases: ['销售费用', '销售及市场费用'], group: 'expense', kind: 'reported' },
  adminExpense: { label: '管理费用', aliases: ['管理费用', '一般及行政费用'], group: 'expense', kind: 'reported' },
  financeExpense: { label: '财务费用', aliases: ['财务费用'], group: 'expense', kind: 'reported' },
  operatingCashFlow: { label: '经营活动现金流量净额', aliases: ['经营活动产生的现金流量净额', '经营活动现金流量净额', '经营现金流'], group: 'cashflow', kind: 'reported' },
  investingCashFlow: { label: '投资活动现金流量净额', aliases: ['投资活动产生的现金流量净额', '投资活动现金流量净额', '投资现金流'], group: 'cashflow', kind: 'reported' },
  financingCashFlow: { label: '筹资活动现金流量净额', aliases: ['筹资活动产生的现金流量净额', '筹资活动现金流量净额', '筹资现金流'], group: 'cashflow', kind: 'reported' },
  capex: { label: '资本性支出', aliases: ['购建固定资产、无形资产和其他长期资产支付的现金', '资本开支', 'CAPEX'], group: 'cashflow', kind: 'reported' },
  totalAssets: { label: '总资产', aliases: ['资产总额', '资产总计', '总资产'], group: 'balance', kind: 'reported' },
  totalLiabilities: { label: '总负债', aliases: ['负债合计', '总负债'], group: 'balance', kind: 'reported' },
  equity: { label: '净资产', aliases: ['归属于上市公司股东的净资产', '归属于母公司所有者权益合计', '归属于母公司股东权益合计', '所有者权益合计', '股东权益合计', '净资产'], group: 'balance', kind: 'reported' },
  cash: { label: '现金及现金等价物', aliases: ['货币资金', '现金及现金等价物', '现金和现金等价物'], group: 'balance', kind: 'reported' },
  depreciation: { label: '折旧', aliases: ['折旧', '固定资产折旧'], group: 'other', kind: 'reported' },
  amortization: { label: '摊销', aliases: ['摊销', '无形资产摊销'], group: 'other', kind: 'reported' },
  associateInvestment: { label: '联营企业投资', aliases: ['对联营企业的投资', '联营企业投资'], group: 'investment', kind: 'reported' },
  jointVentureInvestment: { label: '合营企业投资', aliases: ['对合营企业的投资', '合营企业投资'], group: 'investment', kind: 'reported' },
  associateJointVentureIncome: { label: '联营及合营投资收益', aliases: ['对联营企业和合营企业的投资收益', '联营及合营企业投资收益'], group: 'investment', kind: 'reported' }
};

const DERIVED_METRICS = {
  grossMargin: { label: '毛利率', formula: 'grossProfit / revenue', inputs: ['grossProfit', 'revenue'], group: 'ratio' },
  reportedNetMargin: { label: '归母净利率', formula: 'reportedNetProfit / revenue', inputs: ['reportedNetProfit', 'revenue'], group: 'ratio' },
  adjustedNetMargin: { label: '扣非净利率', formula: 'adjustedNetProfit / revenue', inputs: ['adjustedNetProfit', 'revenue'], group: 'ratio' },
  rdRate: { label: '研发费用率', formula: 'rdExpense / revenue', inputs: ['rdExpense', 'revenue'], group: 'ratio' },
  sellingRate: { label: '销售费用率', formula: 'sellingExpense / revenue', inputs: ['sellingExpense', 'revenue'], group: 'ratio' },
  adminRate: { label: '管理费用率', formula: 'adminExpense / revenue', inputs: ['adminExpense', 'revenue'], group: 'ratio' },
  assetLiabilityRatio: { label: '资产负债率', formula: 'totalLiabilities / totalAssets', inputs: ['totalLiabilities', 'totalAssets'], group: 'ratio' },
  roe: { label: 'ROE', formula: 'reportedNetProfit / averageEquity', inputs: ['reportedNetProfit', 'equity'], group: 'ratio', needsPrevious: true },
  roa: { label: 'ROA', formula: 'reportedNetProfit / averageTotalAssets', inputs: ['reportedNetProfit', 'totalAssets'], group: 'ratio', needsPrevious: true },
  ebit: { label: 'EBIT（近似）', formula: 'profitBeforeTax + financeExpense', inputs: ['profitBeforeTax', 'financeExpense'], group: 'profit' },
  ebitda: { label: 'EBITDA（近似）', formula: 'ebit + depreciation + amortization', inputs: ['ebit', 'depreciation', 'amortization'], group: 'profit' },
  freeCashFlow: { label: '自由现金流 FCF', formula: 'operatingCashFlow - capex', inputs: ['operatingCashFlow', 'capex'], group: 'cashflow' }
};

const FINANCIAL_PARSER_VERSION = '2026-12-03-v3';

const ALL_METRICS = { ...METRICS, ...DERIVED_METRICS };

function normalize(value) {
  return String(value || '').replace(/[，。！？、：；（）()“”‘’]/g, ' ').replace(/\s+/g, ' ').trim();
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function normalizeUnit(value) {
  const unit = String(value || '').trim().toLowerCase();
  if (!unit || /^(unknown|unknow|n\/a|na|null|undefined|none|报告原始单位)$/.test(unit)) return '报告原始单位';
  if (unit.includes('百亿元')) return '百亿元';
  if (unit.includes('千亿元')) return '千亿元';
  if (unit.includes('百万元')) return '百万元';
  if (unit.includes('千元')) return '千元';
  if (unit.includes('亿元') || unit === '亿') return '亿元';
  if (unit.includes('万元') || unit === '万') return '万元';
  if (unit.includes('%') || unit.includes('百分')) return '%';
  if (unit.includes('美元')) return 'USD';
  if (unit.includes('港元')) return 'HKD';
  if (unit.includes('元')) return '元';
  return unit || '报告原始单位';
}

function parseNumeric(raw) {
  if (raw === undefined || raw === null) return null;
  const cleaned = String(raw).replace(/,/g, '').replace(/，/g, '').trim();
  const negative = /^\(.*\)$/.test(cleaned) || /^-/.test(cleaned);
  const number = Number(cleaned.replace(/[()\-]/g, ''));
  if (!Number.isFinite(number)) return null;
  return negative ? -number : number;
}

function inferUnit(text) {
  const source = compactChineseSpacing(text);
  const match = source.match(/(?:单位|金额单位)\s*[:：]?\s*[人民币￥$]*\s*(千亿元|百亿元|亿元|百万元|千元|万元|元)/i);
  return normalizeUnit(match?.[1] || '');
}

// PDF.js often inserts spaces between Chinese characters, while spaces
// between numeric columns are meaningful separators. Remove only the former;
// removing all whitespace would turn "42,344,558 31,179,943" into one huge
// number and corrupt FCF/cash-flow calculations.
function compactChineseSpacing(text) {
  return String(text || '').replace(/(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '');
}

function makeFact(metric, rawValue, options = {}) {
  const value = typeof rawValue === 'number' ? rawValue : parseNumeric(rawValue);
  if (!Number.isFinite(value)) return null;
  const unit = normalizeUnit(options.unit || 'unknown');
  return {
    metric,
    displayName: ALL_METRICS[metric]?.label || metric,
    value: round(value),
    unit,
    scale: unit,
    valueType: options.valueType || ALL_METRICS[metric]?.kind || 'reported',
    formula: options.formula || null,
    inputFactIds: options.inputFactIds || [],
    period: options.period || null,
    periodType: options.periodType || 'annual',
    sourcePage: options.sourcePage || null,
    sourceSection: options.sourceSection || null,
    confidence: options.confidence ?? 0.82,
    verificationStatus: options.verificationStatus || 'extracted'
  };
}

function findNumberAfter(text, aliases, globalUnit, metric = '') {
  const sources = [{ text: compactChineseSpacing(text), priority: 10 }, { text: String(text), priority: 0 }];
  const orderedAliases = [...aliases];
  const candidates = [];
  for (const sourceEntry of sources) {
    const source = sourceEntry.text;
    for (const [aliasIndex, alias] of orderedAliases.entries()) {
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundary = metric === 'totalLiabilities' && alias === '负债合计' ? '(?<!流动)(?<!非流动)' : '';
      const pattern = new RegExp(`${boundary}${escaped}[^\\d\\-()]{0,90}([\\-]?[\\(]?\\d[\\d,]*(?:\\.\\d+)?\\)?)(?:\\s*)(千亿元|百亿元|亿元|百万元|千元|万元|元|%|亿|万)?`, 'gi');
      for (const match of source.matchAll(pattern)) {
        const value = parseNumeric(match[1]);
        if (!Number.isFinite(value)) continue;
        const context = source.slice(Math.max(0, match.index - 700), match.index);
        let score = sourceEntry.priority + (orderedAliases.length - aliasIndex) * 8;
        if (/合并利润表|合并资产负债表|合并现金流量表/.test(context)) score += 8;
        if (/主要会计数据|利润表及现金流量表相关科目变动分析表/.test(context)) score += 5;
        if (/主要控股参股公司分析|行业经营性信息分析/.test(context)) score -= 10;
        const rowPrefix = source.slice(Math.max(0, match.index - 120), match.index + 160);
        if (metric === 'operatingProfit') score += /三、营业利润（亏损以/.test(rowPrefix) ? 20 : -2;
        if (metric === 'profitBeforeTax') score += /四、利润总额（亏损总额以/.test(rowPrefix) ? 20 : -2;
        if (metric === 'totalLiabilities') {
          if (/流动负债合计/.test(rowPrefix)) score -= 12;
          if (/非流动负债合计/.test(rowPrefix)) score += 15;
        }
        if (Number.isInteger(value) && value >= 1900 && value <= 2100) score -= 30;
        candidates.push({ value, unit: normalizeUnit(match[2] || globalUnit), score, index: match.index });
        // Consolidated statements often put an annotation number between the
        // label and the amount, e.g. "营业成本 40 13,789,482,367.98".
        // Prefer the following amount when the first capture looks like a
        // small note index and another number follows immediately.
        if (Number.isInteger(value) && Math.abs(value) <= 1000) {
          const tail = source.slice(match.index + match[0].length, match.index + match[0].length + 32);
          const next = tail.match(/\s+([\-]?\d[\d,]*(?:\.\d+)?)/);
          const nextValue = parseNumeric(next?.[1]);
          if (Number.isFinite(nextValue) && Math.abs(nextValue) > 1000) candidates.push({ value: nextValue, unit: normalizeUnit(globalUnit), score: score + 12, index: match.index });
        }
      }
    }
  }
  return candidates
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .find(candidate => !(Number.isInteger(candidate.value) && candidate.value >= 1900 && candidate.value <= 2100)) || candidates[0] || null;
}

function findGrowthAfter(text, aliases) {
  const aliasPattern = aliases.map(alias => alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const match = String(text).match(new RegExp(`(?:${aliasPattern})[^\\d%]{0,100}(?:同比|较上年|比上年)[^\\d%]{0,20}([\\-]?\\d+(?:\\.\\d+)?)\\s*%`, 'i'));
  return match ? parseNumeric(match[1]) : null;
}

function parseCompanyFromText(text) {
  const raw = String(text || '');
  const source = normalize(raw);
  const code = source.match(/\b([036]\d{5})\b/)?.[1] || null;
  const company = raw.match(/(?:公司名称|股票简称|证券简称)\s*[:：]?\s*([^\r\n，,；;]+)/)?.[1]?.trim()
    || source.match(/(?:关于|根据|查询|生成|分析)\s*([\u4e00-\u9fffA-Za-z0-9·]{2,30}?)(?:公司)?\s*(?:20\d{2}|年报|年度报告)/)?.[1]?.trim()
    || null;
  const year = source.match(/(20\d{2})\s*(?:年|年度)/)?.[1] || null;
  return { companyName: company?.replace(/(的)?(公开资料|经营看板|财报看板|年度报告)$/, '').trim() || null, stockCode: code, fiscalYear: year ? Number(year) : null };
}

function metricFromJson(metric, value, metadata = {}) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return makeFact(metric, value.value, { ...metadata, ...value });
  }
  return makeFact(metric, value, metadata);
}

function parseJsonReport(payload, defaults = {}) {
  const report = typeof payload === 'string' ? JSON.parse(payload) : payload;
  const company = report.company || {};
  const identity = {
    companyName: report.companyName || company.name || defaults.companyName || null,
    stockCode: report.stockCode || company.stockCode || defaults.stockCode || null,
    fiscalYear: Number(report.fiscalYear || report.year || defaults.fiscalYear || 0) || null
  };
  const facts = [];
  const source = report.source || {};
  const metrics = report.metrics || report.facts || report.financialFacts || {};
  for (const [metric, value] of Object.entries(metrics)) {
    if (!ALL_METRICS[metric] || DERIVED_METRICS[metric]) continue;
    const fact = metricFromJson(metric, value, {
      period: identity.fiscalYear,
      unit: report.unit || source.unit || undefined,
      sourcePage: value?.sourcePage,
      sourceSection: value?.sourceSection,
      confidence: value?.confidence ?? 0.96,
      verificationStatus: 'reported'
    });
    if (fact) facts.push(fact);
  }
  const segments = Array.isArray(report.segments) ? report.segments.map(segment => ({
    name: String(segment.name || segment.label || '未命名业务'),
    value: parseNumeric(segment.value ?? segment.revenue),
    unit: normalizeUnit(segment.unit || report.unit || 'unknown'),
    growth: parseNumeric(segment.growth ?? segment.yoy)
  })).filter(segment => Number.isFinite(segment.value)) : [];
  return { ...identity, reportTitle: report.reportTitle || defaults.title || `${identity.companyName || '企业'} ${identity.fiscalYear || ''} 年度报告`, source: { ...source, ...defaults.source }, facts, segments };
}

function parseTextReport(text, defaults = {}) {
  const identity = { ...parseCompanyFromText(text), ...defaults };
  const globalUnit = normalizeUnit(defaults.unit || inferUnit(text));
  const facts = [];
  for (const [metric, definition] of Object.entries(METRICS)) {
    if (metric === 'grossProfit') continue;
    const keyMetrics = new Set(['revenue', 'reportedNetProfit', 'adjustedNetProfit', 'operatingCashFlow', 'totalAssets', 'equity']);
    const sourceText = keyMetrics.has(metric) ? keyMetricsWindow(text) : text;
    const aliases = metric === 'capex' ? [definition.aliases[0]] : definition.aliases;
    const found = findNumberAfter(sourceText, aliases, globalUnit, metric);
    if (!found) continue;
    const fact = makeFact(metric, found.value, {
      unit: found.unit,
      period: identity.fiscalYear,
      confidence: 0.78,
      verificationStatus: 'extracted'
    });
    if (fact) {
      const growth = metric === 'revenue' ? findGrowthAfter(text, definition.aliases) : null;
      if (growth !== null) fact.yoy = growth;
      facts.push(fact);
    }
  }
  const segments = extractSegments(text, globalUnit);
  return { ...identity, reportTitle: defaults.title || `${identity.companyName || '企业'} ${identity.fiscalYear || ''} 年度报告`, source: defaults.source || {}, facts, segments };
}

function extractSegments(text, globalUnit) {
  const source = String(text || '');
  const sectionPattern = /主\s*营\s*业\s*务\s*分\s*(产品|业务|行业|地区|销售模式)\s*情\s*况|(?:^|\s)分\s*(业务|产品|行业|地区)(?=\s|[\u3400-\u9fff])/g;
  const matches = [...source.matchAll(sectionPattern)];
  const sections = matches.map((match, index) => ({
    kind: segmentKind(match[0]),
    start: match.index,
    end: matches[index + 1]?.index ?? source.length
  }));
  const priority = ['product', 'business', 'industry', 'region', 'sales'];
  const excluded = /^(项目|营业收入|营业成本|毛利率|同比|合计|本期|上期|金额|占比|减少|增加|不适用|分行业|分产品|分地区|销售模式|情况说明)$/;
  for (const kind of priority) {
    for (const section of sections.filter(item => item.kind === kind)) {
      const preceding = source.slice(Math.max(0, section.start - 240), section.start);
      if (/成本分析表|成本构成|产销量情况|产销量分析/.test(preceding)) continue;
      const rawWindow = source.slice(section.start, Math.min(section.end, section.start + 5000));
      const stop = rawWindow.search(/(?:\(\s*2\s*\)|（\s*2\s*）|产销量情况|成本分析表|重大采购|主营业务分行业.*?说明)/);
      const window = stop > 0 ? rawWindow.slice(0, stop) : rawWindow;
      const nearbyUnit = inferUnit(source.slice(Math.max(0, section.start - 1600), section.start + 800));
      const unit = inferUnit(window) !== '报告原始单位' ? inferUnit(window) : nearbyUnit !== '报告原始单位' ? nearbyUnit : normalizeUnit(globalUnit);
      const marker = window.match(/(?:分\s*(?:业务|产品|行业|地区)|销售模式)(?=\s)/);
      const body = marker ? window.slice(marker.index + marker[0].length) : window;
      const numbers = [...body.matchAll(/-?\d[\d,]*(?:\.\d+)?/g)];
      const segments = [];
      let previousNumberEnd = 0;
      for (const match of numbers) {
        const value = parseNumeric(match[0]);
        const prefix = body.slice(previousNumberEnd, match.index);
        previousNumberEnd = match.index + match[0].length;
        if (!Number.isFinite(value) || value <= 1000 || (Number.isInteger(value) && value >= 1900 && value <= 2100)) continue;
        // The first amount after a row label is revenue. Subsequent amounts
        // belong to cost/margin/yoy columns and are ignored because there is
        // no fresh label immediately before them.
        const prefixTail = (prefix.split(/(?:%|百分点|减少|增加)\s*/).at(-1) || prefix)
          .replace(/^.*?毛利率\s*比\s*上年(?:同期)?\s*增减/, '')
          .replace(/^分\s*(?:业务|产品|行业|地区)\s*/, '');
        const nameMatch = prefixTail.match(/([\u3400-\u9fffA-Za-z][\u3400-\u9fffA-Za-z0-9·（）()\- ]{1,36})\s*$/);
        if (!nameMatch) continue;
        const name = nameMatch[1].replace(/\s+/g, '').trim();
        if (excluded.test(name) || /百分点|上年|同期|报告|公司|生产量|销售量|库存量|吨/.test(name)) continue;
        if (!/[\u3400-\u9fffA-Za-z]{2,}/.test(name) || name.length > 30) continue;
        if (!segments.some(item => item.name === name)) segments.push({ name, value, unit });
      }
      if (segments.length >= 2) return segments.slice(0, 8);
    }
  }
  return [];
}
function segmentKind(value) {
  if (/分产品/.test(value)) return 'product';
  if (/分业务/.test(value)) return 'business';
  if (/分行业/.test(value)) return 'industry';
  if (/分地区/.test(value)) return 'region';
  if (/分销售模式|销售模式/.test(value)) return 'sales';
  return 'other';
}

function keyMetricsWindow(text) {
  const source = compactChineseSpacing(text);
  const marker = source.search(/主要会计数据和财务指标|主要会计数据/);
  return marker >= 0 ? source.slice(marker, marker + 9000) : source;
}

function buildDerivedFacts(facts, identity) {
  const byMetric = new Map(facts.map(fact => [fact.metric, fact]));
  const derived = [];
  const ratio = (metric, numerator, denominator, formula) => {
    const a = byMetric.get(numerator);
    const b = byMetric.get(denominator);
    if (!a || !b || !Number.isFinite(a.value) || !Number.isFinite(b.value) || b.value === 0) return;
    derived.push(makeFact(metric, (a.value / b.value) * 100, {
      unit: '%', valueType: 'derived', formula, inputFactIds: [a.factId, b.factId].filter(Boolean), period: identity.fiscalYear, confidence: Math.min(a.confidence, b.confidence), verificationStatus: 'calculated'
    }));
  };
  if (!byMetric.has('grossProfit')) {
    const revenue = byMetric.get('revenue');
    const cost = byMetric.get('operatingCost');
    if (revenue && cost) {
      derived.push(makeFact('grossProfit', revenue.value - cost.value, { unit: revenue.unit, valueType: 'derived', formula: 'revenue - operatingCost', inputFactIds: [revenue.factId, cost.factId].filter(Boolean), period: identity.fiscalYear, confidence: Math.min(revenue.confidence, cost.confidence), verificationStatus: 'calculated' }));
      byMetric.set('grossProfit', derived.at(-1));
    }
  }
  ratio('grossMargin', 'grossProfit', 'revenue', 'grossProfit / revenue * 100');
  ratio('reportedNetMargin', 'reportedNetProfit', 'revenue', 'reportedNetProfit / revenue * 100');
  ratio('adjustedNetMargin', 'adjustedNetProfit', 'revenue', 'adjustedNetProfit / revenue * 100');
  ratio('rdRate', 'rdExpense', 'revenue', 'rdExpense / revenue * 100');
  ratio('sellingRate', 'sellingExpense', 'revenue', 'sellingExpense / revenue * 100');
  ratio('adminRate', 'adminExpense', 'revenue', 'adminExpense / revenue * 100');
  ratio('assetLiabilityRatio', 'totalLiabilities', 'totalAssets', 'totalLiabilities / totalAssets * 100');
  const cashFlow = byMetric.get('operatingCashFlow');
  const capex = byMetric.get('capex');
  if (cashFlow && capex) derived.push(makeFact('freeCashFlow', cashFlow.value - capex.value, { unit: cashFlow.unit, valueType: 'derived', formula: 'operatingCashFlow - capex', inputFactIds: [cashFlow.factId, capex.factId].filter(Boolean), period: identity.fiscalYear, confidence: Math.min(cashFlow.confidence, capex.confidence), verificationStatus: 'calculated' }));
  const profitBeforeTax = byMetric.get('profitBeforeTax');
  const financeExpense = byMetric.get('financeExpense');
  if (profitBeforeTax && financeExpense) {
    derived.push(makeFact('ebit', profitBeforeTax.value + financeExpense.value, { unit: profitBeforeTax.unit, valueType: 'derived', formula: 'profitBeforeTax + financeExpense (approximation)', inputFactIds: [profitBeforeTax.factId, financeExpense.factId].filter(Boolean), period: identity.fiscalYear, confidence: Math.min(profitBeforeTax.confidence, financeExpense.confidence) * 0.9, verificationStatus: 'calculated_approximate' }));
  }
  const ebit = [...facts, ...derived].find(fact => fact.metric === 'ebit');
  const depreciation = byMetric.get('depreciation');
  const amortization = byMetric.get('amortization');
  if (ebit && depreciation && amortization) derived.push(makeFact('ebitda', ebit.value + depreciation.value + amortization.value, { unit: ebit.unit, valueType: 'derived', formula: 'ebit + depreciation + amortization', inputFactIds: [ebit.factId, depreciation.factId, amortization.factId].filter(Boolean), period: identity.fiscalYear, confidence: Math.min(ebit.confidence, depreciation.confidence, amortization.confidence), verificationStatus: 'calculated_approximate' }));
  return derived.filter(Boolean);
}

function parseFinancialReport({ content, filename = '', mimeType = '', defaults = {} }) {
  let parsed;
  const text = Buffer.isBuffer(content) ? content.toString('utf8') : String(content || '');
  const isJson = mimeType.includes('json') || filename.toLowerCase().endsWith('.json') || /^\s*[\[{]/.test(text);
  try {
    parsed = isJson ? parseJsonReport(text, defaults) : parseTextReport(text, defaults);
  } catch {
    parsed = parseTextReport(text, defaults);
  }
  parsed.facts = parsed.facts.map((fact, index) => ({ ...fact, factId: fact.factId || `fact_${parsed.companyName || 'company'}_${parsed.fiscalYear || 'period'}_${fact.metric}_${index}` }));
  const facts = [...parsed.facts, ...buildDerivedFacts(parsed.facts, parsed)];
  return { ...parsed, facts, parseStatus: facts.length ? 'partial_or_complete' : 'failed', parserVersion: FINANCIAL_PARSER_VERSION, parser: defaults.parser || (isJson ? 'structured-json' : mimeType.includes('pdf') || filename.toLowerCase().endsWith('.pdf') ? 'pdf-text-fallback' : 'text-regex') };
}

function buildDashboardArtifact(report, sources = []) {
  const facts = report.facts || [];
  const catalogOrder = ['revenue', 'grossProfit', 'grossMargin', 'operatingProfit', 'profitBeforeTax', 'reportedNetProfit', 'adjustedNetProfit', 'reportedNetMargin', 'adjustedNetMargin', 'rdExpense', 'rdRate', 'sellingExpense', 'sellingRate', 'adminExpense', 'adminRate', 'roe', 'roa', 'ebit', 'ebitda', 'operatingCashFlow', 'investingCashFlow', 'financingCashFlow', 'freeCashFlow', 'totalAssets', 'totalLiabilities', 'equity', 'assetLiabilityRatio', 'cash', 'associateInvestment', 'jointVentureInvestment', 'associateJointVentureIncome'];
  const order = new Map(catalogOrder.map((metric, index) => [metric, index]));
  const orderedFacts = [...facts].sort((a, b) => (order.get(a.metric) ?? 99) - (order.get(b.metric) ?? 99));
  const displayUnit = orderedFacts.find(fact => !['%', 'ratio'].includes(fact.unit))?.unit || '报告原始单位';
  const cards = orderedFacts.filter(fact => ['revenue', 'grossProfit', 'reportedNetProfit', 'adjustedNetProfit', 'operatingCashFlow', 'freeCashFlow'].includes(fact.metric)).slice(0, 6).map(fact => ({ ...fact, value: round(fact.value) }));
  const chartFacts = orderedFacts.filter(fact => ['revenue', 'grossProfit', 'operatingProfit', 'reportedNetProfit', 'adjustedNetProfit', 'operatingCashFlow', 'freeCashFlow'].includes(fact.metric) && fact.unit !== '%');
  const segments = report.segments || [];
  const chartColors = ['#7367e8', '#35cba0', '#ffb15c', '#f2779d', '#4e9de6'];
  const segmentTotal = segments.reduce((sum, segment) => sum + Math.max(0, Number(segment.value) || 0), 0);
  let segmentCursor = 0;
  const pieStops = segmentTotal ? segments.map((segment, index) => {
    const start = segmentCursor;
    segmentCursor += Math.max(0, Number(segment.value) || 0) / segmentTotal * 100;
    return `${chartColors[index % chartColors.length]} ${start.toFixed(2)}% ${segmentCursor.toFixed(2)}%`;
  }).join(',') : '#e2e8f0 0 100%';
  const safe = value => JSON.stringify(value).replace(/</g, '\\u003c');
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
  *{box-sizing:border-box}body{margin:0;background:#f5f7fb;color:#182132;font:14px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.wrap{padding:24px;max-width:1180px;margin:auto}.eyebrow{color:#6558d8;text-transform:uppercase;letter-spacing:.16em;font-size:11px;font-weight:800}.title{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;margin:6px 0 20px}.title h1{font-size:26px;margin:0}.title p{margin:5px 0;color:#64748b}.badge{background:#e9e6ff;color:#5a48d8;padding:6px 10px;border-radius:999px;font-weight:700;white-space:nowrap}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.card,.panel{background:white;border:1px solid #e5e9f2;border-radius:16px;padding:16px;box-shadow:0 8px 25px #233c7210}.label{color:#718096;font-size:12px}.metric{font-size:25px;font-weight:800;margin-top:5px}.small,.muted{font-size:11px;color:#718096}.grid{display:grid;grid-template-columns:1.2fr .8fr;gap:14px;margin-top:14px}.table{width:100%;border-collapse:collapse;margin-top:10px}.table th{text-align:left;font-size:12px;color:#718096;padding:10px 8px;border-bottom:1px solid #edf0f6}.table td{padding:11px 8px;border-bottom:1px solid #f0f2f7}.pill{background:#e3f7ef;color:#087957;padding:4px 8px;border-radius:999px;font-weight:700;font-size:12px}.bar-row{display:grid;grid-template-columns:110px 1fr 82px;align-items:center;gap:10px;margin:14px 0}.bar-track{height:10px;border-radius:10px;background:#edf0f7;overflow:hidden}.bar{height:100%;border-radius:10px;background:linear-gradient(90deg,#7b6ff0,#36cfa2)}.donut{width:160px;height:160px;border-radius:50%;margin:18px auto;position:relative}.donut:after{content:'';position:absolute;inset:38px;background:white;border-radius:50%}.legend{display:grid;gap:6px;color:#64748b;font-size:12px}.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:#7367e8}.sources{margin-top:14px}.source{padding:9px 0;border-bottom:1px solid #edf0f6;font-size:12px}.source a{color:#5f52d6;text-decoration:none}.empty{padding:20px 4px;color:#718096;font-size:12px}.formula{font-size:11px;color:#718096;margin-top:3px}.footnote{margin-top:16px;color:#718096;font-size:11px}
  @media(max-width:760px){.cards,.grid{grid-template-columns:1fr}.title{align-items:flex-start;flex-direction:column}}
  </style></head><body><main class="wrap"><div class="eyebrow">Atlas financial research artifact</div><div class="title"><div><h1>${escapeHtml(report.companyName || 'A 股公司')} ${report.fiscalYear ? `${report.fiscalYear} 年经营看板` : '经营看板'}</h1><p>官方资料优先 · 结构化指标 · 计算过程可追溯</p></div><span class="badge">${facts.length ? 'Source-grounded' : 'Insufficient data'}</span></div>
  <section class="cards">${cards.length ? cards.map(fact => `<div class="card"><div class="label">${escapeHtml(fact.displayName)}</div><div class="metric">${formatValue(fact)}</div><div class="small">${escapeHtml(fact.unit)} · ${fact.valueType === 'derived' ? '派生计算' : '报告披露'}</div></div>`).join('') : '<div class="card"><div class="label">数据状态</div><div class="metric">待补充资料</div><div class="small">请上传年报或接入公开检索</div></div>'}</section>
  <div class="grid"><section class="panel"><div class="label">核心财务指标</div>${chartFacts.length ? chartFacts.map(fact => `<div class="bar-row"><span>${escapeHtml(fact.displayName)}</span><div class="bar-track"><div class="bar" style="width:${barWidth(fact.value, chartFacts)}%"></div></div><strong>${formatValue(fact)}</strong></div>`).join('') : '<div class="empty">暂无足够的数值指标生成柱状图。</div>'}</section><section class="panel"><div class="label">业务收入结构</div>${segments.length ? `<div class="donut" style="background:conic-gradient(${pieStops})"></div><div class="legend">${segments.map((segment, index) => `<div><span class="dot" style="background:${chartColors[index % chartColors.length]}"></span>${escapeHtml(segment.name)} · ${formatNumber(segment.value)} ${escapeHtml(segment.unit)}</div>`).join('')}</div>` : '<div class="empty">报告未披露可用的分部收入，暂不生成饼图。</div>'}</section></div>
  <section class="panel" style="margin-top:14px"><div class="label">指标明细</div>${orderedFacts.length ? `<table class="table"><thead><tr><th>指标</th><th>数值</th><th>类型</th><th>口径 / 公式</th></tr></thead><tbody>${orderedFacts.map(fact => `<tr><td><strong>${escapeHtml(fact.displayName)}</strong></td><td>${formatValue(fact)}</td><td><span class="pill">${fact.valueType === 'derived' ? '派生' : '披露'}</span></td><td><span class="muted">${escapeHtml(fact.formula || `${fact.unit} · ${fact.sourceSection || '年报'}`)}</span></td></tr>`).join('')}</tbody></table>` : '<div class="empty">没有识别到可验证的财务指标，不生成数字。</div>'}</section>
  <section class="sources"><div class="label">引用来源</div>${sources.length ? sources.map(source => `<div class="source"><strong>${escapeHtml(source.title || source.name || '公开资料')}</strong><span class="muted">${escapeHtml(source.source || '')} ${source.url && source.url.startsWith('http') ? `· <a href="${escapeAttribute(source.url)}" target="_blank" rel="noreferrer">打开来源</a>` : ''}</span></div>`).join('') : '<div class="empty">暂无来源。</div>'}</section><div class="footnote">数据为空时不会使用其他公司的演示数据。比例和近似指标均保留计算口径。</div></main></body></html>`;
  return { title: `${report.companyName || 'A 股公司'} ${report.fiscalYear || ''} 年经营看板`.trim(), type: 'html', html, metrics: orderedFacts, dashboard: { companyName: report.companyName, stockCode: report.stockCode, fiscalYear: report.fiscalYear, cards, tables: orderedFacts, charts: { bar: chartFacts, pie: segments }, sources } };
}

function formatNumber(value) {
  return Number.isInteger(value) ? String(value) : Number(value).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function formatValue(fact) {
  const unit = normalizeUnit(fact.unit);
  const suffix = unit === '%' ? '%' : ` ${unit}`;
  return `${formatNumber(fact.value)}${suffix}`;
}

function barWidth(value, facts) {
  const max = Math.max(...facts.map(fact => Math.abs(fact.value)), 1);
  return Math.max(4, Math.min(100, Math.round(Math.abs(value) / max * 100)));
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;' }[char]));
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, '&#096;');
}

export { ALL_METRICS, METRICS, DERIVED_METRICS, parseFinancialReport, parseJsonReport, parseTextReport, buildDashboardArtifact, parseCompanyFromText, normalize, normalizeUnit, round };
