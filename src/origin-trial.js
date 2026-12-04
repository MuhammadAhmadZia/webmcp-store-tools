// Decode Chrome origin-trial tokens (no signature check): 1 version byte, 64-byte Ed25519 signature,
// 4-byte big-endian payload length, then the JSON payload { origin, feature, expiry, isSubdomain, isThirdParty }.
export function decodeOriginTrialToken(token) {
  let bytes;
  try { bytes = Buffer.from(String(token).trim(), 'base64'); } catch { return null; }
  if (bytes.length < 70 || ![2, 3].includes(bytes[0])) return null;
  const len = bytes.readUInt32BE(65);
  if (69 + len > bytes.length) return null;
  try {
    const p = JSON.parse(bytes.subarray(69, 69 + len).toString('utf8'));
    return { version: bytes[0], ...p, expires: p.expiry ? new Date(p.expiry * 1000).toISOString() : null };
  } catch { return null; }
}

export function checkToken(t, pageUrl, now = Date.now()) {
  const issues = [];
  if (!t) return ['The token cannot be decoded.'];
  if (t.expiry && t.expiry * 1000 < now) issues.push(`The token expired on ${t.expires.slice(0, 10)}. Renew it in the Chrome origin trials console.`);
  if (pageUrl && t.origin && !t.isThirdParty) {
    const page = new URL(pageUrl);
    const tok = new URL(t.origin);
    const host = page.hostname;
    const ok = tok.protocol === page.protocol && (tok.hostname === host || (t.isSubdomain && host.endsWith('.' + tok.hostname)));
    if (!ok) issues.push(`The token is for ${t.origin}${t.isSubdomain ? ' and its subdomains' : ''}, not ${page.origin}.`);
  }
  return issues;
}
