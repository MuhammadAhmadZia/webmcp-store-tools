// A small JSON Schema subset validator for tool inputs. Agents can send anything, so every tool
// checks its arguments against its own inputSchema before touching the store.
// Supported: type (object, string, integer, number, boolean, array), properties, required,
// additionalProperties: false, enum, minLength, maxLength, pattern, minimum, maximum, items, maxItems.

export function validate(schema, value, path = 'input') {
  const errors = [];
  check(schema || {}, value, path, errors);
  return errors;
}

function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  return typeof v;
}

function check(s, v, path, errors) {
  if (s.type) {
    const t = typeOf(v);
    const ok = s.type === t || (s.type === 'number' && t === 'integer');
    if (!ok) { errors.push(`${path} must be ${s.type}`); return; }
  }
  if (s.enum && !s.enum.includes(v)) errors.push(`${path} must be one of ${s.enum.join(', ')}`);
  if (typeof v === 'string') {
    if (s.minLength != null && v.length < s.minLength) errors.push(`${path} is too short (min ${s.minLength})`);
    if (s.maxLength != null && v.length > s.maxLength) errors.push(`${path} is too long (max ${s.maxLength})`);
    if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) errors.push(`${path} has an invalid format`);
  }
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) errors.push(`${path} must be finite`);
    if (s.minimum != null && v < s.minimum) errors.push(`${path} must be at least ${s.minimum}`);
    if (s.maximum != null && v > s.maximum) errors.push(`${path} must be at most ${s.maximum}`);
  }
  if (Array.isArray(v)) {
    if (s.maxItems != null && v.length > s.maxItems) errors.push(`${path} has too many items (max ${s.maxItems})`);
    if (s.items) v.forEach((x, i) => check(s.items, x, `${path}[${i}]`, errors));
  }
  if (typeOf(v) === 'object') {
    for (const k of s.required || []) if (!(k in v)) errors.push(`${path}.${k} is required`);
    for (const [k, x] of Object.entries(v)) {
      if (s.properties && s.properties[k]) check(s.properties[k], x, `${path}.${k}`, errors);
      else if (s.additionalProperties === false) errors.push(`${path}.${k} is not allowed`);
    }
  }
}
