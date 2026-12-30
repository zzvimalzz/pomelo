// SPDX-License-Identifier: AGPL-3.0-or-later
// Builds the helper programs of native/ into native/bin/ with the C# compiler that ships with Windows (.NET Framework 4.x), so no SDK is
// needed.   node tools/build-helper.js
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const windows = process.env.windir || 'C:\\Windows';
const framework = path.join(windows, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const csc = path.join(framework, 'csc.exe');
const native = path.join(__dirname, '..', 'native');
const winmd = (name) => path.join(windows, 'System32', 'WinMetadata', `Windows.${name}.winmd`);

const PROGRAMS = {
  'pomelo-input': {
    target: 'exe',
    sources: ['pomelo-input.cs', 'wheel-keys.cs', 'app-windows.cs'],
    references: ['UIAutomationClient.dll', 'UIAutomationTypes.dll', 'WindowsBase.dll', 'Microsoft.CSharp.dll'],
  },
  'pomelo-desktop': {
    target: 'winexe',
    sources: ['pomelo-desktop.cs', 'focus.cs', 'mirror.cs', 'veil.cs', 'frost.cs', 'glass.cs', 'window-events.cs', 'layer.cs', 'bud.cs', 'fruit.cs', 'grip.cs', 'tag.cs', 'tag-part.cs', 'pin.cs', 'awake.cs', 'lid.cs', 'loupe.cs', 'media.cs', 'player.cs', 'sounds.cs', 'app-windows.cs'],
    references: ['System.Drawing.dll', 'System.Runtime.dll', 'System.Runtime.WindowsRuntime.dll', 'System.Runtime.InteropServices.WindowsRuntime.dll', 'System.Numerics.dll', 'System.Numerics.Vectors.dll', ...['Foundation', 'Graphics', 'Media', 'Storage', 'System', 'UI'].map(winmd)],
  },
};

if (!fs.existsSync(csc)) { console.error(`C# compiler not found at ${csc}. Pomelo builds on Windows only.`); process.exit(1); }
fs.mkdirSync(path.join(native, 'bin'), { recursive: true });
for (const [name, { target, sources, references }] of Object.entries(PROGRAMS)) {
  const out = path.join(native, 'bin', `${name}.exe`);
  const files = sources.map((file) => path.join(native, file));
  // Nothing to do when the program is already newer than its sources (it also may be running right now, which locks the file).
  if (fs.existsSync(out) && files.every((file) => fs.statSync(out).mtimeMs >= fs.statSync(file).mtimeMs)) { console.log(`${name}.exe is up to date`); continue; }
  const args = ['/nologo', '/optimize+', `/target:${target}`, '/platform:anycpu', `/out:${out}`, `/lib:${path.join(framework, 'WPF')}`, ...references.map((file) => `/r:${file}`), ...files];
  const { status } = spawnSync(csc, args, { stdio: 'inherit' });
  if (status) process.exit(status);
  if (status === null) process.exit(1);
}
