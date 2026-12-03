function withTimeout(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('FETCH_TIMEOUT')), timeoutMs); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

class LocalWebSearchAdapter {
  constructor(repository) {
    this.repository = repository;
    this.name = 'local-repository';
  }

  async search(request) {
    // Do not use the broad full-text search here. A year such as "2024" is
    // common to many documents and could accidentally return another
    // company's fixture or report. Entity-scoped lookup is safer for the
    // financial research flow.
    const documents = request.stockCode
      ? this.repository.findDocuments({ stockCode: request.stockCode, fiscalYear: request.fiscalYear })
      : this.repository.findDocuments({ companyName: request.companyName, fiscalYear: request.fiscalYear });
    return documents.slice(0, 8).map(document => ({
      id: document.id,
      title: document.title,
      url: document.url || `local://${document.id}`,
      source: document.source || '本地资料',
      content: document.content || '',
      companyName: document.companyName || request.companyName,
      stockCode: document.stockCode || request.stockCode,
      fiscalYear: document.fiscalYear || request.fiscalYear,
      score: document.score,
      adapter: this.name
    }));
  }
}

class ConfiguredWebSearchAdapter {
  constructor(options = {}) {
    this.endpoint = options.endpoint || process.env.WEB_SEARCH_ENDPOINT || null;
    this.name = 'configured-web-search';
  }

  async search(request) {
    if (!this.endpoint) return [];
    const response = await withTimeout(fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request)
    }), 12_000);
    if (!response.ok) throw new Error(`WEB_SEARCH_HTTP_${response.status}`);
    const payload = await response.json();
    return (payload.results || payload.items || []).map(item => ({
      id: item.id || item.url,
      title: item.title || item.name || '公开资料',
      url: item.url || item.link,
      source: item.source || item.publisher || '外部网页搜索',
      content: item.content || item.snippet || '',
      companyName: request.companyName,
      stockCode: request.stockCode,
      fiscalYear: request.fiscalYear,
      adapter: this.name
    })).filter(item => item.url || item.content);
  }
}

class OfficialAStockSearchAdapter {
  constructor(options = {}) {
    this.endpoint = options.endpoint || process.env.CNINFO_SEARCH_ENDPOINT || 'https://www.cninfo.com.cn/new/hisAnnouncement/query';
    this.legacyEndpoint = options.legacyEndpoint || 'https://www.cninfo.com.cn/new/fulltextSearch/full';
    this.fetchImpl = options.fetchImpl || fetch;
    this.name = 'cninfo-official';
  }

  async search(request) {
    const query = request.stockCode || request.companyName;
    if (!query) return [];
    const year = request.fiscalYear ? Number(request.fiscalYear) : new Date().getFullYear() - 1;
    // A fiscal-year report is normally disclosed during the following year.
    // Do not include year + 2, otherwise a 2024 query can be dominated by
    // newer 2026 announcements returned by CNINFO.
    const dateRange = `${year}-01-01~${year + 1}-12-31`;
    const isShanghai = Boolean(request.stockCode?.startsWith('6'));
    const headers = {
      Accept: 'application/json, text/plain, */*',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'User-Agent': 'Mozilla/5.0 Atlas-Demo/0.4',
      Referer: 'https://www.cninfo.com.cn/',
      'X-Requested-With': 'XMLHttpRequest'
    };
    const requestPayload = async overrides => {
      const body = new URLSearchParams({
        stock: request.stockCode || '',
        tabName: 'fulltext',
        pageSize: '30',
        pageNum: '1',
        column: isShanghai ? 'sse' : 'szse',
        plate: isShanghai ? 'sh' : 'sz',
        category: 'category_ndbg_szsh;',
        searchkey: '',
        secid: '',
        trade: '',
        seDate: dateRange,
        sortName: '',
        sortType: '',
        isHLtitle: 'true',
        ...overrides
      });
      const response = await withTimeout(this.fetchImpl(this.endpoint, { method: 'POST', headers, body }), 15_000);
      if (!response.ok) throw new Error(`CNINFO_SEARCH_HTTP_${response.status}`);
      return response.json();
    };
    const extractRows = payload => [
      ...(Array.isArray(payload.announcements) ? payload.announcements : []),
      ...(Array.isArray(payload.data) ? payload.data : []),
      ...(Array.isArray(payload.data?.announcements) ? payload.data.announcements : []),
      ...(Array.isArray(payload.data?.result) ? payload.data.result : []),
      ...(Array.isArray(payload.data?.items) ? payload.data.items : []),
      ...(Array.isArray(payload.results) ? payload.results : []),
      ...(Array.isArray(payload.result) ? payload.result : []),
      ...(Array.isArray(payload.items) ? payload.items : [])
    ];
    const rowToResult = row => {
      const title = String(row.announcementTitle || row.title || row.announcementName || row.noticeTitle || '')
        .replace(/<[^>]+>/g, '').trim();
      const adjunct = row.adjunctUrl || row.url || row.link || row.pdfUrl || '';
      const url = adjunct ? (adjunct.startsWith('http') ? adjunct : adjunct.startsWith('//') ? `https:${adjunct}` : `https://static.cninfo.com.cn/${adjunct.replace(/^\/+/, '')}`) : null;
      return { id: row.announcementId || row.id || url || `${title}:${row.secCode || query}`, title, url, source: '巨潮资讯网（官方披露）', content: row.content || row.announcementContent || '', companyName: row.secName || request.companyName, stockCode: row.secCode || request.stockCode, fiscalYear: request.fiscalYear, adapter: this.name, publishedAt: row.announcementTime || row.publishDate || row.publishDateStr || null };
    };
    const dedupeRows = rows => [...new Map(rows.map(row => {
      const result = rowToResult(row);
      return [result.url || `${result.title}:${result.id}`, row];
    })).values()];
    const targetRows = rows => dedupeRows(rows).map(rowToResult).filter(item => isAnnualReportCandidate(item, year));

    const searchkey = `${query} ${year}年年度报告`.trim();
    let payload = await requestPayload({ searchkey });
    let rows = extractRows(payload);
    let candidates = targetRows(rows);
    // CNINFO occasionally returns the newest announcements even when the
    // date/category filters are ignored. Retry based on the absence of a
    // target-year annual report, not merely on an empty response.
    if (!candidates.length) {
      payload = await requestPayload({ category: '', searchkey });
      rows = rows.concat(extractRows(payload));
      candidates = targetRows(rows);
    }
    if (!candidates.length) {
      payload = await requestPayload({ category: '', searchkey: `${year}年年度报告` });
      rows = rows.concat(extractRows(payload));
      candidates = targetRows(rows);
    }
    // Keep a legacy official fallback because CNINFO has changed the
    // response of the announcement endpoint for some network regions.
    if (!candidates.length && !process.env.CNINFO_SEARCH_ENDPOINT) {
      const params = new URLSearchParams({
        searchkey,
        isfulltext: 'false',
        sortName: 'pubdate',
        sortType: 'desc',
        pageNum: '1',
        pageSize: '30',
        sdate: `${year}-01-01`,
        edate: `${year + 1}-12-31`,
        seDate: dateRange
      });
      try {
        const response = await withTimeout(this.fetchImpl(`${this.legacyEndpoint}?${params}`, { headers }), 15_000);
        if (response.ok) {
          rows = rows.concat(extractRows(await response.json()));
          candidates = targetRows(rows);
        }
      } catch {
        // The primary endpoint already completed successfully; a legacy
        // fallback failure should not hide the primary diagnostic.
      }
    }
    return candidates.filter(item => item.url).sort((left, right) => String(right.publishedAt || '').localeCompare(String(left.publishedAt || ''))).slice(0, 6);
  }
}

function isAnnualReportCandidate(item, year) {
  const title = String(item?.title || '');
  const yearPattern = new RegExp(`(?:^|[^0-9])${Number(year)}(?:年|[^0-9]|$)`);
  const isAnnualReport = /年度报告|年报|annual\s+report/i.test(title);
  const matchesFiscalYear = yearPattern.test(title);
  const isExcluded = /摘要|英文版|半年度|中期|季度报告|第三季度|第一季度|第二季度|summary|english/i.test(title);
  return Boolean(item?.url && isAnnualReport && matchesFiscalYear && !isExcluded);
}

class MockWebSearchAdapter {
  constructor(options = {}) {
    this.enabled = options.enabled ?? /^(1|true|yes)$/i.test(process.env.MOCK_EXTERNALS || '');
    this.name = 'mock-external';
  }

  async search(request) {
    if (!this.enabled || request.companyName !== '示例上市公司') return [];
    return [{ id: 'mock-official-report', title: '示例上市公司 2024 年年度报告（Mock）', url: 'local://mock-official-report', source: 'Mock 官方来源', companyName: '示例上市公司', stockCode: request.stockCode || '600000', fiscalYear: request.fiscalYear || 2024, content: JSON.stringify({ companyName: '示例上市公司', stockCode: request.stockCode || '600000', fiscalYear: request.fiscalYear || 2024, unit: '亿元', metrics: { revenue: 1000, operatingCost: 620, operatingProfit: 240, profitBeforeTax: 250, reportedNetProfit: 210, adjustedNetProfit: 198, rdExpense: 45, sellingExpense: 35, adminExpense: 52, operatingCashFlow: 270, investingCashFlow: -90, financingCashFlow: -40, capex: 80, totalAssets: 1800, totalLiabilities: 720, equity: 1080, cash: 360 }, segments: [{ name: '主营业务', value: 820, unit: '亿元' }, { name: '其他业务', value: 180, unit: '亿元' }] }) }];
  }
}

class CompositeWebSearchAdapter {
  constructor(adapters = []) {
    this.adapters = adapters;
  }

  async search(request) {
    const results = [];
    const errors = [];
    for (const adapter of this.adapters) {
      try {
        results.push(...await adapter.search(request));
      } catch (error) {
        errors.push({ adapter: adapter.name, code: error.message });
      }
    }
    const deduped = new Map();
    for (const result of results) {
      const key = result.url || `${result.title}:${result.content.slice(0, 80)}`;
      if (!deduped.has(key)) deduped.set(key, result);
    }
    return { results: [...deduped.values()].slice(0, 8), errors };
  }
}

class HttpWebFetchAdapter {
  constructor(options = {}) {
    this.timeoutMs = options.timeoutMs || 15_000;
    this.name = 'http-fetch';
  }

  async fetch(document) {
    if (!document.url || document.url.startsWith('local://')) return { ...document, fetched: true, content: document.content || '' };
    const response = await withTimeout(fetch(document.url, { headers: { 'User-Agent': 'Atlas-Demo/0.2' } }), this.timeoutMs);
    if (!response.ok) throw new Error(`WEB_FETCH_HTTP_${response.status}`);
    const contentType = response.headers.get('content-type') || '';
    const buffer = Buffer.from(await response.arrayBuffer());
    const isPdf = contentType.includes('pdf') || document.url.toLowerCase().endsWith('.pdf');
    const parsed = isPdf ? await extractPdfTextDetailed(buffer) : { text: stripHtml(buffer.toString('utf8')), parser: 'html-text' };
    return { ...document, fetched: true, content: parsed.text, mimeType: contentType, bytes: buffer.length, parser: parsed.parser, parseWarning: parsed.warning || (isPdf && !parsed.text.trim() ? 'PDF_TEXT_EXTRACTION_EMPTY' : null) };
  }
}

function stripHtml(value) {
  return String(value).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

async function extractPdfText(buffer) {
  return (await extractPdfTextDetailed(buffer)).text;
}

async function extractPdfTextDetailed(buffer) {
  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer), disableWorker: true, useSystemFonts: true });
    const pdf = await loadingTask.promise;
    const pages = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(content.items.map(item => item.str || '').join(' '));
      page.cleanup();
    }
    await pdf.destroy();
    const text = pages.join('\n').replace(/\s+/g, ' ').trim();
    if (text) return { text, parser: 'pdfjs-dist', warning: null };
  } catch {
    // Keep the zero-dependency fallback for environments that have not run
    // npm install yet or for malformed/encrypted PDFs.
  }
  const text = extractPdfTextFallback(buffer);
  return { text, parser: 'pdf-text-fallback', warning: 'PDFJS_UNAVAILABLE_OR_PARSE_FAILED' };
}

function extractPdfTextFallback(buffer) {
  const raw = Buffer.isBuffer(buffer) ? buffer.toString('latin1') : String(buffer);
  const text = [];
  for (const match of raw.matchAll(/\(([^()]*)\)\s*T[Jj]/g)) text.push(match[1]);
  if (text.length) return text.join(' ');
  return raw.replace(/[^\x20-\x7E\u4e00-\u9fff\n\r]/g, ' ').replace(/\s+/g, ' ').trim();
}

export { LocalWebSearchAdapter, ConfiguredWebSearchAdapter, OfficialAStockSearchAdapter, MockWebSearchAdapter, CompositeWebSearchAdapter, HttpWebFetchAdapter, extractPdfText, extractPdfTextDetailed, isAnnualReportCandidate };
