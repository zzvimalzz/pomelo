// SPDX-License-Identifier: AGPL-3.0-or-later
// Which suites a change needs: those of the features it touches, or all of them when it touches something shared.
const { execFileSync } = require('child_process');

const AREAS = [
  [/\.md$|^LICENSE$|^\.github\/ISSUE_TEMPLATE\/|^test\/fidelity\/|^test\/run\.js$/, []],
  [/^src\/features\/([^/]+)\//],
  [/^test\/(?:unit|integration)\/([^/]+)\//],
  [/^python\/(pdf_flow\/|pdf_to_|compress_|image_to_heic)/, ['conversion', 'python']],
  [/^python\/(pdf_ops\/|pdf_edit|pdf_info|pdf_margin)/, ['pdf-workspace', 'python']],
  [/^python\/(cut_out|read_picture)/, ['image-editor', 'python']],
  [/^python\/hidden_codes/, ['image-forensics', 'python']],
];

const areasOf = (suite) => suite.areas || [suite.file.split('/')[1]];

function pick(suites, files) {
  const own = new Set(), areas = new Set();
  for (const file of files) {
    if (suites.some((s) => `test/${s.file}` === file)) { own.add(file); continue; }
    const rule = AREAS.find(([pattern]) => pattern.test(file));
    if (!rule) return suites;
    for (const area of rule[1] || [rule[0].exec(file)[1]]) areas.add(area);
  }
  return suites.filter((s) => own.has(`test/${s.file}`) || areasOf(s).some((area) => areas.has(area)));
}

function changedFiles(root, base) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const from = execFileSync('git', ['merge-base', base, 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  return [...git('diff', '--name-only', '--no-renames', '-z', from), ...git('ls-files', '--others', '--exclude-standard', '-z')];
}

module.exports = { pick, changedFiles };
