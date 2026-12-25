// SPDX-License-Identifier: AGPL-3.0-or-later
// The view settings the image editor remembers: which Adjust sections are open, whether the Edit panel is shown (panel), the unit of the
// size of a crop or a page (unit), the user's values for the parts of a preset (looks: { preset: { part: number } }) and the user's own
// presets (mine: [{ name, look }], where the page checks what a look holds). The page sends them and the settings file may have been edited
// by hand, so both go through cleanView, which keeps only the fields that are valid.
const SECTIONS = ['light', 'colour', 'grading', 'curve', 'mixer', 'effects', 'detail'];
const UNITS = ['px', 'mm', 'cm', 'in'];
const NAME = /^[a-zA-Z]{1,24}$/;
const MOST = 40;
// Of the user's own presets: how many, how long a name, and more characters than a look with every value set takes.
const MINE = 50, NAME_LENGTH = 40, LOOK_LENGTH = 6000;

const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
// The first MOST entries of an object that have a plain name and a value `keep` accepts.
const entries = (raw, keep) => Object.fromEntries(Object.entries(raw).filter(([name, value]) => NAME.test(name) && keep(value)).slice(0, MOST));

function cleanView(raw) {
  const clean = {};
  if (!isObject(raw)) return clean;
  if (Array.isArray(raw.sections) && raw.sections.every((s) => SECTIONS.includes(s))) clean.sections = [...new Set(raw.sections)];
  if (typeof raw.panel === 'boolean') clean.panel = raw.panel;
  if (UNITS.includes(raw.unit)) clean.unit = raw.unit;
  if (isObject(raw.looks)) {
    const number = (value) => Number.isFinite(value) && Math.abs(value) <= 100;
    const looks = Object.entries(entries(raw.looks, isObject)).map(([id, values]) => [id, entries(values, number)]);
    clean.looks = Object.fromEntries(looks.filter(([, values]) => Object.keys(values).length));
  }
  if (Array.isArray(raw.mine)) {
    clean.mine = raw.mine
      .filter((own) => isObject(own) && typeof own.name === 'string' && own.name.trim() && own.name.length <= NAME_LENGTH && isObject(own.look) && JSON.stringify(own.look).length <= LOOK_LENGTH)
      .slice(0, MINE).map(({ name, look }) => ({ name, look }));
  }
  return clean;
}

module.exports = { cleanView };
