---
name: webmcp-store-tools
description: "Adds safe WebMCP tools to a Shopify or WooCommerce store so browser AI agents can search, compare and fill the cart, and audits WebMCP tools for poisoning and data leaks. For agent-ready stores."
license: MIT
metadata:
  author: Ahmad Zia (https://www.ahmadzia.com)
  version: "0.1.0"
  companion-package: webmcp-store-tools
---

# Make a store usable by browser AI agents, safely

WebMCP (a W3C Community Group draft, Chrome origin trial from Chrome 149) lets a page register tools that agents in the browser call directly. Done carelessly, it hands agents ambiguous buy buttons and asks them for the shopper's personal data. Follow these steps.

## Step 1: Find the platform and what already exists

Check whether the site is Shopify, WooCommerce or custom, and whether it already registers tools (search the code for `modelContext`, `registerTool`, `toolname`).

```bash
npx webmcp-store-tools check https://STORE
```

## Step 2: Decide the tools with the user

Default set: search, product details, policies, view cart, add to cart, change quantity, open checkout. Never add a tool that places orders or takes payment unless the user insists, and then only with `consequentialHint: true`. Ask the user for their real shipping and returns text; do not invent policies.

## Step 3: Install

For Shopify or WooCommerce, print and adapt the snippet (`npx webmcp-store-tools snippet --platform shopify`) and add it before `</body>` in the theme. For custom stores, write an adapter with `search`, `product`, `cart`, `add`, `update`, `checkoutUrl` and call `registerStoreTools({ adapter })`. Tell the user to register the domain for the WebMCP origin trial and add the token meta tag; for local testing use `chrome://flags/#enable-webmcp-testing`.

## Step 4: Audit every tool, including the site's own

```bash
npx webmcp-store-tools lint tools.json
```

Fix all errors: instruction-like text in descriptions, wrong `readOnlyHint`, buying tools without `consequentialHint`, user-written content without `untrustedContentHint`, parameters that ask for personal data, unbounded strings, `exposedTo: ["*"]`, `toolautosubmit` on forms that buy or post, and forms with passwords or card fields. On pages that must never expose tools (checkout, account), recommend `Permissions-Policy: tools=()`.

## Step 5: Test in the browser

Open DevTools, Application, WebMCP, run each tool with good and bad inputs, and confirm the cart changes and that checkout only opens the page. Remove the tools (`unregister()`) if anything misbehaves.
