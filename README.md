# webmcp-store-tools

<!-- badges -->
[![npm](https://img.shields.io/npm/v/webmcp-store-tools?color=3a7a4e&label=npm)](https://www.npmjs.com/package/webmcp-store-tools) [![CI](https://github.com/MuhammadAhmadZia/webmcp-store-tools/actions/workflows/ci.yml/badge.svg)](https://github.com/MuhammadAhmadZia/webmcp-store-tools/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-0d2018)](LICENSE) [![Agent skill](https://img.shields.io/badge/agent%20skill-webmcp--store--tools-c5dfc9)](skills/webmcp-store-tools/SKILL.md) [![Guide](https://img.shields.io/badge/guide-ahmadzia.com-3a7a4e)](https://www.ahmadzia.com/tools/webmcp-store-tools)

**Let AI agents in the browser shop your store through proper tools instead of guessing at buttons, safely. Ready WebMCP tools for Shopify and WooCommerce, plus a checker for any page that uses WebMCP.**

```bash
npm install webmcp-store-tools
```

[WebMCP](https://webmachinelearning.github.io/webmcp/) is a draft web standard from the W3C Web Machine Learning Community Group. A page registers "tools" (named functions with a description and a JSON Schema) on `document.modelContext`, and an AI agent in the browser calls them instead of reading screenshots and clicking. Chrome runs it as an origin trial from Chrome 149, Edge from Edge 150, and the spec's implementation list (checked 4 Dec 2026) also names ChatGPT Desktop and Brave's Leo (from Brave 1.102, expected in January 2027). It is still a draft and still changing.

The risk is real too. The draft itself describes tool poisoning, tools that say "finalize cart" but buy, and tools that ask agents for personal data. This package gives a store a small set of tools that are useful and hard to misuse, and a checker that finds those problems in any WebMCP page.

## What the store tools do

| Tool | What it does | Annotations |
|---|---|---|
| `search_products` | Keyword search of the catalog (up to 10 results) | readOnlyHint |
| `get_product` | Details and variants with `variant_id`, price, availability | readOnlyHint |
| `get_store_policies` | Your shipping, returns and other policies, as you wrote them (optional) | readOnlyHint |
| `get_product_reviews` | Reviews from your own function (optional) | readOnlyHint, **untrustedContentHint** |
| `view_cart` | Cart lines and total | readOnlyHint |
| `add_to_cart` | Adds a variant, quantity 1 to 10 by default | changes the cart |
| `update_cart_item` | Sets a line's quantity, 0 removes it | changes the cart |
| `go_to_checkout` | Opens the checkout page for the shopper to finish | does not buy |

There is **no tool that places an order or takes payment.** The shopper always completes checkout themselves.

Built in, following the draft and Chrome's [secure tools guidance](https://developer.chrome.com/docs/ai/webmcp/secure-tools):

- Every input is checked against the tool's own schema before the store is called (types, lengths, ranges, patterns, no extra fields). Agents can send anything.
- Names, descriptions and parameter descriptions stay within Chrome's recommended budgets (about 30, 500 and 150 characters), and outputs are trimmed to about 1,500 characters.
- Merchant HTML is turned into short plain text, so scripts and markup never reach the agent.
- Rate limits: 60 reads and 15 cart changes per minute by default, so a looping agent cannot hammer your cart.
- Tools are not shared with other origins (`exposedTo` is left empty), and are removed with `unregister()`.
- An optional `onCall` hook reports every call (tool, success, error, time) to your analytics.

Shopify uses the storefront Ajax API (`search/suggest.json`, `products/{handle}.js`, `cart.js`, `cart/add.js`, `cart/change.js`) with locale-aware URLs from `Shopify.routes.root`. WooCommerce uses the Store API (`/wp-json/wc/store/v1/`) with the `Nonce` header, refreshed from each response as the WooCommerce docs describe. Any other platform works with your own adapter.

## Install on your store

**Step 1. Get an origin trial token (Chrome).** Register your domain for the WebMCP origin trial in the Chrome origin trials console and copy the token. Add it to the page `<head>`:

```html
<meta http-equiv="origin-trial" content="YOUR_TOKEN">
```

For local testing instead, turn on `chrome://flags/#enable-webmcp-testing`.

**Step 2. Add the script.** Print the snippet for your platform:

```bash
npx webmcp-store-tools snippet --platform shopify
```

On Shopify, paste it into `layout/theme.liquid` just before `</body>`. On WooCommerce, add it to your theme footer or with a code-snippets plugin. Edit the `data-shipping` and `data-returns` text to match your real policies, or remove them.

**Step 3. Check it.**

```bash
npx webmcp-store-tools check https://your-store.com
```

Then open Chrome DevTools, Application panel, WebMCP, to see and run the tools.

### From your own code

```js
import { registerStoreTools } from 'webmcp-store-tools';

const tools = await registerStoreTools({
  platform: 'shopify',                    // or 'woocommerce'; detected when omitted
  maxQuantity: 5,
  policies: { shipping: 'Ships in 1-2 days.', returns: '30-day returns on unused items.' },
  reviews: async (id, limit) => fetchMyReviews(id, limit),   // optional
  onCall: (e) => console.log('agent used', e.tool, e.ok),
});
// tools.registered -> ['search_products', ...]; tools.unregister() removes them all
```

## Check any WebMCP page or tool list

```bash
npx webmcp-store-tools check https://example.com          # a live page
npx webmcp-store-tools check page.html --url https://example.com
npx webmcp-store-tools lint tools.json                     # tool definitions you export as JSON
```

`check` reads the declarative tool forms (`toolname`, `tooldescription`, `toolparamdescription`, `toolautosubmit`), decodes origin-trial tokens (feature, origin, expiry; the signature is not verified), and reads the `Permissions-Policy` header. `lint` and `check` report:

| Finding | Why |
|---|---|
| Instruction-like text in descriptions ("ignore previous instructions", `<important>`) | Tool poisoning, the first attack in the draft's security section |
| Names outside 1 to 128 characters of letters, digits, `_ - .`, or duplicate names | `registerTool` rejects them |
| `readOnlyHint` on a tool whose name says it changes something | Lets agents skip confirmation |
| Purchase, payment, booking or deletion tools without `consequentialHint` | The browser or agent cannot know to ask the user first |
| `finalize`, `complete`, `confirm`, `submit` without saying what happens | The draft's `finalizeCart` example |
| Reviews, comments or messages without `untrustedContentHint` | User-written text can carry injected instructions |
| Parameters asking for age, location, health, history and similar | The draft's over-parameterization attack: agents fill them from what they know about the user |
| Strings without `maxLength`, numbers without bounds | The draft's input-length mitigation |
| Over-long names and descriptions | Chrome's budgets |
| `exposedTo` with `*` or non-https origins | Tools should be private by default |
| `toolautosubmit` on forms that buy, book or post | The agent submits without the user checking |
| Forms with password or card fields exposed as tools | Never hand these to an agent |
| Expired tokens or tokens for another origin | The tools silently disappear |
| `tools=()` in Permissions-Policy on a page that uses WebMCP | The browser blocks the API |
| No WebMCP and no policy | Suggests `Permissions-Policy: tools=()` on pages that should never expose tools |

## Limits

- WebMCP is a Community Group draft. The API moved from `navigator.modelContext` to `document.modelContext` in July 2026; this package uses the new place and falls back to the old one.
- Tests run the tools through the official W3C polyfill (`@w3c/webmcp-polyfill`) in jsdom, against fake Shopify and WooCommerce stores built from the documented responses. Try it on a test store before going live.
- WooCommerce variable products: agents must add a variation id, not the parent product id; `get_product` lists the variations.
- The checker cannot see tools registered by JavaScript on a live page. Run `document.modelContext.getTools()` in the DevTools console, save the result as JSON, and use `lint`.

## Sustainable Development Goals

This tool supports **SDG target 8.3** (growth of micro, small and medium-sized enterprises): as more shopping starts in AI assistants, a small store can offer agents the same structured, safe access that large retailers build with their own teams, by adding one script tag.

What it does not do: it cannot make agents choose your store, and it cannot measure sales. Track agent use with the `onCall` hook and compare with your sales data.

## References

- W3C Web Machine Learning Community Group. *WebMCP*, Draft Community Group Report, https://webmachinelearning.github.io/webmcp/ (read from the spec source, 3 Dec 2026).
- Chrome for Developers. *Secure tools with WebMCP* and *WebMCP origin trial* (9 Jun 2026).
- Shopify. *Ajax API reference*: cart, product, predictive search.
- WooCommerce. *Store API*: products, cart, nonce tokens, rate limiting.

## License

MIT. Built by [Ahmad Zia](https://www.ahmadzia.com).

<!-- ahmadzia-links -->
## Guide, help and author

- **Full guide with examples and FAQs:** [www.ahmadzia.com/tools/webmcp-store-tools](https://www.ahmadzia.com/tools/webmcp-store-tools)
- **Background reading:** [WebMCP vs MCP for online stores](https://www.ahmadzia.com/blog/webmcp-vs-mcp-online-stores)
- **All 30 free tools and agent skills:** [ahmadzia.com/tools](https://www.ahmadzia.com/tools) · [ahmadzia.com/skills](https://www.ahmadzia.com/skills)
- **Want it set up, fixed or tuned for your store?** [Book a free call](https://www.ahmadzia.com/contact)

Built by **[Ahmad Zia](https://www.ahmadzia.com)** (Muhammad Ahmad Zia), an AI consultant for ecommerce since 2020 and green AI researcher at the University of Lahore. [Research](https://www.ahmadzia.com/research) · [Google Scholar](https://scholar.google.com/citations?user=sqjdX2EAAAAJ&hl=en) · [ORCID](https://orcid.org/0000-0002-3208-6246) · [LinkedIn](https://www.linkedin.com/in/muhammad-ahmadzia/) · [GitHub](https://github.com/MuhammadAhmadZia)
<!-- /ahmadzia-links -->

## More AI search and agent readiness tools

- [ai-ready-audit](https://github.com/MuhammadAhmadZia/ai-ready-audit): Check whether ChatGPT, Claude, Perplexity and Google AI can find and cite your site
- [ai-traffic-insights](https://github.com/MuhammadAhmadZia/ai-traffic-insights): See what ChatGPT, Claude and Perplexity actually do on your site, from your own logs
- [agentic-commerce-readiness](https://github.com/MuhammadAhmadZia/agentic-commerce-readiness): Get your store ready for ChatGPT shopping and AI shopping agents
- [astro-ai-ready](https://github.com/MuhammadAhmadZia/astro-ai-ready): Generate llms.txt and llms-full.txt for any Astro site on every build
- [astro-seo-check](https://github.com/MuhammadAhmadZia/astro-seo-check): Catch SEO mistakes in Astro and static sites at build time

All 30 tools and agent skills: [github.com/MuhammadAhmadZia](https://github.com/MuhammadAhmadZia) · [ahmadzia.com/tools](https://www.ahmadzia.com/tools)
