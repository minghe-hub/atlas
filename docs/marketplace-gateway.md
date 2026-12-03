# 真实商品搜索 Gateway

当前商品比价 Workflow 不直接爬取京东或淘宝页面，而是通过一个独立的 `marketplace-gateway` 转发到合规的商品数据服务。这样平台密钥、登录态、限流和供应商协议都留在服务端，不进入 Atlas 前端或 Workflow。

## 启动方式

先配置真实 Provider：

```bash
export JD_PROVIDER_ENDPOINT="https://your-provider.example/search"
export TAOBAO_PROVIDER_ENDPOINT="https://your-provider.example/search"
export MARKETPLACE_PROVIDER_API_KEY="仅放在服务端的密钥"
```

启动 Gateway：

```bash
npm run gateway
```

再启动 Atlas：

```bash
export JD_SEARCH_ENDPOINT="http://127.0.0.1:4180/search"
export TAOBAO_SEARCH_ENDPOINT="http://127.0.0.1:4180/search"
export MARKETPLACE_DEMO_FALLBACK=0
npm start
```

真实搜索失败时不会静默替换为演示商品。只有显式设置 `MOCK_MARKETPLACES=1` 或 `MARKETPLACE_DEMO_FALLBACK=1` 才会启用内置演示数据。

## Provider 请求

Gateway 会向 Provider 发送 POST JSON：

```json
{
  "platform": "jd",
  "category": "手机",
  "categoryGroup": "phone",
  "budget": { "min": null, "max": 5000, "currency": "CNY", "type": "max_price" },
  "brands": [],
  "platforms": ["jd", "taobao"],
  "hardConstraints": {},
  "softPreferences": []
}
```

Provider 返回以下任一结构即可：

```json
{ "results": [{ "id": "sku-1", "title": "...", "price": 3699, "url": "..." }] }
```

或：

```json
{ "items": [{ "id": "sku-1", "title": "...", "price": 3699, "url": "..." }] }
```

商品字段缺失会被保留为 `unknown` 或 `null`，不会由模型补全。Atlas 会继续负责规格冲突检测、SKU 去重、硬约束过滤和确定性评分。

## 错误边界

- Provider 未配置：`*_PROVIDER_NOT_CONFIGURED`
- Provider 超时：`MARKETPLACE_PROVIDER_TIMEOUT`
- Provider 非 2xx：`*_PROVIDER_HTTP_<status>`
- Provider 返回结构不符合合同：`*_PROVIDER_INVALID_RESPONSE`

这些错误会通过商品 Workflow 的平台级状态返回，不会伪装成“预算内没有商品”。
