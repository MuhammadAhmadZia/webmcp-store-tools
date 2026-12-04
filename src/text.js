// Plain text from merchant HTML, trimmed to a budget, so tool output stays small and free of markup.
export function plain(html, max = 300) {
  if (!html) return '';
  let s = String(html)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  if (s.length > max) s = s.slice(0, max).replace(/\s+\S*$/, '') + '...';
  return s;
}
