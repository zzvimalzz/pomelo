// SPDX-License-Identifier: AGPL-3.0-or-later
// Towns by name and by coordinates, from the list that comes with ExifTool (119,000 places of GeoNames), so that a place is looked up without
// the network. The list is read the first time it is needed. Its format is described in ExifTool's Geolocation.pm. No Electron.
const fs = require('fs');
const { inApp } = require('#shared/node/paths');

const LIST = ['native', 'bin', 'exiftool', 'lib', 'Image', 'ExifTool', 'Geolocation.dat'];
const NAME_AT = 13;
const FAR_KM = 200, THERE_KM = 0.5, KM_PER_DEGREE = 111.2;
const MOST = 6;
const PLAIN = { ł: 'l', ø: 'o', đ: 'd', ı: 'i', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th' };

const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[łøđıßæœþ]/g, (letter) => PLAIN[letter]);

let towns = null;

// One string holds all the names for searching, each after a new line, and `starts` says where: 119,000 objects would take 20 MB.
function load() {
  const data = fs.readFileSync(inApp(...LIST)), names = [], at = [];
  const lineEnd = (from) => data.indexOf(10, from);
  const isEnd = (pos) => data.readUInt32BE(pos) === 0 && data[pos + 4] <= 5;
  let pos = lineEnd(lineEnd(0) + 1) + 1;
  for (; !isEnd(pos); pos = lineEnd(pos + NAME_AT) + 1) {
    at.push(pos);
    names.push(plain(data.toString('utf8', pos + NAME_AT, lineEnd(pos + NAME_AT))));
  }
  const sections = [];
  while (sections.length < 2) {
    const lines = [];
    for (pos = lineEnd(pos + 4) + 1; !isEnd(pos); pos = lineEnd(pos) + 1) lines.push(data.toString('utf8', pos, lineEnd(pos)));
    sections.push(lines);
  }
  const starts = new Uint32Array(names.length);
  let length = 0;
  names.forEach((name, i) => { starts[i] = length; length += name.length + 1; });
  return { data, at: Uint32Array.from(at), text: `\n${names.join('\n')}\n`, starts, countries: sections[0], regions: sections[1] };
}

function town(i) {
  const { data, at, countries, regions } = towns, pos = at[i], low = data[pos + 2];
  const name = data.toString('utf8', pos + NAME_AT, data.indexOf(10, pos + NAME_AT));
  const region = regions[data.readUInt16BE(pos + 7) & 0xfff] ?? '', country = (countries[data[pos + 5]] ?? '').slice(2);
  return {
    lat: (data.readUInt16BE(pos) * 16 + (low >> 4)) * 180 / 0x100000 - 90, lon: (data.readUInt16BE(pos + 3) * 16 + (low & 15)) * 360 / 0x100000 - 180,
    people: ((data[pos + 6] & 15) + (data[pos + 7] >> 4) / 10) * 10 ** (data[pos + 6] >> 4),
    name: `${name}, ${country}`, town: name, area: [region !== name && region, country].filter(Boolean).join(', '),
  };
}

// The name of the nearest town, with "Near" unless the point is in the middle of it, or '' when none is within 200 km.
function near(lat, lon) {
  towns ??= load();
  const { data, at } = towns, wide = Math.cos(lat * Math.PI / 180);
  let best = Infinity, index = 0;
  for (let i = 0; i < at.length; i++) {
    const pos = at[i], up = (data.readUInt16BE(pos) * 180 / 0x10000 - 90 - lat);
    if (up * up >= best) continue;
    const across = Math.abs(data.readUInt16BE(pos + 3) * 360 / 0x10000 - 180 - lon), side = Math.min(across, 360 - across) * wide, far = up * up + side * side;
    if (far < best) { best = far; index = i; }
  }
  const km = Math.sqrt(best) * KM_PER_DEGREE;
  return km > FAR_KM ? '' : `${km > THERE_KM ? 'Near ' : ''}${town(index).name}`;
}

const AXIS = String.raw`([NSEW]?)\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*(?:(\d{1,2}(?:\.\d+)?)\s*['′’]\s*)?(?:(\d{1,2}(?:\.\d+)?)\s*["″”]\s*)?([NSEW]?)`;
const PAIR = new RegExp(`^${AXIS}(?:\\s*[,;]\\s*|\\s+|(?<=[NS]))${AXIS}$`, 'i');

// { lat, lon } from "3.139, 101.687", "3.139° N, 101.687° E" or 3°08'20"N 101°41'13"E, or null.
function coordinates(text) {
  const parts = PAIR.exec(text.trim());
  if (!parts) return null;
  const axis = ([before, degrees, minutes = 0, seconds = 0, after], letters) => {
    const letter = (before || after).toUpperCase();
    if (letter && !letters.includes(letter)) return NaN;
    const size = Math.abs(degrees) + minutes / 60 + seconds / 3600;
    return degrees.startsWith('-') !== (letter === letters[1]) ? -size : size;
  };
  const lat = axis(parts.slice(1, 6), 'NS'), lon = axis(parts.slice(6, 11), 'EW');
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

// What can be meant by what was typed, the largest town first: [{ lat, lon, name, town, area }]. A comma narrows it down to a region or a country.
function search(text) {
  if (typeof text !== 'string' || text.length > 200) return [];
  const point = coordinates(text);
  if (point) { const name = near(point.lat, point.lon); return [{ ...point, name, town: name || 'These coordinates', area: '' }]; }
  const [name, ...rest] = plain(text).split(',').map((part) => part.trim()), area = rest.join(' ').trim();
  if (name.length < 2) return [];
  towns ??= load();
  const found = [];
  let index = 0;
  for (let at = towns.text.indexOf(`\n${name}`); at >= 0; at = towns.text.indexOf(`\n${name}`, at + 1)) {
    while (towns.starts[index] < at) index++;
    const one = town(index);
    if (!area || one.area.split(', ').some((part) => plain(part).startsWith(area))) found.push(one);
  }
  return found.sort((a, b) => b.people - a.people).slice(0, MOST).map(({ lat, lon, name: full, town: short, area: within }) => ({ lat, lon, name: full, town: short, area: within }));
}

module.exports = { near, search, coordinates };
