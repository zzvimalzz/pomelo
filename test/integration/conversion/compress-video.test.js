// SPDX-License-Identifier: AGPL-3.0-or-later
// Compress for video: the codec, size, frames, length, rotation, sound, subtitles and tags survive, a long video that would not shrink is
// left alone after a trial of a few pieces, and what cannot be kept is refused with a reason. 10-bit H.264, interlaced H.264 and VP9 with an
// alpha plane are written again as they were.
//   node test/integration/conversion/compress-video.test.js
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawnSync } = require('child_process');
const convert = require('../../../src/features/conversion');
const ffmpeg = require('../../../src/features/conversion/engines/ffmpeg');
const { videoPlan } = require('../../../src/features/conversion/engines/ffmpeg/compress');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const reasonOf = (promise) => promise.then(() => null, (e) => e.message);

(async () => {
  const engines = convert.detectEngines();
  if (!engines.ffmpeg) { console.log('  skip: FFmpeg is not installed'); finish(); return; }
  const ff = (...args) => spawnSync(engines.ffmpeg, ['-hide_banner', '-nostdin', '-y', ...args], { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26 });
  const dir = tmp.dir('compress-video');
  const f = (name) => path.join(dir, name);
  const size = (file) => fs.statSync(file).size;
  const probe = (file) => ff('-i', file).stderr;
  const sound = (file) => /=(\w+)/.exec(ff('-i', file, '-map', '0:a', '-c', 'copy', '-f', 'hash', '-hash', 'md5', '-').stdout)?.[1];
  const frames = (file) => ff('-noautorotate', '-i', file, '-map', '0:V:0', '-fps_mode', 'passthrough', '-f', 'framecrc', '-').stdout.split('\n').filter((l) => /^\d/.test(l)).length;
  const picture = (file) => /Video: (\w+).*?, (yuv\w+).*?, (\d+x\d+)/.exec(probe(file))?.slice(1).join(' ');
  const length = (file) => /Duration: ([\d:.]+)/.exec(probe(file))[1];
  // The date an MP4 player and Explorer show is the number in the movie header, in seconds since 1904.
  const dated = (file) => {
    const bytes = fs.readFileSync(file);
    return bytes.readUInt32BE(bytes.lastIndexOf('mvhd') + 8) === 2082844800 + Date.UTC(2020, 0, 2, 3, 4, 5) / 1000;
  };
  const squeeze = (file, level = 3, extra = {}) => convert.convertFile(file, 'compress', { level, ...extra });
  const make = (name, args) => {
    const out = f(name);
    const result = ff(...args, out);
    expect(`${name} was made`, result.status === 0 && fs.existsSync(out), result.stderr.split('\n').slice(-3).join(' '));
    return out;
  };
  const clip = (seconds, box = '640x360') => ['-f', 'lavfi', '-i', `testsrc2=size=${box}:rate=25:duration=${seconds},noise=alls=8:allf=t`, '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`];
  const x264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', '-c:a', 'aac'];

  // The result has the same codec, pixel format, size, frame count, length and sound, and is smaller.
  const same = (source, out) => {
    expect(`${path.basename(source)} comes out smaller (${size(source)} to ${size(out)})`, size(out) < size(source) * 0.95);
    expect(`with the same picture format (${picture(source)})`, picture(out) === picture(source), picture(out));
    expect('the same frames and length', frames(out) === frames(source) && length(out) === length(source), `${frames(out)} ${length(out)}`);
    expect('and the sound byte for byte', !!sound(source) && sound(out) === sound(source));
  };

  console.log('H.264 keeps its picture format, sound, tags and date, and a higher setting keeps more');
  const phone = make('phone.mp4', [...clip(4), ...x264, '-metadata', 'title=Test Clip', '-metadata', 'com.apple.quicktime.make=TestMaker', '-metadata', 'creation_time=2020-01-02T03:04:05Z', '-movflags', '+use_metadata_tags']);
  const sizes = {};
  for (const level of [1, 3, 5]) {
    const [out] = await squeeze(phone, level);
    expect(`level ${level}: the result is called phone.pomelo.mp4`, path.basename(out) === 'phone.pomelo.mp4');
    sizes[level] = size(out);
    if (level === 3) {
      same(phone, out);
      expect('the title, the maker and the date are kept', /title\s*: Test Clip/.test(probe(out)) && /com\.apple\.quicktime\.make: TestMaker/.test(probe(out)) && dated(out), probe(out));
      const [again] = await squeeze(out, 1);
      expect('and compressing the result once more keeps the date', dated(again), probe(again));
      fs.rmSync(again);
    }
    fs.rmSync(out);
  }
  expect(`sizes fall from level 5 to level 1 (${sizes[5]}, ${sizes[3]}, ${sizes[1]})`, sizes[1] < sizes[3] && sizes[3] < sizes[5]);
  expect('the source file is still there', fs.existsSync(phone));

  console.log('a turned 10-bit HEVC video keeps its stored size, its turn, its ten bits, its HDR colour and its timecode');
  const flat = make('flat.mov', [...clip(3), '-c:v', 'libx265', '-preset', 'ultrafast', '-crf', '10', '-x265-params', 'log-level=error', '-pix_fmt', 'yuv420p10le',
    '-vf', 'noise=alls=8:allf=t,setparams=color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc', '-tag:v', 'hvc1', '-c:a', 'aac', '-timecode', '00:00:00:00']);
  const turned = make('turned.mov', ['-display_rotation', '90', '-i', flat, '-map', '0', '-c', 'copy']);
  {
    const [out] = await squeeze(turned);
    const text = probe(out);
    same(turned, out);
    expect('the turn is kept and the picture is not rotated', /rotation of -?90/.test(probe(turned)) && /rotation of -?90/.test(text) && /640x360/.test(picture(out)), text);
    expect('it is still tagged hvc1 with the HLG colour', /hvc1/.test(text) && /bt2020nc\/bt2020\/arib-std-b67/.test(text), text);
    expect('and so is the timecode', /timecode\s*: 00:00:00:00/.test(text), text);
  }

  console.log('MKV keeps every track, its chapters and attachment; WEBM stays VP9; M4V and MP4 with a cover stay what they were');
  fs.writeFileSync(f('lines.srt'), '1\n00:00:00,000 --> 00:00:02,000\nHello\n');
  fs.writeFileSync(f('chapters.txt'), ';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=2000\ntitle=One\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=2000\nEND=4000\ntitle=Two\n');
  const mkv = make('film.mkv', [...clip(4), '-i', f('lines.srt'), '-i', f('chapters.txt'), '-map', '0:v', '-map', '1:a', '-map', '1:a', '-map', '2', '-map_chapters', '3', ...x264, '-c:s', 'srt',
    '-attach', f('lines.srt'), '-metadata:s:t', 'mimetype=text/plain']);
  {
    const [out] = await squeeze(mkv);
    const text = probe(out);
    same(mkv, out);
    const count = (re) => text.split('\n').filter((l) => /^ *(Stream|Chapter) #/.test(l) && re.test(l)).length;
    expect('two sound tracks, the subtitles, the attachment and both chapters are there', count(/Audio: aac/) === 2 && count(/Subtitle: subrip/) === 1 && count(/Attachment:/) === 1 && count(/Chapter #/) === 2, text);
  }
  const webm = make('web.webm', [...clip(3), '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '8', '-cpu-used', '6', '-row-mt', '1', '-pix_fmt', 'yuv420p', '-c:a', 'libopus']);
  same(webm, (await squeeze(webm))[0]);
  const m4v = make('home.m4v', [...clip(3), ...x264, '-f', 'mp4']);
  same(m4v, (await squeeze(m4v))[0]);
  make('cover.jpg', ['-f', 'lavfi', '-i', 'testsrc2=size=300x300:rate=1', '-frames:v', '1']);
  const art = make('art.mp4', ['-i', phone, '-i', f('cover.jpg'), '-map', '0', '-map', '1', '-c', 'copy', '-disposition:v:1', 'attached_pic']);
  {
    const [out] = await squeeze(art);
    const cover = (file) => /=(\w+)/.exec(ff('-i', file, '-map', '0:v:disp:attached_pic', '-c', 'copy', '-f', 'hash', '-hash', 'md5', '-').stdout)?.[1];
    expect('an MP4 keeps its cover byte for byte', !!cover(art) && cover(out) === cover(art), probe(out));
  }

  console.log('an MKV keeps its covers, their names, types and titles, and the files attached beside them');
  make('sleeve.png', ['-f', 'lavfi', '-i', 'testsrc2=size=600x400:rate=1', '-frames:v', '1']);
  const covered = make('covered.mkv', ['-i', phone, '-map', '0', '-c', 'copy', '-attach', f('lines.srt'), '-metadata:s:t:0', 'mimetype=text/plain', '-metadata:s:t:0', 'filename=lines.srt',
    '-attach', f('cover.jpg'), '-metadata:s:t:1', 'mimetype=image/jpeg', '-metadata:s:t:1', 'filename=cover.jpg',
    '-attach', f('sleeve.png'), '-metadata:s:t:2', 'mimetype=image/png', '-metadata:s:t:2', 'filename=jaquette \u00e9.png', '-metadata:s:t:2', 'title=Back sleeve']);
  {
    const [out] = await squeeze(covered);
    const pictures = (file) => [...probe(file).matchAll(/Stream #0:(\d+)[^\n]*\(attached pic\)/g)].map((m) => /=(\w+)/.exec(ff('-i', file, '-map', `0:${m[1]}`, '-c', 'copy', '-f', 'hash', '-hash', 'md5', '-').stdout)?.[1]);
    const text = probe(out);
    same(covered, out);
    expect('both pictures are covers again, byte for byte', pictures(covered).length === 2 && pictures(out).join() === pictures(covered).join());
    expect('with their names, types and title', ['cover.jpg', 'jaquette \u00e9.png'].every((name) => text.includes(`filename        : ${name}`)) && /mimetype {8}: image\/png/.test(text) && /title {11}: Back sleeve/.test(text));
    expect('and the text file is still an attachment of its own', (text.match(/^ {2}Stream #\S+: Attachment:/gm) || []).length === 1 && text.includes('filename        : lines.srt'));
  }

  console.log('10-bit H.264, interlaced H.264 and see-through VP9 are written again as they were');
  const tenBit = make('tenbit.mp4', [...clip(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p10le', '-c:a', 'aac']);
  {
    const [out] = await squeeze(tenBit);
    same(tenBit, out);
    expect('the ten bits stay', /h264 yuv420p10le/.test(picture(out)), picture(out));
  }
  const fieldOrder = (file) => /(top|bottom) first/.exec(probe(file))?.[0];
  const woven = (order) => [...clip(3), '-vf', `interlace=scan=${order}:lowpass=0`, ...x264, '-x264-params', `${order}=1`];
  const interlaced = {};
  for (const [order, said] of [['tff', 'top first'], ['bff', 'bottom first']]) {
    interlaced[order] = make(`${order}.mp4`, woven(order));
    const [out] = await squeeze(interlaced[order]);
    same(interlaced[order], out);
    expect(`a ${said} video is still ${said}`, fieldOrder(interlaced[order]) === said && fieldOrder(out) === said, probe(out));
  }
  const alpha = make('alpha.webm', [...clip(2), '-vf', "format=yuva420p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(gt(X,W/2),255,0)'", '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '8',
    '-cpu-used', '6', '-row-mt', '1', '-c:a', 'libopus']);
  const clear = (file) => {
    const means = [...ff('-c:v', 'libvpx-vp9', '-i', file, '-vf', 'alphaextract,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-').stdout.matchAll(/YAVG=([\d.]+)/g)].map((m) => +m[1]);
    return means.length ? means.reduce((a, b) => a + b) / means.length : NaN;
  };
  for (const source of [alpha, make('alpha.mkv', ['-i', alpha, '-c', 'copy'])]) {
    const [out] = await squeeze(source);
    same(source, out);
    expect(`${path.basename(source)} keeps its alpha plane, flagged and the same on average (${clear(source).toFixed(1)}, ${clear(out).toFixed(1)})`, /alpha_mode\s*: 1/i.test(probe(out)) && Math.abs(clear(out) - clear(source)) < 1);
  }

  console.log('a video over a minute long is tried first');
  const efficient = make('long.mp4', [...clip(65, '320x180'), '-c:v', 'libx264', '-preset', 'medium', '-crf', '32', '-pix_fmt', 'yuv420p', '-c:a', 'aac']);
  {
    const before = fs.readdirSync(dir).length;
    let reports = 0;
    const result = await squeeze(efficient, 3, { onProgress: () => { reports++; } });
    expect('one that is already efficient is already small, without encoding the whole of it', result.length === 0 && reports === 0 && fs.readdirSync(dir).length === before, `${result} ${reports}`);
  }
  const fat = make('fat.mp4', [...clip(65, '320x180'), ...x264]);
  expect('one that would shrink is encoded', (await squeeze(fat)).length === 1);
  const fatFields = make('fat-fields.mp4', [...clip(65, '320x180'), '-vf', 'interlace=scan=bff:lowpass=0', ...x264, '-x264-params', 'bff=1']);
  const [tried] = await squeeze(fatFields);
  expect('and an interlaced one is tried and encoded with its field order', !!tried && fieldOrder(tried) === 'bottom first');

  console.log('what cannot be kept or is not what it says is refused and leaves nothing');
  const refused = async (file, reason) => {
    const before = fs.readdirSync(dir).length;
    const said = await reasonOf(squeeze(file));
    expect(`${path.basename(file)} is refused: "${reason}"`, said === reason, said);
    expect('and no file is left behind', fs.readdirSync(dir).length === before);
  };
  const left = 'Videos in this format are left as they are';
  const short = (name, args) => make(name, [...clip(1), ...args]);
  await refused(short('old.mp4', ['-c:v', 'mpeg4', '-c:a', 'aac']), left);
  await refused(short('full-colour.mp4', ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv444p', '-c:a', 'aac']), left);
  await refused(make('interlaced.mkv', woven('tff')), left);
  await refused(make('interlaced-copy.mkv', ['-i', interlaced.tff, '-c', 'copy']), left);
  await refused(short('interlaced-hevc.mp4', ['-vf', 'interlace=scan=tff', '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error:interlace=tff', '-c:a', 'aac']), left);
  await refused(make('art.webm', ['-i', phone, '-map', '0', '-c', 'copy', '-f', 'matroska', '-attach', f('cover.jpg'), '-metadata:s:t', 'mimetype=image/jpeg', '-metadata:s:t', 'filename=cover.jpg']), "This file has cover art Pomelo can't keep");
  await refused(make('sound.mp4', ['-f', 'lavfi', '-i', 'sine=duration=1', '-c:a', 'aac']), 'This file has no video');
  fs.copyFileSync(mkv, f('wrong.mp4'));
  await refused(f('wrong.mp4'), 'This file is not really a .mp4 file');
  fs.writeFileSync(f('list.mov'), '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nphone.mp4\n#EXT-X-ENDLIST\n');
  await refused(f('list.mov'), 'This file is not really a .mov file');
  const dolby = (profile) => `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'x.mp4':\n  Duration: 00:00:05.00\n  Stream #0:0: Video: hevc (Main 10), yuv420p10le(tv), 1920x1080, 9000 kb/s\n      DOVI configuration record: version: 1.0, profile: ${profile}, level: 6\n`;
  const planned = (text, from = 'mp4') => { try { videoPlan(from, text, 1000000, 3); return 'planned'; } catch (e) { return e.message; } };
  expect('Dolby Vision profiles 5 and 7 are refused and profile 8 is not', planned(dolby(5)) === 'HDR videos are left as they are' && planned(dolby(7)) === planned(dolby(5)) && planned(dolby(8)) === 'planned');
  const report = (container, video, extra = '') => `Input #0, ${container}, from 'x':\n  Duration: 00:00:05.00\n  Stream #0:0: Video: ${video}, 1920x1080, 9000 kb/s\n${extra}`;
  const mov = 'mov,mp4,m4a,3gp,3g2,mj2';
  const web = 'matroska,webm';
  const alphaTag = '    Metadata:\n      ALPHA_MODE      : 1\n';
  expect('the fields of an H.264 video in MP4 are planned, in either order', planned(report(mov, 'h264 (High), yuv420p(top first)')) === 'planned' && planned(report(mov, 'h264 (High), yuv420p(tv, bottom first)')) === 'planned');
  expect('a swapped order, another codec, another container, and 10-bit or other see-through video are refused', [
    planned(report(mov, 'h264 (High), yuv420p(tv, top coded first (swapped))')),
    planned(report(mov, 'hevc (Main), yuv420p(tv, top first)')),
    planned(report(web, 'h264 (High), yuv420p(top first)'), 'mkv'),
    planned(report(web, 'vp9 (Profile 2), yuv420p10le(tv)', alphaTag), 'webm'),
    planned(report(web, 'hevc (Main), yuv420p(tv)', alphaTag), 'mkv'),
  ].every((reason) => reason === left));

  console.log('what is offered');
  for (const ext of ['mp4', 'mov', 'm4v', 'mkv', 'webm']) expect(`${ext} can be compressed`, convert.canConvert(ext, 'compress'));
  for (const ext of ['avi', 'wmv', 'flv', 'mpg']) expect(`${ext} cannot`, !convert.canConvert(ext, 'compress'));

  console.log('a video that stops arriving');
  {
    // FFmpeg reads from a pipe that gives it a piece now and then, and after 5 s nothing more. The limit of half an hour is 4 s here.
    const mpg = fs.readFileSync(make('pipe.mpg', [...clip(20), '-c:v', 'mpeg2video', '-b:v', '4M', '-c:a', 'mp2']));
    const pipe = `\\\\.\\pipe\\pomelo-stall-${process.pid}`;
    let given = 0;
    const server = net.createServer((to) => {
      to.on('error', () => {});
      const give = () => { to.write(mpg.subarray(given * 1000000, (given + 1) * 1000000)); if (++given < 11) setTimeout(give, 500); };
      give();
    });
    await new Promise((resolve) => { server.listen(pipe, resolve); });
    const wait = global.setTimeout;
    global.setTimeout = (fn, ms, ...rest) => wait(fn, ms >= 600000 ? 4000 : ms, ...rest);
    const started = Date.now();
    const reason = await Promise.race([reasonOf(ffmpeg.run({ src: pipe, from: 'mpg', to: 'mp4', dir, base: 'stalled', engines })), new Promise((resolve) => { wait(resolve, 20000, 'still running'); })]);
    global.setTimeout = wait;
    server.close();
    expect('ends with a reason once nothing has moved for the limit, not before', reason === 'This file took too long and was stopped' && Date.now() - started > 6000, `${reason}, ${Date.now() - started} ms`);
    expect('and no partial file is left', !fs.existsSync(f('stalled.mp4')));
  }

  console.log('cancel stops FFmpeg and leaves no file');
  const big = make('big.mp4', [...clip(40, '1920x1080'), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-pix_fmt', 'yuv420p', '-c:a', 'aac']);
  const before = fs.readdirSync(dir).length;
  const controller = new AbortController();
  const running = reasonOf(squeeze(big, 3, { signal: controller.signal }));
  setTimeout(() => controller.abort(), 1500);
  expect('it ends as cancelled', (await running) === 'Cancelled');
  expect('and no partial file is left', fs.readdirSync(dir).length === before);

  finish();
})().catch((e) => { console.error(e); finish(2); });
