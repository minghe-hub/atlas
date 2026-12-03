import http from 'node:http';

const PORT = Number(process.env.MARKETPLACE_GATEWAY_PORT || 4180);
const TIMEOUT_MS = Number(process.env.MARKETPLACE_PROVIDER_TIMEOUT_MS || 8000);

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('MARKETPLACE_PROVIDER_TIMEOUT')), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function providerConfig(platform, env = process.env) {
  const prefix = platform === 'jd' ? 'JD' : 'TAOBAO';
  return {
    platform,
    endpoint: env[`${prefix}_PROVIDER_ENDPOINT`] || null,
    apiKey: env[`${prefix}_PROVIDER_API_KEY`] || env.MARKETPLACE_PROVIDER_API_KEY || null,
    name: env[`${prefix}_PROVIDER_NAME`] || `${platform}-provider`
  };
}

function parseResults(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.results)) return payload.results;
  if (Array.isArray(payload?.items)) return payload.items;
  return null;
}

async function searchProvider({ platform, query, fetchImpl = fetch, env = process.env, timeoutMs = TIMEOUT_MS }) {
  const config = providerConfig(platform, env);
  if (!config.endpoint) throw new Error(`${platform.toUpperCase()}_PROVIDER_NOT_CONFIGURED`);
  const response = await withTimeout(fetchImpl(config.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {})
    },
    body: JSON.stringify({ platform, ...query })
  }), timeoutMs);
  if (!response.ok) throw new Error(`${platform.toUpperCase()}_PROVIDER_HTTP_${response.status}`);
  const payload = await response.json();
  const results = parseResults(payload);
  if (!results) throw new Error(`${platform.toUpperCase()}_PROVIDER_INVALID_RESPONSE`);
  return { platform, provider: config.name, results, capturedAt: new Date().toISOString() };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 2_000_000) {
        reject(new Error('GATEWAY_REQUEST_TOO_LARGE'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try { resolve(JSON.parse(body)); } catch { reject(new Error('GATEWAY_INVALID_JSON')); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
  res.end(body);
}

function createGatewayServer(options = {}) {
  const search = options.search || ((platform, query) => searchProvider({ platform, query, fetchImpl: options.fetchImpl || fetch, env: options.env || process.env, timeoutMs: options.timeoutMs || TIMEOUT_MS }));
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (req.method === 'GET' && url.pathname === '/health') return sendJson(res, 200, { ok: true, service: 'marketplace-gateway', platforms: ['jd', 'taobao'] });
    if (req.method !== 'POST' || url.pathname !== '/search') return sendJson(res, 404, { ok: false, errorCode: 'NOT_FOUND' });
    try {
      const body = await readBody(req);
      if (!['jd', 'taobao'].includes(body.platform)) return sendJson(res, 400, { ok: false, errorCode: 'UNSUPPORTED_PLATFORM' });
      const result = await search(body.platform, body);
      return sendJson(res, 200, { ok: true, ...result });
    } catch (error) {
      const message = error.message || 'MARKETPLACE_GATEWAY_ERROR';
      const status = /NOT_CONFIGURED|INVALID_RESPONSE/.test(message) ? 503 : /INVALID_JSON|TOO_LARGE|UNSUPPORTED/.test(message) ? 400 : 502;
      return sendJson(res, status, { ok: false, errorCode: message });
    }
  });
}

const server = createGatewayServer();
if (process.argv[1] && new URL(`file://${process.argv[1]}`).pathname === new URL(import.meta.url).pathname) {
  server.listen(PORT, '127.0.0.1', () => console.log(`Marketplace Gateway running at http://127.0.0.1:${PORT}`));
}

export { createGatewayServer, parseResults, providerConfig, searchProvider, server };
