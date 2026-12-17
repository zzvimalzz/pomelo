// SPDX-License-Identifier: AGPL-3.0-or-later
// Compress for audio: FLAC keeps every sample, the lossy codecs are written again with the same codec at the rate the setting asks for, a file
// already near that rate is left alone without encoding, tags, chapters and cover art survive, and what cannot be kept is refused with a reason.
//   node test/integration/conversion/compress-audio.test.js
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const convert = require('../../../src/features/conversion');
const { audioPlan } = require('../../../src/features/conversion/engines/ffmpeg/compress');
const { addTags } = require('../../../src/features/conversion/engines/ffmpeg/mp4-tags');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const reasonOf = (promise) => promise.then(() => null, (e) => e.message);

(async () => {
  const engines = convert.detectEngines();
  if (!engines.ffmpeg) { console.log('  skip: FFmpeg is not installed'); finish(); return; }
  const ff = (...args) => spawnSync(engines.ffmpeg, ['-hide_banner', '-nostdin', '-y', ...args], { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26 });
  const dir = tmp.dir('compress-audio');
  const f = (name) => path.join(dir, name);
  const size = (file) => fs.statSync(file).size;
  const probe = (file) => ff('-i', file).stderr;
  const hash = (file, ...select) => /=(\w+)/.exec(ff('-i', file, ...select, '-f', 'hash', '-hash', 'md5', '-').stdout)?.[1];
  const pcm = (file) => hash(file, '-map', '0:a:0');
  const cover = (file) => hash(file, '-map', '0:v:0', '-c', 'copy');
  const created = (file) => { const d = fs.readFileSync(file); return d.readUInt32BE(d.indexOf('mvhd') + 8); };
  const seconds = (file) => { const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(probe(file)); return +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]); };
  const squeeze = (file, level = 3, extra = {}) => convert.convertFile(file, 'compress', { level, ...extra });

  const tags = ['-metadata', 'title=Test Song', '-metadata', 'artist=Test Artist', '-metadata', 'REPLAYGAIN_TRACK_GAIN=-6.50 dB'];
  ff('-f', 'lavfi', '-i', 'testsrc2=size=300x300:rate=1', '-frames:v', '1', f('cover.jpg'));
  fs.writeFileSync(f('chapters.txt'), ';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=3000\ntitle=One\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=3000\nEND=6000\ntitle=Two\n');
  ff('-f', 'lavfi', '-i', 'aevalsrc=0.3*sin(2*PI*440*t)+0.15*sin(2*PI*660*t)+0.1*(random(0)-0.5)|0.25*sin(2*PI*523*t)+0.2*sin(2*PI*784*t)+0.1*(random(1)-0.5):d=6:s=44100', f('music.wav'));
  const song = f('music.wav');

  const make = (name, codecArgs, { art = false, chapters = false } = {}) => {
    const out = f(name);
    const result = ff('-i', song, ...(art ? ['-i', f('cover.jpg')] : []), ...(chapters ? ['-i', f('chapters.txt')] : []), '-map', '0:a',
      ...(art ? ['-map', '1:v', '-c:v', 'mjpeg', '-disposition:v', 'attached_pic'] : []), ...(chapters ? ['-map_chapters', art ? '2' : '1'] : []), ...codecArgs, ...tags, ...(name.endsWith('.m4a') && !art ? ['-movflags', '+use_metadata_tags'] : []), out);
    expect(`${name} was made`, result.status === 0 && fs.existsSync(out), result.stderr.split('\n').slice(-3).join(' '));
    return out;
  };

  console.log('FLAC keeps every sample, its tags and its cover');
  const flac = make('weak.flac', ['-c:a', 'flac', '-compression_level', '0', '-sample_fmt', 's16'], { art: true });
  {
    const [out] = await squeeze(flac);
    expect('the result is a new file called weak.pomelo.flac', path.basename(out) === 'weak.pomelo.flac');
    expect(`it is smaller (${size(flac)} to ${size(out)})`, size(out) < size(flac) * 0.95);
    expect('the decoded samples are identical', pcm(out) === pcm(flac));
    expect('title, artist and ReplayGain are kept', /title\s*: Test Song/.test(probe(out)) && /artist\s*: Test Artist/.test(probe(out)) && /REPLAYGAIN_TRACK_GAIN\s*: -6.50 dB/.test(probe(out)));
    expect('the cover is byte for byte the same', !!cover(flac) && cover(out) === cover(flac));
    expect('the source file is still there', fs.existsSync(flac));
  }
  const tight = make('tight.flac', ['-c:a', 'flac', '-compression_level', '12', '-sample_fmt', 's16']);
  expect('a FLAC already at the highest level is already small and nothing is left', (await squeeze(tight)).length === 0 && !fs.existsSync(f('tight.pomelo.flac')));

  console.log('a lossy file comes out smaller with the same codec, and a higher setting keeps more');
  const mp3 = make('loud.mp3', ['-c:a', 'libmp3lame', '-b:a', '320k', '-id3v2_version', '3'], { art: true, chapters: true });
  const sizes = {};
  for (const level of [1, 3, 5]) {
    const [out] = await squeeze(mp3, level);
    sizes[level] = size(out);
    expect(`level ${level}: loud.pomelo.mp3 is an MP3 of the same length`, path.basename(out) === 'loud.pomelo.mp3' && /Audio: mp3/.test(probe(out)) && Math.abs(seconds(out) - seconds(mp3)) < 0.1);
    if (level === 3) {
      const text = probe(out);
      expect('level 3 keeps the tags, the two chapters, and the cover byte for byte', /title\s*: Test Song/.test(text) && /REPLAYGAIN_TRACK_GAIN/.test(text) && (text.match(/Chapter #/g) || []).length === 2 && cover(out) === cover(mp3));
    }
    fs.rmSync(out);
  }
  expect(`sizes fall from level 5 to level 1 (${sizes[5]}, ${sizes[3]}, ${sizes[1]})`, sizes[1] < sizes[3] && sizes[3] < sizes[5] && sizes[5] < size(mp3));

  // The MP4 muxer writes a cover only without use_metadata_tags, so ReplayGain is added by hand, as a tagging program does.
  const m4a = make('phone.m4a', ['-c:a', 'aac', '-b:a', '256k'], { art: true, chapters: true });
  expect('the M4A source carries a cover', !!cover(m4a));
  expect('and ReplayGain tags that FFmpeg reads', addTags(m4a, { replaygain_track_gain: '-6.50 dB', replaygain_track_peak: '0.987654' }) && /replaygain_track_gain: -6.50 dB/.test(probe(m4a)));
  {
    const [out] = await squeeze(m4a);
    const text = probe(out);
    expect(`an M4A stays AAC in an M4A (${size(m4a)} to ${size(out)})`, path.extname(out) === '.m4a' && /Audio: aac/.test(text) && size(out) < size(m4a) * 0.95);
    expect('and keeps tags, chapters and the cover byte for byte', /title\s*: Test Song/.test(text) && /artist\s*: Test Artist/.test(text) && (text.match(/Chapter #/g) || []).length === 2 && cover(out) === cover(m4a));
    expect('and its ReplayGain', /replaygain_track_gain: -6.50 dB/.test(text) && /replaygain_track_peak: 0.987654/.test(text));
    expect('and decodes without a complaint', !ff('-v', 'error', '-i', out, '-f', 'null', '-').stderr.trim());
  }
  const plain = make('plain.m4a', ['-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart'], { art: true });
  const untouched = fs.readFileSync(plain);
  expect('tags are not added to a layout that is not the one FFmpeg writes', !addTags(plain, { replaygain_track_gain: '-1 dB' }) && untouched.equals(fs.readFileSync(plain)));
  const tagged = make('podcast.m4a', ['-c:a', 'aac', '-b:a', '256k', '-metadata', 'creation_time=2020-05-04T10:11:12Z']);
  {
    const [out] = await squeeze(tagged);
    expect('an M4A with no cover keeps its custom tags', /REPLAYGAIN_TRACK_GAIN/.test(probe(out)));
    expect('and its date in the movie header, even though the source holds the date twice', created(tagged) > 0 && created(out) === created(tagged));
  }
  const ogg = make('voice.ogg', ['-c:a', 'libvorbis', '-q:a', '8']);
  const opus = make('podcast.opus', ['-c:a', 'libopus', '-b:a', '192k']);
  for (const [file, codec] of [[ogg, 'vorbis'], [opus, 'opus']]) {
    const [out] = await squeeze(file, 1);
    expect(`${path.basename(file)} is written again as ${codec} (${size(file)} to ${size(out)}) with its tags`, new RegExp(`Audio: ${codec}`).test(probe(out)) && size(out) < size(file) * 0.95 && /title\s*: Test Song/.test(probe(out)));
  }

  console.log('an OGG or OPUS file keeps its cover with its type and description, and a Vorbis file keeps its chapters');
  ff('-f', 'lavfi', '-i', 'testsrc2=size=1100x1100:rate=1', '-vf', 'noise=alls=60:allf=t', '-frames:v', '1', f('big.png'));
  ff('-f', 'lavfi', '-i', 'aevalsrc=0.3*sin(2*PI*440*t)+0.1*(random(0)-0.5)|0.25*sin(2*PI*523*t)+0.1*(random(1)-0.5):d=40:s=44100', f('score.wav'));
  ff('-f', 'lavfi', '-i', 'testsrc2=size=32x32:rate=1', '-frames:v', '1', f('tiny.jpg'));
  const block = (file, mime, type, description) => {
    const word = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
    const text = (s) => Buffer.concat([word(Buffer.byteLength(s)), Buffer.from(s)]);
    const data = fs.readFileSync(file);
    return Buffer.concat([word(type), text(mime), text(description), word(1), word(1), word(24), word(0), word(data.length), data]).toString('base64');
  };
  // A picture is too long for the command line, so the source gets it from a file. The second of two pictures is written under another name,
  // because FFmpeg writes one comment of a name, and is renamed in the finished file.
  const CRC = Array.from({ length: 256 }, (_, i) => { let r = i << 24; for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; return r >>> 0; });
  const makeOgg = (name, codecArgs, pictures, { chapters = false } = {}) => {
    fs.writeFileSync(f(`${name}.txt`), `;FFMETADATA1\n${pictures.map((p, i) => `METADATA_BLOCK_PICTUR${i ? 'X' : 'E'}=${block(...p)}\n`).join('')}`);
    const out = f(name);
    const result = ff('-i', f('score.wav'), '-f', 'ffmetadata', '-i', f(`${name}.txt`), ...(chapters ? ['-f', 'ffmetadata', '-i', f('chapters.txt'), '-map_chapters', '2'] : []), '-map', '0:a', '-map_metadata:g', '1:g', ...codecArgs, ...tags, out);
    expect(`${name} was made`, result.status === 0 && fs.existsSync(out), result.stderr.split('\n').slice(-3).join(' '));
    if (pictures.length > 1) {
      const bytes = fs.readFileSync(out);
      bytes[bytes.indexOf('METADATA_BLOCK_PICTURX') + 21] = 69;
      for (let at = 0, length; at < bytes.length; at += length) {
        const segments = bytes[at + 26];
        length = 27 + segments + bytes.subarray(at + 27, at + 27 + segments).reduce((a, b) => a + b, 0);
        bytes.writeUInt32LE(0, at + 22);
        let crc = 0;
        for (let i = at; i < at + length; i++) crc = ((crc << 8) ^ CRC[((crc >>> 24) ^ bytes[i]) & 255]) >>> 0;
        bytes.writeUInt32LE(crc, at + 22);
      }
      fs.writeFileSync(out, bytes);
    }
    return out;
  };
  const sleeve = 'Back = of; the #1 sleeve';
  const lines = ['-metadata', 'CHAPTER001=00:00:00.000', '-metadata', 'CHAPTER001NAME=One', '-metadata', 'CHAPTER002=00:00:03.000', '-metadata', 'CHAPTER002NAME=Two'];
  const chapters = (text) => (text.match(/Chapter #/g) || []).length;
  for (const [name, codecArgs] of [['sleeve.opus', ['-c:a', 'libopus', '-b:a', '192k']], ['sleeve.ogg', ['-c:a', 'libvorbis', '-q:a', '8', ...lines]]]) {
    const source = makeOgg(name, codecArgs, [[f('big.png'), 'image/png', 4, sleeve]], { chapters: name.endsWith('opus') });
    const [out] = await squeeze(source, 1);
    const text = probe(out);
    expect(`${name} comes out smaller (${size(source)} to ${size(out)}) with the cover byte for byte (3 MB)`, size(out) < size(source) * 0.95 && !!cover(source) && cover(out) === cover(source));
    expect('the cover keeps its type and description, once', /comment\s*: Cover \(back\)/.test(text) && text.includes(`title           : ${sleeve}`) && (text.match(/\(attached pic\)/g) || []).length === 1);
    expect('the title, artist, ReplayGain and decoding are as before', /title\s*: Test Song/.test(text) && /artist\s*: Test Artist/.test(text) && /REPLAYGAIN_TRACK_GAIN\s*: -6.50 dB/.test(text) && !ff('-v', 'error', '-i', out, '-f', 'null', '-').stderr.trim());
    expect('and both chapters are there', chapters(text) === 2 && /title\s*: One/.test(text));
    fs.rmSync(out);
  }
  const talk = make('talk.ogg', ['-c:a', 'libvorbis', '-q:a', '8', ...lines]);
  expect('a Vorbis file with chapters and no cover reads as having them', chapters(probe(talk)) === 2);
  {
    const [out] = await squeeze(talk, 1);
    expect('and still has both when it is written again', chapters(probe(out)) === 2 && /title\s*: One/.test(probe(out)));
  }

  console.log('a file near the rate is left alone without encoding');
  const small = make('small.mp3', ['-c:a', 'libmp3lame', '-b:a', '128k']);
  for (const level of [1, 3, 5]) expect(`a 128 kbit/s MP3 is already small at level ${level}`, (await squeeze(small, level)).length === 0);
  expect('and the plan for it is to do nothing, so no encoder starts', audioPlan('mp3', probe(small), size(small), 3) === null);
  const mono = make('speech.mp3', ['-c:a', 'libmp3lame', '-b:a', '128k', '-ac', '1']);
  expect('a stereo MP3 and a mono one at 128 kbit/s are judged on the rate for their channels', audioPlan('mp3', probe(small), size(small), 3) === null && audioPlan('mp3', probe(mono), size(mono), 3) !== null);
  const alac = make('lossless.m4a', ['-c:a', 'alac']);
  expect('Apple Lossless is already small and is not touched', (await squeeze(alac)).length === 0 && !fs.existsSync(f('lossless.pomelo.m4a')));

  console.log('what cannot be kept or is not what it says is refused and leaves nothing');
  const refused = async (file, reason) => {
    const before = fs.readdirSync(dir).length;
    const said = await reasonOf(squeeze(file, 1));
    expect(`${path.basename(file)} is refused: "${reason}"`, said === reason, said);
    expect('and no file is left behind', fs.readdirSync(dir).length === before);
  };
  const twoCovers = makeOgg('two.opus', ['-c:a', 'libopus', '-b:a', '192k'], [[f('tiny.jpg'), 'image/jpeg', 3, ''], [f('tiny.jpg'), 'image/jpeg', 4, '']]);
  expect('an Opus file with two covers is read as having two', (probe(twoCovers).match(/\(attached pic\)/g) || []).length === 2);
  await refused(twoCovers, "This file has cover art Pomelo can't keep");
  fs.copyFileSync(flac, f('wrong.mp3'));
  await refused(f('wrong.mp3'), 'This file is not really a .mp3 file');
  fs.writeFileSync(f('text.flac'), 'not audio at all');
  await refused(f('text.flac'), 'This file is not really a .flac file');

  console.log('what is offered');
  for (const ext of ['flac', 'mp3', 'm4a', 'aac', 'ogg', 'opus']) expect(`${ext} can be compressed`, convert.canConvert(ext, 'compress'));
  for (const ext of ['wav', 'aiff', 'wma']) expect(`${ext} cannot`, !convert.canConvert(ext, 'compress'));

  console.log('cancel stops FFmpeg and leaves no file');
  ff('-f', 'lavfi', '-i', 'anoisesrc=d=300:c=white:r=44100', '-ac', '2', '-c:a', 'flac', '-compression_level', '0', f('long.flac'));
  const before = fs.readdirSync(dir).length;
  const controller = new AbortController();
  const running = reasonOf(squeeze(f('long.flac'), 3, { signal: controller.signal }));
  setTimeout(() => controller.abort(), 600);
  expect('it ends as cancelled', (await running) === 'Cancelled');
  expect('and no partial file is left', fs.readdirSync(dir).length === before);

  finish();
})().catch((e) => { console.error(e); finish(2); });
