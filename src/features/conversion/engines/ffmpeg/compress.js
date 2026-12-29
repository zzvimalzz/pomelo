// SPDX-License-Identifier: AGPL-3.0-or-later
// What Compress does to an audio or video file, decided from what FFmpeg says about it. FLAC is written again at its highest level, a lossy
// song with the same codec at the rate the setting asks for, and only when it is well above that rate. A video keeps its codec, size, frames and
// sound, and only the picture is encoded again. Nothing here starts a process.
const { pick } = require('../../catalog/compress-levels');
const { coverStreams } = require('./cover-art');

const CODEC = { flac: 'flac', mp3: 'mp3', m4a: 'aac', aac: 'aac', ogg: 'vorbis', opus: 'opus' };
const KBPS_ROW = { mp3: 'mp3Kbps', aac: 'aacKbps', vorbis: 'vorbisKbps', opus: 'opusKbps' };

// The name FFmpeg gives the container of each video extension.
const CONTAINER = { mp4: 'mov', mov: 'mov', m4v: 'mov', mkv: 'matroska', webm: 'matroska' };
// The encoder that writes each codec again, and its row of CRF values.
const ENCODER = { h264: ['libx264', 'x264'], hevc: ['libx265', 'x265'], vp9: ['libvpx-vp9', 'vp9'] };

// A file at or below this multiple of the rate a setting aims at is left alone: a second encode would stack another loss on it for a small saving
// or none. 1.25 leaves a 128 kbit/s MP3 as it is at every setting, and still takes a 256 kbit/s one down.
const MARGIN = 1.25;

const lengthOf = (text) => {
  const m = /^ *Duration:\s*(\d+):(\d+):([\d.]+)/m.exec(text);
  return m ? +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]) : 0;
};

// What FFmpeg prints for `-i file`: the first audio stream, how many pictures are attached, and the length.
function parse(text) {
  const audio = /Stream #\S+: Audio: (\w+)([^\n]*)/.exec(text);
  if (!audio || !/\d+ Hz/.test(audio[2])) return null;                                // a damaged file can come back as a stream with no sample rate
  const layout = /, (mono|stereo|(\d)\.(\d)|(\d+) channels)/.exec(audio[2]);
  const channels = !layout ? 2 : layout[1] === 'mono' ? 1 : layout[1] === 'stereo' ? 2 : layout[4] ? +layout[4] : +layout[2] + +layout[3];
  return {
    codec: audio[1],
    channels,
    kbps: Number(/(\d+) kb\/s/.exec(audio[2])?.[1]) || 0,
    seconds: lengthOf(text),
    covers: coverStreams(text).length,
  };
}

// use_metadata_tags writes the date a second time as a tag, FFmpeg then reads both as "date;date", and encoding that loses the date in the
// movie header. The first value is passed by hand so a file that already holds two still comes out with one.
const creationTime = (text) => {
  const date = /^ {4}creation_time *: ([^;\r\n]+)/m.exec(text)?.[1];
  return date ? ['-metadata', `creation_time=${date}`] : [];
};

// The tags an M4A with a cover loses in audioPlan, to be written again once the file exists. Only top-level tags match: a stream's are indented more.
const lateTags = (from, text) => (from === 'm4a' && parse(text)?.covers
  ? Object.fromEntries([...text.matchAll(/^ {4}(replaygain_\w+) *: ([^\r\n]+)/gim)].map((m) => [m[1], m[2]]))
  : {});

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
    // use_metadata_tags keeps a file's own tags such as ReplayGain, but the MP4 muxer then has no place for a cover. A file with a cover is written
    // without it, keeps the cover and the ordinary tags (title, artist, album, ...), and gets its ReplayGain tags back from lateTags.
    case 'aac': return [...keep, '-c:a', 'aac', '-b:a', kbps, ...(from === 'm4a' ? [...(info.covers ? [] : ['-movflags', '+use_metadata_tags']), ...creationTime(text)] : [])];
    default: {
      // A picture is one comment, and a second comment of the same name replaces the first, so only one is written back.
      if (info.covers > 1) throw new Error("This file has cover art Pomelo can't keep");
      return ['-map', '0:a', '-c:a', ...(info.codec === 'vorbis' ? ['libvorbis', '-q:a', String(pick('vorbisQuality', level))] : ['libopus', '-b:a', kbps])];
    }
  }
}

// How to encode one video again: options for the whole file, picture for a trial of the video stream alone, the decoder options both need, the
// length, the rate of the video stream and the number of data tracks that are left behind. Throws the reason a file cannot be compressed. A
// line of FFmpeg's report is matched from its start, because a tag can hold any text.
function videoPlan(from, text, size, level) {
  // The container is checked as well as the name: a playlist named .mp4 would have FFmpeg read the files it lists.
  if (!new RegExp(`^Input #0, ${CONTAINER[from]},`, 'm').test(text)) throw new Error(`This file is not really a .${from} file`);
  const video = [...text.matchAll(/^ *Stream #\S+: Video: (.*)$/gm)].map((m) => m[1]).find((line) => !line.includes('(attached pic)'));
  if (!video) throw new Error('This file has no video');
  const codec = /^\w+/.exec(video)[0];
  const left = new Error('Videos in this format are left as they are');
  if (!Object.hasOwn(ENCODER, codec)) throw left;
  const [encoder, row] = ENCODER[codec];
  // Profiles 5 and 7 carry their colour in the Dolby Vision layer, which a new encode drops.
  if (/^ *DOVI configuration record:.*profile: [57],/m.test(text)) throw new Error('HDR videos are left as they are');
  const [, pixels, colour = '', width, height] = /^\w+(?: \([^)]*\))*, (\w+)(\(.*?\))?, (\d+)x(\d+)/.exec(video) || [];
  const tenBit = pixels === 'yuv420p10le';
  const mp4 = CONTAINER[from] === 'mov';
  // Only H.264 in MP4, MOV and M4V can be written again with its field order. FFmpeg's Matroska muxer writes the order of a stream it encoded
  // swapped ("top coded first"), which a player that trusts the file could show reversed, so interlaced MKV is left alone.
  const fields = /(top|bottom) (coded )?first/.exec(colour);
  const field = fields && codec === 'h264' && mp4 && !fields[2] ? { top: 'tff', bottom: 'bff' }[fields[1]] : null;
  // Only libvpx-vp9 decodes the alpha plane of a VP9 video, and it writes it again at 8 bits.
  const seeThrough = /^ *alpha_mode *: *1/im.test(text);
  if (!['yuv420p', 'yuvj420p', 'yuv420p10le'].includes(pixels) || (fields && !field) || (seeThrough && (codec !== 'vp9' || pixels !== 'yuv420p'))) throw left;

  // x265 at medium is too slow above 1080p; veryfast comes out about 5% bigger there.
  const large = width * height > 1920 * 1088;
  const speed = {
    h264: ['-preset', 'medium', '-rc-lookahead', '20', ...(field ? ['-x264-params', `${field}=1`] : [])],
    hevc: ['-preset', large ? 'veryfast' : 'medium', '-x265-params', `log-level=error:frame-threads=2:pools=8:rc-lookahead=${large ? 10 : 15}`],
    vp9: ['-b:v', '0', '-row-mt', '1', '-cpu-used', '4'],
  }[codec];
  // An encoder holds whole frames for each thread and for each frame it looks ahead, 12 to 25 MB apiece in 4K. These limits took 30% to 40% off
  // the memory in 1080p, at the same speed, size and SSIM.
  const picture = ['-c:v:0', encoder, ...speed, '-crf', String(pick(row, level)), '-threads', '8', '-fps_mode:v:0', 'passthrough',
    ...(tenBit ? ['-pix_fmt:v:0', 'yuv420p10le'] : []), ...(seeThrough ? ['-pix_fmt:v:0', 'yuva420p'] : [])];
  const covers = coverStreams(text);
  // FFmpeg leaves a WEBM's attachments out without a word.
  if (covers.length && from === 'webm') throw new Error("This file has cover art Pomelo can't keep");
  const seconds = lengthOf(text);
  return {
    // Data tracks (a phone's motion readings) are not mapped: FFmpeg writes them broken or not at all.
    options: ['-map', '0:V:0', '-map', '0:a?', '-map', '0:s?', '-map', '0:t?', ...(mp4 ? ['-map', '0:v:disp:attached_pic?'] : []), '-c', 'copy', ...picture,
      // use_metadata_tags keeps a phone's own tags but has no place for a cover, and a file with a cover has ordinary tags.
      ...(mp4 ? ['-movflags', covers.length ? '+faststart' : '+faststart+use_metadata_tags'] : []), ...(mp4 && codec === 'hevc' ? ['-tag:v:0', 'hvc1'] : []), ...(from === 'm4v' ? ['-f', 'mp4'] : []), ...creationTime(text)],
    picture: ['-map', '0:V:0', ...picture],
    input: seeThrough ? ['-c:v', 'libvpx-vp9'] : [],
    covers: mp4 ? [] : covers,
    seconds,
    kbps: Number(/(\d+) kb\/s/.exec(video)?.[1]) || size * 8 / seconds / 1000,
    // Chapters and a timecode show up as data tracks too, and both are written again.
    dropped: (text.match(/^ *Stream #\S+: Data: (?!bin_data \(text|none \(tmcd)/gm) || []).length,
  };
}

module.exports = { audioPlan, lateTags, lengthOf, videoPlan, compressible: (ext) => Object.hasOwn(CODEC, ext) || Object.hasOwn(CONTAINER, ext) };
