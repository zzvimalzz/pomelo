// SPDX-License-Identifier: AGPL-3.0-or-later
// The one list of test suites, used by the npm scripts and by CI: runs them, kills one that hangs and reports the result.
// The options are in test/README.md.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { changedFiles, pick } = require('./support/changed');

const root = path.join(__dirname, '..');

// unit: plain Node, no engines. integration: hosted in Electron (skips what needs LibreOffice, Pandoc or the PDF engine).
// pdf: needs the Python PDF engine. ui: opens real windows, so leave the mouse alone while it runs.
// nightly: downloads and installs for real; never part of the default run.
// `timeout` is in seconds, `areas` are the features a suite covers when its folder does not say it, and `job` is its CI job when that is not its tier.
// The order here is the order they run in.
const SUITES = [
  { name: 'jobs', file: 'unit/jobs/jobs.test.js', tier: 'unit' },
  { name: 'helper', file: 'integration/gesture/input-helper.test.js', tier: 'unit', timeout: 30 },
  { name: 'engine-cli', file: 'unit/engine-setup/cli.test.js', tier: 'unit' },
  { name: 'installer', file: 'unit/engine-setup/installer.test.js', tier: 'unit' },
  { name: 'uninstall', file: 'unit/uninstall/uninstall.test.js', tier: 'unit' },
  { name: 'autoupdate', file: 'unit/updates/auto-check.test.js', tier: 'unit' },
  { name: 'updater', file: 'unit/updates/check.test.js', tier: 'unit' },
  { name: 'updateinstall', file: 'unit/updates/install.test.js', tier: 'unit' },
  { name: 'postupdate', file: 'unit/updates/post-update.test.js', tier: 'unit' },
  { name: 'ipc', file: 'unit/app/ipc.test.js', tier: 'unit' },
  { name: 'output-dir', file: 'unit/app/output-dir.test.js', tier: 'unit' },
  { name: 'shell-menu', file: 'unit/app/shell-menu.test.js', tier: 'unit' },
  { name: 'routing', file: 'unit/conversion/routing.test.js', tier: 'unit' },
  { name: 'kit-and-catalog', file: 'unit/conversion/kit-and-catalog.test.js', tier: 'unit' },
  { name: 'registry', file: 'unit/conversion/registry.test.js', tier: 'unit' },
  { name: 'to-xlsx', file: 'unit/conversion/to-xlsx.test.js', tier: 'unit' },
  { name: 'spreadsheets', file: 'unit/conversion/spreadsheets.test.js', tier: 'unit' },
  { name: 'images', file: 'unit/conversion/images.test.js', tier: 'unit' },
  { name: 'documents', file: 'unit/conversion/documents.test.js', tier: 'unit' },
  { name: 'tray', file: 'unit/app/tray.test.js', tier: 'unit' },
  { name: 'drop-flow', file: 'unit/app/drop-flow.test.js', tier: 'unit' },
  { name: 'wheels', file: 'unit/app/wheels.test.js', tier: 'unit', areas: ['app', 'settings'] },
  { name: 'desktop-wheel', file: 'unit/app/desktop-wheel.test.js', tier: 'unit', areas: ['app', 'desktop-tools'] },
  { name: 'trigger', file: 'unit/gesture/trigger.test.js', tier: 'unit' },
  { name: 'wheel-keys', file: 'unit/gesture/wheel-keys.test.js', tier: 'unit' },
  { name: 'desktop-tools', file: 'unit/desktop-tools/desktop-tools.test.js', tier: 'unit' },
  { name: 'snip', file: 'unit/desktop-tools/snip.test.js', tier: 'unit' },
  { name: 'stack', file: 'unit/stack/stack.test.js', tier: 'unit' },
  { name: 'stack-places', file: 'unit/stack/places.test.js', tier: 'unit' },
  { name: 'now-playing', file: 'unit/player/now-playing.test.js', tier: 'unit' },
  { name: 'player-dock', file: 'unit/player/dock.test.js', tier: 'unit' },
  { name: 'player-sound', file: 'unit/player/sound.test.js', tier: 'unit' },
  { name: 'player-tag', file: 'unit/player/resting-tag.test.js', tier: 'unit' },
  { name: 'wheel-window', file: 'unit/gesture/wheel-window.test.js', tier: 'unit' },
  { name: 'changelog', file: 'unit/updates/changelog.test.js', tier: 'unit' },
  { name: 'dev-tools', file: 'unit/tools/dev-tools.test.js', tier: 'unit' },
  { name: 'check-public', file: 'unit/tools/check-public.test.js', tier: 'unit' },
  { name: 'fetch-tools', file: 'unit/tools/fetch-tools.test.js', tier: 'unit' },
  { name: 'paths', file: 'unit/shared/paths.test.js', tier: 'unit' },
  { name: 'fs-process', file: 'unit/shared/fs-process.test.js', tier: 'unit' },
  { name: 'line-process', file: 'unit/shared/line-process.test.js', tier: 'unit' },
  { name: 'text', file: 'unit/shared/text.test.js', tier: 'unit' },
  { name: 'settings-store', file: 'unit/settings/store.test.js', tier: 'unit' },
  { name: 'log', file: 'unit/shared/log.test.js', tier: 'unit' },
  { name: 'bounds', file: 'unit/shared/bounds.test.js', tier: 'unit' },
  { name: 'colours', file: 'unit/shared/colours.test.js', tier: 'unit' },
  { name: 'open-files', file: 'unit/shared/open-files.test.js', tier: 'unit' },
  { name: 'workspace-documents', file: 'unit/pdf-workspace/documents.test.js', tier: 'unit' },
  { name: 'workspace-revisions', file: 'unit/pdf-workspace/revisions.test.js', tier: 'unit' },
  { name: 'workspace-size', file: 'unit/pdf-workspace/code-size.test.js', tier: 'unit' },
  { name: 'workspace-ops', file: 'unit/pdf-workspace/ops.test.js', tier: 'unit' },
  { name: 'workspace-signatures', file: 'unit/pdf-workspace/signatures.test.js', tier: 'unit' },
  { name: 'links', file: 'unit/shared/links.test.js', tier: 'unit' },
  { name: 'workspace-view', file: 'unit/pdf-workspace/view.test.js', tier: 'unit' },
  { name: 'workspace-recent', file: 'unit/pdf-workspace/recent.test.js', tier: 'unit' },
  { name: 'editor-metadata', file: 'unit/image-editor/metadata.test.js', tier: 'unit' },
  { name: 'editor-hidden', file: 'unit/image-editor/hidden.test.js', tier: 'unit' },
  { name: 'editor-places', file: 'unit/image-editor/places.test.js', tier: 'unit' },
  { name: 'editor-read-text', file: 'unit/image-editor/read-text.test.js', tier: 'unit' },
  { name: 'editor-cut-out', file: 'unit/image-editor/cut-out.test.js', tier: 'unit' },
  { name: 'editor-mask', file: 'unit/image-editor/mask.test.js', tier: 'unit' },
  { name: 'editor-images', file: 'unit/image-editor/images.test.js', tier: 'unit' },
  { name: 'editor-limits', file: 'unit/image-editor/limits.test.js', tier: 'unit' },
  { name: 'editor-view', file: 'unit/image-editor/view.test.js', tier: 'unit' },
  { name: 'editor-save-options', file: 'unit/image-editor/save-options.test.js', tier: 'unit' },
  { name: 'editor-save', file: 'unit/image-editor/save.test.js', tier: 'unit' },
  { name: 'editor-geometry', file: 'unit/image-editor/geometry.test.js', tier: 'unit' },
  { name: 'editor-model', file: 'unit/image-editor/model.test.js', tier: 'unit' },
  { name: 'editor-backdrop', file: 'unit/image-editor/backdrop.test.js', tier: 'unit' },
  { name: 'editor-collage', file: 'unit/image-editor/collage.test.js', tier: 'unit' },
  { name: 'editor-curves', file: 'unit/image-editor/curves.test.js', tier: 'unit' },
  { name: 'editor-burn', file: 'unit/image-editor/burn.test.js', tier: 'unit' },
  { name: 'editor-shaping', file: 'unit/image-editor/shaping.test.js', tier: 'unit' },
  { name: 'forensics-scan', file: 'unit/image-forensics/scan.test.js', tier: 'unit' },
  { name: 'forensics-strings', file: 'unit/image-forensics/strings.test.js', tier: 'unit' },
  { name: 'forensics-findings', file: 'unit/image-forensics/findings.test.js', tier: 'unit' },
  { name: 'forensics-planes', file: 'unit/image-forensics/planes.test.js', tier: 'unit' },
  { name: 'forensics-more', file: 'unit/image-forensics/more.test.js', tier: 'unit' },
  { name: 'forensics-pixel-findings', file: 'unit/image-forensics/pixel-findings.test.js', tier: 'unit' },
  { name: 'forensics-frame-findings', file: 'unit/image-forensics/frame-findings.test.js', tier: 'unit' },
  { name: 'forensics-unzip', file: 'unit/image-forensics/unzip.test.js', tier: 'unit' },
  { name: 'forensics-pour', file: 'unit/image-forensics/pour.test.js', tier: 'unit' },
  { name: 'forensics-extraction', file: 'unit/image-forensics/extraction.test.js', tier: 'unit' },
  { name: 'forensics-jpg-messages', file: 'unit/image-forensics/jpg-messages.test.js', tier: 'unit' },
  { name: 'forensics-explorer', file: 'unit/image-forensics/explorer.test.js', tier: 'unit' },
  { name: 'forensics-deep', file: 'unit/image-forensics/deep.test.js', tier: 'unit' },
  { name: 'forensics-box', file: 'unit/image-forensics/box.test.js', tier: 'unit' },
  { name: 'app-start', file: 'integration/app/start.test.js', tier: 'integration', timeout: 120 },
  { name: 'page-crash', file: 'integration/app/page-crash.test.js', tier: 'integration', electron: true },
  { name: 'lid', file: 'integration/desktop-tools/lid.test.js', tier: 'integration', timeout: 120 },
  { name: 'matrix', file: 'integration/conversion/matrix.test.js', tier: 'integration', electron: true, timeout: 600 },
  { name: 'edge-cases', file: 'integration/conversion/edge-cases.test.js', tier: 'integration', electron: true, timeout: 300 },
  { name: 'conversion-process', file: 'integration/conversion/process.test.js', tier: 'integration', electron: true, timeout: 120 },
  { name: 'redact-proof', file: 'integration/image-editor/redact.test.js', tier: 'integration', electron: true },
  { name: 'cut-out-drawn', file: 'integration/image-editor/cut-out.test.js', tier: 'integration', electron: true },
  { name: 'backdrop-drawn', file: 'integration/image-editor/backdrop.test.js', tier: 'integration', electron: true },
  { name: 'collage-painted', file: 'integration/image-editor/collage.test.js', tier: 'integration', electron: true },
  { name: 'marks', file: 'integration/image-editor/marks.test.js', tier: 'integration', electron: true },
  { name: 'compress', file: 'integration/conversion/compress.test.js', tier: 'integration', electron: true, timeout: 300 },
  { name: 'compress-audio', file: 'integration/conversion/compress-audio.test.js', tier: 'integration', timeout: 300 },
  { name: 'compress-video', file: 'integration/conversion/compress-video.test.js', tier: 'integration', timeout: 600 },
  { name: 'compress-office', file: 'integration/conversion/compress-office.test.js', tier: 'integration', timeout: 300 },
  { name: 'compress-pdf', file: 'integration/conversion/compress-pdf.test.js', tier: 'pdf', timeout: 300, areas: ['conversion', 'pdf-workspace'] },
  { name: 'compress-heic', file: 'integration/conversion/compress-heic.test.js', tier: 'pdf', timeout: 300 },
  { name: 'protected', file: 'integration/conversion/protected.test.js', tier: 'pdf', timeout: 300 },
  { name: 'python-cli', file: 'integration/python/cli-contract.test.js', tier: 'pdf' },
  { name: 'read-picture', file: 'integration/python/read-picture.test.js', tier: 'pdf', areas: ['image-editor'] },
  { name: 'cut-out', file: 'integration/python/cut-out.test.js', tier: 'pdf', areas: ['image-editor'] },
  { name: 'read-ahead', file: 'integration/python/read-ahead.test.js', tier: 'pdf', areas: ['conversion'] },
  { name: 'edit-helper', file: 'integration/pdf-workspace/edit-helper.test.js', tier: 'pdf', timeout: 300 },
  { name: 'signatures', file: 'integration/pdf-workspace/signatures.test.js', tier: 'pdf', timeout: 300 },
  { name: 'sanitise', file: 'integration/pdf-workspace/sanitise.test.js', tier: 'pdf', timeout: 300 },
  { name: 'annot-compat', file: 'integration/pdf-workspace/annot-compat.test.js', tier: 'pdf', timeout: 300 },
  { name: 'render-compare', file: 'integration/pdf-workspace/render-compare.test.js', tier: 'pdf', timeout: 120 },
  { name: 'malformed', file: 'integration/pdf-workspace/malformed.test.js', tier: 'pdf', timeout: 300 },
  { name: 'pdf-layout', file: 'integration/conversion/pdf-layout.test.js', tier: 'pdf', timeout: 300, job: 'pdf-layout' },
  { name: 'pdf-layout-columns', file: 'integration/conversion/pdf-layout-columns.test.js', tier: 'pdf', timeout: 300, job: 'pdf-layout' },
  { name: 'pdf-layout-sheets', file: 'integration/conversion/pdf-layout-sheets.test.js', tier: 'pdf', timeout: 300, job: 'pdf-layout' },
  { name: 'pdf-layout-tables', file: 'integration/conversion/pdf-layout-tables.test.js', tier: 'pdf', timeout: 300, job: 'pdf-layout' },
  { name: 'pdf-layout-ledgers', file: 'integration/conversion/pdf-layout-ledgers.test.js', tier: 'pdf', timeout: 300, job: 'pdf-layout' },
  { name: 'pdf-layout-forms', file: 'integration/conversion/pdf-layout-forms.test.js', tier: 'pdf', timeout: 300, job: 'pdf-layout' },
  { name: 'pdf-layout-figures', file: 'integration/conversion/pdf-layout-figures.test.js', tier: 'pdf', timeout: 300, job: 'pdf-layout' },
  { name: 'pdf-layout-structure', file: 'integration/conversion/pdf-layout-structure.test.js', tier: 'pdf', timeout: 300, job: 'pdf-layout' },
  { name: 'pdf-layout-scans', file: 'integration/conversion/pdf-layout-scans.test.js', tier: 'pdf', timeout: 300, job: 'pdf-layout' },
  { name: 'pdf-layout-room', file: 'integration/conversion/pdf-layout-room.test.js', tier: 'pdf', timeout: 300, job: 'pdf-layout' },
  { name: 'pdf-tables', file: 'integration/conversion/pdf-tables.test.js', tier: 'pdf', timeout: 120 },
  { name: 'pdf-pages', file: 'integration/conversion/pdf-pages.test.js', tier: 'pdf', timeout: 120 },
  { name: 'pdf-formats', file: 'integration/conversion/pdf-formats.test.js', tier: 'pdf', timeout: 300 },
  { name: 'pdf-markup', file: 'integration/conversion/pdf-markup.test.js', tier: 'pdf' },
  { name: 'pipeline', file: 'ui/pipeline.js', tier: 'ui', electron: true, areas: ['gesture', 'jobs', 'conversion'], job: 'other-windows' },
  { name: 'large', file: 'integration/pdf-workspace/large.test.js', tier: 'nightly', timeout: 7200 },
  { name: 'workspace-large', file: 'ui/workspace-large.js', tier: 'nightly', electron: true, timeout: 7200 },
  { name: 'real-python', file: 'integration/engine-setup/real-python.test.js', tier: 'nightly', timeout: 900 },
  { name: 'desktop-helper', file: 'integration/desktop-tools/desktop-helper.test.js', tier: 'ui', electron: true, areas: ['desktop-tools'], job: 'other-windows' },
  { name: 'stack-shot', file: 'ui/stack-shot.js', tier: 'ui', electron: true, areas: ['stack'], job: 'other-windows' },
  { name: 'player-shot', file: 'ui/player-shot.js', tier: 'ui', electron: true, areas: ['player'], job: 'other-windows' },
  { name: 'overlay-shot', file: 'ui/overlay-shot.js', tier: 'ui', electron: true, areas: ['gesture'], job: 'other-windows' },
  { name: 'wheel-full-shot', file: 'ui/wheel-full-shot.js', tier: 'ui', electron: true, areas: ['gesture', 'conversion'], job: 'other-windows' },
  { name: 'unlock-shot', file: 'ui/unlock-shot.js', tier: 'ui', electron: true, areas: ['jobs', 'conversion'], job: 'other-windows' },
  { name: 'toast-shot', file: 'ui/toast-shot.js', tier: 'ui', electron: true, areas: ['jobs'], job: 'other-windows' },
  { name: 'settings-shot', file: 'ui/settings-shot.js', tier: 'ui', electron: true, timeout: 300, areas: ['settings', 'engine-setup', 'updates', 'uninstall'], job: 'other-windows' },
  { name: 'customise-shot', file: 'ui/customise-shot.js', tier: 'ui', electron: true, timeout: 300, areas: ['settings'], job: 'other-windows' },
  { name: 'customise-convert-shot', file: 'ui/customise-convert-shot.js', tier: 'ui', electron: true, timeout: 300, areas: ['settings', 'app', 'conversion'], job: 'other-windows' },
  { name: 'customise-player-shot', file: 'ui/customise-player-shot.js', tier: 'ui', electron: true, timeout: 300, areas: ['settings'], job: 'other-windows' },
  { name: 'customise-wheel-shot', file: 'ui/customise-wheel-shot.js', tier: 'ui', electron: true, timeout: 300, areas: ['settings', 'app'], job: 'other-windows' },
  { name: 'workspace-shot', file: 'ui/workspace-shot.js', tier: 'ui', electron: true, timeout: 600, areas: ['pdf-workspace'], job: 'pdf-window-1' },
  { name: 'workspace-pages-shot', file: 'ui/workspace-pages-shot.js', tier: 'ui', electron: true, timeout: 600, areas: ['pdf-workspace'], job: 'pdf-window-1' },
  { name: 'workspace-panels-shot', file: 'ui/workspace-panels-shot.js', tier: 'ui', electron: true, timeout: 600, areas: ['pdf-workspace'], job: 'pdf-window-2' },
  { name: 'workspace-save-shot', file: 'ui/workspace-save-shot.js', tier: 'ui', electron: true, timeout: 600, areas: ['pdf-workspace'], job: 'pdf-window-2' },
  { name: 'annotation-compat', file: 'ui/annotation-compat.js', tier: 'ui', electron: true, timeout: 600, areas: ['pdf-workspace'], job: 'pdf-window-3' },
  { name: 'workspace-offline', file: 'ui/workspace-offline.js', tier: 'ui', electron: true, timeout: 600, areas: ['pdf-workspace'], job: 'pdf-window-3' },
  { name: 'editor-shot', file: 'ui/editor-shot.js', tier: 'ui', electron: true, timeout: 300, areas: ['image-editor'], job: 'picture-editor-1' },
  { name: 'editor-adjust-shot', file: 'ui/editor-adjust-shot.js', tier: 'ui', electron: true, timeout: 300, areas: ['image-editor'], job: 'picture-editor-1' },
  { name: 'redact-shot', file: 'ui/redact-shot.js', tier: 'ui', electron: true, areas: ['image-editor'], job: 'picture-editor-1' },
  { name: 'markup-shot', file: 'ui/markup-shot.js', tier: 'ui', electron: true, areas: ['image-editor'], job: 'picture-editor-1' },
  { name: 'info-shot', file: 'ui/info-shot.js', tier: 'ui', electron: true, timeout: 300, areas: ['image-editor'], job: 'picture-editor-1' },
  { name: 'read-text-shot', file: 'ui/read-text-shot.js', tier: 'ui', electron: true, timeout: 300, areas: ['image-editor'], job: 'picture-editor-2' },
  { name: 'cut-out-shot', file: 'ui/cut-out-shot.js', tier: 'ui', electron: true, timeout: 300, areas: ['image-editor'], job: 'picture-editor-2' },
  { name: 'backdrop-shot', file: 'ui/backdrop-shot.js', tier: 'ui', electron: true, areas: ['image-editor'], job: 'picture-editor-2' },
  { name: 'collage-shot', file: 'ui/collage-shot.js', tier: 'ui', electron: true, timeout: 300, areas: ['image-editor'], job: 'picture-editor-2' },
  { name: 'layers-shot', file: 'ui/layers-shot.js', tier: 'ui', electron: true, areas: ['image-editor'], job: 'picture-editor-2' },
  { name: 'own-presets-shot', file: 'ui/own-presets-shot.js', tier: 'ui', electron: true, areas: ['image-editor'], job: 'picture-editor-2' },
  { name: 'forensics-shot', file: 'ui/forensics-shot.js', tier: 'ui', electron: true, timeout: 600, areas: ['image-forensics'], job: 'other-windows' },
  { name: 'forensics-deep-shot', file: 'ui/forensics-deep-shot.js', tier: 'ui', electron: true, timeout: 300, areas: ['image-forensics'], job: 'other-windows' },
  { name: 'downloader-shot', file: 'ui/downloader-shot.js', tier: 'ui', electron: true, areas: ['updates'], job: 'other-windows' },
];
const DEFAULT_TIMEOUT = 120;
const UNIT_LANES = Math.max(1, Math.min(4, os.availableParallelism() >> 2));
// Python started by a suite of the pdf tier loads sitecustomize.py from here, which refuses and records any network call.
const NO_NETWORK = path.join(__dirname, 'support', 'no-network');
const NETWORK_LOG = path.join(os.tmpdir(), `pomelo-network-${process.pid}.log`);

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const jobOf = (suite) => suite.job || suite.tier;
const inCI = !!process.env.GITHUB_ACTIONS;
const escapeData = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeXml = (s) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

function runSuite(suite, limit, live) {
  return new Promise((resolve) => {
    // The Electron binary is found through require('electron'), which gives its path under plain Node.
    // ELECTRON_RUN_AS_NODE (set by some editors) would make it behave as Node and break the Electron suites.
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    if (suite.tier === 'pdf') {
      env.PYTHONPATH = [NO_NETWORK, env.PYTHONPATH].filter(Boolean).join(path.delimiter);
      env.POMELO_NETWORK_LOG = NETWORK_LOG;
    }
    const child = spawn(suite.electron ? require('electron') : process.execPath, [path.join(__dirname, suite.file)], { cwd: root, env });
    let out = '';
    let timedOut = false;
    let done = false;
    const finish = (code) => { if (done) return; done = true; clearTimeout(timer); resolve({ code, timedOut, out }); };
    const take = (chunk) => { if (live) process.stdout.write(chunk); out += chunk; };
    for (const stream of [child.stdout, child.stderr]) { stream.setEncoding('utf8'); stream.on('data', take); }
    child.on('close', finish);
    const timer = setTimeout(() => {
      timedOut = true;
      spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });   // Electron leaves helper processes behind
      setTimeout(() => finish(null), 5000);
    }, limit * 1000);
  });
}

function tally(out) {
  const checks = [];
  const skips = [];
  for (const line of out.split(/\r?\n/)) {
    const m = /^\s+(ok|FAIL)\s+(.*)$/.exec(line);
    if (m) checks.push({ ok: m[1] === 'ok', name: m[2].trim() });
    else if (/^\s+skip\b|\bskipped\s*$/.test(line)) skips.push(line.trim());
  }
  return { checks, skips };
}

function junit(results) {
  const cases = (r) => [
    ...r.checks.map((c) => `<testcase classname="${r.name}" name="${escapeXml(c.name)}">${c.ok ? '' : '<failure message="check failed"/>'}</testcase>`),
    ...(r.problem ? [`<testcase classname="${r.name}" name="suite"><failure message="${escapeXml(r.problem)}"/></testcase>`] : []),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>\n${results.map((r) => `<testsuite name="${r.name}" tests="${r.checks.length + (r.problem ? 1 : 0)}" failures="${r.failures + (r.problem ? 1 : 0)}" skipped="${r.skipped}" time="${(r.ms / 1000).toFixed(1)}">\n${cases(r).join('\n')}\n</testsuite>`).join('\n')}\n</testsuites>\n`;
}

async function runAndReport(suite, noSkip, live) {
  const limit = Number(arg('timeout')) || suite.timeout || DEFAULT_TIMEOUT;
  const heading = `${inCI ? `::group::${suite.name}\n` : ''}=== ${suite.name} (${suite.file}, limit ${limit}s)\n`;
  if (live) process.stdout.write(heading);
  const t0 = Date.now();
  const { code, timedOut, out } = await runSuite(suite, limit, live);
  if (!live) process.stdout.write(heading + out);
  if (inCI) console.log('::endgroup::');
  const { checks, skips } = tally(out);
  const refused = noSkip ? skips.filter((line) => !noSkip.some((word) => line.includes(word))) : [];
  const failures = checks.filter((c) => !c.ok).length;
  const network = fs.existsSync(NETWORK_LOG) ? fs.readFileSync(NETWORK_LOG, 'utf8').trim() : '';
  fs.rmSync(NETWORK_LOG, { force: true });
  let problem = '';
  if (timedOut) problem = `timed out after ${limit}s and was killed`;
  else if (network) problem = `a Python helper tried to reach the network: ${network.split('\n')[0]}`;
  else if (code !== 0 && !failures) problem = `exited with code ${code}`;
  else if (refused.length) problem = `skipped ${refused.length} with --no-skip: ${refused[0]}`;
  return { ...suite, checks, skipped: skips.length, failures, problem, ms: Date.now() - t0, passed: !problem && !failures && code === 0 };
}

(async () => {
  const only = arg('only')?.split(',');
  const noSkip = process.argv.includes('--no-skip') ? [] : arg('no-skip')?.split(',');
  const tiers = (arg('tier') || 'unit,integration,pdf').split(',');
  const unknown = (only || []).filter((n) => !SUITES.some((s) => s.name === n));
  if (unknown.length) { console.error(`unknown suite: ${unknown.join(', ')}. Known: ${SUITES.map((s) => s.name).join(', ')}`); process.exit(2); }
  const job = arg('job');
  const base = arg('changed');
  const wanted = SUITES.filter((s) => (only ? only.includes(s.name) : job ? jobOf(s) === job : tiers.includes(s.tier)));
  if (!wanted.length) { console.error('no suites selected'); process.exit(2); }
  const covered = base ? pick(SUITES, changedFiles(root, base)) : SUITES;
  const chosen = wanted.filter((s) => covered.includes(s));
  if (process.argv.includes('--list-jobs')) { console.log(JSON.stringify([...new Set(chosen.map(jobOf))])); return; }
  if (!chosen.length) { console.log(`nothing changed since ${base} that these suites cover`); return; }
  const results = [];
  for (const [lanes, suites] of [[UNIT_LANES, chosen.filter((s) => s.tier === 'unit')], [1, chosen.filter((s) => s.tier !== 'unit')]]) {
    const next = suites.values();
    await Promise.all(Array.from({ length: lanes }, async () => { for (const suite of next) results.push(await runAndReport(suite, noSkip, lanes === 1)); }));
  }
  results.sort((a, b) => chosen.findIndex((s) => s.name === a.name) - chosen.findIndex((s) => s.name === b.name));

  console.log('\n' + 'suite'.padEnd(19) +'result'.padEnd(9) + 'ok'.padStart(5) + 'FAIL'.padStart(6) + 'skip'.padStart(6) + 'time'.padStart(8));
  for (const r of results) console.log(r.name.padEnd(19) + (r.passed ? 'passed' : 'FAILED').padEnd(9) + String(r.checks.length - r.failures).padStart(5) + String(r.failures).padStart(6) + String(r.skipped).padStart(6) + `${(r.ms / 1000).toFixed(1)}s`.padStart(8));
  const total = (key) => results.reduce((n, r) => n + (key === 'ok' ? r.checks.length - r.failures : r[key]), 0);
  console.log(`total: ${total('ok')} ok, ${total('failures')} FAIL, ${total('skipped')} skipped`);
  for (const r of results.filter((x) => x.skipped)) console.log(`  note: ${r.name} skipped ${r.skipped} (a skip is not a pass)`);

  if (inCI) {
    for (const r of results) {
      for (const c of r.checks.filter((x) => !x.ok)) console.log(`::error title=${r.name}::${escapeData(c.name)}`);
      if (r.problem) console.log(`::error title=${r.name}::${escapeData(r.problem)}`);
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
      const rows = results.map((r) => `| ${r.name} | ${r.passed ? 'passed' : '**FAILED**'} | ${r.checks.length - r.failures} | ${r.failures} | ${r.skipped} | ${(r.ms / 1000).toFixed(1)} s |`);
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Tests: ${job || tiers.join(', ')}\n\n| Suite | Result | ok | FAIL | skipped | Time |\n|---|---|---|---|---|---|\n${rows.join('\n')}\n\n`);
    }
  }
  const junitFile = arg('junit');
  if (junitFile) { fs.mkdirSync(path.dirname(path.resolve(junitFile)), { recursive: true }); fs.writeFileSync(junitFile, junit(results)); }

  process.exit(results.every((r) => r.passed) ? 0 : 1);
})();
