import test from 'node:test';
import assert from 'node:assert/strict';
import { BUDGET, buildTools, lintTools, registerStoreTools, shopify, validate, woocommerce } from '../src/index.js';
import { page, shopifyStore, wooStore } from './helpers.js';

const byName = (tools) => Object.fromEntries(tools.map((t) => [t.name, t]));

test('every tool definition passes our own linter and Chrome budgets', () => {
  const tools = buildTools(shopify({ fetch: async () => new Response('{}') }), { policies: { shipping: 'Ships in 2 days.', returns: '30 days.' }, reviews: async () => [] });
  assert.deepEqual(tools.map((t) => t.name), ['search_products', 'get_product', 'get_store_policies', 'get_product_reviews', 'view_cart', 'add_to_cart', 'update_cart_item', 'go_to_checkout']);
  const problems = lintTools(tools).filter((f) => f.level !== 'info');
  assert.deepEqual(problems, []);
  for (const t of tools) {
    assert.ok(t.name.length <= BUDGET.name && t.description.length <= BUDGET.description, t.name);
    for (const p of Object.values(t.inputSchema.properties || {})) assert.ok(p.description.length <= BUDGET.paramDescription);
  }
  const t = byName(tools);
  assert.equal(t.get_product_reviews.annotations.untrustedContentHint, true);
  assert.equal(t.search_products.annotations.readOnlyHint, true);
  assert.equal(t.add_to_cart.annotations.readOnlyHint, false);
  assert.ok(!tools.some((x) => /place_order|purchase|pay/.test(x.name)), 'no tool places an order');
});

test('inputs are validated before the store is called', async () => {
  const store = shopifyStore();
  const t = byName(buildTools(shopify({ fetch: store.fetch }), { maxQuantity: 5 }));
  assert.match((await t.add_to_cart.execute({ variant_id: 111, quantity: 50 })).error, /at most 5/);
  assert.match((await t.add_to_cart.execute({ variant_id: '111' })).error, /must be integer/);
  assert.match((await t.search_products.execute({ query: 'x'.repeat(101) })).error, /too long/);
  assert.match((await t.get_product.execute({ id: '../admin' })).error, /invalid format/);
  assert.match((await t.view_cart.execute({ extra: 1 })).error, /not allowed/);
  assert.equal(store.calls.length, 0);
  assert.deepEqual(validate({ type: 'object', required: ['a'] }, {}), ['input.a is required']);
});

test('Shopify: search, product, add, change, checkout link through the WebMCP polyfill', async () => {
  const dom = await page('https://shop.example/fr/');
  globalThis.Shopify = { shop: 'shop.myshopify.com', routes: { root: '/fr/' }, currency: { active: 'EUR' } };
  const store = shopifyStore();
  const opened = [];
  const r = await registerStoreTools({ shopify: { fetch: store.fetch }, policies: { returns: '30-day returns.' }, navigate: (u) => opened.push(u) });
  assert.equal(r.platform, 'shopify');
  assert.equal(r.registered.length, 7);
  const ctx = document.modelContext;
  const tools = Object.fromEntries((await ctx.getTools()).map((t) => [t.name, t]));
  assert.equal(tools.search_products.annotations.readOnlyHint, true);
  const run = async (n, input) => JSON.parse(await ctx.executeTool(tools[n], input));
  const s = await run('search_products', { query: 'linen', limit: 3 });
  assert.deepEqual(s.products[0], { id: 'linen-shirt', title: 'Linen Shirt', vendor: 'Acme', type: 'Shirts', available: true, price: '45.00 EUR', url: '/products/linen-shirt' });
  assert.ok(store.calls[0].path.startsWith('/fr/search/suggest.json?q=linen&resources%5Btype%5D=product&resources%5Blimit%5D=3'));
  const p = await run('get_product', { id: 'linen-shirt' });
  assert.equal(p.description, 'Breathable linen .');
  assert.deepEqual(p.variants[0], { variant_id: 111, title: 'S', available: true, price: '45.00 EUR', sku: 'LS-S' });
  assert.deepEqual(p.options, ['Size']);
  assert.match((await run('add_to_cart', { variant_id: 112 })).error, /sold out/);
  const c = await run('add_to_cart', { variant_id: 111, quantity: 2 });
  assert.equal(c.total, '90.00 USD');
  assert.equal(c.items[0].line_key, '111:abc');
  const u = await run('update_cart_item', { line_key: '111:abc', quantity: 0 });
  assert.equal(u.item_count, 0);
  const go = await run('go_to_checkout', {});
  assert.deepEqual(opened, ['/fr/checkout']);
  assert.equal(go.opened, '/fr/checkout');
  assert.deepEqual(await run('get_store_policies', { topic: 'returns' }), { returns: '30-day returns.' });
  r.unregister();
  assert.equal((await ctx.getTools()).length, 0);
  delete globalThis.Shopify;
  dom.window.close();
});

test('WooCommerce: Store API with the Nonce header refreshed from responses', async () => {
  const store = wooStore();
  const t = byName(buildTools(woocommerce({ fetch: store.fetch })));
  const s = await t.search_products.execute({ query: 'beanie' });
  assert.deepEqual(s.products[0], { id: '34', title: 'Beanie & Scarf', available: true, price: '11.05 EUR', url: 'https://woo.example/p/beanie', type: 'simple' });
  const c = await t.add_to_cart.execute({ variant_id: 34, quantity: 2 });
  assert.equal(c.total, '22.10 EUR');
  const first = store.calls.find((x) => x.path.endsWith('cart/add-item'));
  assert.equal(first.nonce, 'n1');                       // fetched from GET /cart first
  await t.update_cart_item.execute({ line_key: 'k34', quantity: 1 });
  assert.equal(store.calls.at(-1).nonce, 'n1x');          // the refreshed value was used
  const r = await t.update_cart_item.execute({ line_key: 'k34', quantity: 0 });
  assert.equal(r.item_count, 0);
  assert.ok(store.calls.at(-1).path.endsWith('cart/remove-item'));
});

test('rate limits, cancellation, output budget and logging', async () => {
  let clock = 0;
  const log = [];
  const big = { platform: 'x', search: async () => Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, title: `Product number ${i} with a long title`, price: '1.00' })) };
  const t = byName(buildTools(big, { cart: false, readsPerMinute: 2, now: () => clock, onCall: (e) => log.push(e) }));
  const r = await t.search_products.execute({ query: 'a', limit: 10 });
  assert.ok(JSON.stringify(r).length <= BUDGET.output && r.truncated);
  await t.search_products.execute({ query: 'a' });
  assert.match((await t.search_products.execute({ query: 'a' })).error, /Too many/);
  clock = 61000;
  assert.ok(!(await t.search_products.execute({ query: 'a' })).error);
  const ac = new AbortController();
  ac.abort();
  assert.match((await t.search_products.execute({ query: 'a' }, { signal: ac.signal })).error, /Cancelled/);
  assert.deepEqual(log.map((x) => x.error ?? 'ok'), ['ok', 'ok', 'rate-limited', 'ok', 'cancelled']);
});

test('no WebMCP, unknown platform', async () => {
  assert.match((await registerStoreTools({ modelContext: null })).reason || '', /not available|Unknown/);
  const ctx = { registerTool: async () => {} };
  assert.match((await registerStoreTools({ modelContext: ctx })).reason, /Unknown store platform/);
});
