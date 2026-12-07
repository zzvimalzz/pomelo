// SPDX-License-Identifier: AGPL-3.0-or-later
// The PDF workspace stays small: its folder and its Python helpers, as the packaged app carries them (no notes, no caches), come to
// less than 1 MB.   node test/unit/pdf-workspace/code-size.test.js
const fs = require('fs');
const path = require('path');
const { APP_ROOT } = require('../../../src/shared/node/paths');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const LIMIT = 1048576;
const PARTS = ['src/features/pdf-workspace', 'python/pdf_ops', 'python/pdf_edit.py', 'python/pdf_info.py', 'python/pdf_margin.py'];

function shipped(file) {
  const stat = fs.statSync(file);
  if (stat.isFile()) return file.endsWith('.md') ? 0 : stat.size;
  return fs.readdirSync(file).filter((name) => name !== '__pycache__').reduce((sum, name) => sum + shipped(path.join(file, name)), 0);
}

const total = PARTS.reduce((sum, part) => sum + shipped(path.join(APP_ROOT, part)), 0);
expect('the workspace code is under 1 MB', total < LIMIT, `${(total / 1024).toFixed(0)} KB`);
finish();
