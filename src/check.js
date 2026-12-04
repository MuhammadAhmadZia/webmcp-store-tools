// Check a live page (or saved HTML) for WebMCP readiness and safety: declarative tool forms, origin-trial
// tokens, the Permissions-Policy "tools" feature, the platform, and the page's own script hints.
import { lintHtml, declarativeTools } from './lint.js';
import { checkToken, decodeOriginTrialToken } from './origin-trial.js';

export function analyze({ html = '', headers = {}, url = null, now = Date.now() }) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const findings = [];
  const add = (level, rule, message) => findings.push({ level, rule, tool: null, message });

  const platform = /cdn\.shopify\.com|Shopify\.shop\s*=|shopify-section/i.test(html) ? 'shopify'
    : /wp-content\/plugins\/woocommerce|woocommerce-(page|cart|checkout)|wc-block/i.test(html) ? 'woocommerce' : null;

  if (url && !url.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(url)) add('error', 'not-secure', 'WebMCP only works in secure contexts: serve the page over HTTPS.');

  const tokens = [];
  for (const m of html.matchAll(/<meta\b[^>]*http-equiv\s*=\s*["']?origin-trial["']?[^>]*>/gi)) {
    const c = m[0].match(/content\s*=\s*["']([^"']+)["']/i);
    if (c) tokens.push({ where: 'meta tag', raw: c[1] });
  }
  for (const raw of (h['origin-trial'] || '').split(',').map((s) => s.trim()).filter(Boolean)) tokens.push({ where: 'Origin-Trial header', raw });
  const decoded = tokens.map((t) => ({ ...t, token: decodeOriginTrialToken(t.raw) }));
  const webmcpTokens = decoded.filter((t) => /mcp/i.test(t.token?.feature || ''));
  for (const t of decoded) {
    if (!t.token) add('warning', 'token-unreadable', `An origin-trial token in the ${t.where} cannot be decoded.`);
    else if (/mcp/i.test(t.token.feature)) for (const i of checkToken(t.token, url, now)) add('error', 'token-invalid', `WebMCP origin-trial token (${t.where}): ${i}`);
  }

  const pp = h['permissions-policy'] || '';
  const ppTools = pp.match(/(?:^|,)\s*tools\s*=\s*(\([^)]*\)|\*|[^,]+)/i);
  const usesWebMCP = /modelContext|webmcp|toolname\s*=/i.test(html) || webmcpTokens.length > 0;
  const forms = declarativeTools(html);
  if (ppTools && /^\(\s*\)$/.test(ppTools[1].trim()) && usesWebMCP) add('error', 'policy-blocks', 'Permissions-Policy has tools=(), which disables WebMCP, but the page tries to use it.');
  if (!usesWebMCP && !ppTools) add('info', 'policy-hardening', 'This page does not use WebMCP. If it never should (for example checkout or account pages), send Permissions-Policy: tools=() so injected or third-party scripts cannot register tools (WebMCP draft mitigation).');
  if (usesWebMCP && webmcpTokens.length === 0) add('info', 'no-token', 'No WebMCP origin-trial token found. Chrome exposes WebMCP to visitors only with a token for your origin (or a local testing flag); other browsers and agents may differ.');
  if (/webmcp-polyfill/i.test(html)) add('info', 'polyfill', 'The WebMCP polyfill is loaded. It lets pages register tools but does not connect them to a browser agent by itself.');
  findings.push(...lintHtml(html));
  return { url, platform, uses_webmcp: usesWebMCP, declarative_tools: forms.map((t) => t.name), origin_trial_tokens: decoded.map((t) => ({ where: t.where, ...(t.token || { unreadable: true }) })),
    permissions_policy_tools: ppTools ? ppTools[1].trim() : null, findings };
}

export async function checkUrl(url, { fetch: f = globalThis.fetch, now } = {}) {
  const res = await f(url, { redirect: 'follow', headers: { 'User-Agent': 'webmcp-store-tools-check/0.1 (+https://www.ahmadzia.com/tools/webmcp-store-tools)', Accept: 'text/html' } });
  const html = await res.text();
  const headers = {};
  res.headers.forEach((v, k) => { headers[k] = v; });
  return analyze({ html, headers, url: res.url || url, now });
}
