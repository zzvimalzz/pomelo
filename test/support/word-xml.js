// SPDX-License-Identifier: AGPL-3.0-or-later
// Reads a Word file for the checks on PDF to Word: its parts, its text, and what of it is hidden or shown.
const fs = require('fs');
const JSZip = require('jszip');

// Blanks are ignored: a run boundary can fall in the middle of a word, which is not a loss of text.
const squash = (s) => s.replace(/\s+/g, '');
const missingFrom = (text, wanted) => wanted.filter((t) => !squash(text).includes(squash(t)));

const read = async (docx) => {
  const zip = await JSZip.loadAsync(fs.readFileSync(docx));
  const xml = await zip.file('word/document.xml').async('string');
  const rels = await zip.file('word/_rels/document.xml.rels').async('string');
  return { zip, xml, rels, text: [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('') };
};

const isFramed = (d, word) => /<w:framePr /.test((new RegExp(`<w:p>(?:(?!</w:p>).)*${word}`, 's').exec(d.xml) || [''])[0].match(/<w:p>(?:(?!<w:p>).)*$/s)?.[0] || '');

const parasOf = (xml) => (xml.match(/<w:p[ >].*?<\/w:p>/gs) || []).map((p) => [...p.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(''));
const outer = (xml) => xml.replace(/<w:txbxContent>.*?<\/w:txbxContent>/gs, '');
const textOf = (xml) => [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
const paraWith = (xml, word) => (outer(xml).match(new RegExp(`<w:p[ >](?:(?!</w:p>).)*${word}(?:(?!</w:p>).)*</w:p>`, 's')) || [''])[0];
const hiddenRuns = (xml) => xml.match(/<w:r>(?:(?!<\/w:r>).)*<w:vanish\/>(?:(?!<\/w:r>).)*<\/w:r>/gs) || [];
const shown = (xml) => xml.replace(/<w:r>(?:(?!<\/w:r>).)*<w:vanish\/>(?:(?!<\/w:r>).)*<\/w:r>/gs, '');
const hiddenOf = (xml) => squash(textOf(hiddenRuns(xml).join('')));

module.exports = { read, squash, missingFrom, isFramed, parasOf, outer, textOf, paraWith, hiddenRuns, shown, hiddenOf };
