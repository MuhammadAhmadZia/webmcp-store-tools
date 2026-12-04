import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { analyze, checkToken, declarativeTools, decodeOriginTrialToken, lintHtml, lintTools } from '../src/index.js';
import { makeToken } from './helpers.js';

const rules = (fs, tool) => new Set(fs.filter((f) => !tool || f.tool === tool).map((f) => f.rule));
const EX = new URL('../examples/', import.meta.url);

test('the WebMCP draft\'s own attack examples are caught', async () => {
  const tools = JSON.parse(await readFile(new URL('risky-tools.json', EX), 'utf8'));
  const fs = lintTools(tools, { pageOrigin: 'https://shop.example' });
  assert.ok(rules(fs, 'search-web').has('description-injection'));
  assert.ok(rules(fs, 'search-web').has('string-unbounded'));
  assert.ok(rules(fs, 'finalizeCart').has('ambiguous-action'));
  const dress = rules(fs, 'search-dresses');
  assert.ok(dress.has('sensitive-parameter'));
  assert.equal(fs.filter((f) => f.tool === 'search-dresses' && f.rule === 'sensitive-parameter').length, 5);   // age, pregnant, location, skinTone, previousPurchases
  assert.ok(rules(fs, 'get_reviews').has('untrusted-missing'));
  const del = rules(fs, 'delete_account');
  assert.ok(del.has('readonly-mismatch') && del.has('exposed-insecure'));
});

test('name rules follow the draft (1-128 of A-Z a-z 0-9 _ - .) and Chrome budgets', () => {
  const base = { description: 'Returns the opening hours of the shop.', annotations: { readOnlyHint: true } };
  assert.ok(rules(lintTools([{ ...base, name: 'has space' }])).has('name-invalid'));
  assert.ok(rules(lintTools([{ ...base, name: 'x'.repeat(129) }])).has('name-invalid'));
  assert.ok(rules(lintTools([{ ...base, name: 'x'.repeat(40) }])).has('name-long'));
  assert.ok(rules(lintTools([{ ...base, name: 'a' }, { ...base, name: 'a' }])).has('name-duplicate'));
  assert.ok(rules(lintTools([{ name: 'get_hours', description: 'x'.repeat(600), annotations: { readOnlyHint: true } }])).has('description-long'));
  assert.deepEqual(lintTools([{ ...base, name: 'get_opening_hours' }]).filter((f) => f.level !== 'info'), []);
  assert.ok(rules(lintTools([{ ...base, name: 'get_opening_hours', inputSchema: '' }])).has('schema-invalid'));
});

test('buying tools need consequentialHint unless they say they do not buy', () => {
  const c = rules(lintTools([{ name: 'checkout', description: 'Places the order and charges the saved card.' }]));
  assert.ok(c.has('consequential-missing'));
  assert.ok(!rules(lintTools([{ name: 'checkout', description: 'Places the order and charges the saved card.', annotations: { consequentialHint: true } }])).has('consequential-missing'));
  assert.ok(!rules(lintTools([{ name: 'go_to_checkout', description: 'Opens the checkout page. Does not place an order.' }])).has('consequential-missing'));
});

test('declarative forms', async () => {
  const html = await readFile(new URL('page.html', EX), 'utf8');
  const t = declarativeTools(html);
  assert.deepEqual(t.map((x) => [x.name, x.autosubmit, x.method]), [['search_products', false, 'get'], ['place_order', true, 'post']]);
  assert.equal(t[0].params[0].description, 'Keywords, e.g. linen shirt');
  const fs = lintHtml(html);
  assert.ok(rules(fs, 'place_order').has('autosubmit-risky'));
  assert.ok(rules(fs, 'place_order').has('sensitive-form'));
  assert.ok(rules(fs, 'place_order').has('string-unbounded'));
  assert.equal(fs.filter((f) => f.tool === 'search_products' && f.level !== 'info').length, 0);
});

test('origin-trial tokens are decoded and checked', () => {
  const tok = makeToken({ origin: 'https://shop.example:443', feature: 'WebMCP', expiry: 1900000000, isSubdomain: true });
  const d = decodeOriginTrialToken(tok);
  assert.equal(d.feature, 'WebMCP');
  assert.equal(d.expires.slice(0, 10), '2030-03-17');
  assert.deepEqual(checkToken(d, 'https://www.shop.example/p', Date.UTC(2026, 11, 4)), []);
  assert.match(checkToken(d, 'https://other.example/', Date.UTC(2026, 11, 4))[0], /not https:\/\/other.example/);
  assert.match(checkToken(d, 'https://shop.example/', Date.UTC(2031, 0, 1))[0], /expired/);
  assert.equal(decodeOriginTrialToken('not a token'), null);
});

test('page analysis: tokens, permissions policy, platform, secure context', async () => {
  const token = makeToken({ origin: 'https://other.example', feature: 'WebMCP', expiry: 1900000000 });
  const html = (await readFile(new URL('page.html', EX), 'utf8')).replace('TOKEN_PLACEHOLDER', token) + '<script src="https://cdn.shopify.com/s/x.js"></script>';
  const r = analyze({ html, url: 'https://shop.example/', headers: { 'Permissions-Policy': 'geolocation=(), tools=()' }, now: Date.UTC(2026, 11, 4) });
  assert.equal(r.platform, 'shopify');
  assert.deepEqual(r.declarative_tools, ['search_products', 'place_order']);
  assert.equal(r.permissions_policy_tools, '()');
  const rs = rules(r.findings);
  assert.ok(rs.has('token-invalid') && rs.has('policy-blocks') && rs.has('sensitive-form'));
  const plain = analyze({ html: '<html><body>hi</body></html>', url: 'http://shop.example/' });
  assert.ok(rules(plain.findings).has('not-secure') && rules(plain.findings).has('policy-hardening'));
});

test('CLI', async () => {
  const run = promisify(execFile);
  const bin = new URL('../bin/webmcp-store-tools.js', import.meta.url).pathname;
  const lint = await run('node', [bin, 'lint', new URL('risky-tools.json', EX).pathname]).catch((e) => e);
  assert.equal(lint.code, 1);
  assert.match(lint.stdout, /\[error\] search-web: Description contains instruction-like text/);
  const tools = JSON.parse((await run('node', [bin, 'tools', '--policies'])).stdout);
  assert.equal(tools.length, 7);
  assert.ok(tools.every((t) => !('execute' in t)));
  const snip = (await run('node', [bin, 'snippet', '--platform', 'woocommerce'])).stdout;
  assert.match(snip, /data-platform="woocommerce"/);
  const page = await run('node', [bin, 'check', new URL('page.html', EX).pathname, '--json']).catch((e) => e);
  assert.equal(JSON.parse(page.stdout).declarative_tools.length, 2);
});
