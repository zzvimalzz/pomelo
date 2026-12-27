// SPDX-License-Identifier: AGPL-3.0-or-later
// HTML to plain text: headings in capitals, lists with their marks, quotes behind ">", links followed by their address, no pictures.
const MAX_NESTING = 500;
const TOO_DEEP = 'This file is too complicated to convert: too many of its parts sit inside one another';

const LINE_BREAKS_AROUND = {
  p: [2, 2], pre: [2, 2], table: [2, 2], blockquote: [2, 2], hr: [2, 2],
  h1: [3, 2], h2: [3, 2], h3: [3, 2], h4: [2, 2], h5: [2, 2], h6: [2, 2],
};
for (const name of ['article', 'aside', 'div', 'footer', 'form', 'header', 'main', 'nav', 'section']) LINE_BREAKS_AROUND[name] = [1, 1];
const SKIPPED = new Set(['script', 'style', 'img']);

const letters = (n) => (n > 0 ? letters(Math.floor((n - 1) / 26)) + String.fromCharCode(97 + (n - 1) % 26) : '');
const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const roman = (n) => ROMAN.reduce((text, [value, sign]) => { while (n >= value) { text += sign; n -= value; } return text; }, '');

function numberOf(n, type) {
  if (n < 1 || n > 3999) return String(n);
  switch (type) {
    case 'a': return letters(n);
    case 'A': return letters(n).toUpperCase();
    case 'i': return roman(n);
    case 'I': return roman(n).toUpperCase();
    default: return String(n);
  }
}

async function readBody(html) {
  const { WritableStream } = require('htmlparser2/WritableStream');      // the package's main file also loads domutils, which takes longer than a page
  const page = { name: '', attribs: {}, children: [] };
  const open = [page];
  const bodies = [];
  const parser = new WritableStream({
    onopentag(name, attribs) {
      if (open.length > MAX_NESTING) throw new Error(TOO_DEEP);
      const element = { name, attribs, children: [] };
      open.at(-1).children.push(element);
      if (name === 'body' && !open.some((outer) => outer.name === 'body')) bodies.push(element);
      open.push(element);
    },
    ontext(text) {
      const { children } = open.at(-1);
      if (typeof children.at(-1) === 'string') children[children.length - 1] += text;
      else children.push(text);
    },
    onclosetag() { open.pop(); },
  });
  await new Promise((resolve) => parser.end(html, resolve));
  return bodies.length ? bodies : page.children;
}

const newBlock = (breaksBefore, pre) => ({ breaksBefore, pre, finished: '', lines: '', atLineStart: true, spaceOwed: false, breaksOwed: 0 });

const WORDS = /[^ \t\r\n\f\u200b]+/g;
const hasWords = (children) => children.some((child) => (typeof child === 'string' ? child.search(WORDS) >= 0 : !SKIPPED.has(child.name) && hasWords(child.children)));

function newLines(to, count) {
  to.lines += '\n'.repeat(count);
  to.atLineStart = true;
}

function addText(to, text) {
  if (to.pre) { to.finished += text; return; }
  const words = text.match(WORDS);
  if (!words && (to.breaksOwed || !text)) return;
  if (to.breaksOwed) newLines(to, to.breaksOwed);
  to.breaksOwed = 0;
  if (words) {
    if (!to.atLineStart && (to.spaceOwed || !text.startsWith(words[0]))) to.lines += ' ';
    to.lines += words.join(' ');
    to.atLineStart = false;
  }
  to.spaceOwed = (to.spaceOwed && !words) || /[ \t\r\n\f\u200b]$/.test(text);
}

function addBlock(to, text, before, after) {
  const written = to.finished + to.lines;
  const lines = Math.max(to.breaksOwed, before);
  to.lines = '';
  to.atLineStart = true;
  if (written) to.finished = written + '\n'.repeat(lines) + text;
  else { to.finished = text; to.breaksBefore = lines; }
  to.breaksOwed = after;
}

function writeList({ name, attribs, children }, to, look) {
  const nested = look.parent === 'li';
  const start = Number(attribs.start || 1);
  let number = Number.isInteger(start) ? start : 1;
  const items = children.filter((child) => (typeof child === 'string' ? child.trim() : !SKIPPED.has(child.name))).map((child) => {
    const mark = child.name !== 'li' ? '' : name === 'ul' ? ' * ' : ` ${numberOf(number++, attribs.type)}. `;
    return { child, mark: nested ? mark.trimStart() : mark };
  });
  const width = items.reduce((most, { mark }) => Math.max(most, mark.length), 0);
  const list = newBlock(nested ? 1 : 2, to.pre);
  for (const { child, mark } of items) {
    const item = newBlock(1, to.pre);
    write([child], item, { ...look, parent: name });
    addBlock(list, mark.padEnd(width) + (item.finished + item.lines).replaceAll('\n', '\n' + ' '.repeat(width)), item.breaksBefore, Math.max(item.breaksOwed, 1));
  }
  if (list.finished) addBlock(to, list.finished, list.breaksBefore, nested ? 1 : 2);
}

function writeLink({ name, attribs, children }, to, look) {
  const address = (attribs.href ?? '').replace(/^mailto:/, '');
  write(children, to, { ...look, parent: name });
  if (address && !address.startsWith('#')) addText(to, hasWords(children) ? ` [${address}]` : address);
}

function writeRow({ name, children }, to, look) {
  if (!to.atLineStart && !to.breaksOwed) newLines(to, 1);
  let first = true;
  for (const child of children) {
    const cell = child.name === 'td' || child.name === 'th';
    if (cell && !first && !to.breaksOwed) {
      to.lines += '\t';
      to.atLineStart = true;
    }
    if (cell) first = false;
    write([child], to, { ...look, parent: name });
  }
  to.atLineStart = to.breaksOwed > 0;
}

function writeBlock({ name, children }, to, look) {
  const [before, after] = LINE_BREAKS_AROUND[name];
  const inner = newBlock(before, to.pre || name === 'pre');
  if (name === 'hr') addText(inner, '-'.repeat(40));
  else write(children, inner, { parent: name, capitals: look.capitals || /^h\d$/.test(name) });
  let text = inner.finished + inner.lines;
  if (name === 'blockquote') text = '> ' + text.replace(/^\n+|\n+$/g, '').replaceAll('\n', '\n> ');
  addBlock(to, text, inner.breaksBefore, Math.max(inner.breaksOwed, after));
}

function write(children, to, look) {
  for (const child of children) {
    if (typeof child === 'string') addText(to, look.capitals && !to.pre ? child.toUpperCase() : child);
    else if (SKIPPED.has(child.name)) continue;
    else if (child.name === 'br') { if (to.pre) to.finished += '\n'; else newLines(to, 1); }
    else if (child.name === 'ul' || child.name === 'ol') writeList(child, to, look);
    else if (child.name === 'a') writeLink(child, to, look);
    else if (Object.hasOwn(LINE_BREAKS_AROUND, child.name)) writeBlock(child, to, look);
    else if (child.name === 'tr' && !to.pre) writeRow(child, to, look);
    else write(child.children, to, { ...look, parent: child.name });
  }
}

async function htmlToTxt(html) {
  const page = newBlock(1, false);
  write(await readBody(html), page, { parent: '', capitals: false });
  return (page.finished + page.lines).trim() + '\n';
}

module.exports = { htmlToTxt, MAX_NESTING, TOO_DEEP };
