// SPDX-License-Identifier: AGPL-3.0-or-later
// The files on the stack: added, taken off, looked for again, and written down so that they are there after a restart.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const log = require('#shared/node/log');
const { readJson, writeWhole } = require('#shared/node/fs');

const MOST = 100;
const MAX_PICTURE = 200 * 1024 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const key = (file) => path.resolve(file).toLowerCase();
const isIn = (dir, file) => key(file).startsWith(`${key(dir)}${path.sep}`);
const isPath = (file) => typeof file === 'string' && path.isAbsolute(file) && path.basename(file) !== '';
const there = (file) => fs.promises.access(file).then(() => true, () => false);

class Stack extends EventEmitter {
  constructor({ file, dir, temp, uniquePath }) {
    super();
    Object.assign(this, { file, dir, temp, uniquePath });
    this.nextId = 1;
    this.items = [];
    let stored;
    try { stored = readJson(file).items; } catch (e) { log('stack not read:', e.code); }
    for (const one of Array.isArray(stored) ? stored : []) if (isPath(one?.path) && this.items.length < MOST) this.items.push(this.item(one));
  }

  item({ path: file, own }) { return { id: this.nextId++, path: path.resolve(file), own: own === true && isIn(this.dir, file), gone: false }; }

  isInside(file) { return isIn(this.dir, file); }

  find(id) { return this.items.find((item) => item.id === id); }

  async add(paths) {
    const kept = [];
    for (const file of paths.filter(isPath)) kept.push(await this.lasting(file));
    this.put(kept);
  }

  put(kept) {
    const on = new Set(this.items.map((item) => key(item.path)));
    const fresh = kept.filter((one) => !on.has(key(one.path)) && on.add(key(one.path)));
    const fits = fresh.slice(0, MOST - this.items.length);
    for (const one of fresh.slice(fits.length)) this.drop(one);
    this.items.push(...fits.map((one) => this.item(one)));
    if (fits.length < fresh.length) this.emit('full');
    this.changed();
  }

  // Chromium writes what comes from a browser, a mail or a ZIP file to the temp folder and deletes it when Pomelo ends.
  async lasting(file) {
    if (!isIn(this.temp, file) || !(await fs.promises.stat(file).then((st) => st.isFile(), () => false))) return { path: file };
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const { name, ext } = path.parse(file);
      const copy = this.uniquePath(this.dir, name, ext.slice(1));
      await fs.promises.copyFile(file, copy, fs.constants.COPYFILE_EXCL);
      return { path: copy, own: true };
    } catch (e) {
      log('file from the temp folder not copied:', e.code);
      return { path: file };
    }
  }

  async addPicture(bytes, name = 'Picture', now = new Date()) {
    if (!(bytes instanceof Uint8Array) || bytes.length > MAX_PICTURE || !PNG.equals(bytes.subarray(0, PNG.length))) return;
    const two = (n) => String(n).padStart(2, '0');
    const day = [two(now.getDate()), two(now.getMonth() + 1), now.getFullYear()].join('-');
    fs.mkdirSync(this.dir, { recursive: true });
    const file = this.uniquePath(this.dir, `${name} ${day} ${[now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join('.')}`, 'png');
    await fs.promises.writeFile(file, bytes, { flag: 'wx' });
    this.put([{ path: file, own: true }]);
  }

  drop({ path: file, own }) {
    if (own) fs.rm(file, { force: true }, (e) => { if (e) log('own file of the stack not deleted:', e.code); });
  }

  remove(id) {
    const item = this.find(id);
    if (!item) return;
    this.items = this.items.filter((other) => other !== item);
    this.drop(item);
    this.changed();
  }

  clear() {
    for (const item of this.items.splice(0)) this.drop(item);
    this.changed();
  }

  async check() {
    const { items } = this;
    const found = await Promise.all(items.map((item) => there(item.path)));
    const differs = items.filter((item, i) => item.gone === found[i]);
    for (const item of differs) item.gone = !item.gone;
    if (differs.length) this.emit('change');
  }

  changed() {
    try { writeWhole(this.file, JSON.stringify({ items: this.items.map(({ path: file, own }) => ({ path: file, own })) }, null, 2)); } catch (e) { log('stack not saved:', e.code); }
    this.emit('change');
  }
}

module.exports = { Stack, MOST };
