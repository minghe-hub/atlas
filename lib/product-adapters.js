import crypto from 'node:crypto';

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('MARKETPLACE_SEARCH_TIMEOUT')), timeoutMs); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const MOCK_CATALOG = {
  laptop: [
    { id: 'mock-jd-laptop-1', brand: '星河', model: 'AirBook 14 Pro', title: '星河 AirBook 14 Pro 轻薄办公笔记本 16GB 1TB', price: 4299, listedPrice: 4599, memoryGb: 16, storageGb: 1024, cpu: 'Atlas U7', screen: '14英寸 2.5K', weightKg: 1.38, score: 4.8 },
    { id: 'mock-taobao-laptop-2', brand: '云杉', model: 'Note X16', title: '云杉 Note X16 性能笔记本 16GB 512GB', price: 4899, listedPrice: 5299, memoryGb: 16, storageGb: 512, cpu: 'Atlas H5', screen: '16英寸 2.5K', weightKg: 1.85, score: 4.7 },
    { id: 'mock-jd-laptop-3', brand: '远山', model: 'Light 13', title: '远山 Light 13 轻薄本 8GB 512GB', price: 2999, listedPrice: 3199, memoryGb: 8, storageGb: 512, cpu: 'Atlas U5', screen: '13.3英寸 2K', weightKg: 1.18, score: 4.6 }
  ],
  phone: [
    { id: 'mock-jd-phone-1', brand: '星河', model: 'Vision 12', title: '星河 Vision 12 12GB 512GB 影像手机', price: 3699, listedPrice: 3999, memoryGb: 12, storageGb: 512, cameraMp: 50, batteryMah: 5200, score: 4.8 },
    { id: 'mock-taobao-phone-2', brand: '云杉', model: 'Pro Max 5', title: '云杉 Pro Max 5 16GB 512GB 手机', price: 4299, listedPrice: 4599, memoryGb: 16, storageGb: 512, cameraMp: 50, batteryMah: 5000, score: 4.7 },
    { id: 'mock-jd-phone-3', brand: '远山', model: 'Note 10', title: '远山 Note 10 8GB 256GB 手机', price: 1999, listedPrice: 2199, memoryGb: 8, storageGb: 256, cameraMp: 50, batteryMah: 5000, score: 4.5 }
  ],
  headphone: [
    { id: 'mock-jd-headphone-1', brand: '星河', model: 'Quiet 3', title: '星河 Quiet 3 主动降噪无线耳机', price: 799, listedPrice: 899, batteryHours: 36, noiseCancel: true, score: 4.8 },
    { id: 'mock-taobao-headphone-2', brand: '云杉', model: 'Buds Max', title: '云杉 Buds Max 降噪蓝牙耳机', price: 599, listedPrice: 699, batteryHours: 30, noiseCancel: true, score: 4.6 }
  ]
};

function stableId(value) {
  return crypto.createHash('sha1').update(String(value)).digest('hex').slice(0, 14);
}

function fullOfferSchema({ platform, item, query, mock = false }) {
  const productId = String(item.productId || item.id || `${platform}-${stableId(`${item.brand}:${item.model}:${item.title}`)}`);
  const categoryGroup = item.categoryGroup || query.categoryGroup || 'other';
  const price = Number(item.price);
  return {
    offerId: `${platform}:${productId}`,
    productId,
    platform,
    title: item.title || `${item.brand || '未知品牌'} ${item.model || '未知型号'}`,
    brand: item.brand || 'unknown',
    model: item.model || 'unknown',
    category: query.category || 'unknown',
    categoryGroup,
    url: item.url || `https://${platform}.example.com/product/${productId}`,
    price: {
      amount: Number.isFinite(price) ? price : null,
      currency: item.currency || 'CNY',
      type: item.priceType || 'sale_price',
      listedAmount: Number.isFinite(Number(item.listedPrice)) ? Number(item.listedPrice) : null,
      couponInfo: item.couponInfo || null,
      promotion: Boolean(item.promotion ?? true)
    },
    specs: {
      cpu: item.cpu || 'unknown',
      memoryGb: Number.isFinite(Number(item.memoryGb)) ? Number(item.memoryGb) : null,
      storageGb: Number.isFinite(Number(item.storageGb)) ? Number(item.storageGb) : null,
      screen: item.screen || 'unknown',
      weightKg: Number.isFinite(Number(item.weightKg)) ? Number(item.weightKg) : null,
      cameraMp: Number.isFinite(Number(item.cameraMp)) ? Number(item.cameraMp) : null,
      batteryMah: Number.isFinite(Number(item.batteryMah)) ? Number(item.batteryMah) : null,
      batteryHours: Number.isFinite(Number(item.batteryHours)) ? Number(item.batteryHours) : null,
      noiseCancel: typeof item.noiseCancel === 'boolean' ? item.noiseCancel : null
    },
    searchSpecs: item.searchSpecs || null,
    detailSpecs: item.detailSpecs || null,
    condition: item.condition || 'new',
    availability: item.availability || 'in_stock',
    shipping: item.shipping || { fee: 0, currency: 'CNY', note: '以平台页面为准' },
    rating: Number.isFinite(Number(item.score)) ? Number(item.score) : null,
    salesCount: Number.isFinite(Number(item.salesCount)) ? Number(item.salesCount) : null,
    source: item.source || (mock ? '演示商品样例' : `${platform === 'jd' ? '京东' : '淘宝'}公开商品页`),
    capturedAt: item.capturedAt || new Date().toISOString(),
    priceFreshness: item.priceFreshness || 'fresh',
    preSale: Boolean(item.preSale),
    mock,
    evidence: {
      price: item.priceEvidence || (mock ? '内置演示价格' : '商品公开页面价格'),
      specs: item.specEvidence || (mock ? '内置演示规格' : '商品公开页面规格'),
      sourceUrl: item.url || `https://${platform}.example.com/product/${productId}`
    },
    adapterMeta: { adapter: `${platform}-marketplace`, schemaVersion: 'product-offer-v1' }
  };
}

class MarketplaceAdapter {
  constructor({ platform, endpoint = null, fetchImpl = fetch, mockEnabled = false, apiKey = null, requestHeaders = {}, timeoutMs = 8000 } = {}) {
    this.platform = platform;
    this.endpoint = endpoint;
    this.fetchImpl = fetchImpl;
    this.mockEnabled = mockEnabled;
    this.apiKey = apiKey;
    this.requestHeaders = requestHeaders;
    this.timeoutMs = timeoutMs;
    this.name = `${platform}-marketplace`;
  }

  async search(query) {
    if (this.mockEnabled) return this.mockSearch(query);
    if (!this.endpoint) throw new Error(`${this.platform.toUpperCase()}_SEARCH_NOT_CONFIGURED`);
    const response = await withTimeout(this.fetchImpl(this.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...this.requestHeaders,
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {})
      },
      body: JSON.stringify({ platform: this.platform, ...query })
    }), this.timeoutMs);
    if (!response.ok) throw new Error(`${this.platform.toUpperCase()}_SEARCH_HTTP_${response.status}`);
    const payload = await response.json();
    return (payload.results || payload.items || []).map(item => fullOfferSchema({ platform: this.platform, item, query, mock: false }));
  }

  async mockSearch(query) {
    const catalog = MOCK_CATALOG[query.categoryGroup] || MOCK_CATALOG.laptop;
    const platformDiscount = this.platform === 'taobao' ? 100 : 0;
    return catalog.map(item => fullOfferSchema({ platform: this.platform, item: { ...item, price: Math.max(99, item.price - platformDiscount), id: `${this.platform}-${item.id}`, url: `https://${this.platform}.example.com/mock/${item.id}` }, query, mock: true }));
  }
}

function createMarketplaceAdapters(options = {}) {
  const jdEndpoint = options.jdEndpoint || process.env.JD_SEARCH_ENDPOINT || null;
  const taobaoEndpoint = options.taobaoEndpoint || process.env.TAOBAO_SEARCH_ENDPOINT || null;
  const mockRequested = /^(1|true|yes)$/i.test(process.env.MOCK_MARKETPLACES || process.env.MOCK_EXTERNALS || '');
  const demoFallbackRequested = options.demoFallback ?? /^(1|true|yes)$/i.test(process.env.MARKETPLACE_DEMO_FALLBACK || '');
  // Mock data is opt-in. A missing real endpoint must remain observable as a
  // configuration error instead of silently becoming a fake live search.
  const mockEnabled = options.mockEnabled ?? (mockRequested || demoFallbackRequested);
  const apiKey = options.apiKey || process.env.MARKETPLACE_SEARCH_API_KEY || null;
  return {
    jd: new MarketplaceAdapter({ platform: 'jd', endpoint: jdEndpoint, fetchImpl: options.fetchImpl || fetch, mockEnabled, apiKey: options.jdApiKey || process.env.JD_SEARCH_API_KEY || apiKey, timeoutMs: options.timeoutMs || 8000 }),
    taobao: new MarketplaceAdapter({ platform: 'taobao', endpoint: taobaoEndpoint, fetchImpl: options.fetchImpl || fetch, mockEnabled, apiKey: options.taobaoApiKey || process.env.TAOBAO_SEARCH_API_KEY || apiKey, timeoutMs: options.timeoutMs || 8000 })
  };
}

export { MOCK_CATALOG, MarketplaceAdapter, createMarketplaceAdapters, fullOfferSchema, withTimeout };
