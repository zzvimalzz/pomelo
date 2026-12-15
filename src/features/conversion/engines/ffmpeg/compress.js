// SPDX-License-Identifier: AGPL-3.0-or-later
// What Compress does to an audio file, decided from what FFmpeg says about it: FLAC is written again at its highest level, a lossy file again
// with the same codec at the rate the setting asks for, and only when the file is well above that rate. Nothing here starts a process.
const { pick } = require('../../catalog/compress-levels');

const CODEC = { flac: 'flac', mp3: 'mp3', m4a: 'aac', aac: 'aac', ogg: 'vorbis', opus: 'opus' };
const KBPS_ROW = { mp3: 'mp3Kbps', aac: 'aacKbps', vorbis: 'vorbisKbps', opus: 'opusKbps' };

// A file at or below this multiple of the rate a setting aims at is left alone: a second encode would stack another loss on it for a small saving
// or none. 1.25 leaves a 128 kbit/s MP3 as it is at every setting, and still takes a 256 kbit/s one down.
const MARGIN = 1.25;

// What FFmpeg prints for `-i file`: the first audio stream, whether a picture is attached, and the length.
function parse(text) {
  const audio = /Stream #\S+: Audio: (\w+)([^\n]*)/.exec(text);
  if (!audio || !/\d+ Hz/.test(audio[2])) return null;                                // a damaged file can come back as a stream with no sample rate
  const layout = /, (mono|stereo|(\d)\.(\d)|(\d+) channels)/.exec(audio[2]);
  const channels = !layout ? 2 : layout[1] === 'mono' ? 1 : layout[1] === 'stereo' ? 2 : layout[4] ? +layout[4] : +layout[2] + +layout[3];
  const length = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(text);
  return {
    codec: audio[1],
    channels,
    kbps: Number(/(\d+) kb\/s/.exec(audio[2])?.[1]) || 0,
    seconds: length ? +length[1] * 3600 + +length[2] * 60 + parseFloat(length[3]) : 0,
    cover: /Stream #\S+: Video: [^\n]*\(attached pic\)/.test(text),
  };
}

// The FFmpeg options for one file, or null when it is already small. Throws the reason a file cannot be compressed. kbps is the rate of
// two channels, so a file with one channel (speech) is asked for half of it and compared on the same footing.
function audioPlan(from, text, size, level) {
  const info = parse(text);
  if (info?.codec === 'alac' && from === 'm4a') return null;
  if (info?.codec !== CODEC[from]) throw new Error(`This file is not really a .${from} file`);
  const keep = ['-map', '0:a', '-map', '0:v?', '-c:v', 'copy'];
  if (from === 'flac') return [...keep, '-c:a', 'flac', '-compression_level', '12'];

  const row = KBPS_ROW[info.codec];
  const rate = info.kbps || (info.seconds ? size * 8 / info.seconds / 1000 : 0);
  const share = info.channels / 2;
  if (rate && rate / share <= pick(row, level) * MARGIN) return null;
  const kbps = `${Math.round(pick(row, level) * share)}k`;
  switch (info.codec) {
    case 'mp3': return [...keep, '-c:a', 'libmp3lame', '-q:a', String(pick('mp3Quality', level)), '-id3v2_version', '3'];
    case 'aac': return [...keep, '-c:a', 'aac', '-b:a', kbps, ...(from === 'm4a' ? ['-movflags', '+use_metadata_tags'] : [])];
    default: {
      // FFmpeg can read a picture from an Ogg file's comments but cannot write one back, so it would be lost without a word.
      if (info.cover) throw new Error("This file has cover art Pomelo can't keep");
      return ['-map', '0:a', '-c:a', ...(info.codec === 'vorbis' ? ['libvorbis', '-q:a', String(pick('vorbisQuality', level))] : ['libopus', '-b:a', kbps])];
    }
  }
}

module.exports = { audioPlan, compressible: (ext) => Object.hasOwn(CODEC, ext) };
