const CATEGORY_ALIASES = [
  ['laptop', '笔记本电脑', ['笔记本', '电脑', '轻薄本', '游戏本']],
  ['phone', '手机', ['手机', '智能机']],
  ['headphone', '耳机', ['耳机', '降噪耳机', '蓝牙耳机']],
  ['tablet', '平板电脑', ['平板', '平板电脑']],
  ['monitor', '显示器', ['显示器', '屏幕']],
  ['camera', '相机', ['相机', '微单', '单反']],
  ['refrigerator', '冰箱', ['冰箱']],
  ['air_fryer', '空气炸锅', ['空气炸锅']]
];

const BRAND_NAMES = ['苹果', '华为', '小米', '荣耀', '三星', '联想', '戴尔', '惠普', '星河', '云杉', '远山'];
const HARD_MEMORY = /(?:内存|运行内存)\s*(?:至少|不低于|>=|大于等于)?\s*(\d+)\s*(?:GB|G|g)/i;
const HARD_STORAGE = /(?:存储|硬盘|固态|容量)\s*(?:至少|不低于|>=|大于等于)?\s*(\d+)\s*(TB|GB|T|G)/i;

function normalizeText(value) {
  return String(value || '').replace(/[，。！？、；]/g, ' ').replace(/\s+/g, ' ').trim();
}

function moneyValue(number, unit = '') {
  const amount = Number(number);
  if (!Number.isFinite(amount)) return null;
  if (/万/i.test(unit)) return Math.round(amount * 10_000);
  if (/千|k/i.test(unit)) return Math.round(amount * 1_000);
  return Math.round(amount);
}

function parseBudget(text, options = {}) {
  const source = normalizeText(text);
  if (/(预算不限|不限预算|不设预算|预算不限制|预算无上限)/i.test(source)) return { min: null, max: null, currency: 'CNY', type: 'unlimited' };
  const range = source.match(/(\d+(?:\.\d+)?)\s*(万|千|k|元)?\s*(?:到|至|[-~])\s*(\d+(?:\.\d+)?)\s*(万|千|k|元)?/i);
  if (range) return { min: moneyValue(range[1], range[2]), max: moneyValue(range[3], range[4] || range[2]), currency: 'CNY', type: 'range' };
  const maximum = source.match(/(?:预算|不超过|以内|最多|最高|上限)\s*(\d+(?:\.\d+)?)\s*(万|千|k|元)?/i) || source.match(/(\d+(?:\.\d+)?)\s*(万|千|k|元)?\s*(?:元)?(?:以内|预算内)/i);
  if (maximum) return { min: null, max: moneyValue(maximum[1], maximum[2]), currency: 'CNY', type: 'max_price' };
  const standalone = source.match(/(?:预算|花费|价格|价位)\s*(?:大约|左右|约)?\s*(\d+(?:\.\d+)?)\s*(万|千|k|元)/i);
  if (standalone) return { min: null, max: moneyValue(standalone[1], standalone[2]), currency: 'CNY', type: 'target_price' };
  const bare = source.match(/预算\s*(?:大约|左右|约)?\s*(\d+(?:\.\d+)?)(?!\s*(?:万|千|k|元))/i);
  if (bare) return { min: null, max: moneyValue(bare[1]), currency: 'CNY', type: 'target_price' };
  if (options.allowBare) {
    const reply = source.match(/^\s*(\d+(?:\.\d+)?)\s*(万|千|k|元)?\s*$/i);
    if (reply) return { min: null, max: moneyValue(reply[1], reply[2]), currency: 'CNY', type: 'max_price' };
  }
  return null;
}

function parseCategory(text) {
  const source = normalizeText(text);
  return CATEGORY_ALIASES.find(([, , aliases]) => aliases.some(alias => source.includes(alias))) || null;
}

function parsePlatforms(text) {
  const source = normalizeText(text);
  const platforms = [];
  if (/京东|京东自营/i.test(source)) platforms.push('jd');
  if (/淘宝|天猫/i.test(source)) platforms.push('taobao');
  return [...new Set(platforms)];
}

function parseBrands(text) {
  const source = normalizeText(text);
  return BRAND_NAMES.filter(brand => source.includes(brand));
}

function parseProductRequest(prompt, previousState = {}) {
  const source = normalizeText(prompt);
  const storedPrevious = previousState.collected_filters || previousState.collectedFilters || {};
  const category = parseCategory(source);
  const stage = String(previousState.clarify_stage || previousState.clarifyStage || 'idle');
  const purchaseIntent = Boolean(category) && /想买|我要买|我想购买|购买|帮我找|帮我选|推荐|比较|对比/i.test(source);
  const hasStalePendingBudget = stage === 'missing_budget' && Boolean(storedPrevious.budget);
  const startsNewPurchaseRequest = (['completed', 'fallback_confirmation', 'search_degraded'].includes(stage) || hasStalePendingBudget) && purchaseIntent;
  // completed/fallback_confirmation 表示上一轮已经结束。新的“我想买一台手机”
  // 不应继承上一轮的预算、品牌和规格，否则会跳过预算澄清；fallbackMode 仍按会话级配置保留。
  const previous = startsNewPurchaseRequest
    ? { fallbackMode: storedPrevious.fallbackMode }
    : storedPrevious;
  const budget = parseBudget(source, {
    // 在商品澄清阶段，单独输入“5000”是对上一轮“预算”问题的自然回复。
    // 仅在已有品类且当前确实缺预算时启用，避免把普通对话中的数字误当成预算。
    allowBare: Boolean(previous.categoryGroup && previousState.clarify_stage === 'missing_budget')
  });
  const platforms = parsePlatforms(source);
  const brands = parseBrands(source);
  const memoryMatch = source.match(HARD_MEMORY);
  const storageMatch = source.match(HARD_STORAGE);
  const hardConstraints = { ...(previous.hardConstraints || {}) };
  const softPreferences = [...(previous.softPreferences || [])];
  if (memoryMatch) hardConstraints.memoryMinGb = Number(memoryMatch[1]);
  if (storageMatch) {
    const unit = memoryMatch?.[2] || storageMatch[2];
    hardConstraints.storageMinGb = /tb|t/i.test(unit) ? Number(storageMatch[1]) * 1024 : Number(storageMatch[1]);
  }
  if (/全新|新品|不要二手|不接受翻新/i.test(source)) hardConstraints.condition = 'new';
  if (/轻薄|便携/i.test(source) && !softPreferences.includes('lightweight')) softPreferences.push('lightweight');
  if (/拍照|影像|摄像/i.test(source) && !softPreferences.includes('camera')) softPreferences.push('camera');
  if (/续航|电池/i.test(source) && !softPreferences.includes('battery')) softPreferences.push('battery');
  if (/办公/i.test(source) && !softPreferences.includes('office')) softPreferences.push('office');
  if (/游戏|电竞/i.test(source) && !softPreferences.includes('gaming')) softPreferences.push('gaming');

  let fallbackMode = previous.fallbackMode || previousState.fallback_mode || 'strict';
  if (/允许备选|可以超预算|预算可上浮|允许替代|放宽条件|allow_alternative/i.test(source)) fallbackMode = 'allow_alternative';
  if (/严格预算|不超预算|strict/i.test(source)) fallbackMode = 'strict';
  const next = {
    category: category?.[1] || previous.category || null,
    categoryGroup: category?.[0] || previous.categoryGroup || null,
    budget: budget || previous.budget || null,
    brands: brands.length ? brands : (previous.brands || []),
    platforms: platforms.length ? platforms : (previous.platforms || ['jd', 'taobao']),
    hardConstraints,
    softPreferences: [...new Set(softPreferences)],
    fallbackMode,
    query: source
  };
  const changed = JSON.stringify({ ...previous, query: undefined }) !== JSON.stringify({ ...next, query: undefined });
  const missing = [];
  if (!next.categoryGroup) missing.push('category');
  if (!next.budget || (next.budget.type !== 'unlimited' && !Number.isFinite(next.budget.max))) missing.push('budget');
  return { filters: next, missing, changed, resetState: startsNewPurchaseRequest };
}

function createProductState(existing = {}) {
  const collected = existing.collected_filters || existing.collectedFilters || {};
  return {
    pending_intent: existing.pending_intent || existing.pendingIntent || null,
    collected_filters: {
      ...collected,
      fallbackMode: collected.fallbackMode || existing.fallback_mode || existing.fallbackMode || 'strict',
      platforms: collected.platforms || ['jd', 'taobao']
    },
    clarify_stage: existing.clarify_stage || existing.clarifyStage || 'idle',
    query_generation: Number(existing.query_generation || existing.queryGeneration || 0),
    candidate_cache_key: existing.candidate_cache_key || existing.candidateCacheKey || null,
    candidate_cache: Array.isArray(existing.candidate_cache) ? existing.candidate_cache : (Array.isArray(existing.candidates) ? existing.candidates : []),
    last_search: existing.last_search || existing.lastSearch || null,
    updated_at: existing.updated_at || existing.updatedAt || null
  };
}

function productCacheKey(filters, generation) {
  return `product:${generation}:${filters.categoryGroup || 'unknown'}:${filters.budget?.max || 'unlimited'}:${filters.platforms.join(',')}:${filters.brands.join(',')}:${filters.fallbackMode}`;
}

function parseSpecValue(value) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(String(value).match(/\d+(?:\.\d+)?/)?.[0]);
  return Number.isFinite(number) ? number : value;
}

function normalizeProductOffer(offer) {
  const searchSpecs = offer.searchSpecs || {};
  const detailSpecs = offer.detailSpecs || {};
  const conflictFields = [];
  for (const field of ['cpu', 'memoryGb', 'storageGb', 'screen', 'weightKg', 'cameraMp', 'batteryMah', 'batteryHours', 'noiseCancel']) {
    if (searchSpecs[field] !== undefined && detailSpecs[field] !== undefined && String(searchSpecs[field]) !== String(detailSpecs[field])) conflictFields.push(field);
  }
  const specs = { ...offer.specs };
  for (const field of Object.keys(specs)) {
    if (conflictFields.includes(field)) specs[field] = null;
    else if ((specs[field] === null || specs[field] === 'unknown') && detailSpecs[field] !== undefined) specs[field] = parseSpecValue(detailSpecs[field]);
    else if ((specs[field] === null || specs[field] === 'unknown') && searchSpecs[field] !== undefined) specs[field] = parseSpecValue(searchSpecs[field]);
  }
  return {
    ...offer,
    brand: offer.brand || 'unknown',
    model: offer.model || 'unknown',
    category: offer.category || 'unknown',
    specs,
    conflictFields,
    evidenceStatus: conflictFields.length ? 'conflict' : 'verified_or_partial',
    confidence: Math.max(0.2, Math.min(1, (offer.mock ? 0.9 : 0.82) - conflictFields.length * 0.15)),
    skuKey: `${offer.brand}:${offer.model}:${specs.memoryGb || 'unknown'}:${specs.storageGb || 'unknown'}:${offer.condition || 'unknown'}`.toLowerCase()
  };
}

function matchesHardConstraints(product, filters) {
  if (filters.categoryGroup && product.categoryGroup !== filters.categoryGroup) return { ok: false, reason: 'category_mismatch' };
  if (filters.budget?.max !== null && filters.budget?.max !== undefined && (!Number.isFinite(product.price.amount) || product.price.amount > filters.budget.max)) return { ok: false, reason: 'over_budget' };
  if (filters.brands.length && !filters.brands.includes(product.brand)) return { ok: false, reason: 'brand_mismatch' };
  if (filters.hardConstraints.condition && product.condition !== filters.hardConstraints.condition) return { ok: false, reason: 'condition_mismatch' };
  if (filters.hardConstraints.memoryMinGb && (!Number.isFinite(product.specs.memoryGb) || product.specs.memoryGb < filters.hardConstraints.memoryMinGb)) return { ok: false, reason: 'memory_below_minimum' };
  if (filters.hardConstraints.storageMinGb && (!Number.isFinite(product.specs.storageGb) || product.specs.storageGb < filters.hardConstraints.storageMinGb)) return { ok: false, reason: 'storage_below_minimum' };
  if (product.conflictFields.some(field => ['memoryGb', 'storageGb', 'condition'].includes(field))) return { ok: false, reason: 'hard_field_conflict' };
  return { ok: true, reason: null };
}

function scoreProduct(product, filters) {
  const budget = filters.budget?.max;
  const priceFit = !Number.isFinite(product.price.amount) ? 0 : !Number.isFinite(budget) ? 22 : Math.max(0, Math.min(30, 30 - (product.price.amount / budget) * 10));
  let spec = 15;
  if (filters.hardConstraints.memoryMinGb && product.specs.memoryGb >= filters.hardConstraints.memoryMinGb) spec += 5;
  if (filters.hardConstraints.storageMinGb && product.specs.storageGb >= filters.hardConstraints.storageMinGb) spec += 5;
  if (product.specs.cpu !== 'unknown') spec += 3;
  if (product.specs.screen !== 'unknown') spec += 2;
  const evidence = Math.max(0, Math.min(15, product.confidence * 15 - product.conflictFields.length * 2));
  const afterSales = product.platform === 'jd' ? 12 : 10;
  let soft = 5;
  if (filters.softPreferences.includes('lightweight') && Number.isFinite(product.specs.weightKg)) soft += product.specs.weightKg <= 1.5 ? 4 : 1;
  if (filters.softPreferences.includes('camera') && Number.isFinite(product.specs.cameraMp)) soft += Math.min(4, product.specs.cameraMp / 20);
  if (filters.softPreferences.includes('battery') && (product.specs.batteryMah >= 5000 || product.specs.batteryHours >= 30)) soft += 4;
  if (filters.softPreferences.includes('gaming') && /H|电竞|游戏/i.test(`${product.specs.cpu} ${product.title}`)) soft += 4;
  if (filters.softPreferences.includes('office') && product.specs.memoryGb >= 16) soft += 3;
  const total = Math.round(Math.min(100, priceFit + Math.min(30, spec) + evidence + afterSales + Math.min(13, soft)) * 100) / 100;
  return {
    score: total,
    scoreVersion: 'value-score-v1',
    scoreBreakdown: { priceFit: Math.round(priceFit * 100) / 100, spec: Math.min(30, Math.round(spec * 100) / 100), evidence: Math.round(evidence * 100) / 100, afterSales, softPreference: Math.min(13, Math.round(soft * 100) / 100) }
  };
}

function rankProducts(rawProducts, filters) {
  const products = rawProducts.map(normalizeProductOffer);
  const unique = new Map();
  products.forEach(product => {
    const existing = unique.get(product.skuKey);
    if (!existing || product.price.amount < existing.price.amount) unique.set(product.skuKey, product);
  });
  const evaluated = [...unique.values()].map(product => ({ ...product, hardConstraint: matchesHardConstraints(product, filters), ...scoreProduct(product, filters) }));
  const inBudget = evaluated.filter(product => product.hardConstraint.ok).sort((a, b) => b.score - a.score || (a.price.amount || Infinity) - (b.price.amount || Infinity));
  const alternatives = evaluated.filter(product => !product.hardConstraint.ok && product.hardConstraint.reason === 'over_budget' && product.categoryGroup === filters.categoryGroup).map(product => ({ ...product, alternativeReason: '预算外备选' })).sort((a, b) => (a.price.amount || Infinity) - (b.price.amount || Infinity));
  return { all: evaluated, inBudget, alternatives };
}

function recommendationReason(product, filters) {
  const reasons = [];
  if (filters.budget?.max && product.price.amount <= filters.budget.max) reasons.push(`价格低于预算 ${filters.budget.max - product.price.amount} 元`);
  if (product.specs.memoryGb) reasons.push(`${product.specs.memoryGb}GB 内存`);
  if (product.specs.storageGb) reasons.push(`${product.specs.storageGb >= 1024 ? `${product.specs.storageGb / 1024}TB` : `${product.specs.storageGb}GB`} 存储`);
  if (product.conflictFields.length) reasons.push(`规格存在冲突：${product.conflictFields.join('、')}`);
  if (product.price.type === 'coupon_after') reasons.push('当前价格为券后价');
  return reasons.slice(0, 3).join('；');
}

function buildComparisonArtifact({ filters, ranked, platformStatuses, title = '商品性价比对比' }) {
  const rows = [...ranked.inBudget.slice(0, 8), ...(filters.fallbackMode === 'allow_alternative' ? ranked.alternatives.slice(0, 4) : [])];
  const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#f6f8fc;color:#182132;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.wrap{max-width:1100px;margin:auto;padding:24px}.title{display:flex;justify-content:space-between;gap:18px;align-items:end}.title h1{margin:0;font-size:25px}.muted{color:#718096;font-size:12px}.badge{background:#e9e6ff;color:#5a48d8;border-radius:999px;padding:6px 10px;font-weight:700}.panel{background:#fff;border:1px solid #e5e9f2;border-radius:16px;padding:16px;margin-top:14px;box-shadow:0 8px 24px #233c7210}.table{width:100%;border-collapse:collapse}.table th{text-align:left;color:#718096;font-size:12px;padding:10px 8px;border-bottom:1px solid #edf0f6}.table td{padding:11px 8px;border-bottom:1px solid #f0f2f7;vertical-align:top}.score{font-weight:800;color:#5a48d8}.risk{color:#b45309}.platform{display:inline-block;background:#eef2ff;border-radius:999px;padding:3px 7px;font-size:11px;margin-right:4px}.empty{padding:22px;color:#718096}.status{display:flex;gap:12px;flex-wrap:wrap}.status span{background:#f5f7fb;border-radius:8px;padding:7px 9px;font-size:12px}</style></head><body><main class="wrap"><div class="title"><div><h1>${safe(title)}</h1><div class="muted">硬约束过滤 · 确定性评分 · 价格以采集时刻为准</div></div><span class="badge">Value Score v1</span></div><div class="panel"><div class="status">${platformStatuses.map(status => `<span>${safe(status.platform)}：${safe(status.status)}${status.sourceMode === 'demo' ? '（演示）' : ''}，${status.resultCount} 条</span>`).join('')}</div><p class="muted">预算：${safe(filters.budget?.max ? `¥${filters.budget.max} 以内` : '不限')} · 平台：${safe(filters.platforms.join('、'))} · 模式：${safe(filters.fallbackMode)}</p></div><div class="panel"><table class="table"><thead><tr><th>排名</th><th>商品</th><th>平台</th><th>价格</th><th>核心规格</th><th>分数</th><th>推荐理由</th></tr></thead><tbody>${rows.length ? rows.map((product, index) => `<tr><td>${index + 1}</td><td><strong>${safe(product.brand)} ${safe(product.model)}</strong><br><span class="muted">${safe(product.title)}</span>${product.alternativeReason ? `<br><span class="risk">${safe(product.alternativeReason)}</span>` : ''}</td><td><span class="platform">${safe(product.platform)}</span></td><td>¥${safe(product.price.amount ?? 'unknown')}<br><span class="muted">${safe(product.price.type)} · ${safe(product.capturedAt)}</span></td><td>${safe(product.specs.cpu)}<br>${safe(product.specs.memoryGb || 'unknown')}GB / ${safe(product.specs.storageGb || 'unknown')}GB</td><td class="score">${safe(product.score)}</td><td>${safe(recommendationReason(product, filters))}</td></tr>`).join('') : '<tr><td colspan="7" class="empty">当前没有满足条件的可验证商品。</td></tr>'}</tbody></table></div></main></body></html>`;
  return { type: 'html', title, html, comparison: { filters, rows, platformStatuses, scoreVersion: 'value-score-v1' } };
}

export { buildComparisonArtifact, createProductState, parseBudget, parseCategory, parseProductRequest, productCacheKey, rankProducts, recommendationReason, scoreProduct, normalizeProductOffer };
