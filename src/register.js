// Register tools with the browser. The WebMCP draft puts the API on document.modelContext (moved from
// navigator.modelContext in July 2026; Chrome 150 deprecated the old place but the origin trial still
// serves it). Registration returns a promise; tools are removed by aborting the signal passed in.
import { buildTools } from './tools.js';
import { shopify } from './adapters/shopify.js';
import { woocommerce } from './adapters/woocommerce.js';

export function modelContext(doc = globalThis.document, nav = globalThis.navigator) {
  return doc?.modelContext ?? nav?.modelContext ?? null;
}

export function detectPlatform(g = globalThis) {
  if (g.Shopify?.shop || g.Shopify?.routes) return 'shopify';
  if (g.wcSettings || g.woocommerce_params || g.wc_add_to_cart_params || g.wcBlocksMiddlewareConfig) return 'woocommerce';
  return null;
}

export async function registerStoreTools(options = {}) {
  const ctx = 'modelContext' in options ? options.modelContext : modelContext();
  if (!ctx) return { registered: [], unregister() {}, reason: 'WebMCP is not available in this browser (no document.modelContext).' };
  let adapter = options.adapter;
  if (!adapter) {
    const platform = options.platform ?? detectPlatform();
    if (platform === 'shopify') adapter = shopify(options.shopify);
    else if (platform === 'woocommerce') adapter = woocommerce(options.woocommerce);
    else return { registered: [], unregister() {}, reason: 'Unknown store platform: pass { platform } or { adapter }.' };
  }
  const controller = new AbortController();
  const registered = [];
  const failed = [];
  for (const tool of buildTools(adapter, options)) {
    try {
      if (typeof ctx.registerTool !== 'function') throw new Error('registerTool is missing');
      // exposedTo is left empty on purpose: tools stay private to agents for this page (Chrome's advice).
      await ctx.registerTool(tool, { signal: controller.signal });
      registered.push(tool.name);
    } catch (e) {
      failed.push({ tool: tool.name, error: String(e?.message || e) });
    }
  }
  const unregister = () => {
    controller.abort();
    // Early Chrome origin-trial builds used unregisterTool(name) instead of an AbortSignal.
    if (typeof ctx.unregisterTool === 'function') for (const n of registered) { try { ctx.unregisterTool(n); } catch { /* already gone */ } }
  };
  return { registered, failed, platform: adapter.platform, unregister };
}
