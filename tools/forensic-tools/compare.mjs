// SPDX-License-Identifier: AGPL-3.0-or-later
// Run the forensic tools on the sample files made by the builder.
import { WASI } from 'node:wasi';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import samples from '../../test/support/bmp.js';

const [module, out, ruby] = process.argv.slice(2);
const compiled = new WebAssembly.Module(fs.readFileSync(module));
if (!ruby) {
  const program = fs.readFileSync('forensic/extract.wasm');
  globalThis.self = { postMessage: ({ output }) => assert.deepEqual(Buffer.from(output).subarray(-samples.message.length), samples.message) };
  await import('../../src/features/image-forensics/ui/box.js');
  for (const [bytes, phrase] of [[samples.protectedBmp, samples.phrase], [samples.emptyBmp, '']]) {
    globalThis.self.onmessage({ data: { program, name: 'picture', bytes, args: ['extract'], most: 1024, input: new TextEncoder().encode(phrase) } });
  }
}
const all = {};
for (const name of fs.readdirSync('in')) {
  const stdout = fs.openSync('stdout', 'w');
  const wasi = new WASI({ version: 'preview1', args: ruby ? ['ruby', '--disable-gems', '/z/run.rb', '/in/' + name] : ['binwalk', '/in/' + name],
    preopens: { '/in': 'in', ...(ruby && { '/z': ruby + '/z', '/usr': ruby + '/usr' }) }, stdout, returnOnExit: true });
  const code = wasi.start(new WebAssembly.Instance(compiled, wasi.getImportObject()));
  fs.closeSync(stdout);
  if (code) throw new Error(`${name} ended with ${code}`);
  all[name] = fs.readFileSync('stdout', 'utf8');
}
fs.writeFileSync(out, JSON.stringify(all));
