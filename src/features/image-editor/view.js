// SPDX-License-Identifier: AGPL-3.0-or-later
// The view settings the image editor remembers: which Adjust sections are open, whether the panel is shown and the user's own values for
// the parts of a preset (looks: { preset: { part: number } }). The page sends them and the settings file may have been edited by hand, so
// both are read through cleanView, which keeps only the fields that are valid.
const SECTIONS = ['light', 'colour', 'grading', 'curve', 'mixer', 'effects', 'detail'];
const NAME = /^[a-zA-Z]{1,24}$/;
const MOST = 40;

const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
// The first MOST entries of an object that have a plain name and a value `keep` accepts.
const entries = (raw, keep) => Object.fromEntries(Object.entries(raw).filter(([name, value]) => NAME.test(name) && keep(value)).slice(0, MOST));

function cleanView(raw) {
  const clean = {};
  if (!isObject(raw)) return clean;
  if (Array.isArray(raw.sections) && raw.sections.every((s) => SECTIONS.includes(s))) clean.sections = [...new Set(raw.sections)];
  for (const name of ['panel', 'layers']) if (typeof raw[name] === 'boolean') clean[name] = raw[name];
  if (isObject(raw.looks)) {
    const number = (value) => Number.isFinite(value) && Math.abs(value) <= 100;
    const looks = Object.entries(entries(raw.looks, isObject)).map(([id, values]) => [id, entries(values, number)]);
    clean.looks = Object.fromEntries(looks.filter(([, values]) => Object.keys(values).length));
  }
  return clean;
}

module.exports = { cleanView };
