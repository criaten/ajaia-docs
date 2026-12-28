'use strict';

const path = require('node:path');
const mammoth = require('mammoth');
const { sanitizeHtml } = require('./sanitize');

/**
 * File -> document HTML conversion.
 *
 * Supported types are intentionally narrow and stated in the UI:
 *   .txt / .md / .markdown  -> converted to rich text (headings, lists, bold, italic, code)
 *   .docx                   -> converted with mammoth, then sanitised
 */
const SUPPORTED_EXTENSIONS = ['.txt', '.md', '.markdown', '.docx'];

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inline(text) {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  out = out.replace(/(^|[\s(])_([^_\n]+)_/g, '$1<em>$2</em>');
  out = out.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, href) => {
    if (!/^(https?:|mailto:|\/)/i.test(href)) return match;
    return `<a href="${href}">${label}</a>`;
  });
  return out;
}

/** Very small Markdown subset -> HTML. Enough for import, not a full parser. */
function markdownToHtml(markdown) {
  const lines = String(markdown).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let listType = null;
  let inCode = false;
  let codeLines = [];

  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');

    if (/^```/.test(line)) {
      if (inCode) {
        out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        closeList();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(rawLine);
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      closeList();
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2].trim())}</h${level}>`);
      continue;
    }

    if (/^\s*([-*_]\s*){3,}$/.test(line)) {
      closeList();
      out.push('<hr>');
      continue;
    }

    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      if (listType !== 'ul') {
        closeList();
        out.push('<ul>');
        listType = 'ul';
      }
      out.push(`<li>${inline(bullet[1].trim())}</li>`);
      continue;
    }

    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ordered) {
      if (listType !== 'ol') {
        closeList();
        out.push('<ol>');
        listType = 'ol';
      }
      out.push(`<li>${inline(ordered[1].trim())}</li>`);
      continue;
    }

    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote) {
      closeList();
      out.push(`<blockquote>${inline(quote[1].trim())}</blockquote>`);
      continue;
    }

    if (line.trim() === '') {
      closeList();
      continue;
    }

    closeList();
    out.push(`<p>${inline(line.trim())}</p>`);
  }

  closeList();
  if (inCode && codeLines.length) {
    out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  return out.join('\n');
}

function plainTextToHtml(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}

function titleFromFilename(filename) {
  const base = path.basename(filename || 'Imported document');
  const withoutExt = base.replace(/\.[^.]+$/, '');
  const cleaned = withoutExt.replace(/[-_]+/g, ' ').trim();
  return (cleaned || 'Imported document').slice(0, 120);
}

/**
 * @returns {Promise<{title: string, html: string, kind: string}>}
 * @throws {Error & {status?: number, code?: string}} on unsupported type
 */
async function fileToDocument({ filename, buffer }) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.includes(ext)) {
    const err = new Error(
      `Unsupported file type "${ext || 'unknown'}". Supported: ${SUPPORTED_EXTENSIONS.join(', ')}`
    );
    err.status = 415;
    err.code = 'unsupported_file_type';
    throw err;
  }

  const title = titleFromFilename(filename);

  if (ext === '.docx') {
    const result = await mammoth.convertToHtml({ buffer });
    return { title, html: sanitizeHtml(result.value || ''), kind: 'docx' };
  }

  const text = buffer.toString('utf8');
  if (ext === '.txt') {
    return { title, html: sanitizeHtml(plainTextToHtml(text)), kind: 'text' };
  }
  return { title, html: sanitizeHtml(markdownToHtml(text)), kind: 'markdown' };
}

module.exports = {
  fileToDocument,
  markdownToHtml,
  plainTextToHtml,
  titleFromFilename,
  SUPPORTED_EXTENSIONS
};
