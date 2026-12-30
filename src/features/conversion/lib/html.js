// SPDX-License-Identifier: AGPL-3.0-or-later
// Building and converting HTML for the converters that go through it: a printable page, and HTML to DOCX or Markdown.
const path = require('path');
const { escapeHtml: esc } = require('#shared/core/text');
const { MAX_NESTING, TOO_DEEP } = require('./html-text');

// The page margin has to be here: a CSS @page rule beats the margins passed to printToPDF, and with `margin: 0` the
// text used to run to the very edge of the sheet.
const BASE_CSS = `
  @page { margin: 17.8mm 20.3mm }
  body { font: 11pt/1.5 Calibri, "Segoe UI", Arial, sans-serif; color: #111; margin: 0 }
  h1 { font-size: 22pt; margin: 18pt 0 8pt } h2 { font-size: 16pt; margin: 14pt 0 6pt } h3 { font-size: 13pt }
  p { margin: 0 0 8pt } img { max-width: 100% } pre, code { font-family: Consolas, monospace; font-size: 10pt }
  pre { background: #f5f5f5; padding: 8pt; white-space: pre-wrap }
  table { border-collapse: collapse; margin: 6pt 0 } td, th { border: 1px solid #bbb; padding: 3pt 6pt; vertical-align: top }
  blockquote { margin: 8pt 0 8pt 12pt; padding-left: 10pt; border-left: 3px solid #ccc; color: #444 }`;

// base: file:// URL of the source's folder, so images next to a .md/.html file resolve
const wrapHtml = (body, title, css = '', base = '') =>
  `<!doctype html><html><head><meta charset="utf-8">${base ? `<base href="${esc(base)}">` : ''}<title>${esc(title)}</title><style>${BASE_CSS}${css}</style></head><body>${body}</body></html>`;

const baseHrefOf = (file) => require('url').pathToFileURL(path.dirname(file) + path.sep).href;

// Add a <base> to a complete HTML document (unless it has one already).
function withBase(html, href) {
  if (/<base\b/i.test(html)) return html;
  const tag = `<base href="${esc(href)}">`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + tag) : tag + html;
}

const outOfStack = (e) => (e instanceof RangeError && /call stack/.test(e.message) ? new Error(TOO_DEEP) : e);

// html-to-docx keeps a line break only right inside a paragraph, so what is open there is closed before each one and opened again after it. Blanks alone between
// two tags are lost unless they are written as numbers.
function linesOf(listing) {
  const open = ['<span style="font-family:Courier">'];
  const closed = () => open.map((tag) => `</${/\w+/.exec(tag)[0]}>`).reverse().join('');
  const lines = listing.replace(/\r?\n((?:<\/\w+>)*)$/, '$1').replace(/<br\b[^>]*>|\r?\n|<\/?\w[^>]*>/gi, (piece) => {
    if (/^(?:<br|\r?\n)/i.test(piece)) return `${closed()}<br>${open.join('')}`;
    if (piece[1] !== '/') open.push(piece);
    else if (open.length > 1) open.pop();
    return piece;
  });
  return `<p>${open[0]}${lines}${closed()}</p>`.replace(/>\s+(?=<)/g, (blanks) => blanks.replace(/\s/g, (blank) => `&#${blank.charCodeAt()};`));
}

async function htmlToDocx(html) {
  const HTMLtoDOCX = require('html-to-docx');
  html = html.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '');     // html-to-docx drops what follows a comment in a list, and prints scripts
  html = html.replace(/<img\b[^>]*[\s"'/]src\s*=(?!["'\s]*data:)[^>]*>/gi, '');     // html-to-docx would download remote images, and shows only embedded ones
  html = html.replace(/<pre\b[^>]*>(?:\r?\n)?([\s\S]*?)<\/pre\s*>/gi, (_, listing) => linesOf(listing));
  html = html.replace(/(<ol\b[^>]*\s)(start\s*=)/gi, '$1data-$2');     // the name html-to-docx knows it by
  try {
    return Buffer.from(await HTMLtoDOCX(html, null, { table: { row: { cantSplit: true } }, footer: false, pageNumber: false }));
  } catch (e) { throw outOfStack(e); }
}

const FEW_TAGS = 8000;

function tooDeep(document) {
  const nodes = [document];
  const levels = [0];
  while (nodes.length) {
    const node = nodes.pop();
    const level = levels.pop() + 1;
    if (level > MAX_NESTING) return true;
    for (let child = (node.content ?? node).firstChild; child; child = child.nextSibling) { nodes.push(child); levels.push(level); }
  }
  return false;
}

// Domino goes through every open element for each new one: 20,000 inside one another take seconds, 100,000 minutes.
function readPage(html) {
  if (html.split(/<(?=[a-z])/i, FEW_TAGS).length < FEW_TAGS) return html;
  const parser = require('@mixmark-io/domino').createIncrementalHTMLParser();
  parser.end(`<x-turndown id="turndown-root">${html}</x-turndown>`);
  let steps = 0;
  let next = FEW_TAGS;
  while (parser.process(() => ++steps >= next)) {
    if (tooDeep(parser.document())) throw new Error(TOO_DEEP);
    next = steps + Math.max(FEW_TAGS, steps / 8);
  }
  const page = parser.document().getElementById('turndown-root');
  page.cloneNode = () => page;     // Turndown works on a copy of what it is given, and nothing else needs this page
  return page;
}

function htmlToMd(html) {
  const TurndownService = require('turndown');
  const { gfm } = require('turndown-plugin-gfm');
  const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' });
  td.use(gfm);
  td.remove(['title', 'style', 'script']);
  td.addRule('noRows', { filter: (node) => node.nodeName === 'TABLE' && !node.rows.length, replacement: (content) => `\n\n${content}\n\n` });     // the plugin fails on such a table
  try {
    return td.turndown(readPage(html)).trim() + '\n';
  } catch (e) { throw outOfStack(e); }
}

const txtToHtml = (text, title) => wrapHtml(
  text.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join(''), title);

module.exports = { wrapHtml, baseHrefOf, withBase, htmlToDocx, htmlToMd, txtToHtml };
