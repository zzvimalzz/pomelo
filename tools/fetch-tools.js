// SPDX-License-Identifier: AGPL-3.0-or-later
// Downloads the programs Pomelo ships (FFmpeg, 7-Zip, oxipng, ExifTool, binwalk, zsteg and the stegseek extractor) into native/bin/, checks each archive against its published
// SHA-256 and extracts the one executable or folder it needs. npm runs it after install, and it skips a program that is already there at that version.
// tools/make-notices.js reads the versions and source links from here.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const BIN = path.join(__dirname, '..', 'native', 'bin');
const TAR = path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe');      // Windows' bsdtar reads both zip and 7z

const TOOLS = [
  {
    name: 'FFmpeg', version: '9.1', source: 'https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz',
    exe: 'ffmpeg.exe', member: 'ffmpeg-9.1-essentials_build/bin/ffmpeg.exe',
    url: 'https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip',
    sha256: 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd',
  },
  {
    name: '7-Zip', version: '26.06', source: 'https://github.com/ip7z/7zip/releases/download/26.06/7z2606-src.7z',
    exe: '7za.exe', member: 'x64/7za.exe',
    url: 'https://github.com/ip7z/7zip/releases/download/26.06/7z2606-extra.7z',
    sha256: '396c180f12d2247c24b0b1fcd482c6fc2a2700f61211ffede1061dd971f5e104',
  },
  {
    name: 'oxipng', version: '10.2.1', source: 'https://github.com/shssoichiro/oxipng/archive/refs/tags/v10.2.1.tar.gz',
    exe: 'oxipng.exe', member: 'oxipng-10.2.1-x86_64-pc-windows-msvc/oxipng.exe',
    url: 'https://github.com/shssoichiro/oxipng/releases/download/v10.2.1/oxipng-10.2.1-x86_64-pc-windows-msvc.zip',
    sha256: '7e940f83ee46874b73f53031f96a15834cb70b220af27391fb06fe7b4dd798e1',
  },
  {
    // A folder: a Perl of its own with ExifTool as a script. The small launcher beside it is left out, because stopping it leaves its Perl running.
    // The file is a copy of the official one, because SourceForge keeps only about the last twelve versions.
    name: 'ExifTool', version: '13.71', source: 'https://github.com/exiftool/exiftool/tree/13.71',
    exe: 'exiftool', member: 'exiftool-13.71_64/exiftool_files',
    url: 'https://github.com/zzvimalzz/pomelo/releases/download/exiftool-13.71/exiftool-13.71_64.zip',
    sha256: '5f3fbd6803f8e5850aa7c998e3d482b7c3cd6bd2729d642cfa3d7fd85953bd09',
  },
  {
    name: 'binwalk, zsteg and the stegseek extractor', version: 'forensic-engine-3', source: 'https://github.com/zzvimalzz/pomelo/blob/forensic-engine-3/tools/build-forensic-tools.py',
    exe: 'forensic', member: 'forensic',
    url: 'https://github.com/zzvimalzz/pomelo/releases/download/forensic-engine-3/pomelo-forensic-tools.zip',
    sha256: '995afb8278511c38ec535fccf36f3f2b6c1c6c30baadcad29114af377885ce1d',
  },
];

async function fetchTool({ exe, member, url, sha256 }) {
  const target = path.join(BIN, exe);
  const stamp = `${target}.source`;
  if (fs.existsSync(target) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === url) return;
  console.log(`fetch-tools: downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const got = crypto.createHash('sha256').update(bytes).digest('hex');
  if (got !== sha256) throw new Error(`${url} has SHA-256 ${got}, expected ${sha256}`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pomelo-tools-'));
  try {
    const archive = path.join(work, path.basename(url));
    fs.writeFileSync(archive, bytes);
    execFileSync(TAR, ['-xf', archive, '-C', work, member], { windowsHide: true });
    fs.mkdirSync(BIN, { recursive: true });
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(path.join(work, member), target, { recursive: true });
    fs.writeFileSync(stamp, url);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (require.main === module) {
  (async () => {
    for (const tool of TOOLS) await fetchTool(tool);
  })().catch((e) => { console.error(`fetch-tools: ${e.message}`); process.exit(1); });
}

module.exports = { TOOLS, fetchTool };
