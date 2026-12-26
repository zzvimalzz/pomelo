# SPDX-License-Identifier: AGPL-3.0-or-later
"""Builds pomelo-forensic-tools.zip on Linux: binwalk and zsteg as WebAssembly, which Pomelo's Forensic window runs in its sandboxed page.
Each has to give the answers of the original program on files made here before the archive counts as built.

usage: python3 tools/build-forensic-tools.py <folder>      (needs Rust 1.101.0 with the target wasm32-wasip1, Node.js, patch, and the original binwalk 3.1.0 and zsteg 0.2.14)
"""
import bz2
import gzip
import hashlib
import io
import json
import lzma
import os
import pathlib
import random
import re
import shutil
import struct
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile
import zlib
from base64 import b64decode

HERE = pathlib.Path(__file__).resolve().parent / "forensic-tools"
NAME = "pomelo-forensic-tools.zip"
CRATES, GEMS = "https://static.crates.io/crates/%s/%s-%s.crate", "https://rubygems.org/downloads/%s-%s.gem"
SOURCES = {
    "binwalk": (CRATES % ("binwalk", "binwalk", "3.1.0"), "99d5dc70f5021c55624f098adae4d1de9c1c07d000475664704b675aad7e0811"),
    "lzma-sys": (CRATES % ("lzma-sys", "lzma-sys", "0.1.20"), "5fda04ab3764e6cde78b9974eec4f779acaba7c4e84b36eca3cf77c581b85d27"),
    "wasi-sdk": ("https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-35/wasi-sdk-35.0-x86_64-linux.tar.gz", "92848e3c1e3ba924d88489232ab916af7e7ff143ae9dd5f0e437ee0ba4e88d72"),
    "ruby": ("https://github.com/ruby/ruby.wasm/releases/download/2.10.1/ruby-3.4-wasm32-unknown-wasip1-full.tar.gz", "440f9a48a3bae258c70de610f7a78cfc56b536bdb9b81ef750f8d3918382515e"),
    "zsteg": (GEMS % ("zsteg", "0.2.14"), "761ee35a8512630606946187ed1a3150c6ab30dd5e32cefe48ebb2b874190f6f"),
    "zpng": (GEMS % ("zpng", "0.4.6"), "40f4629f7dac4864662fa5cdfe7b410cc4bc8e72e271d39551f084291e64246e"),
    "iostruct": (GEMS % ("iostruct", "0.7.0"), "e93f2ffea3b79a0e1045f0e0bd3f202368d89c53b692878e693cf50603bae49c"),
    "rainbow": (GEMS % ("rainbow", "3.1.1"), "039491aa3a89f42efa1d6dec2fc4e62ede96eb6acd95e52f1ad581182b79bc6a"),
}
GEM_NAMES = ("zsteg", "zpng", "iostruct", "rainbow")
STDLIB = "usr/local/lib/ruby/3.4.0/"
STDLIB_FILES = ("set.rb", "singleton.rb", "forwardable.rb", "forwardable/impl.rb")
MOST_PAGES = 1024 * 1024 * 1024 // 65536      # 1 GB. Without it, a tool can take 4 GB.
CUSTOM, MEMORY = 0, 5                         # kinds of section in a WebAssembly file
SAMPLES = 240
LONGEST = 120                                 # seconds for a program in the comparison
README = """These programs are run by Pomelo's Forensic window. They are WebAssembly, and there is nothing here to start by hand.

binwalk.wasm  binwalk 3.1.0 (https://github.com/ReFirmLabs/binwalk, MIT), changed for a computer of 32 bits.
ruby.wasm     Ruby 3.4 as built by ruby.wasm 2.10.1 (https://github.com/ruby/ruby.wasm, Ruby's licence or BSD-2-Clause), without its
              names for debugging. In it are zlib (Zlib), OpenSSL 3.2.0 (Apache-2.0), libyaml (MIT) and wasi-libc (MIT and others).
ruby.files    zsteg 0.2.14 (https://github.com/zed-0xff/zsteg, MIT), with zpng, iostruct and rainbow (MIT) and a few files of Ruby's library.

The licence texts are in LICENSES. Some come without a file of their own. These are under the MIT licence, whose words are in LICENSES/zpng:
zsteg by Andrey "Zed" Zaikin; libyaml, Copyright (c) 2017-2020 Ingy dot Net and (c) 2006-2016 Kirill Simonov; musl, which wasi-libc is made
from, Copyright (c) 2005-2020 Rich Felker, et al. OpenSSL is under the Apache License 2.0, whose words are in LICENSES/adler2-2.0.0.

tools/build-forensic-tools.py in https://github.com/zzvimalzz/pomelo shows how each was made and what is changed.
"""
RUNNER = """
import { WASI } from 'node:wasi'; import fs from 'node:fs';
const [module, out, ...rest] = process.argv.slice(2), compiled = new WebAssembly.Module(fs.readFileSync(module)), ruby = rest.length > 0;
const all = {};
for (const name of fs.readdirSync('in')) {
  const stdout = fs.openSync('stdout', 'w');
  const wasi = new WASI({ version: 'preview1', args: ruby ? ['ruby', '--disable-gems', '/z/run.rb', '/in/' + name] : ['binwalk', '/in/' + name],
    preopens: { '/in': 'in', ...(ruby && { '/z': rest[0] + '/z', '/usr': rest[0] + '/usr' }) }, stdout, returnOnExit: true });
  const code = wasi.start(new WebAssembly.Instance(compiled, wasi.getImportObject()));
  fs.closeSync(stdout);
  if (code) throw new Error(`${name} ended with ${code}`);
  all[name] = fs.readFileSync('stdout', 'utf8');
}
fs.writeFileSync(out, JSON.stringify(all));
"""


def fetch(name, into):
    url, expected = SOURCES[name]
    print("downloading", url, flush=True)
    with urllib.request.urlopen(url) as answer:
        data = answer.read()
    got = hashlib.sha256(data).hexdigest()
    if got != expected:
        sys.exit("%s has SHA-256 %s, expected %s" % (url, got, expected))
    if name in GEM_NAMES:
        with tarfile.open(fileobj=io.BytesIO(data)) as gem:
            data = gem.extractfile("data.tar.gz").read()
    folder = into / name
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        archive.extractall(folder, filter="tar")
    inside = list(folder.iterdir())
    return folder if name in GEM_NAMES else inside[0]


def patch(folder, name):
    subprocess.run(["patch", "-p1", "--fuzz=0", "-i", str(HERE / name)], cwd=folder, check=True)


def number(data, at):
    value = shift = 0
    while True:
        value |= (data[at] & 127) << shift
        shift += 7
        at += 1
        if data[at - 1] < 128:
            return value, at


def packed(value):
    out = bytearray()
    while value > 127:
        out.append(value & 127 | 128)
        value >>= 7
    return bytes(out + bytes([value]))


def finished(module):
    out, at, capped = [module[:8]], 8, False
    while at < len(module):
        kind = module[at]
        size, body = number(module, at + 1)
        content, at = module[body:body + size], body + size
        if kind == CUSTOM:
            continue
        if kind == MEMORY:
            count, flags = number(content, 0)
            least, _ = number(content, flags + 1)
            if count != 1:
                sys.exit("a module with %d memories" % count)
            content, capped = b"\x01\x01" + packed(least) + packed(MOST_PAGES), True
        out.append(bytes([kind]) + packed(len(content)) + content)
    if not capped:
        sys.exit("a module without a memory of its own")
    return b"".join(out)


def build_binwalk(work):
    source, lzma_sys, sdk = (fetch(name, work) for name in ("binwalk", "lzma-sys", "wasi-sdk"))
    shutil.copy(source / "Cargo.toml.orig", source / "Cargo.toml")
    patch(source, "binwalk.patch")
    shutil.copy(HERE / "main.rs", source / "src" / "main.rs")
    patch(lzma_sys, "lzma-sys.patch")
    lzma_sys.rename(source.parent / "lzma-sys")
    env = {**os.environ, "CC_wasm32_wasip1": str(sdk / "bin/clang"), "AR_wasm32_wasip1": str(sdk / "bin/llvm-ar"),
           "CFLAGS_wasm32_wasip1": "--sysroot=%s -D_WASI_EMULATED_SIGNAL" % (sdk / "share/wasi-sysroot"), "CARGO_TARGET_DIR": str(work / "target")}
    subprocess.run(["cargo", "build", "--release", "--target", "wasm32-wasip1"], cwd=source, env=env, check=True)
    tree = subprocess.run(["cargo", "metadata", "--format-version", "1", "--filter-platform", "wasm32-wasip1"], cwd=source, env=env, check=True, capture_output=True, text=True).stdout
    crates = {p["name"] + "-" + p["version"]: pathlib.Path(p["manifest_path"]).parent for p in json.loads(tree)["packages"]}
    return (work / "target/wasm32-wasip1/release/binwalk.wasm").read_bytes(), crates


def ruby_files(work, ruby):
    files = {}
    for name in GEM_NAMES:
        lib = fetch(name, work) / "lib"
        files.update({"z/lib/" + path.relative_to(lib).as_posix(): path.read_bytes() for path in sorted(lib.rglob("*.rb"))})
    prime = ruby / "usr/local/lib/ruby/gems/3.4.0/gems/prime-0.1.3"
    files["z/lib/prime.rb"] = (prime / "lib/prime.rb").read_bytes()
    files["z/lib/zsteg/file_cmd.rb"] = (HERE / "file_cmd.rb").read_bytes()
    files["z/run.rb"] = (HERE / "run.rb").read_bytes()
    files.update({STDLIB + name: (ruby / STDLIB / name).read_bytes() for name in STDLIB_FILES})
    return files


def archive_of(files):
    head = json.dumps([[path, len(data)] for path, data in files.items()]).encode()
    return struct.pack("<I", len(head)) + head + b"".join(files.values())


def licences(work, crates, ruby):
    found = {name: work / name for name in GEM_NAMES}
    found.update(crates)
    found["ruby"] = ruby / "usr/local/lib/ruby/gems/3.4.0/gems/prime-0.1.3"
    texts = {}
    for name, folder in sorted(found.items()):
        for path in sorted(folder.iterdir()):
            if path.is_file() and re.match(r"(licen[cs]e|copying|unlicense|bsdl)", path.name, re.I):
                texts["%s/%s" % (name, path.name)] = path.read_bytes()
    return texts


def png(width, height, rows, colour):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    pixels = zlib.compress(b"".join(b"\x00" + bytes(row) for row in rows))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, colour, 0, 0, 0)) + chunk(b"IDAT", pixels) + chunk(b"IEND", b"")


def bmp(width, height, rows):
    data = b"".join(bytes(row) + b"\x00" * (-len(row) % 4) for row in reversed(rows))
    return b"BM" + struct.pack("<IHHIIiiHHIIiiII", 54 + len(data), 0, 0, 54, 40, width, height, 1, 24, 0, len(data), 0, 0, 0, 0) + data


def noise(rng, width, height, channels):
    return [[rng.randrange(256) for _ in range(width * channels)] for _ in range(height)]


def hide(rows, message, bits, places, channels):
    stream = [byte >> i & 1 for byte in message for i in range(7, -1, -1)]
    at = 0
    for row in rows:
        for x in range(0, len(row), channels):
            for place in places:
                for bit in range(bits - 1, -1, -1):
                    if at < len(stream):
                        row[x + place] = row[x + place] & ~(1 << bit) | stream[at] << bit
                        at += 1


def hidden_samples(rng):
    message = b"The quick brown fox jumps over 13 lazy dogs."
    for n, (kind, channels) in enumerate([("rgb", 3), ("rgba", 4), ("grey", 1), ("bmp", 3)] * 5):
        rows = noise(rng, 64, 64, channels)
        bits, places = 1 + n % 4, (range(channels) if n % 3 else [n % channels])
        hide(rows, message if n % 5 else zlib.compress(message * 9), bits, list(places), channels)
        yield ("%02d.bmp" % n, bmp(64, 64, rows)) if kind == "bmp" else ("%02d.png" % n, png(64, 64, rows, {"rgb": 2, "rgba": 6, "grey": 0}[kind]))


def mixed_samples(rng):
    text = b"".join(rng.choice([b"pomelo ", b"wheel ", b"forensic ", b"1234 "]) for _ in range(400))
    zipped, tarred = io.BytesIO(), io.BytesIO()
    with zipfile.ZipFile(zipped, "w", zipfile.ZIP_DEFLATED) as made:
        made.writestr("a.txt", text)
    with tarfile.open(fileobj=tarred, mode="w") as made:
        made.addfile(tarfile.TarInfo("a.txt"))
    parts = [zipped.getvalue(), tarred.getvalue(), gzip.compress(text, mtime=0), bz2.compress(text), lzma.compress(text), lzma.compress(text, lzma.FORMAT_ALONE), zlib.compress(text),
             png(40, 40, noise(rng, 40, 40, 3), 2), bmp(40, 40, noise(rng, 40, 40, 3)), b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n", b"\x7fELF" + bytes(rng.randrange(8) for _ in range(300))]
    for n in range(SAMPLES):
        data = bytearray(png(48, 48, noise(rng, 48, 48, 3), 2))
        for _ in range(1 + n % 4):
            data += rng.randbytes(rng.randrange(200)) + rng.choice(parts)
        if n % 2:
            for _ in range(6):
                data[rng.randrange(8, len(data))] = rng.randrange(256)
        # The original never ends on a bzip2 file that is cut off, so the last part is never at the end.
        data += rng.randbytes(100)
        yield "%03d.png" % n, bytes(data)


def run_in_node(work, module, samples, *ruby):
    shutil.rmtree(work / "in", ignore_errors=True)
    (work / "in").mkdir()
    for name, data in samples.items():
        (work / "in" / name).write_bytes(data)
    (work / "run.mjs").write_text(RUNNER)
    node = shutil.which("node") or shutil.which("node.exe") or sys.exit("Node.js was not found")
    subprocess.run([node, "--no-warnings", "run.mjs", module, "answers.json", *ruby], cwd=work, check=True, timeout=LONGEST)
    return json.loads((work / "answers.json").read_text(encoding="utf-8"))


def compare(what, samples, ours, theirs):
    different = [name for name in samples if ours[name] != theirs[name]]
    if different:
        name = different[0]
        sys.exit("%s answers otherwise than the original on %d of %d files, first on %s:\n%s\n%s" % (what, len(different), len(samples), name, ours[name], theirs[name]))
    print("%s: the answers of the original on %d files, %d finds" % (what, len(samples), sum(map(len, theirs.values()))), flush=True)
    if sum(map(len, theirs.values())) < len(samples):
        sys.exit("%s: the comparison found too little to mean anything" % what)


def check_binwalk(work, rng):
    samples = dict(mixed_samples(rng))
    ours = {name: json.loads(text) for name, text in run_in_node(work, "forensic/binwalk.wasm", samples).items()}
    theirs = {}
    for name in samples:
        (work / "log.json").unlink(missing_ok=True)
        subprocess.run([os.environ.get("BINWALK", "binwalk"), "-q", "-l", str(work / "log.json"), str(work / "in" / name)], check=True, capture_output=True, timeout=LONGEST)
        found = json.loads((work / "log.json").read_text())[0]["Analysis"]["file_map"]
        theirs[name] = [{key: one[key] for key in ("offset", "name", "size", "confidence", "description")} for one in found]
    compare("binwalk", samples, ours, theirs)


def check_zsteg(work, rng):
    samples = dict(hidden_samples(rng))
    written = {"\\" + letter: actual for letter, actual in zip('"\\nrt#', '"\\\n\r\t#')}
    ours, theirs = {}, {}
    for name, text in run_in_node(work, "forensic/ruby.wasm", samples, "ruby-files").items():
        rows = [line.split("\t") for line in text.splitlines()]
        ours[name] = [[where, b64decode(start).decode("latin-1")] for where, kind, _, _, start, _ in rows if kind == "text"]
        out = subprocess.run(["zsteg", "--no-color", str(work / "in" / name)], check=True, capture_output=True, timeout=LONGEST).stdout.decode("latin-1").replace("\r", "\n")
        found = re.findall(r'^(b\d,\S+) *\.\. text: (?:"(.*)"|\["(.*)" repeated (\d+) times\])$', out, re.M)
        # What the program `file` has a name for, the original does not give as text.
        named = re.findall(r"^(b\d,\S+) *\.\. file: ", out, re.M)
        ours[name] = [row for row in ours[name] if row[0] not in named]
        theirs[name] = [[where, re.sub(r'\\["\\nrt#]', lambda m: written[m[0]], whole or one) * int(times or 1)] for where, whole, one, times in found]
    compare("zsteg", samples, ours, theirs)


def main(out):
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as folder:
        work = pathlib.Path(folder)
        with tempfile.TemporaryDirectory() as sources:
            sources = pathlib.Path(sources)
            binwalk, crates = build_binwalk(sources)
            ruby = fetch("ruby", sources)
            files = ruby_files(sources, ruby)
            made = {"binwalk.wasm": finished(binwalk), "ruby.wasm": finished((ruby / "usr/local/bin/ruby").read_bytes()), "ruby.files": archive_of(files), "README.txt": README.encode()}
            made.update({"LICENSES/" + name: text for name, text in licences(sources, crates, ruby).items()})
        for base, contents in (("forensic", made), ("ruby-files", files)):
            for name, data in contents.items():
                (work / base / name).parent.mkdir(parents=True, exist_ok=True)
                (work / base / name).write_bytes(data)
        rng = random.Random(1)
        check_binwalk(work, rng)
        check_zsteg(work, rng)
    with zipfile.ZipFile(out / NAME, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in made.items():
            archive.writestr(zipfile.ZipInfo("forensic/" + name, (2026, 1, 1, 0, 0, 0)), data, zipfile.ZIP_DEFLATED)
    digest = hashlib.sha256((out / NAME).read_bytes()).hexdigest()
    (out / "SHA256SUMS.txt").write_text("%s  %s\n" % (digest, NAME))
    print("%s: %d bytes, SHA-256 %s" % (NAME, (out / NAME).stat().st_size, digest))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(pathlib.Path(sys.argv[1]).resolve())
