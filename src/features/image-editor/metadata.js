// SPDX-License-Identifier: AGPL-3.0-or-later
// The details a picture file holds beside its pixels (when, where, camera, title and so on): reading them for the page and changing them in a
// file without touching a pixel, both with ExifTool. The files are hostile input, so what comes back is only ever text. No Electron.
const fs = require('fs');
const { inApp } = require('#shared/node/paths');
const { runCapture } = require('#shared/node/process');
const { cut } = require('./hidden');

const HOME = ['native', 'bin', 'exiftool'];
const MAX_ANSWER = 8 * 1048576;
const MAX_TEXT = 2000, MAX_ROWS = 3000;
const HOLDS = ['jpg', 'png', 'webp', 'avif', 'tiff', 'heic'];

// Where each detail is written (to), and the older places that can hold it too (old): these are read when the first are empty, and cleared by a
// change, so that no program goes on showing the old value.
const FIELDS = {
  when: { to: ['ExifIFD:DateTimeOriginal', 'ExifIFD:CreateDate'], old: ['XMP-exif:DateTimeOriginal', 'XMP-photoshop:DateCreated', 'XMP-xmp:CreateDate', 'IPTC:DateCreated', 'IPTC:TimeCreated', 'PNG:CreationTime', 'ExifIFD:SubSecTimeOriginal', 'ExifIFD:SubSecTimeDigitized'] },
  title: { to: ['XMP-dc:Title'], old: ['IPTC:ObjectName', 'IFD0:XPTitle', 'PNG:Title'] },
  description: { to: ['XMP-dc:Description', 'IFD0:ImageDescription'], old: ['IPTC:Caption-Abstract', 'PNG:Description'] },
  author: { to: ['XMP-dc:Creator', 'IFD0:Artist'], old: ['IPTC:By-line', 'IFD0:XPAuthor', 'PNG:Author'] },
  copyright: { to: ['XMP-dc:Rights', 'IFD0:Copyright'], old: ['IPTC:CopyrightNotice', 'PNG:Copyright'] },
  keywords: { to: ['XMP-dc:Subject'], old: ['IPTC:Keywords', 'IFD0:XPKeywords', 'XMP-microsoft:LastKeywordXMP'] },
  rating: { to: ['XMP-xmp:Rating', 'IFD0:Rating'], old: ['IFD0:RatingPercent', 'XMP-microsoft:RatingPercent'] },
};
const TEXTS = ['title', 'description', 'author', 'copyright', 'keywords'];
const FIELD_OF = new Map(Object.entries(FIELDS).flatMap(([field, { to, old }]) => [...to, ...old].map((tag) => [tag, field])));
// ExifTool's own kinds of tag, and which part of the panel takes them away.
const PART_OF = { Time: 'when', Location: 'place', Camera: 'camera' };
// What else is about the camera, and not among ExifTool's Camera tags: which one it was, whose, and how it was set.
const CAMERA_TOO = ['SerialNumber', 'InternalSerialNumber', 'OwnerName', 'ImageUniqueID', 'LensInfo', 'LensMake', 'LensModel', 'LensSerialNumber', 'Lens', 'LensID', 'ExposureTime', 'FNumber', 'ISO', 'SensitivityType', 'RecommendedExposureIndex', 'StandardOutputSensitivity', 'ShutterSpeedValue', 'ApertureValue', 'MaxApertureValue', 'BrightnessValue', 'FocalLength', 'FocalLengthIn35mmFormat', 'Software', 'HostComputer'];
// What a picture that was saved anew takes from the original: no small copy of the old pixels, and not which way up they were. Of XMP only
// the parts that hold words, because others can hold whole pictures. The words of a PNG go where every format has a place for them.
const CARRIED = ['-XMP-dc:Title<PNG:Title', '-XMP-dc:Description<PNG:Description', '-XMP-dc:Creator<PNG:Author', '-XMP-dc:Rights<PNG:Copyright', '-EXIF:all', '-IPTC:all', ...['dc', 'photoshop', 'iptcCore', 'iptcExt', 'xmpRights'].map((ns) => `-XMP-${ns}:all`), '-XMP-xmp:Rating', '-XMP-xmp:Label', '-XMP-xmp:CreateDate',
  '-XMP-exif:DateTimeOriginal', '-XMP-exif:GPSLatitude', '-XMP-exif:GPSLongitude', '-XMP-tiff:Make', '-XMP-tiff:Model', '-XMP-aux:Lens',
  '--IFD1:all', '--ThumbnailImage', '--PreviewImage', '--OtherImage', '--JpgFromRaw', '--Orientation'];

// The groups that are about the picture and not about how the file is built.
const OWN = /^(ExifIFD|GPS|IFD1|InteropIFD|IPTC|Photoshop|XMP)/;

const holds = (ext) => HOLDS.includes(ext);

// The arguments go in on standard input, one on each line, so no name or value is ever part of a command line. An empty -config keeps ExifTool
// from running the Perl in a file of that name in the user's folder, and the variables keep a Perl the user has from lending it its modules.
async function exiftool(args) {
  try {
    return await runCapture(inApp(...HOME, 'perl.exe'), [inApp(...HOME, 'exiftool.pl'), '-config', '', '-charset', 'filename=UTF8', '-@', '-'],
      { input: args.join('\n'), timeout: 60000, maxBuffer: MAX_ANSWER, env: { PERL5LIB: '', PERL5OPT: '' } });
  } catch (e) {
    // Its own message names the file, which must not reach the log.
    throw Object.assign(new Error(`ExifTool failed (${e.exitCode ?? 'not started'})`), { code: 'DETAILS' });
  }
}

// The tags of a file by name. A broken answer is not quoted either.
async function tagsOf(args) {
  const answer = await exiftool(['-j', '-a', ...args]);
  try { return JSON.parse(answer)[0]; } catch { throw Object.assign(new Error('ExifTool gave no answer'), { code: 'DETAILS' }); }
}

const textOf = (value) => (Array.isArray(value) ? value.map(textOf).join(', ') : value && typeof value === 'object' ? '' : String(value ?? '')).trim();

function cameraOf(get) {
  const make = get('IFD0:Make') || get('XMP-tiff:Make'), model = get('IFD0:Model') || get('XMP-tiff:Model');
  const lens = get('ExifIFD:LensModel') || get('Composite:LensID') || get('XMP-aux:Lens');
  const [exposure, aperture, iso, focal] = ['ExposureTime', 'FNumber', 'ISO', 'FocalLength'].map((name) => get(`ExifIFD:${name}`) || get(`XMP-exif:${name}`));
  const camera = {
    name: model.toLowerCase().startsWith(make.toLowerCase().split(' ')[0]) ? model : `${make} ${model}`.trim(), lens,
    settings: [exposure && `${exposure} s`, aperture && `f/${aperture}`, iso && `ISO ${iso}`, focal.replace(/\.0 mm$/, ' mm')].filter(Boolean).join(' · '),
  };
  return camera.name || camera.lens || camera.settings ? camera : null;
}

// Resolves { size, profile, fields, rows }: the bytes of the file, the name of its colour profile, the details the panel can change, and every
// tag as { group, name, value, field, part, own }; own: Remove all takes it away. No row names the file or its folder. more: tags that
// ExifTool works out only when they are asked for by name.
async function read(file, more = []) {
  const tags = await tagsOf(['-l', '-G1:2', ...(more.length ? ['-all', ...more.map((tag) => `-${tag}`)] : []), file]);
  const byTag = new Map(), rows = [];
  for (const [key, tag] of Object.entries(tags)) {
    const [group, kind, name] = key.split(':');
    if (!name) continue;
    const full = `${group}:${name}`;
    if (!byTag.has(full)) byTag.set(full, tag);
    if (['System', 'ExifTool', 'Composite'].includes(group) || rows.length >= MAX_ROWS) continue;
    const value = textOf(tag.val), field = FIELD_OF.get(full) ?? null;
    const part = name === 'Comment' ? 'hidden' : /^(ICC|File$)/.test(group) ? null : CAMERA_TOO.includes(name) ? 'camera' : PART_OF[kind] ?? null;
    if (value) rows.push({ own: field !== null || part !== null || OWN.test(group), group, name: textOf(tag.desc) || name, value, field, part });
  }
  const get = (tag) => textOf(byTag.get(tag)?.val);
  const number = (tag) => { const { num, val } = byTag.get(tag) ?? {}, n = Number(num ?? val ?? NaN); return Number.isFinite(n) ? n : null; };
  const first = (field, take = (tag) => get(tag).slice(0, MAX_TEXT)) => { for (const tag of [...FIELDS[field].to, ...FIELDS[field].old]) { const value = take(tag); if (value) return value; } return null; };

  const lat = number('Composite:GPSLatitude') ?? number('XMP-exif:GPSLatitude'), lon = number('Composite:GPSLongitude') ?? number('XMP-exif:GPSLongitude');
  const town = [get('XMP-photoshop:City') || get('IPTC:City'), get('XMP-photoshop:Country') || get('IPTC:Country-PrimaryLocationName')].filter(Boolean).join(', ');
  const place = lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : town ? { lat: null, lon: null, name: town } : null;
  const fields = {
    when: first('when', (tag) => { const date = /^([1-9]\d{3}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)/.exec(get(tag)); return date && `${date[1]}-${date[2]}-${date[3]}T${date[4]}`; }) ?? '',
    place, camera: cameraOf(get), ...Object.fromEntries(TEXTS.map((field) => [field, first(field) ?? ''])),
    rating: Math.min(5, Math.max(0, Math.round(first('rating', number) ?? 0))),
  };
  return { size: number('System:FileSize'), profile: get('ICC_Profile:ProfileDescription'), fields, rows };
}

// A new line in the arguments starts a new argument, so a value is written as a C string.
const set = (tag, value) => `#[CSTR]-${tag}=${String(value).replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/\p{Cc}/gu, '')}`;
const clear = (tags) => tags.map((tag) => `-${tag}=`);

function argumentsFor(changes) {
  const args = [];
  // CommonIFD0 is what a TIFF keeps otherwise. The orientation says how the pixels are to be shown.
  if (changes.all) args.push('-all=', '--ICC_Profile:all', '-CommonIFD0=', '-Trailer:all=', '-tagsFromFile', '@', '-Orientation');
  if (changes.hidden) args.push('-Comment=');
  if ('camera' in changes) args.push(...clear(['Camera:all', 'MakerNotes:all', ...CAMERA_TOO]));
  if (changes.when === '') args.push('-Time:all=');
  for (const [field, { to, old }] of Object.entries(FIELDS)) {
    if (!(field in changes)) continue;
    const value = changes[field];
    args.push(...clear([...to, ...old]));
    if (!value) continue;
    const values = field === 'keywords' ? value.split(',').map((word) => word.trim()).filter(Boolean) : [field === 'when' ? value.replace(/-/g, ':').replace('T', ' ') : value];
    args.push(...to.flatMap((tag) => values.map((one) => set(tag, one))));
  }
  if ('place' in changes) {
    args.push('-Location:all=');
    if (changes.place) for (const [axis, value, [up, down]] of [['Latitude', changes.place.lat, 'NS'], ['Longitude', changes.place.lon, 'EW']]) args.push(set(`GPS:GPS${axis}#`, Math.abs(value)), set(`GPS:GPS${axis}Ref`, value < 0 ? down : up));
  }
  return args;
}

// Whether a place can still be read from the file, also from the video that some phones put after a picture.
const placeLeft = async (file) => Object.keys(await tagsOf(['-ee', '-G1', '-Location:all', file])).some((key) => key.includes(':'));

// Changes the details of `file`, which is a copy of Pomelo's own and in the format `ext`. from: the picture its details are taken over from
// first, for one whose pixels were written anew. Throws code DETAILS when they could not be written, or when a place that was to go is
// still there.
async function write(file, { ext, from, changes }) {
  // ExifTool fills in %d, %f and the like in this name and has no way to write a plain %. %o is always empty here, so it keeps a % apart from
  // the letter after it.
  const source = from?.replace(/%/g, '%%o');
  const save = (args) => exiftool(['-overwrite_original', '-m', ...args, file]);
  const noPlace = changes.place === null || (changes.all && !changes.place);
  try {
    if (changes.all || changes.hidden) await cut(file, ext);
    await save([...(from ? ['-tagsFromFile', source, ...CARRIED] : []), ...argumentsFor(changes)]);
    if (noPlace && await placeLeft(file)) {
      await save(clear(['MakerNotes:all', 'Trailer:all']));
      if (await placeLeft(file)) throw Object.assign(new Error('the place could not be removed'), { code: 'DETAILS' });
    }
  } finally {
    await fs.promises.rm(`${file}_exiftool_tmp`, { force: true });
  }
}

const isText = (value) => typeof value === 'string' && value.length <= MAX_TEXT;
const VALID = {
  all: (value) => value === true, hidden: (value) => value === true, camera: (value) => value === null,
  when: (value) => value === '' || (typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(value)),
  place: (value) => value === null || (Number.isFinite(value?.lat) && Number.isFinite(value.lon) && Math.abs(value.lat) <= 90 && Math.abs(value.lon) <= 180),
  rating: (value) => Number.isInteger(value) && value >= 0 && value <= 5,
  ...Object.fromEntries(TEXTS.map((field) => [field, isText])),
};

// The changes the page asks for, or an error: a part that is not in the object stays as it is.
function checkChanges(raw) {
  if (!raw || typeof raw !== 'object' || Object.entries(raw).some(([part, value]) => !Object.hasOwn(VALID, part) || !VALID[part](value))) throw new Error('bad details');
  return { ...raw, ...(raw.place && { place: { lat: raw.place.lat, lon: raw.place.lon } }) };
}

module.exports = { holds, read, write, checkChanges };
