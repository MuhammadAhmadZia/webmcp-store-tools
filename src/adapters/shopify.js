// Shopify storefront Ajax API (no token needed, same origin): predictive search, product .js and cart.
// Endpoints and fields: shopify.dev/docs/api/ajax/reference (cart, product, predictive-search).
import { formatDecimal, formatMinor } from '../money.js';
import { plain } from '../text.js';

export function shopify({ fetch: f = globalThis.fetch, root, currency } = {}) {
  const base = () => {
    const r = root ?? globalThis.Shopify?.routes?.root ?? '/';   // locale-aware root, e.g. /fr/
    return r.endsWith('/') ? r : r + '/';
  };
  const cur = () => currency ?? globalThis.Shopify?.currency?.active ?? '';
  async function call(path, init) {
    const res = await f(base() + path, { credentials: 'same-origin', headers: { Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}) }, ...init });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(body.description || body.message || `Store returned ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return body;
  }
  const cartLines = (c) => ({
    items: (c.items || []).map((i) => ({ line_key: i.key, variant_id: i.variant_id, product: i.product_title, variant: i.variant_title || undefined,
      quantity: i.quantity, line_price: formatMinor(i.final_line_price ?? i.line_price, c.currency), url: i.url })),
    item_count: c.item_count, total: formatMinor(c.total_price, c.currency), currency: c.currency,
  });
  return {
    platform: 'shopify',
    async search({ query, limit }) {
      const q = new URLSearchParams({ q: query, 'resources[type]': 'product', 'resources[limit]': String(limit), 'resources[options][unavailable_products]': 'last' });
      const r = await call(`search/suggest.json?${q}`);
      return (r.resources?.results?.products || []).map((p) => ({
        id: p.handle, title: p.title, vendor: p.vendor || undefined, type: p.type || undefined, available: p.available,
        price: p.price_min && p.price_max && p.price_min !== p.price_max ? `${formatDecimal(p.price_min)} to ${formatDecimal(p.price_max, cur())}` : formatDecimal(p.price, cur()),
        url: p.url,
      }));
    },
    async product({ id }) {
      const p = await call(`products/${encodeURIComponent(id)}.js`);
      return {
        id: p.handle, title: p.title, vendor: p.vendor || undefined, type: p.type || undefined, available: p.available, url: p.url,
        description: plain(p.description, 400), options: (p.options || []).map((o) => (typeof o === 'string' ? o : o.name)),
        variants: (p.variants || []).slice(0, 30).map((v) => ({ variant_id: v.id, title: v.title, available: v.available, price: formatMinor(v.price, cur()), sku: v.sku || undefined })),
        variants_total: (p.variants || []).length,
      };
    },
    async cart() { return cartLines(await call('cart.js')); },
    async add({ variant_id, quantity }) {
      await call('cart/add.js', { method: 'POST', body: JSON.stringify({ items: [{ id: Number(variant_id), quantity }] }) });
      return cartLines(await call('cart.js'));
    },
    async update({ line_key, quantity }) {
      return cartLines(await call('cart/change.js', { method: 'POST', body: JSON.stringify({ id: line_key, quantity }) }));
    },
    checkoutUrl: () => base() + 'checkout',
    cartUrl: () => base() + 'cart',
  };
}
