import assert from 'node:assert/strict';
import { createMarketplaceAdapters, fullOfferSchema } from '../lib/product-adapters.js';
import { createProductState, parseProductRequest, rankProducts } from '../lib/product.js';

const cases = [];
const record = (name, pass, detail = {}) => cases.push({ name, pass, ...detail });

const initialState = createProductState();
const missing = parseProductRequest('我想买一台适合办公的笔记本', initialState);
record('clarify_missing_budget', missing.missing.includes('budget'), { missing: missing.missing });
assert.deepEqual(missing.missing, ['budget']);

const numericBudgetReply = parseProductRequest('5000', createProductState({
  pending_intent: 'product_comparison',
  clarify_stage: 'missing_budget',
  collected_filters: missing.filters
}));
record('numeric_budget_reply_uses_pending_context', numericBudgetReply.filters.budget?.max === 5000, { filters: numericBudgetReply.filters });
assert.equal(numericBudgetReply.missing.length, 0);
assert.equal(numericBudgetReply.filters.budget.max, 5000);

const newPurchaseRequest = parseProductRequest('我想买一台手机', createProductState({
  pending_intent: 'product_comparison',
  clarify_stage: 'fallback_confirmation',
  collected_filters: {
    category: '手机', categoryGroup: 'phone',
    budget: { min: null, max: 5000, currency: 'CNY', type: 'max_price' },
    fallbackMode: 'allow_alternative'
  }
}));
record('new_purchase_does_not_reuse_old_budget', newPurchaseRequest.missing.includes('budget'), { filters: newPurchaseRequest.filters, resetState: newPurchaseRequest.resetState });
assert.deepEqual(newPurchaseRequest.missing, ['budget']);
assert.equal(newPurchaseRequest.filters.budget, null);
assert.equal(newPurchaseRequest.filters.fallbackMode, 'allow_alternative');
assert.equal(newPurchaseRequest.resetState, true);

const newPurchaseAfterSearchFailure = parseProductRequest('我想买一台手机', createProductState({
  pending_intent: 'product_comparison',
  clarify_stage: 'search_degraded',
  collected_filters: {
    category: '手机', categoryGroup: 'phone',
    budget: { min: null, max: 5000, currency: 'CNY', type: 'max_price' }
  }
}));
record('search_degraded_starts_new_budget_clarification', newPurchaseAfterSearchFailure.missing.includes('budget'), { resetState: newPurchaseAfterSearchFailure.resetState });
assert.deepEqual(newPurchaseAfterSearchFailure.missing, ['budget']);
assert.equal(newPurchaseAfterSearchFailure.resetState, true);

const legacyInconsistentState = parseProductRequest('我想买一台手机', createProductState({
  pending_intent: 'product_comparison',
  clarify_stage: 'missing_budget',
  collected_filters: { category: '手机', categoryGroup: 'phone', budget: { max: 5000, currency: 'CNY', type: 'max_price' } }
}));
record('legacy_inconsistent_state_does_not_reuse_budget', legacyInconsistentState.missing.includes('budget'), { resetState: legacyInconsistentState.resetState });
assert.deepEqual(legacyInconsistentState.missing, ['budget']);

const request = parseProductRequest('预算 5000 元以内，笔记本，优先轻薄，允许备选', createProductState({ collected_filters: missing.filters }));
assert.equal(request.filters.categoryGroup, 'laptop');
assert.equal(request.filters.fallbackMode, 'allow_alternative');

const adapters = createMarketplaceAdapters({ mockEnabled: true });
const offers = [...await adapters.jd.search(request.filters), ...await adapters.taobao.search(request.filters)];
const ranked = rankProducts(offers, request.filters);
record('sku_deduplication', ranked.all.length < offers.length, { raw: offers.length, unique: ranked.all.length });
assert.ok(ranked.all.length < offers.length);
record('hard_constraint_filter', ranked.inBudget.every(item => item.hardConstraint.ok), { inBudget: ranked.inBudget.length });
assert.ok(ranked.inBudget.every(item => item.hardConstraint.ok));
const scoresAgain = rankProducts(offers, request.filters).inBudget.map(item => item.score);
record('deterministic_score', JSON.stringify(scoresAgain) === JSON.stringify(ranked.inBudget.map(item => item.score)), { scores: scoresAgain });
assert.deepEqual(scoresAgain, ranked.inBudget.map(item => item.score));

const conflictOffer = fullOfferSchema({
  platform: 'jd',
  query: request.filters,
  mock: true,
  item: {
    id: 'conflict-demo',
    brand: '星河',
    model: 'Conflict 1',
    title: '规格冲突测试商品',
    price: 2999,
    memoryGb: 16,
    storageGb: 512,
    searchSpecs: { memoryGb: 16 },
    detailSpecs: { memoryGb: 8 }
  }
});
const conflictRanked = rankProducts([conflictOffer], request.filters);
record('spec_conflict_kept_as_risk', conflictRanked.all[0]?.evidenceStatus === 'conflict', { conflictFields: conflictRanked.all[0]?.conflictFields });
assert.equal(conflictRanked.all[0].evidenceStatus, 'conflict');

const unconfiguredAdapters = createMarketplaceAdapters({ mockEnabled: false, jdEndpoint: null, taobaoEndpoint: null });
await assert.rejects(() => unconfiguredAdapters.jd.search(request.filters), /JD_SEARCH_NOT_CONFIGURED/);
record('unconfigured_marketplace_is_distinguished', true, { errorCode: 'JD_SEARCH_NOT_CONFIGURED' });

const demoFallbackAdapters = createMarketplaceAdapters({ demoFallback: true, jdEndpoint: null, taobaoEndpoint: null });
const demoPhoneOffers = await demoFallbackAdapters.jd.search({ ...request.filters, categoryGroup: 'phone', category: '手机' });
record('demo_fallback_produces_phone_offers', demoPhoneOffers.length > 0, { count: demoPhoneOffers.length });
assert.ok(demoPhoneOffers.length > 0);

console.log(JSON.stringify({ suite: 'product-comparison', cases, passed: cases.filter(item => item.pass).length, total: cases.length }, null, 2));
