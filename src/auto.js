// Drop-in for a theme: <script type="module" src=".../webmcp-store-tools/src/auto.js" data-max-quantity="5"
//   data-shipping="..." data-returns="..."></script>
// Registers the store tools once the page has loaded, if the browser supports WebMCP.
import { registerStoreTools } from './register.js';

const el = document.currentScript || document.querySelector('script[src*="webmcp-store-tools"]');
const d = el?.dataset || {};
const policies = Object.fromEntries(['shipping', 'returns', 'payment', 'contact', 'warranty'].filter((k) => d[k]).map((k) => [k, d[k]]));
const start = () => registerStoreTools({
  platform: d.platform || undefined,
  maxQuantity: d.maxQuantity ? Number(d.maxQuantity) : undefined,
  cart: d.cart !== 'false',
  checkoutLink: d.checkoutLink !== 'false',
  policies: Object.keys(policies).length ? policies : null,
}).then((r) => { globalThis.__webmcpStoreTools = r; if (d.debug) console.info('[webmcp-store-tools]', r); });
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
