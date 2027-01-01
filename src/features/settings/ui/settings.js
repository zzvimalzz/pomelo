// SPDX-License-Identifier: AGPL-3.0-or-later
// The Settings page: a sidebar of sections, a search box, and the state each section shows. A section is one entry in SECTIONS
// (its sidebar item, title and a render function, or the pages of its drawer), so a new section needs no other change.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const { icon } = window.pomeloUi;
const customise = window.pomeloCustomise;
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

let state;                    // { settings, wheels, engines, installing, pending, version, os }
let pending = null;           // where to go, when the main process asks before the page has its state
let update = { state: 'idle' };
const COPY = `${icon('copy')}Copy`;
let current = 'general';
let nav;
let drawerOpen = false;
let lastPage = customise.PAGES[0].id;
const drawerPages = new Map();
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
    '<div class="row"><span class="info"><b>Save conversions to</b><small id="outputNote" hidden></small></span></div>',
  ]);

const appearance = () => group([`<div class="themes" role="radiogroup" aria-label="Appearance">${['system', 'light', 'dark'].map((t) =>
  `<button class="tc" role="radio" aria-checked="false" data-action="theme" data-v="${t}"><div class="thumb t-${t}"></div>${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div>`]);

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
  { id: 'customize', label: 'Customise', icon: 'wand', group: 'Settings', pages: customise.PAGES },
  { id: 'engines', label: 'Engines', icon: 'cpu', group: 'Settings', title: 'Engines', render: engines },
  { id: 'updates', label: 'Updates', icon: 'refresh', group: 'Settings', title: 'Updates', render: () => `<div id="updateControls">${updates()}</div><div id="history"></div>` },
  { id: 'help', label: 'How Pomelo works', icon: 'help', group: 'Help', title: 'How Pomelo works', render: () => window.pomeloHelp.page() },
  { id: 'diagnostics', label: 'Diagnostics', icon: 'activity', group: 'Advanced', title: 'Diagnostics', render: diagnostics },
  { id: 'about', label: 'About', icon: 'info', group: 'Advanced', title: 'About', render: about },
];

function build() {
  nav = window.pomeloNav.create($('#nav'), SECTIONS);
  $('#content').innerHTML = SECTIONS.map((s) => (s.pages ? s.pages.map((p) => `<section class="page cards" id="page-${p.id}" hidden></section>`).join('') :
    `<section class="page" id="page-${s.id}" hidden><header class="page-head"><h1>${s.title}</h1></header><div class="page-body">${s.render()}</div></section>`)).join('') +
    '<p class="empty" id="empty" hidden></p>';
  $('#outputNote').closest('.row').append(output.el);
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
    const sheet = long ? `<dialog class="release-all" aria-label="Changes in ${esc(r.version)}"><header>${head(r)}</header><div class="release-scroll slimbar" tabindex="0">${notes(r)}</div>` +
      '<footer><button class="btn primary" type="button" data-close autofocus>Close</button></footer></dialog>' : '';
    return `<details class="fold release" name="release"${i === 0 ? ' open' : ''}><summary>${head(r)}<i class="chev" aria-hidden="true"></i></summary>` +
      `<div class="notes">${notes(r, long ? PREVIEW : Infinity)}${long ? '<button class="more" type="button">Read more…</button>' : ''}</div>${sheet}</details>`;
  };
  $('#history').innerHTML = `<section class="group"><h2>Release history</h2><div class="stack">${releases.map(release).join('')}</div></section>`;
  $('#history').onclick = (e) => {
    const sheet = e.target.closest('.release')?.querySelector('.release-all');
    if (e.target.closest('.more')) sheet.showModal();
    else if (e.target === sheet || e.target.closest('[data-close]')) sheet.close();
  };
  applySearch();
}

const query = () => $('#q').value.trim();

function drawerPage(page) {
  if (!drawerPages.has(page.id)) drawerPages.set(page.id, customise.create($(`#page-${page.id}`), page, { get: () => state, save, go }));
  return drawerPages.get(page.id);
}

function go(id) {
  const page = customise.PAGES.find((p) => p.id === (id === 'customize' ? lastPage : id));
  if (!page && !SECTIONS.some((s) => s.id === id)) return;
  if (page && page.id === current && !query()) { drawerPage(page).back(); return; }
  current = page?.id ?? id;
  if (page) { lastPage = current; drawerOpen = true; }
  $('#q').value = '';
  applySearch();
  if (page) drawerPage(page).enter();
  $('#content').scrollTop = 0;
}

function pullDrawer() {
  drawerOpen = !!query() || !drawerOpen;
  if (drawerOpen && (query() || !drawerPages.has(current))) go('customize'); else nav.show(current, drawerOpen);
}

// Brings everything that shows a setting in step with the stored settings, without rebuilding a page (so focus stays where it is).
function sync() {
  const { settings } = state;
  for (const i of $$('[data-bind]')) i.checked = !!settings[i.dataset.bind];
  $('#pill').textContent = settings.enabled ? 'Running' : 'Paused';
  $('#pill').classList.toggle('off', !settings.enabled);
  $('#ver').textContent = `Version ${state.version}`;
  window.pomeloHelp.nameKeys(settings.toolsKey);
  for (const title of $$('#statusTitle')) title.textContent = settings.enabled ? 'Pomelo is running' : 'Pomelo is paused';
  const theme = ['light', 'dark'].includes(settings.theme) ? settings.theme : 'system';
  for (const b of $$('.tc')) b.setAttribute('aria-checked', String(b.dataset.v === theme));
  for (const m of $$('.meter i')) m.style.width = `${m.dataset.w}%`;
  paintInstall();
  paintUpdate();
  renderOutput(settings.outputDir);
  for (const page of drawerPages.values()) page.paint();
}

function applySearch() {
  const q = query().toLowerCase();
  if (q) for (const page of customise.PAGES) drawerPage(page).make();
  for (const c of $$('#content .group, #content .panel')) {
    const rows = $$('.row, .level, .faq, .release', c);
    const heading = !!q && !!($(':scope > h2', c)?.textContent ?? c.closest('.pane')?.dataset.words)?.toLowerCase().includes(q);
    if (!rows.length) { c.hidden = !!q && !heading && !c.textContent.toLowerCase().includes(q); continue; }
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
  for (const page of drawerPages.values()) page.find(!!q);
  $('#empty').hidden = !q || shown > 0;
  $('#empty').textContent = `Nothing matches “${query()}”.`;
  nav.show(current, drawerOpen || (!!q && customise.PAGES.some(({ id }) => !$(`#page-${id}`).hidden)));
}

const folderName = (dir) => dir.split(/[\\/]/).filter(Boolean).pop() || dir;
const output = window.pomeloDropdown.create('Save conversions to', pickOutput);
output.button.id = 'output';
output.menu.id = 'outputMenu';

// Default, the folder in use when there is one, and Choose folder. Picking a new folder replaces the old one, so there are never more than three.
function renderOutput(dir) {
  output.set([['default', 'Default'], ...(dir ? [['current', folderName(dir)]] : []), null, ['choose', 'Choose folder…']], dir ? 'current' : 'default');
  output.button.title = dir || '';
  $('#outputNote').hidden = !dir;
  $('#outputNote').textContent = dir || '';
}

async function pickOutput(value) {
  if (value === 'default') await save({ outputDir: '' });
  else if (value === 'choose') { state = { ...state, settings: await api.chooseOutput() }; sync(); }
}

// Two quick presses send two saves. An older answer arriving late would set a slider back to the stop it has already left.
let saves = 0;
async function save(patch) {
  const mine = ++saves;
  const [settings, wheels] = [await api.set(patch), await api.wheels()];
  if (mine !== saves) return;
  state = { ...state, settings, wheels };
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
  drawer: pullDrawer,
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
  const t = e.target.closest('[data-action]');
  if (t) ACTIONS[t.dataset.action]?.(t, t.dataset.v);
});
document.addEventListener('change', async (e) => {
  const key = e.target.dataset?.bind;
  if (!key) return;
  await save({ [key]: e.target.checked });
  if (key === 'autoUpdate' && e.target.checked && update.state !== 'available') checkNow();      // switching it on looks straight away, so the answer is on screen
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && e.target.id === 'q') {
    e.target.value = '';
    applySearch();
  } else if (e.key === 'f' && e.ctrlKey) {
    $('#q').focus();
    $('#q').select();
  } else if (e.key === 'ArrowLeft' && e.altKey) {
    e.preventDefault();
    drawerPages.get(current)?.back();
  }
});
document.addEventListener('mouseup', (e) => { if (e.button === 3) drawerPages.get(current)?.back(); });
$('#q').addEventListener('input', applySearch);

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

Promise.all([api.get(), api.wheels()]).then(([s, wheels]) => {
  state = { ...s, wheels };
  if (s.update) update = s.update;
  else if (s.updated) update = { state: 'uptodate', current: s.version, note: 'Pomelo has just been updated' };      // started again by an update
  build();
  const asked = new URLSearchParams(location.search);
  openTarget(pending || { page: asked.get('page') || 'general', check: asked.get('check') === 'true' });
  window.pomeloHelp.start();
  api.history().then(renderHistory);
});
