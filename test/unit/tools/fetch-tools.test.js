// SPDX-License-Identifier: AGPL-3.0-or-later
// The pinned FFmpeg, 7-Zip and oxipng downloads: every entry is pinned to a SHA-256, and a download that does not match is thrown away
// before anything reaches native/bin. No network: fetch is replaced.   node test/unit/tools/fetch-tools.test.js
const fs = require('fs');
const path = require('path');
const { TOOLS, fetchTool } = require('../../../tools/fetch-tools');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const BIN = path.join(__dirname, '..', '..', '..', 'native', 'bin');

(async () => {
  console.log('the pinned list');
  expect('FFmpeg, 7-Zip and oxipng are listed', TOOLS.map((t) => t.exe).join() === 'ffmpeg.exe,7za.exe,oxipng.exe', TOOLS.map((t) => t.exe).join());
  for (const t of TOOLS) {
    expect(`${t.name}: the SHA-256 is 64 hex characters`, /^[0-9a-f]{64}$/.test(t.sha256), t.sha256);
    expect(`${t.name}: the download is an https GitHub release of version ${t.version}, and the source is an https link`, t.url.startsWith('https://github.com/') && [t.version, `v${t.version}`].some((v) => t.url.includes(`/download/${v}/`)) && t.source.startsWith('https://'), t.url);
  }

  const realFetch = global.fetch;
  const fake = { exe: 'pomelo-fetch-test.exe', member: 'x/pomelo-fetch-test.exe', url: 'https://github.com/example/tool/releases/download/1.0/tool.zip', sha256: '0'.repeat(64) };
  const attempt = async (answer) => {
    global.fetch = async () => answer;
    try { await fetchTool(fake); return null; } catch (e) { return e; } finally { global.fetch = realFetch; }
  };
  const nothingWritten = () => !fs.existsSync(path.join(BIN, fake.exe)) && !fs.existsSync(path.join(BIN, `${fake.exe}.source`));

  console.log('a download whose SHA-256 differs');
  let error = await attempt({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('not the program').buffer });
  expect('it is refused, naming the hash it got and the one expected', /has SHA-256 [0-9a-f]{64}, expected 0{64}$/.test(error?.message || ''), error?.message);
  expect('and nothing is written to native/bin', nothingWritten());

  console.log('a download that fails');
  error = await attempt({ ok: false, status: 404 });
  expect('it is refused with the status', /answered 404$/.test(error?.message || ''), error?.message);
  expect('and nothing is written to native/bin', nothingWritten());

  finish();
})().catch((e) => { console.error(e); finish(2); });
