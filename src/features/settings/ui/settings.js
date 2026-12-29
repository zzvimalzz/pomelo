// SPDX-License-Identifier: AGPL-3.0-or-later
// The Settings page: a sidebar of sections, a search box, and the state each section shows. A section is one entry in SECTIONS
// (its sidebar item, title and a render function), so a new section needs no other change.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const { el, icon } = window.pomeloUi;
const api = window.settingsApi;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// What each optional engine does for the user. `install` ones get an Install button.
const ENGINES = [
  { key: 'builtin', name: 'Built-in', role: 'Documents, images, subtitles, archives', always: true },
  { key: 'ffmpeg', name: 'FFmpeg', role: 'Video and audio (comes with Pomelo)' },
  { key: 'pdf', name: 'PDF engine', role: 'PDF to editable Word, Excel, slides and text', install: true },
  { key: 'ocr', name: 'OCR', role: 'Reads scanned PDFs as text', install: true },
  { key: 'heic', name: 'HEIC export', role: 'Write HEIC photos (reading is built in)', install: true },
  { key: 'soffice', name: 'LibreOffice', role: 'Office formats and high-fidelity PDF export', install: true },
  { key: 'pandoc', name: 'Pandoc', role: 'Markdown, HTML, RTF and ODT', install: true },
  { key: 'cutout', name: 'Background removal', role: 'Cuts out the subject of a picture', install: true },
];

let state;                    // { settings, engines, installing, pending, version, os }
let pending = null;           // where to go, when the main process asks before the page has its state
let update = { state: 'idle' };
const COPY = `${icon('copy')}Copy`;
let current = 'general';
const failures = {};          // engine key -> why the last install failed

const row = (title, desc, control, { cls = '', tip = '', id = '', extra = '' } = {}) =>
  `<div class="row"${tip ? ` title="${esc(tip)}"` : ''}><span class="info"><b>${title}</b>${desc ? `<small class="${cls}"${id ? ` id="${id}"` : ''}>${desc}</small>` : ''}${extra}</span>${control}</div>`;
const group = (items, title = '', cls = '') => `<section class="group ${cls}">${title ? `<h2>${title}</h2>` : ''}${items.join('')}</section>`;
const toggle = (key, label) => `<input type="checkbox" class="switch" data-bind="${key}" aria-label="${label}">`;

const general = () =>
  '<section class="panel"><div class="hero"><img src="logo.png" alt=""><span class="grow"><h3 id="statusTitle"></h3></span>' +
  `${toggle('enabled', 'Enabled')}</div>` +
  `<div class="steps" aria-label="How it works">${window.pomeloHelp.steps.map((step, i) => `<div class="step"><span class="n">${i + 1}</span><span>${step}</span></div>`).join('')}</div></section>` +
  group([
    row('Start with Windows', '', toggle('openAtLogin', 'Start with Windows')),
    '<div class="row"><span class="info"><b>Save conversions to</b><small id="outputNote" hidden></small></span><span class="dd">' +
      '<button type="button" id="output" class="dd-btn" data-action="menu" aria-haspopup="listbox" aria-expanded="false" aria-label="Save conversions to"><span id="outputText"></span></button>' +
      '<ul id="outputMenu" class="dd-menu" role="listbox" aria-label="Save conversions to" hidden></ul></span></div>',
  ]);

const appearance = () => group([`<div class="themes" role="radiogroup" aria-label="Appearance">${['system', 'light', 'dark'].map((t) =>
  `<button class="tc" role="radio" aria-checked="false" data-action="theme" data-v="${t}"><div class="thumb t-${t}"></div>${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div>`]);

// The five settings of Compress, smallest file first. The values behind them are in src/features/conversion/catalog/compress-levels.js.
const LEVELS = ['Smallest file', 'Smaller file', 'Balanced', 'Better quality', 'Best quality'];

const BALANCED = 3;

const slider = (key, title, formats, kind) =>
  `<div class="level" title="${formats}"><div class="level-head"><b>${title}</b><span class="level-value"><span class="rec" id="${key}Rec">Recommended</span><output id="${key}Name"></output></span></div>` +
    `<span id="${key}Formats" hidden>${formats}</span>` +
    `<div class="track" data-kind="${kind}"><input type="range" class="slider" data-level="${key}" min="1" max="5" step="1" aria-label="${title}" aria-describedby="${key}Formats">` +
    `<span class="ticks" aria-hidden="true">${'<i></i>'.repeat(LEVELS.length)}</span><span class="bubble" aria-hidden="true"></span></div>` +
    `<div class="ends" aria-hidden="true"><span>${LEVELS[0]}</span><span>${LEVELS[4]}</span></div></div>`;

const customize = () => group([row('Forensic', '', toggle('forensics', 'Forensic'), { tip: 'See what the file of a picture holds besides the picture' })], 'Tools on the wheel') + group([
  slider('compressImageLevel', 'Images', 'JPG, WEBP, AVIF, HEIC and GIF', 'images'),
  slider('compressPdfLevel', 'Documents', 'PDF, Word, Excel, PowerPoint, OpenDocument and EPUB', 'pdf'),
  slider('compressAudioLevel', 'Audio', 'MP3, M4A, AAC, OGG, OPUS and FLAC', 'audio'),
  slider('compressVideoLevel', 'Video', 'MP4, MOV, M4V, MKV and WEBM', 'video'),
], 'Compress');

const progressOf = (e) => ({ note: state.installing.note, ...state.installing.progress?.[e.key] });
const busyText = (fraction) => (fraction === undefined ? 'Installing…' : `${Math.floor(fraction * 100)}%`);

// Moves the bars of the engines being installed without drawing the page again, so a bar glides to its new width.
function paintInstall() {
  for (const e of ENGINES) {
    const bar = $(`#bar-${e.key}`);
    if (!bar) continue;
    const { note, fraction } = progressOf(e);
    const known = fraction !== undefined;
    bar.classList.toggle('busy', !known);
    bar.firstElementChild.style.width = known ? `${Math.floor(fraction * 100)}%` : '';
    if (known) bar.setAttribute('aria-valuenow', Math.floor(fraction * 100)); else bar.removeAttribute('aria-valuenow');
    $(`#note-${e.key}`).textContent = note;
    $(`#chip-${e.key}`).textContent = busyText(fraction);
  }
}

function engines() {
  const have = (e) => e.always || state.engines[e.key];
  const ready = ENGINES.filter(have).length;
  const chip = (e) => {
    const stale = state.pending.includes(e.key);        // works or not, its pack is older than this version's
    if (have(e) && !stale) return '<span class="chip">Ready</span>';
    if (state.installing?.keys.includes(e.key)) return `<span class="chip busy"><i class="spin"></i><span id="chip-${e.key}">${busyText(progressOf(e).fraction)}</span></span>`;
    if (e.install) return `<button class="chip" data-action="install" data-v="${e.key}"${state.installing ? ' disabled' : ''}>${failures[e.key] || stale ? 'Retry' : 'Install'}</button>`;
    return '<span class="chip off">Missing</span>';
  };
  const line = (e) => {
    if (state.installing?.keys.includes(e.key)) {
      const { note, fraction } = progressOf(e);
      const bar = `<div class="install-bar${fraction === undefined ? ' busy' : ''}" id="bar-${e.key}" role="progressbar" aria-label="Installing ${esc(e.name)}" aria-valuemin="0" aria-valuemax="100"><i></i></div>`;
      return row(esc(e.name), esc(note), chip(e), { cls: 'note', id: `note-${e.key}`, extra: bar });
    }
    if (failures[e.key]) return row(esc(e.name), esc(failures[e.key]), chip(e), { cls: 'bad' });
    return row(esc(e.name), esc(e.role), chip(e), { tip: typeof state.engines[e.key] === 'string' ? state.engines[e.key] : '' });
  };
  return group([`<b>${ready === ENGINES.length ? 'All engines ready' : `${ready} of ${ENGINES.length} engines ready`}</b><div class="meter"><i data-w="${ready / ENGINES.length * 100}"></i></div>`]) + group(ENGINES.map(line));
}

// What the update row shows: the version line and its note, and the button's label, state and fill (a percentage, or null).
function updateLook() {
  const now = esc(state.version || '');
  const look = { title: `Version ${now}`, note: '', cls: '', label: 'Check for updates', primary: false, disabled: false, fill: null, phase: update.state };
  const found = () => { look.title = `Version ${now}<span class="vnew">&gt;</span>Version ${esc(update.latest)}`; };
  switch (update.state) {
    case 'checking': Object.assign(look, { label: 'Checking…', disabled: true, note: 'Looking for a newer version…' }); break;
    case 'uptodate': Object.assign(look, { label: 'Check again', note: update.note ? `You're up to date. ${esc(update.note)}.` : "You're up to date", cls: 'ok' }); break;
    case 'available': found(); Object.assign(look, { label: 'Download update', primary: true, note: 'A new version is available', cls: 'ok' }); break;
    case 'downloading': {
      const p = update.progress || {};
      const installing = p.phase === 'install';
      found();
      Object.assign(look, {
        label: installing ? 'Installing…' : `Downloading ${p.fraction ? `${Math.floor(p.fraction * 100)}%` : ''}`.trim(),
        disabled: true,
        note: installing ? 'Pomelo will restart in a moment' : window.pomeloUi.downloadText(p),
        fill: installing ? 100 : Math.floor(Math.min(1, p.fraction || 0) * 100),
        phase: installing ? 'installing' : 'downloading',
      });
      break;
    }
    case 'unconfigured': look.note = 'Update checks start once Pomelo is released'; break;
    case 'error': Object.assign(look, { label: 'Try again', note: `${update.retry ? 'The update failed' : 'Update check failed'}. ${esc(update.message)}`, cls: 'bad' }); break;
  }
  return look;
}

function updates() {
  const { title, note, cls } = updateLook();
  const button = '<button class="btn update" data-action="update"><span class="lbl"></span></button>';
  return group([row(title, note, button, { cls }), row('Check automatically', '', toggle('autoUpdate', 'Check automatically'))]);
}

// The update button is changed in place, never redrawn, so its fill and colours glide from one state to the next. A fill that
// starts again begins at 0 without sliding back from where the last one ended.
function paintUpdate() {
  const button = $('#updateControls [data-action="update"]');
  if (!button) return;
  const look = updateLook();
  const filling = look.fill !== null;
  if (filling && !button.classList.contains('filling')) { button.style.setProperty('--fill', '0%'); void button.offsetWidth; }
  button.classList.toggle('primary', look.primary);
  button.classList.toggle('filling', filling);
  button.disabled = look.disabled;
  if (filling) button.style.setProperty('--fill', `${look.fill}%`);
  const label = button.firstElementChild;
  if (label.textContent !== look.label) {
    label.textContent = look.label;
    if (button.dataset.phase && button.dataset.phase !== look.phase) { label.classList.remove('swap'); void label.offsetWidth; label.classList.add('swap'); }
  }
  button.dataset.phase = look.phase;
}

const diagnostics = () => group([
  row('Log file', '', `<button class="btn" data-action="log">${icon('file')}Open log</button>`),
  row('Support info', '', `<button class="btn" id="copyBtn" data-action="copy">${COPY}</button>`),
]);

const about = () =>
  `<div class="about"><img src="logo.png" alt=""><div><h3>Pomelo</h3><p class="muted">Version ${esc(state.version || '')}</p></div></div>` +
  group([row('Source code and licences', '', `<a class="btn" href="https://github.com/zzvimalzz/pomelo#licence" target="_blank" rel="noopener">Open${icon('external')}</a>`)]) +
  group([row('Uninstall', 'Removes Pomelo, its settings and the engines it installed', '<button class="btn danger" id="uninstall" data-action="uninstall">Uninstall</button>', { id: 'uninstallNote' })], 'Remove Pomelo', 'danger');

const SECTIONS = [
  { id: 'general', label: 'General', icon: 'sliders', group: 'Settings', title: 'General', render: general },
  { id: 'appearance', label: 'Appearance', icon: 'palette', group: 'Settings', title: 'Appearance', render: appearance },
  { id: 'customize', label: 'Customise', icon: 'wand', group: 'Settings', title: 'Customise', render: customize },
  { id: 'engines', label: 'Engines', icon: 'cpu', group: 'Settings', title: 'Engines', render: engines },
  { id: 'updates', label: 'Updates', icon: 'refresh', group: 'Settings', title: 'Updates', render: () => `<div id="updateControls">${updates()}</div><div id="history"></div>` },
  { id: 'help', label: 'How Pomelo works', icon: 'help', group: 'Help', title: 'How Pomelo works', render: () => window.pomeloHelp.page() },
  { id: 'diagnostics', label: 'Diagnostics', icon: 'activity', group: 'Advanced', title: 'Diagnostics', render: diagnostics },
  { id: 'about', label: 'About', icon: 'info', group: 'Advanced', title: 'About', render: about },
];

function build() {
  let last = '';
  $('#nav').innerHTML = SECTIONS.map((s) => {
    const heading = s.group !== last ? `<div class="navgroup">${s.group}</div>` : '';
    last = s.group;
    return `${heading}<button class="nav" data-action="nav" data-v="${s.id}" title="${s.label}">${icon(s.icon)}<span>${s.label}</span></button>`;
  }).join('');
  $('#content').innerHTML = SECTIONS.map((s) =>
    `<section class="page" id="page-${s.id}" hidden><header class="page-head"><h1>${s.title}</h1></header><div class="page-body">${s.render()}</div></section>`).join('') +
    '<p class="empty" id="empty" hidden></p>';
  sync();
  applySearch();
}

function renderPage(id) {
  if (!state) return;
  $(`#page-${id} .page-body`).innerHTML = SECTIONS.find((s) => s.id === id).render();
  sync();
  applySearch();
}

function renderUpdates() {
  if (!state) return;
  const fresh = document.createElement('template');
  fresh.innerHTML = updates();
  $('#updateControls .info').replaceWith(fresh.content.querySelector('.info'));
  paintUpdate();
  applySearch();
}

const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>').replace(/\[(.+?)\]\(.+?\)/g, '$1');

function when(date) {
  const m = /^(\d+)-(\d+)-(\d+)$/.exec(date);
  return m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : date;
}

// One folding card per release, newest first and open, with the headline of each change grouped as Added, Changed and so on. A release
// of more than PREVIEW changes (a release a line or two over is shown whole) shows the first ones and a Read more button, which opens them
// all in a dialog inside the card, so the search still finds a change that is not shown.
const PREVIEW = 10;
function renderHistory(releases) {
  if (!releases.length) return;
  const notes = (r, room = Infinity) => r.sections.map((s) => {
    const items = s.items.slice(0, room);
    room -= items.length;
    return items.length ? `<section class="kind"><h3 class="${esc(s.name.toLowerCase())}">${esc(s.name)}</h3><ul>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</ul></section>` : '';
  }).join('');
  const head = (r) => `<span class="ver">${esc(r.version)}</span>${r.version === state.version ? '<span class="chip">Installed</span>' : ''}<span class="when">${esc(when(r.date))}</span>`;
  const release = (r, i) => {
    const long = r.sections.reduce((n, s) => n + s.items.length, 0) > PREVIEW + 2;
    const sheet = long ? `<dialog class="sheet" aria-label="Changes in ${esc(r.version)}"><header>${head(r)}</header><div class="sheet-scroll slimbar" tabindex="0">${notes(r)}</div>` +
      '<footer><button class="btn primary" type="button" data-close autofocus>Close</button></footer></dialog>' : '';
    return `<details class="fold release" name="release"${i === 0 ? ' open' : ''}><summary>${head(r)}<i class="chev" aria-hidden="true"></i></summary>` +
      `<div class="notes">${notes(r, long ? PREVIEW : Infinity)}${long ? '<button class="more" type="button">Read more…</button>' : ''}</div>${sheet}</details>`;
  };
  $('#history').innerHTML = `<section class="group"><h2>Release history</h2><div class="stack">${releases.map(release).join('')}</div></section>`;
  $('#history').onclick = (e) => {
    const sheet = e.target.closest('.release')?.querySelector('.sheet');
    if (e.target.closest('.more')) sheet.showModal();
    else if (e.target === sheet || e.target.closest('[data-close]')) sheet.close();
  };
  applySearch();
}

function go(id) {
  if (!SECTIONS.some((s) => s.id === id)) return;
  current = id;
  $('#q').value = '';
  applySearch();
  $('#content').scrollTop = 0;
}

// Brings everything that shows a setting in step with the stored settings, without rebuilding a page (so focus stays where it is).
function sync() {
  const { settings } = state;
  for (const i of $$('[data-bind]')) i.checked = !!settings[i.dataset.bind];
  $('#pill').textContent = settings.enabled ? 'Running' : 'Paused';
  $('#pill').classList.toggle('off', !settings.enabled);
  $('#ver').textContent = `Version ${state.version}`;
  const title = $('#statusTitle');
  if (title) title.textContent = settings.enabled ? 'Pomelo is running' : 'Pomelo is paused';
  const theme = ['light', 'dark'].includes(settings.theme) ? settings.theme : 'system';
  for (const b of $$('.tc')) b.setAttribute('aria-checked', String(b.dataset.v === theme));
  for (const m of $$('.meter i')) m.style.width = `${m.dataset.w}%`;
  paintInstall();
  paintUpdate();
  renderOutput(settings.outputDir);
  $$('.slider').forEach((slider) => paintLevel(slider, settings[slider.dataset.level]));
}

function paintLevel(slider, n) {
  const track = slider.parentElement;
  slider.value = n;
  track.style.setProperty('--p', (n - 1) / 4);
  slider.setAttribute('aria-valuetext', LEVELS[n - 1]);
  $(`#${slider.dataset.level}Name`).textContent = LEVELS[n - 1];
  $(`#${slider.dataset.level}Rec`).hidden = n !== BALANCED;
  $('.bubble', track).textContent = state.compressQualities[track.dataset.kind]?.[n - 1] ?? '';
  $$('.ticks i', track).forEach((tick, i) => { tick.classList.toggle('past', i < n - 1); tick.classList.toggle('at', i === n - 1); });
  placeBubble(track);
}

// The bubble is centred over the handle, moved in only as far as keeps an 8 px gap to the edge of the page, which is 24 px beyond the track.
// Its width is known only while its page is showing, so it is placed again when the pointer or the keyboard arrives.
function placeBubble(track) {
  const bubble = $('.bubble', track);
  const half = bubble.offsetWidth / 2;
  const x = Math.min(Math.max(track.offsetWidth * track.style.getPropertyValue('--p'), half - 24), track.offsetWidth - half + 24);
  bubble.style.setProperty('--x', `${x}px`);
}

function applySearch() {
  const q = $('#q').value.trim().toLowerCase();
  for (const c of $$('#content .group, #content .panel')) {
    const rows = $$('.row, .level, .faq, .release', c);
    if (!rows.length) { c.hidden = !!q && !c.textContent.toLowerCase().includes(q); continue; }
    const heading = !!q && !!$(':scope > h2', c)?.textContent.toLowerCase().includes(q);
    let any = false;
    for (const r of rows) {
      const match = !q || heading || r.textContent.toLowerCase().includes(q);
      r.hidden = !match;
      any = any || match;
    }
    c.hidden = !any;
  }
  for (const t of $$('#content .tour')) t.hidden = !!q;
  let shown = 0;
  for (const p of $$('#content .page')) {
    p.hidden = q ? !$$('.group, .panel', p).some((c) => !c.hidden) : p.id !== `page-${current}`;
    if (!p.hidden) shown++;
  }
  $('#empty').hidden = !q || shown > 0;
  $('#empty').textContent = `Nothing matches “${$('#q').value.trim()}”.`;
  for (const n of $$('.nav')) { if (n.dataset.v === current) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current'); }
}

const folderName = (dir) => dir.split(/[\\/]/).filter(Boolean).pop() || dir;
const outputOptions = () => $$('#outputMenu [role="option"]');

// Default, the folder in use when there is one, and Choose folder. Picking a new folder replaces the old one, so there are never more than three.
function renderOutput(dir) {
  const choices = [['default', 'Default'], ...(dir ? [['current', folderName(dir)]] : [])];
  const selected = dir ? 'current' : 'default';
  const option = ([value, text]) => {
    const li = el('li', '', text);
    li.setAttribute('role', 'option');
    li.dataset.action = 'pick';
    li.dataset.v = value;
    li.tabIndex = -1;
    return li;
  };
  const separator = el('li');
  separator.setAttribute('role', 'separator');
  $('#outputMenu').replaceChildren(...choices.map(option), separator, option(['choose', 'Choose folder…']));
  for (const o of outputOptions()) o.setAttribute('aria-selected', String(o.dataset.v === selected));
  $('#outputText').textContent = choices.find(([value]) => value === selected)[1];
  $('#output').title = dir || '';
  $('#outputNote').hidden = !dir;
  $('#outputNote').textContent = dir || '';
}

function toggleOutputMenu(open, focus = true) {
  $('#outputMenu').hidden = !open;
  $('#output').setAttribute('aria-expanded', String(open));
  if (open) (outputOptions().find((o) => o.getAttribute('aria-selected') === 'true') || outputOptions()[0]).focus();
  else if (focus) $('#output').focus();
}

async function pickOutput(value) {
  toggleOutputMenu(false);
  if (value === 'default') await save({ outputDir: '' });
  else if (value === 'choose') { state = { ...state, settings: await api.chooseOutput() }; sync(); }
}

// Two quick presses send two saves. An older answer arriving late would set a slider back to the stop it has already left.
let saves = 0;
async function save(patch) {
  const mine = ++saves;
  const settings = await api.set(patch);
  if (mine !== saves) return;
  state = { ...state, settings };
  sync();
}

async function install(key) {
  for (const k of Object.keys(failures)) delete failures[k];
  state.installing = { keys: [key], note: 'Starting…' };       // the main process replaces this with the full list and live notes
  renderPage('engines');
  const r = await api.installEngine(key);
  state.installing = null;
  if (r.engines) state.engines = r.engines;
  if (r.pending) state.pending = r.pending;
  if (!r.ok) failures[key] = r.message || 'Install failed';
  renderPage('engines');
}

async function checkNow() {
  if (['checking', 'downloading'].includes(update.state)) return;
  update = { state: 'checking' };
  renderUpdates();
  const result = await api.checkUpdates();
  if (update.state !== 'checking') return;
  update = result;
  renderUpdates();
}

async function updateClick() {
  const found = update.state === 'available' ? update : update.retry;      // the download starts only here, when the user presses the button
  if (found) {
    if (!found.installable) {                               // no checksum to verify against: the browser download instead
      const r = await api.downloadUpdate(found.url);
      if (!r.ok) { update = { state: 'error', message: r.message }; renderUpdates(); }
      return;
    }
    update = { ...found, state: 'downloading', progress: { phase: 'download' } };
    renderUpdates();
    const r = await api.installUpdate();                    // on success Pomelo restarts itself, so this rarely returns
    if (r.cancelled) { update = found; renderUpdates(); return; }
    if (!r.ok) { update = { state: 'error', message: r.message, retry: found }; renderUpdates(); }
    return;
  }
  checkNow();
}

function diagnosticsText() {
  const lines = [`Pomelo ${state.version}`, state.os || '', `Save conversions to: ${state.settings.outputDir ? 'a chosen folder' : 'next to the original'}`, 'Engines:'];
  for (const e of ENGINES) lines.push(`  ${e.name}: ${e.always ? 'built in' : state.engines[e.key] || 'not found'}`);
  return lines.filter(Boolean).join('\n').replace(/[a-z]:\\Users\\[^\\\n]+/gi, '%USERPROFILE%');
}

async function uninstall() {
  const btn = $('#uninstall'), note = $('#uninstallNote'), before = note.textContent;
  btn.disabled = true;
  const r = await api.uninstall();                          // the confirmation is a native dialog from the main process
  if (!r.ok) { btn.disabled = false; note.textContent = before; } else { btn.textContent = 'Uninstalling'; }
}

function copyDiagnostics() {
  const btn = $('#copyBtn');
  api.copy(diagnosticsText());
  btn.textContent = 'Copied';
  setTimeout(() => { btn.innerHTML = COPY; }, 1600);
}

const ACTIONS = {
  nav: (_, v) => go(v),
  menu: () => toggleOutputMenu($('#outputMenu').hidden),
  pick: (_, v) => pickOutput(v),
  theme: (_, v) => save({ theme: v }),
  install: (_, v) => install(v),
  update: updateClick,
  log: () => api.openLogs(),
  copy: copyDiagnostics,
  uninstall,
  website: () => api.website(),
};

function openTarget(target) {
  if (!state) { pending = target; return; }
  if (target?.page) go(target.page);
  if (target?.check) checkNow();
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('.dd')) toggleOutputMenu(false, false);
  const t = e.target.closest('[data-action]');
  if (t) ACTIONS[t.dataset.action]?.(t, t.dataset.v);
});
for (const type of ['pointerover', 'focusin']) document.addEventListener(type, (e) => { const track = e.target.closest?.('.track'); if (track) placeBubble(track); });
document.addEventListener('input', (e) => { if (e.target.dataset?.level) paintLevel(e.target, +e.target.value); });
document.addEventListener('change', async (e) => {
  if (e.target.dataset?.level) { save({ [e.target.dataset.level]: +e.target.value }); return; }
  const key = e.target.dataset?.bind;
  if (!key) return;
  await save({ [key]: e.target.checked });
  if (key === 'autoUpdate' && e.target.checked && update.state !== 'available') checkNow();      // switching it on looks straight away, so the answer is on screen
});
document.addEventListener('keydown', (e) => {
  const menu = e.target.closest?.('#outputMenu');
  if (menu) {
    const options = outputOptions();
    const at = options.indexOf(document.activeElement);
    const to = { ArrowDown: (at + 1) % options.length, ArrowUp: (at - 1 + options.length) % options.length, Home: 0, End: options.length - 1 }[e.key];
    if (to !== undefined) options[to].focus();
    else if (e.key === 'Enter' || e.key === ' ') pickOutput(document.activeElement.dataset.v);
    else if (e.key === 'Escape') toggleOutputMenu(false);
    else if (e.key === 'Tab') { toggleOutputMenu(false, false); return; }
    else return;
    e.preventDefault();
  } else if (e.target.id === 'output' && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    toggleOutputMenu(true);
  } else if (e.key === 'Escape' && e.target.id === 'q') {
    e.target.value = '';
    applySearch();
  } else if (e.key === 'f' && e.ctrlKey) {
    $('#q').focus();
    $('#q').select();
  }
});
$('#q').addEventListener('input', applySearch);
window.addEventListener('blur', () => toggleOutputMenu(false, false));

api.onUpdateProgress((p) => { if (update.state === 'downloading') { update = { ...update, progress: p }; renderUpdates(); } });
api.onUpdateFound((result) => { if (update.state !== 'downloading') { update = result; renderUpdates(); } });         // the automatic check found something: show the button, do not download
api.onEngineProgress((installing) => {
  if (!state || !installing) return;
  if (installing.engines) { state = { ...state, installing: null, engines: installing.engines, pending: installing.pending }; renderPage('engines'); return; }
  if (!installing.keys.length) { const note = $('#uninstallNote'); if (note) note.textContent = installing.note; return; }       // progress of an uninstall
  const same = state.installing?.keys.join() === installing.keys.join() && $('#page-engines .install-bar');
  state.installing = installing;
  if (same) paintInstall(); else renderPage('engines');
});
api.onGo(openTarget);
api.onChanged((settings) => { if (state) { state = { ...state, settings }; sync(); } });

api.get().then(async (s) => {
  state = s;
  if (s.update) update = s.update;
  else if (s.updated) update = { state: 'uptodate', current: s.version, note: 'Pomelo has just been updated' };      // started again by an update
  build();
  const query = new URLSearchParams(location.search);
  openTarget(pending || { page: query.get('page') || 'general', check: query.get('check') === 'true' });
  window.pomeloHelp.start();
  api.history().then(renderHistory);
});
