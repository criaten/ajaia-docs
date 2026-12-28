'use strict';

/**
 * Small allow-list HTML sanitiser.
 *
 * Document content is stored as HTML and rendered with innerHTML, so anything
 * that reaches the database has to be reduced to a known-safe subset first.
 * The editor only ever produces semantic tags (b/i/u/h1/ul/...), so a tight
 * allow-list is enough and avoids pulling in a heavyweight dependency.
 */

const ALLOWED_TAGS = new Set([
  'p', 'br', 'div', 'span',
  'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del',
  'h1', 'h2', 'h3', 'h4',
  'ul', 'ol', 'li',
  'blockquote', 'pre', 'code', 'hr',
  'a', 'table', 'thead', 'tbody', 'tr', 'td', 'th'
]);

const VOID_TAGS = new Set(['br', 'hr']);

const TAG_ATTRS = {
  a: new Set(['href', 'title', 'target', 'rel'])
};

const DROP_WITH_CONTENT =
  /<(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select|link|meta|base|noscript|template)\b[\s\S]*?<\/\1\s*>/gi;
const DROP_SELF =
  /<(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select|link|meta|base|noscript|template)\b[^>]*\/?>/gi;

const TAG_RE = /<\/?([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^>"'])*)\/?>/g;
const ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
const STYLE_DECL_RE = /^\s*(text-align)\s*:\s*(left|right|center|justify)\s*;?\s*$/i;

function decodeEntities(value) {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&colon;?/gi, ':')
    .replace(/&tab;?/gi, '\t')
    .replace(/&newline;?/gi, '\n')
    .replace(/&amp;/gi, '&');
}

function sanitizeStyle(value) {
  const kept = [];
  for (const declaration of String(value).split(';')) {
    if (STYLE_DECL_RE.test(declaration)) {
      kept.push(declaration.trim().replace(/\s+/g, ' ').toLowerCase());
    }
  }
  return kept.join('; ');
}

function sanitizeUrl(value) {
  // Decode entities and strip control characters before looking at the scheme,
  // so `java&#x09;script:` style tricks are caught rather than passed through.
  const decoded = decodeEntities(String(value)).replace(/[\u0000-\u0020\u007f]/g, '');
  if (!decoded) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(decoded);
  if (!scheme) return decoded; // relative link
  const name = scheme[1].toLowerCase();
  if (name === 'http' || name === 'https' || name === 'mailto') return decoded;
  return null;
}

function sanitizeAttrs(tag, rawAttrs) {
  const allowed = TAG_ATTRS[tag];
  const out = [];
  let match;
  ATTR_RE.lastIndex = 0;
  while ((match = ATTR_RE.exec(rawAttrs)) !== null) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? '';

    if (name === 'style') {
      const style = sanitizeStyle(value);
      if (style) out.push(`style="${style}"`);
      continue;
    }
    if (!allowed || !allowed.has(name)) continue;

    if (name === 'href') {
      const url = sanitizeUrl(value);
      if (!url) continue;
      out.push(`href="${url.replace(/"/g, '&quot;')}"`);
      continue;
    }
    if (name === 'target') {
      if (value === '_blank') {
        out.push('target="_blank"');
        out.push('rel="noopener noreferrer"');
      }
      continue;
    }
    out.push(`${name}="${String(value).replace(/"/g, '&quot;')}"`);
  }
  return out.join(' ');
}

function sanitizeHtml(input) {
  if (typeof input !== 'string' || input.trim() === '') return '';

  let html = input;
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  html = html.replace(DROP_WITH_CONTENT, '');
  html = html.replace(DROP_SELF, '');

  html = html.replace(TAG_RE, (match, rawName, rawAttrs) => {
    const tag = rawName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (match.startsWith('</')) return `</${tag}>`;
    if (VOID_TAGS.has(tag)) return `<${tag}>`;
    const attrs = sanitizeAttrs(tag, rawAttrs || '');
    return attrs ? `<${tag} ${attrs}>` : `<${tag}>`;
  });

  return html.trim();
}

/** Plain text of an HTML fragment, used for list excerpts. */
function toPlainText(html) {
  return String(html || '')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6])\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = { sanitizeHtml, toPlainText, ALLOWED_TAGS };
