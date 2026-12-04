// WooCommerce Store API (wc/store/v1): public product endpoints, and cart writes with the `Nonce`
// header, refreshed from each response (docs/apis/store-api/nonce-tokens.md in the WooCommerce repo).
import { formatMinor } from '../money.js';
import { plain } from '../text.js';

export function woocommerce({ fetch: f = globalThis.fetch, root = '/wp-json/wc/store/v1/', nonce, checkoutPath = '/checkout/', cartPath = '/cart/' } = {}) {
  let token = nonce ?? globalThis.wcBlocksMiddlewareConfig?.storeApiNonce ?? globalThis.wcStoreApiSettings?.nonce ?? null;
  const base = root.endsWith('/') ? root : root + '/';
  async function call(path, init = {}) {
    const headers = { Accept: 'application/json' };
    if (init.body) headers['Content-Type'] = 'application/json';
    if (init.method === 'POST' && token) headers.Nonce = token;
    const res = await f(base + path, { credentials: 'same-origin', ...init, headers });
    const fresh = res.headers?.get?.('Nonce');
    if (fresh) token = fresh;
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(plain(body.message, 200) || `Store returned ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return body;
  }
  const price = (prices) => prices ? formatMinor(prices.price, prices.currency_code, prices.currency_minor_unit ?? 2) : null;
  const cartLines = (c) => ({
    items: (c.items || []).map((i) => ({ line_key: i.key, variant_id: i.id, product: plain(i.name, 120), quantity: i.quantity,
      line_price: i.totals ? formatMinor(i.totals.line_total, i.totals.currency_code, i.totals.currency_minor_unit ?? 2) : null, url: i.permalink })),
    item_count: c.items_count, total: c.totals ? formatMinor(c.totals.total_price, c.totals.currency_code, c.totals.currency_minor_unit ?? 2) : null,
    currency: c.totals?.currency_code,
  });
  async function ensureNonce() { if (!token) await call('cart'); }
  return {
    platform: 'woocommerce',
    async search({ query, limit }) {
      const q = new URLSearchParams({ search: query, per_page: String(limit) });
      const r = await call(`products?${q}`);
      return (r || []).map((p) => ({ id: String(p.id), title: plain(p.name, 120), available: p.is_in_stock ?? p.is_purchasable, price: price(p.prices), url: p.permalink, type: p.type }));
    },
    async product({ id }) {
      const path = /^\d+$/.test(id) ? `products/${id}` : `products/${encodeURIComponent(id)}`;
      const p = await call(path);
      return {
        id: String(p.id), title: plain(p.name, 120), available: p.is_in_stock, url: p.permalink, price: price(p.prices),
        description: plain(p.short_description || p.description, 400), type: p.type,
        variants: (p.variations || []).slice(0, 30).map((v) => ({ variant_id: v.id, title: (v.attributes || []).map((a) => `${a.name}: ${a.value}`).join(', ') })),
        variants_total: (p.variations || []).length,
        note: p.type === 'variable' ? 'Add a variation (variant_id), not the parent product.' : undefined,
      };
    },
    async cart() { return cartLines(await call('cart')); },
    async add({ variant_id, quantity }) {
      await ensureNonce();
      return cartLines(await call('cart/add-item', { method: 'POST', body: JSON.stringify({ id: Number(variant_id), quantity }) }));
    },
    async update({ line_key, quantity }) {
      await ensureNonce();
      if (quantity === 0) return cartLines(await call('cart/remove-item', { method: 'POST', body: JSON.stringify({ key: line_key }) }));
      return cartLines(await call('cart/update-item', { method: 'POST', body: JSON.stringify({ key: line_key, quantity }) }));
    },
    checkoutUrl: () => checkoutPath,
    cartUrl: () => cartPath,
  };
}
