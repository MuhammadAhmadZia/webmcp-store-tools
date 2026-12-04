# Changelog

## 0.1.0 (unreleased)

- First release: WebMCP store tools for Shopify (storefront Ajax API, locale-aware) and WooCommerce (Store API with refreshed Nonce header), or any platform through an adapter: search, product details, policies, optional reviews (untrusted content), cart view and changes, and a checkout link that never places an order. Input validation against each tool's schema, Chrome character budgets, output trimming, plain-text product descriptions, read and write rate limits, an onCall hook, registration on `document.modelContext` with an AbortSignal (falls back to `navigator.modelContext` and `unregisterTool`). Drop-in `auto.js` for themes. `check`, `lint`, `tools` and `snippet` commands: lints imperative tools and declarative forms against the WebMCP draft's security section and Chrome's secure-tools guidance, decodes origin-trial tokens, reads Permissions-Policy. Tested with the official W3C polyfill in jsdom.
