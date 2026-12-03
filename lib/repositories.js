import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function hash(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function normalize(value) {
  return String(value || '').toLowerCase().replace(/[\s\-—_（）()]/g, '');
}

function sameCompany(left, right) {
  if (!left || !right) return false;
  const a = normalize(left);
  const b = normalize(right);
  return a === b || a.includes(b) || b.includes(a);
}

class LocalRepository {
  constructor(filePath) {
    this.filePath = filePath;
    this.state = this.load();
  }

  load() {
    try {
      const value = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return { documents: value.documents || [], facts: value.facts || [], runs: value.runs || [] };
    } catch {
      return { documents: [], facts: [], runs: [] };
    }
  }

  persist() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2));
  }

  saveDocument(document) {
    const contentHash = document.contentHash || hash(String(document.content || document.rawPath || ''));
    const existing = this.state.documents.find(item => item.contentHash === contentHash || (item.url && item.url === document.url && item.fiscalYear === document.fiscalYear));
    if (existing) {
      const next = { ...existing };
      let changed = false;
      for (const key of ['title', 'source', 'companyName', 'stockCode', 'fiscalYear', 'parser', 'parserVersion', 'parseStatus']) {
        if (document[key] !== undefined && document[key] !== existing[key]) { next[key] = document[key]; changed = true; }
      }
      if (Array.isArray(document.segments) && JSON.stringify(document.segments) !== JSON.stringify(existing.segments || [])) {
        next.segments = document.segments;
        changed = true;
      }
      if (document.content && document.content.length > String(existing.content || '').length) { next.content = document.content; changed = true; }
      if (changed) {
        Object.assign(existing, next);
        this.persist();
      }
      return existing;
    }
    const saved = { id: document.id || `doc_${hash(`${contentHash}${Date.now()}`).slice(0, 12)}`, contentHash, createdAt: new Date().toISOString(), segments: document.segments || [], ...document };
    this.state.documents.unshift(saved);
    this.persist();
    return saved;
  }

  saveFacts(facts, document) {
    const saved = [];
    for (const fact of facts) {
      const record = { ...fact, factId: fact.factId || `fact_${hash(`${document.id}:${fact.metric}:${fact.period}:${fact.value}`).slice(0, 14)}`, companyName: document.companyName, stockCode: document.stockCode, fiscalYear: document.fiscalYear, sourceDocumentId: document.id, sourceUrl: document.url || null, savedAt: new Date().toISOString() };
      const index = this.state.facts.findIndex(item => item.companyName === record.companyName && item.stockCode === record.stockCode && item.fiscalYear === record.fiscalYear && item.metric === record.metric && item.sourceDocumentId === record.sourceDocumentId);
      if (index >= 0) this.state.facts[index] = { ...this.state.facts[index], ...record };
      else this.state.facts.push(record);
      saved.push(record);
    }
    this.persist();
    return saved;
  }

  refreshDocument(document, parsed) {
    const existing = this.state.documents.find(item => item.id === document.id);
    if (!existing || !parsed?.facts?.length) return false;
    existing.segments = Array.isArray(parsed.segments) ? parsed.segments : [];
    existing.parser = parsed.parser || existing.parser;
    existing.parserVersion = parsed.parserVersion || existing.parserVersion;
    existing.parseStatus = parsed.parseStatus || existing.parseStatus;
    this.saveFacts(parsed.facts, existing);
    this.persist();
    return true;
  }

  listDocuments() {
    return this.state.documents.map(({ content, ...document }) => ({ ...document, excerpt: String(content || '').slice(0, 180) }));
  }

  findDocuments({ companyName, stockCode, fiscalYear } = {}) {
    return this.state.documents.filter(document => {
      const companyMatch = !companyName || sameCompany(document.companyName, companyName) || sameCompany(document.title, companyName) || (document.content && sameCompany(document.content.slice(0, 180), companyName));
      const codeMatch = !stockCode || document.stockCode === stockCode || String(document.content || '').includes(stockCode);
      const yearMatch = !fiscalYear || Number(document.fiscalYear) === Number(fiscalYear) || String(document.content || '').includes(`${fiscalYear}年`);
      return companyMatch && codeMatch && yearMatch;
    });
  }

  findFacts({ companyName, stockCode, fiscalYear } = {}) {
    return this.state.facts.filter(fact => {
      const companyMatch = !companyName || sameCompany(fact.companyName, companyName);
      const codeMatch = !stockCode || fact.stockCode === stockCode;
      const yearMatch = !fiscalYear || Number(fact.fiscalYear) === Number(fiscalYear);
      return companyMatch && codeMatch && yearMatch;
    });
  }

  coverage({ companyName, stockCode, fiscalYear }) {
    const facts = this.findFacts({ companyName, stockCode, fiscalYear });
    const documents = this.findDocuments({ companyName, stockCode, fiscalYear });
    const essential = ['revenue', 'reportedNetProfit', 'operatingCashFlow', 'totalAssets', 'totalLiabilities'];
    const present = new Set(facts.map(fact => fact.metric));
    const coveredEssential = essential.filter(metric => present.has(metric));
    return { covered: coveredEssential.length >= 3, complete: coveredEssential.length === essential.length, facts, documents, coverage: coveredEssential.length / essential.length, missing: essential.filter(metric => !present.has(metric)) };
  }

  search(query, { limit = 8 } = {}) {
    const terms = String(query || '').toLowerCase().split(/[^\u4e00-\u9fffA-Za-z0-9]+/).filter(Boolean);
    return this.state.documents.map(document => {
      const haystack = `${document.title || ''} ${document.companyName || ''} ${document.content || ''}`.toLowerCase();
      const score = terms.reduce((total, term) => total + (haystack.includes(term) ? (term.length > 2 ? 2 : 1) : 0), 0);
      return { ...document, score };
    }).filter(document => document.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

class PostgresRepository {
  constructor(options = {}) {
    this.connectionString = options.connectionString || process.env.DATABASE_URL || null;
    this.mode = 'postgres';
  }

  unavailable() {
    const error = new Error('POSTGRES_NOT_CONFIGURED');
    error.code = 'POSTGRES_NOT_CONFIGURED';
    throw error;
  }

  saveDocument() { return this.unavailable(); }
  saveFacts() { return this.unavailable(); }
  listDocuments() { return this.unavailable(); }
  findDocuments() { return this.unavailable(); }
  findFacts() { return this.unavailable(); }
  coverage() { return this.unavailable(); }
  search() { return this.unavailable(); }
}

class LocalProductRepository {
  constructor(filePath) {
    this.filePath = filePath;
    this.mode = 'local';
    this.state = this.load();
  }

  load() {
    try {
      const value = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return { runs: value.runs || [], offers: value.offers || [], platformMetrics: value.platformMetrics || [], feedback: value.feedback || [] };
    } catch {
      return { runs: [], offers: [], platformMetrics: [], feedback: [] };
    }
  }

  persist() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2));
  }

  saveComparisonRun(run) {
    const index = this.state.runs.findIndex(item => item.runId === run.runId);
    if (index >= 0) this.state.runs[index] = { ...this.state.runs[index], ...run };
    else this.state.runs.unshift({ ...run, createdAt: run.createdAt || new Date().toISOString() });
    this.persist();
    return run;
  }

  saveOffers(runId, offers) {
    this.state.offers = this.state.offers.filter(offer => offer.runId !== runId);
    this.state.offers.push(...offers.map(offer => ({ ...offer, runId })));
    this.persist();
    return offers;
  }

  savePlatformMetrics(runId, metrics) {
    this.state.platformMetrics.push(...metrics.map(metric => ({ ...metric, runId, createdAt: new Date().toISOString() })));
    this.persist();
    return metrics;
  }

  saveFeedback(feedback) {
    this.state.feedback.push({ ...feedback, createdAt: new Date().toISOString() });
    this.persist();
    return feedback;
  }
}

class PostgresProductRepository {
  constructor(options = {}) {
    this.connectionString = options.connectionString || process.env.DATABASE_URL || null;
    this.mode = 'postgres';
  }

  unavailable() {
    const error = new Error('POSTGRES_PRODUCT_REPOSITORY_NOT_CONFIGURED');
    error.code = 'POSTGRES_PRODUCT_REPOSITORY_NOT_CONFIGURED';
    throw error;
  }

  saveComparisonRun() { return this.unavailable(); }
  saveOffers() { return this.unavailable(); }
  savePlatformMetrics() { return this.unavailable(); }
  saveFeedback() { return this.unavailable(); }
}

function createRepository({ mode = process.env.REPOSITORY_MODE || 'local', filePath } = {}) {
  return mode === 'postgres' ? new PostgresRepository() : new LocalRepository(filePath);
}

function createProductRepository({ mode = process.env.PRODUCT_REPOSITORY_MODE || process.env.REPOSITORY_MODE || 'local', filePath } = {}) {
  return mode === 'postgres' ? new PostgresProductRepository() : new LocalProductRepository(filePath);
}

export { LocalProductRepository, LocalRepository, PostgresProductRepository, PostgresRepository, createProductRepository, createRepository, hash, sameCompany };
