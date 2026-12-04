#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { analyze, buildTools, checkUrl, lintTools } from '../src/index.js';

const HELP = `webmcp-store-tools: WebMCP tools for online stores, and a checker for WebMCP pages

Usage:
  webmcp-store-tools check <url | page.html> [--json]   Check a page: declarative tool forms, origin-trial token, Permissions-Policy
  webmcp-store-tools lint <tools.json> [--json]         Lint tool definitions (a JSON array of { name, description, inputSchema, annotations })
  webmcp-store-tools tools [--max-quantity N] [--policies] [--reviews]   Print the tool definitions this package registers
  webmcp-store-tools snippet [--platform shopify|woocommerce]           Print the install snippet for your theme

Exit code 1 when errors are found.`;

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const cmd = args[0];

function print(findings, json, extra) {
  if (json) { console.log(JSON.stringify({ ...extra, findings }, null, 2)); return; }
  const order = { error: 0, warning: 1, info: 2 };
  for (const x of [...findings].sort((a, b) => order[a.level] - order[b.level])) console.log(`[${x.level}] ${x.tool ? x.tool + ': ' : ''}${x.message}`);
  const n = (l) => findings.filter((x) => x.level === l).length;
  console.log(`\n${n('error')} error(s), ${n('warning')} warning(s), ${n('info')} note(s)`);
}

try {
  if (cmd === 'check' && args[1]) {
    const target = args[1];
    const r = /^https?:\/\//.test(target) ? await checkUrl(target) : analyze({ html: await readFile(target, 'utf8'), url: opt('--url', null) });
    if (!flag('--json')) {
      console.log(`${r.url || target}`);
      console.log(`  platform: ${r.platform || 'not detected'}; uses WebMCP: ${r.uses_webmcp ? 'yes' : 'no'}; declarative tools: ${r.declarative_tools.join(', ') || 'none'}`);
      for (const t of r.origin_trial_tokens) console.log(`  origin trial (${t.where}): ${t.unreadable ? 'unreadable' : `${t.feature} for ${t.origin}, expires ${String(t.expires).slice(0, 10)}`}`);
      console.log(`  Permissions-Policy tools: ${r.permissions_policy_tools ?? 'not set'}\n`);
    }
    const { findings, ...rest } = r;
    print(findings, flag('--json'), rest);
    process.exitCode = findings.some((x) => x.level === 'error') ? 1 : 0;
  } else if (cmd === 'lint' && args[1]) {
    const tools = JSON.parse(await readFile(args[1], 'utf8'));
    const findings = lintTools(Array.isArray(tools) ? tools : tools.tools || []);
    print(findings, flag('--json'), { file: args[1] });
    process.exitCode = findings.some((x) => x.level === 'error') ? 1 : 0;
  } else if (cmd === 'tools') {
    const fake = { platform: 'any', search: async () => [], product: async () => ({}), cart: async () => ({}), add: async () => ({}), update: async () => ({}), checkoutUrl: () => '/checkout' };
    const tools = buildTools(fake, { maxQuantity: Number(opt('--max-quantity', 10)), policies: flag('--policies') ? { shipping: 'x', returns: 'x' } : null, reviews: flag('--reviews') ? async () => [] : null });
    console.log(JSON.stringify(tools.map(({ execute, ...t }) => t), null, 2));
  } else if (cmd === 'snippet') {
    const p = opt('--platform', 'shopify');
    const where = p === 'woocommerce' ? 'your theme footer (Appearance > Theme File Editor > footer.php, or a code-snippets plugin), before </body>' : 'layout/theme.liquid, just before </body>';
    console.log(`<!-- Add to ${where}. Tools appear only in browsers with WebMCP (Chrome origin trial). -->
<!-- Optional: <meta http-equiv="origin-trial" content="YOUR_WEBMCP_TOKEN"> in <head> -->
<script type="module"
  src="https://cdn.jsdelivr.net/npm/webmcp-store-tools@0.1/src/auto.js"
  data-platform="${p}"
  data-max-quantity="5"
  data-shipping="Free shipping over 50 USD. Orders ship in 1-2 business days."
  data-returns="30-day returns on unused items. See /policies/refund-policy."></script>`);
  } else {
    console.log(HELP);
    process.exitCode = cmd && cmd !== '--help' && cmd !== '-h' ? 2 : 0;
  }
} catch (e) {
  console.error(`error: ${e.message}`);
  process.exitCode = 2;
}
