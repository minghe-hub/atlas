import assert from 'node:assert/strict';
import { parseResults, providerConfig, searchProvider } from '../marketplace-gateway.js';

assert.deepEqual(parseResults([{ id: 'array-item' }]), [{ id: 'array-item' }]);
assert.deepEqual(parseResults({ results: [{ id: 'result-item' }] }), [{ id: 'result-item' }]);
assert.deepEqual(parseResults({ items: [{ id: 'item-item' }] }), [{ id: 'item-item' }]);
assert.equal(parseResults({ data: [] }), null);

const env = {
  JD_PROVIDER_ENDPOINT: 'https://provider.example.test/jd',
  JD_PROVIDER_API_KEY: 'provider-secret',
  JD_PROVIDER_NAME: 'test-jd-provider'
};
assert.deepEqual(providerConfig('jd', env), {
  platform: 'jd',
  endpoint: 'https://provider.example.test/jd',
  apiKey: 'provider-secret',
  name: 'test-jd-provider'
});

let captured;
const result = await searchProvider({
  platform: 'jd',
  query: { category: '手机', categoryGroup: 'phone', budget: { max: 5000 } },
  env,
  fetchImpl: async (_url, options) => {
    captured = options;
    return { ok: true, json: async () => ({ results: [{ id: 'sku-1', price: 3699 }] }) };
  }
});
assert.equal(result.provider, 'test-jd-provider');
assert.equal(result.results[0].id, 'sku-1');
assert.equal(captured.headers.Authorization, 'Bearer provider-secret');
assert.equal(JSON.parse(captured.body).platform, 'jd');

await assert.rejects(
  () => searchProvider({ platform: 'taobao', query: {}, env: {}, fetchImpl: async () => ({}) }),
  /TAOBAO_PROVIDER_NOT_CONFIGURED/
);

console.log('marketplace gateway tests passed');
