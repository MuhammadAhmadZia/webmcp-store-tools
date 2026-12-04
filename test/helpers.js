// Fake Shopify and WooCommerce stores built from the documented response shapes, plus a jsdom page
// with the official W3C WebMCP polyfill installed.
import { JSDOM } from 'jsdom';

export async function page(url = 'https://shop.example/') {
  const dom = new JSDOM('<!doctype html><title>Shop</title>', { url });
  const w = dom.window;
  for (const k of ['window', 'document', 'Document', 'DOMException', 'EventTarget', 'Event', 'MessageEvent', 'MessageChannel', 'navigator', 'location', 'self', 'top', 'parent']) {
    if (w[k] !== undefined) Object.defineProperty(globalThis, k, { value: w[k], configurable: true, writable: true });
  }
  globalThis.isSecureContext = true;
  const { installWebMCP } = await import('@w3c/webmcp-polyfill');
  installWebMCP();
  return dom;
}

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

export function shopifyStore() {
  const calls = [];
  const cart = { items: [], currency: 'USD' };
  const product = { id: 1, title: 'Linen Shirt', handle: 'linen-shirt', description: '<p>Breathable <b>linen</b>.</p><script>alert(1)</script>', vendor: 'Acme', type: 'Shirts',
    available: true, url: '/products/linen-shirt', options: [{ name: 'Size', position: 1, values: ['S', 'M'] }],
    variants: [{ id: 111, title: 'S', available: true, price: 4500, sku: 'LS-S' }, { id: 112, title: 'M', available: false, price: 4500, sku: 'LS-M' }] };
  const totals = () => { cart.item_count = cart.items.reduce((a, i) => a + i.quantity, 0); cart.total_price = cart.items.reduce((a, i) => a + i.final_line_price, 0); return cart; };
  const fetch = async (url, init = {}) => {
    const u = new URL(url, 'https://shop.example');
    calls.push({ path: u.pathname + u.search, method: init.method || 'GET', body: init.body });
    if (u.pathname.endsWith('/search/suggest.json')) {
      return json({ resources: { results: { products: [{ id: 1, title: 'Linen Shirt', handle: 'linen-shirt', url: '/products/linen-shirt', price: '45.00', price_min: '45.00', price_max: '45.00', available: true, vendor: 'Acme', type: 'Shirts' }] } } });
    }
    if (u.pathname.endsWith('/products/linen-shirt.js')) return json(product);
    if (u.pathname.match(/\/products\/.+\.js$/)) return json({ status: 404, message: 'Not found', description: 'Product not found' }, 404);
    if (u.pathname.endsWith('/cart.js')) return json(totals());
    if (u.pathname.endsWith('/cart/add.js')) {
      const { items } = JSON.parse(init.body);
      const v = product.variants.find((x) => x.id === items[0].id);
      if (!v || !v.available) return json({ status: 422, message: 'Cart Error', description: 'The product is already sold out.' }, 422);
      cart.items.push({ key: `${v.id}:abc`, variant_id: v.id, product_title: product.title, variant_title: v.title, quantity: items[0].quantity, final_line_price: v.price * items[0].quantity, url: product.url });
      return json({ items: cart.items });
    }
    if (u.pathname.endsWith('/cart/change.js')) {
      const { id, quantity } = JSON.parse(init.body);
      const line = cart.items.find((i) => i.key === id);
      if (!line) return json({ status: 400, message: 'no valid id or line parameter' }, 400);
      if (quantity === 0) cart.items = cart.items.filter((i) => i !== line); else { line.quantity = quantity; line.final_line_price = 4500 * quantity; }
      return json(totals());
    }
    return json({}, 404);
  };
  return { fetch, calls, cart };
}

export function wooStore() {
  const calls = [];
  let nonce = 'n1';
  const items = [];
  const prices = (p) => ({ price: p, regular_price: p, sale_price: p, currency_code: 'EUR', currency_minor_unit: 2 });
  const cart = () => ({ items, items_count: items.reduce((a, i) => a + i.quantity, 0), totals: { total_price: String(items.reduce((a, i) => a + i.quantity * 1105, 0)), currency_code: 'EUR', currency_minor_unit: 2 } });
  const fetch = async (url, init = {}) => {
    const u = new URL(url, 'https://woo.example');
    calls.push({ path: u.pathname + u.search, method: init.method || 'GET', nonce: init.headers?.Nonce, body: init.body });
    const p = u.pathname.replace('/wp-json/wc/store/v1/', '');
    if (p === 'products') return json([{ id: 34, name: 'Beanie &amp; Scarf', permalink: 'https://woo.example/p/beanie', is_in_stock: true, type: 'simple', prices: prices('1105') }]);
    if (p === 'products/34') return json({ id: 34, name: 'Beanie', permalink: 'https://woo.example/p/beanie', is_in_stock: true, type: 'simple', prices: prices('1105'), short_description: '<p>Warm.</p>', variations: [] });
    if (p === 'cart' && (init.method || 'GET') === 'GET') return json(cart(), 200, { Nonce: nonce });
    if (p.startsWith('cart/')) {
      if (init.headers?.Nonce !== nonce) return json({ code: 'woocommerce_rest_missing_nonce', message: 'Missing the Nonce header.' }, 401);
      nonce = nonce + 'x';
      const b = JSON.parse(init.body);
      if (p === 'cart/add-item') items.push({ key: 'k34', id: b.id, name: 'Beanie', quantity: b.quantity, permalink: 'https://woo.example/p/beanie', totals: { line_total: String(1105 * b.quantity), currency_code: 'EUR', currency_minor_unit: 2 } });
      if (p === 'cart/update-item') items.find((i) => i.key === b.key).quantity = b.quantity;
      if (p === 'cart/remove-item') items.splice(items.findIndex((i) => i.key === b.key), 1);
      return json(cart(), 201, { Nonce: nonce });
    }
    return json({ message: 'nope' }, 404);
  };
  return { fetch, calls };
}

// A token in Chrome's layout: version, 64-byte signature, 4-byte length, JSON payload.
export function makeToken(payload, version = 3) {
  const body = Buffer.from(JSON.stringify(payload));
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  return Buffer.concat([Buffer.from([version]), Buffer.alloc(64, 7), len, body]).toString('base64');
}
