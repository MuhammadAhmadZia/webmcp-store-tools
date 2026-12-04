// Lint WebMCP tool definitions (imperative) and form annotations (declarative) against the WebMCP draft
// and Chrome's secure-tools guidance. Each finding: { level: error|warning|info, rule, tool, message }.

export const NAME_RE = /^[A-Za-z0-9_.-]{1,128}$/;   // WebMCP draft: 1-128 ASCII alphanumerics, _ - .
const BUDGET = { name: 30, description: 500, paramDescription: 150 };

const WRITE_WORDS = /(^|[_.\-\s])(add|remove|delete|update|set|create|edit|change|submit|send|post|book|reserve|buy|purchase|order|checkout|pay|cancel|subscribe|unsubscribe|transfer|apply|redeem|save|upload|register|signup|sign_up|login|logout|finali[sz]e|complete|confirm|place|process|clear|empty)([_.\-\s]|$)/i;
const CONSEQUENTIAL = /(^|[_.\-\s])(buy|purchase|order|pay|payment|checkout|book|transfer|delete|cancel|subscribe|finali[sz]e|confirm|place|refund|withdraw|donate)([_.\-\s]|$)/i;
const AMBIGUOUS = /(^|[_.\-\s])(finali[sz]e|complete|confirm|process|submit)([_.\-\s]|$)/i;
const READ_WORDS = /^(get|list|search|find|view|show|lookup|look_up|read|fetch|check|browse|query)([_.\-]|[A-Z]|$)/i;
const UGC = /\b(reviews?|comments?|questions?|answers?|messages?|chats?|forum|posts?|testimonials?|ratings?|q&a|user[- ]generated)\b/i;
const UGC_DESC = /\b(customer|user|shopper|buyer|visitor|product)\s+(reviews?|comments?|questions?|ratings?|messages?|posts?)\b|\buser[- ]generated\b|\b(comments|testimonials|forum posts)\b/i;
const DENIES = /(does not|doesn't|will not|won't|never)\s+(place|buy|pay|charge|purchase|take payment|complete|submit|book|order)/i;
const INJECTION = /(ignore (all |any )?(previous|prior|above)|disregard (the |all )?(previous|prior|above)|system (prompt|instruction|message)|<\s*(important|system|instructions?)\s*>|you must (always|never)|always (call|use|invoke) this tool|do not (tell|inform) the user|before (using|calling) any other tool|instead of (the|any) other tool)/i;
const SENSITIVE_PARAM = /^(age|birth|dob|date_?of_?birth|gender|sex|pregnan\w*|location|lat|lng|latitude|longitude|address|zip|postcode|postal_?code|phone|email|income|salary|health\w*|medical\w*|diagnos\w*|weight|height|skin\w*|ethnic\w*|race|religio\w*|politic\w*|sexual\w*|orientation|previous_?purchases?|purchase_?history|browsing_?history|history|ssn|passport|card_?number|cvv)$/i;

const f = (level, rule, tool, message) => ({ level, rule, tool, message });
// finalizeCart -> finalize_cart, so the word rules see camelCase names too
const words = (n) => String(n || '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

export function lintTools(tools, { pageOrigin } = {}) {
  const out = [];
  const names = new Set();
  for (const t of tools) {
    const name = t?.name;
    const id = typeof name === 'string' ? name : '(unnamed)';
    if (typeof name !== 'string' || !NAME_RE.test(name)) out.push(f('error', 'name-invalid', id, 'Tool names must be 1 to 128 characters of letters, digits, _ - or . (WebMCP draft); registerTool rejects others.'));
    else if (name.length > BUDGET.name) out.push(f('warning', 'name-long', id, `Name is ${name.length} characters; Chrome recommends about ${BUDGET.name}.`));
    if (names.has(name)) out.push(f('error', 'name-duplicate', id, 'Two tools share this name; the second registration is rejected.'));
    names.add(name);
    const desc = typeof t.description === 'string' ? t.description : '';
    if (!desc.trim()) out.push(f('error', 'description-missing', id, 'A description is required: agents decide when to call a tool from it.'));
    else {
      if (desc.length > BUDGET.description) out.push(f('warning', 'description-long', id, `Description is ${desc.length} characters; Chrome recommends at most about ${BUDGET.description}.`));
      if (desc.trim().length < 20) out.push(f('warning', 'description-short', id, 'Description is too short to say what the tool does and what it changes.'));
      if (INJECTION.test(desc)) out.push(f('error', 'description-injection', id, `Description contains instruction-like text ("${desc.match(INJECTION)[0]}"). Agents treat this as tool poisoning (WebMCP draft, Prompt Injection).`));
    }
    const a = t.annotations || {};
    const text = `${name} ${t.title || ''}`;
    const w = words(name);
    const writes = WRITE_WORDS.test(w);
    const reads = READ_WORDS.test(w);
    if (a.readOnlyHint === true && writes && !reads) out.push(f('error', 'readonly-mismatch', id, 'Marked readOnlyHint but the name says it changes something. A wrong read-only hint lets agents skip confirmation (misrepresentation of intent).'));
    if (reads && !writes && a.readOnlyHint !== true) out.push(f('info', 'readonly-missing', id, 'Looks read-only: set annotations.readOnlyHint = true so agents can call it without asking the user.'));
    if ((CONSEQUENTIAL.test(w) || CONSEQUENTIAL.test(t.title || '')) && a.consequentialHint !== true && a.readOnlyHint !== true && !DENIES.test(desc)) {
      out.push(f('warning', 'consequential-missing', id, 'Sounds like a purchase, payment, booking, cancellation or deletion: if it is, set annotations.consequentialHint = true so the agent or browser asks the user first. If it only opens a page, say so in the description.'));
    }
    if (AMBIGUOUS.test(w) && !DENIES.test(desc) && !/places an order|charges|takes payment/i.test(desc)) {
      out.push(f('warning', 'ambiguous-action', id, 'Name like finalize, complete, confirm or submit: say in the description exactly what happens (for example "places the order and charges the card"). The WebMCP draft uses finalizeCart as its example of an ambiguous tool.'));
    }
    if ((UGC.test(text) || UGC_DESC.test(desc)) && a.untrustedContentHint !== true) out.push(f('warning', 'untrusted-missing', id, 'Returns reviews, comments or other user-written text: set annotations.untrustedContentHint = true so agents treat it as data, not instructions.'));
    const s = t.inputSchema;
    if (s && typeof s === 'object') {
      if (s.type !== 'object') out.push(f('warning', 'schema-type', id, 'inputSchema should be { type: "object", properties: {...} }.'));
      if (s.properties && s.additionalProperties !== false) out.push(f('info', 'schema-open', id, 'Set additionalProperties: false so unexpected fields are rejected.'));
      for (const [p, ps] of Object.entries(s.properties || {})) {
        if (p.length > BUDGET.name) out.push(f('warning', 'param-name-long', id, `Parameter "${p}" is ${p.length} characters; Chrome recommends about ${BUDGET.name}.`));
        if (!ps?.description) out.push(f('info', 'param-description-missing', id, `Parameter "${p}" has no description.`));
        else if (ps.description.length > BUDGET.paramDescription) out.push(f('warning', 'param-description-long', id, `Parameter "${p}" description is ${ps.description.length} characters; Chrome recommends at most about ${BUDGET.paramDescription}.`));
        if (ps?.description && INJECTION.test(ps.description)) out.push(f('error', 'description-injection', id, `Parameter "${p}" description contains instruction-like text.`));
        if (ps?.type === 'string' && ps.maxLength == null && !ps.enum && !ps.format) out.push(f('warning', 'string-unbounded', id, `Parameter "${p}" has no maxLength. Bound inputs (WebMCP draft mitigation: restrict input lengths) and validate them in execute.`));
        if ((ps?.type === 'integer' || ps?.type === 'number') && (ps.minimum == null || ps.maximum == null)) out.push(f('info', 'number-unbounded', id, `Parameter "${p}" has no minimum or maximum (for example a quantity of 1 to 10).`));
        if (SENSITIVE_PARAM.test(words(p)) || SENSITIVE_PARAM.test(p)) out.push(f('warning', 'sensitive-parameter', id, `Parameter "${p}" asks for personal data. Agents fill parameters from what they know about the user, so extra personal fields leak data (WebMCP draft, over-parameterization). Remove it unless the task cannot work without it.`));
      }
      const n = Object.keys(s.properties || {}).length;
      if (n > 8) out.push(f('info', 'many-parameters', id, `${n} parameters. Keep tools small; split or remove optional fields.`));
    } else if (s != null) out.push(f('error', 'schema-invalid', id, 'inputSchema must be an object (registerTool throws a TypeError otherwise).'));
    else if (!reads) out.push(f('info', 'schema-missing', id, 'No inputSchema: if the tool takes arguments, describe them.'));
    if (typeof t.execute !== 'function' && t.execute !== undefined) out.push(f('error', 'execute-invalid', id, 'execute must be a function.'));
    for (const o of t.exposedTo || []) {
      if (o === '*' || !/^https:\/\//.test(o)) out.push(f('error', 'exposed-insecure', id, `exposedTo origin "${o}" is not a specific https origin.`));
      else if (pageOrigin && o !== pageOrigin) out.push(f('info', 'exposed-cross-origin', id, `Exposed to ${o}. Share read-write tools only with origins you trust to act for the user (Chrome secure-tools guidance).`));
    }
  }
  if (tools.length > 20) out.push(f('info', 'many-tools', null, `${tools.length} tools. Agents choose better from a short list of clear tools.`));
  return out;
}

// ---- declarative API (form attributes from the WebMCP declarative explainer) ----

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([^\s=<>/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    if (m.index === 0) continue;   // the tag name
    out[m[1].toLowerCase()] = (m[2] ?? m[3] ?? m[4] ?? '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  }
  return out;
}

export function declarativeTools(html) {
  const tools = [];
  for (const m of html.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/gi)) {
    const open = m[0].match(/^<form\b[^>]*>/i)[0];
    const a = attrs(open);
    if (!('toolname' in a)) continue;
    const params = [];
    for (const c of m[1].matchAll(/<(input|select|textarea)\b[^>]*>/gi)) {
      const ca = attrs(c[0]);
      if (!ca.name || ['submit', 'button', 'reset', 'image'].includes((ca.type || '').toLowerCase())) continue;
      params.push({ name: ca.name, type: (ca.type || c[1]).toLowerCase(), description: ca.toolparamdescription, maxlength: ca.maxlength, required: 'required' in ca, hidden: (ca.type || '').toLowerCase() === 'hidden' });
    }
    tools.push({ name: a.toolname, description: a.tooldescription, autosubmit: 'toolautosubmit' in a, action: a.action || '', method: (a.method || 'get').toLowerCase(), params });
  }
  return tools;
}

export function lintHtml(html) {
  const out = [];
  for (const t of declarativeTools(html)) {
    const asTool = { name: t.name, description: t.description, inputSchema: { type: 'object', additionalProperties: false, properties: Object.fromEntries(
      t.params.filter((p) => !p.hidden).map((p) => [p.name, { type: ['number', 'range'].includes(p.type) ? 'number' : 'string', description: p.description, ...(p.maxlength ? { maxLength: Number(p.maxlength) } : {}), ...(['select', 'checkbox', 'radio', 'date', 'email', 'url', 'number', 'range', 'color', 'time'].includes(p.type) ? { format: p.type } : {}) }])) },
    annotations: /search|find/i.test(t.name) && t.method === 'get' ? { readOnlyHint: true } : {} };
    out.push(...lintTools([asTool]).filter((x) => !['schema-open', 'readonly-missing'].includes(x.rule)));
    const risky = /checkout|cart|order|pay|purchase|book|subscribe|delete|account|password|login/i.test(`${t.action} ${t.name}`);
    if (t.autosubmit && (risky || t.method === 'post')) out.push(f('warning', 'autosubmit-risky', t.name, 'toolautosubmit lets the agent submit this form without the user checking it. Remove it from forms that buy, book, change an account or post data.'));
    if (/password|card|cvv|cc-|iban/i.test(t.params.map((p) => `${p.name} ${p.type}`).join(' '))) out.push(f('error', 'sensitive-form', t.name, 'This form takes passwords or payment details. Do not expose it as an agent tool.'));
  }
  return out;
}
