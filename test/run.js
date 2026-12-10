// SPDX-License-Identifier: AGPL-3.0-or-later
// The one list of test suites, used by the npm scripts and by CI. Runs them one after another (a suite marked `alongside` starts at
// once and runs beside the rest), kills one that hangs, and reports
// the result: a table, GitHub annotations and a step summary in CI, JUnit XML on request.
//   node test/run.js [--tier=unit,integration,pdf] [--only=jobs,matrix] [--except=matrix] [--timeout=<seconds>] [--junit=<file>] [--no-skip[=LibreOffice,...]]
// --no-skip fails a suite that skips a check, except a skip whose line names one of the words given, for an engine the run lacks on purpose.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');

// unit: plain Node, no engines. integration: hosted in Electron (skips what needs LibreOffice, Pandoc or the PDF engine).
// pdf: needs the Python PDF engine. ui: opens real windows, so leave the mouse alone while it runs.
// nightly: downloads and installs for real; never part of the default run.
// `timeout` is in seconds. The order here is the order they run in.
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
  { name: 'tray', file: 'unit/app/tray.test.js', tier: 'unit' },
  { name: 'drop-flow', file: 'unit/app/drop-flow.test.js', tier: 'unit' },
  { name: 'trigger', file: 'unit/gesture/trigger.test.js', tier: 'unit' },
  { name: 'changelog', file: 'unit/updates/changelog.test.js', tier: 'unit' },
  { name: 'dev-tools', file: 'unit/tools/dev-tools.test.js', tier: 'unit' },
  { name: 'check-public', file: 'unit/tools/check-public.test.js', tier: 'unit' },
  { name: 'fetch-tools', file: 'unit/tools/fetch-tools.test.js', tier: 'unit' },
  { name: 'paths', file: 'unit/shared/paths.test.js', tier: 'unit' },
  { name: 'fs-process', file: 'unit/shared/fs-process.test.js', tier: 'unit' },
  { name: 'text', file: 'unit/shared/text.test.js', tier: 'unit' },
  { name: 'log', file: 'unit/shared/log.test.js', tier: 'unit' },
  { name: 'bounds', file: 'unit/shared/bounds.test.js', tier: 'unit' },
  { name: 'workspace-documents', file: 'unit/pdf-workspace/documents.test.js', tier: 'unit' },
  { name: 'workspace-revisions', file: 'unit/pdf-workspace/revisions.test.js', tier: 'unit' },
  { name: 'workspace-size', file: 'unit/pdf-workspace/code-size.test.js', tier: 'unit' },
  { name: 'workspace-ops', file: 'unit/pdf-workspace/ops.test.js', tier: 'unit' },
  { name: 'workspace-signatures', file: 'unit/pdf-workspace/signatures.test.js', tier: 'unit' },
  { name: 'workspace-links', file: 'unit/pdf-workspace/links.test.js', tier: 'unit' },
  { name: 'workspace-view', file: 'unit/pdf-workspace/view.test.js', tier: 'unit' },
  { name: 'workspace-recent', file: 'unit/pdf-workspace/recent.test.js', tier: 'unit' },
  { name: 'editor-images', file: 'unit/image-editor/images.test.js', tier: 'unit' },
  { name: 'editor-limits', file: 'unit/image-editor/limits.test.js', tier: 'unit' },
  { name: 'editor-view', file: 'unit/image-editor/view.test.js', tier: 'unit' },
  { name: 'editor-save-options', file: 'unit/image-editor/save-options.test.js', tier: 'unit' },
  { name: 'editor-save', file: 'unit/image-editor/save.test.js', tier: 'unit' },
  { name: 'editor-geometry', file: 'unit/image-editor/geometry.test.js', tier: 'unit' },
  { name: 'editor-model', file: 'unit/image-editor/model.test.js', tier: 'unit' },
  { name: 'editor-curves', file: 'unit/image-editor/curves.test.js', tier: 'unit' },
  { name: 'app-start', file: 'integration/app/start.test.js', tier: 'integration', timeout: 120 },
  { name: 'matrix', file: 'integration/conversion/matrix.test.js', tier: 'integration', electron: true, timeout: 600 },
  { name: 'edge-cases', file: 'integration/conversion/edge-cases.test.js', tier: 'integration', electron: true, timeout: 300 },
  { name: 'protected', file: 'integration/conversion/protected.test.js', tier: 'pdf', timeout: 300 },
  { name: 'python-cli', file: 'integration/python/cli-contract.test.js', tier: 'pdf' },
  { name: 'edit-helper', file: 'integration/pdf-workspace/edit-helper.test.js', tier: 'pdf', timeout: 300 },
  { name: 'signatures', file: 'integration/pdf-workspace/signatures.test.js', tier: 'pdf', timeout: 300 },
  { name: 'sanitise', file: 'integration/pdf-workspace/sanitise.test.js', tier: 'pdf', timeout: 300 },
  { name: 'annot-compat', file: 'integration/pdf-workspace/annot-compat.test.js', tier: 'pdf', timeout: 300 },
  { name: 'render-compare', file: 'integration/pdf-workspace/render-compare.test.js', tier: 'pdf', timeout: 120 },
  { name: 'malformed', file: 'integration/pdf-workspace/malformed.test.js', tier: 'pdf', timeout: 300 },
  // The longest suite by far (9 to 10 min on a developer PC, 4 to 8 on CI). It needs only Node and Python, no LibreOffice and no window, so it
  // shares nothing with the others and runs beside them.
  { name: 'pdf-layout', file: 'integration/conversion/pdf-layout.test.js', tier: 'pdf', timeout: 900, alongside: true },
  { name: 'pdf-formats', file: 'integration/conversion/pdf-formats.test.js', tier: 'pdf', timeout: 300 },
  { name: 'pipeline', file: 'ui/pipeline.js', tier: 'ui', electron: true },
  { name: 'large', file: 'integration/pdf-workspace/large.test.js', tier: 'nightly', timeout: 7200 },
  { name: 'workspace-large', file: 'ui/workspace-large.js', tier: 'nightly', electron: true, timeout: 7200 },
  { name: 'real-python', file: 'integration/engine-setup/real-python.test.js', tier: 'nightly', timeout: 900 },
  { name: 'overlay-shot', file: 'ui/overlay-shot.js', tier: 'ui', electron: true },
  { name: 'unlock-shot', file: 'ui/unlock-shot.js', tier: 'ui', electron: true },
  { name: 'toast-shot', file: 'ui/toast-shot.js', tier: 'ui', electron: true },
  { name: 'settings-shot', file: 'ui/settings-shot.js', tier: 'ui', electron: true },
  { name: 'workspace-shot', file: 'ui/workspace-shot.js', tier: 'ui', electron: true, timeout: 1200 },
  { name: 'annotation-compat', file: 'ui/annotation-compat.js', tier: 'ui', electron: true, timeout: 600 },
  { name: 'workspace-offline', file: 'ui/workspace-offline.js', tier: 'ui', electron: true, timeout: 600 },
  { name: 'editor-shot', file: 'ui/editor-shot.js', tier: 'ui', electron: true, timeout: 300 },
  { name: 'downloader-shot', file: 'ui/downloader-shot.js', tier: 'ui', electron: true },
];
const DEFAULT_TIMEOUT = 120;
// Python started by a suite of the pdf tier loads sitecustomize.py from here, which refuses and records any network call.
const NO_NETWORK = path.join(__dirname, 'support', 'no-network');
const networkLog = (suite) => path.join(os.tmpdir(), `pomelo-network-${process.pid}-${suite.name}.log`);

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const inCI = !!process.env.GITHUB_ACTIONS;
const escapeData = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeXml = (s) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

function runSuite(suite, limit, quiet) {
  return new Promise((resolve) => {
    // The Electron binary is found through require('electron'), which gives its path under plain Node.
    // ELECTRON_RUN_AS_NODE (set by some editors) would make it behave as Node and break the Electron suites.
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    if (suite.tier === 'pdf') {
      env.PYTHONPATH = [NO_NETWORK, env.PYTHONPATH].filter(Boolean).join(path.delimiter);
      env.POMELO_NETWORK_LOG = networkLog(suite);
    }
    const child = spawn(suite.electron ? require('electron') : process.execPath, [path.join(__dirname, suite.file)], { cwd: root, env });
    let out = '';
    let timedOut = false;
    let done = false;
    const finish = (code) => { if (done) return; done = true; clearTimeout(timer); resolve({ code, timedOut, out }); };
    const take = (chunk) => { if (!quiet) process.stdout.write(chunk); out += chunk; };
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

(async () => {
  const only = arg('only')?.split(',');
  const except = arg('except')?.split(',') || [];
  const noSkip = process.argv.includes('--no-skip') ? [] : arg('no-skip')?.split(',');
  const tiers = (arg('tier') || 'unit,integration,pdf').split(',');
  const unknown = [...(only || []), ...except].filter((n) => !SUITES.some((s) => s.name === n));
  if (unknown.length) { console.error(`unknown suite: ${unknown.join(', ')}. Known: ${SUITES.map((s) => s.name).join(', ')}`); process.exit(2); }
  const chosen = SUITES.filter((s) => (only ? only.includes(s.name) : tiers.includes(s.tier)) && !except.includes(s.name));
  if (!chosen.length) { console.error('no suites selected'); process.exit(2); }
  const results = [];

  const report = (suite, limit, { code, timedOut, out, ms }) => {
    const { checks, skips } = tally(out);
    const skipped = skips.length;
    const refused = noSkip ? skips.filter((line) => !noSkip.some((word) => line.includes(word))) : [];
    const failures = checks.filter((c) => !c.ok).length;
    const log = networkLog(suite);
    const network = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim() : '';
    fs.rmSync(log, { force: true });
    let problem = '';
    if (timedOut) problem = `timed out after ${limit}s and was killed`;
    else if (network) problem = `a Python helper tried to reach the network: ${network.split('\n')[0]}`;
    else if (code !== 0 && !failures) problem = `exited with code ${code}`;
    else if (refused.length) problem = `skipped ${refused.length} with --no-skip: ${refused[0]}`;
    results.push({ ...suite, checks, skipped, failures, problem, ms, passed: !problem && !failures && code === 0 });
  };
  const start = (suite, limit, quiet) => { const t0 = Date.now(); return runSuite(suite, limit, quiet).then((r) => ({ ...r, ms: Date.now() - t0 })); };
  const heading = (suite, limit) => console.log(`${inCI ? `::group::${suite.name}\n` : ''}=== ${suite.name} (${suite.file}, limit ${limit}s)`);

  const limitOf = (suite) => Number(arg('timeout')) || suite.timeout || DEFAULT_TIMEOUT;
  const beside = chosen.length > 1 ? chosen.filter((s) => s.alongside) : [];
  const alongside = beside.map((suite) => {
    console.log(`=== ${suite.name} started; it runs alongside the others and its output follows at the end`);
    return [suite, limitOf(suite), start(suite, limitOf(suite), true)];
  });
  for (const suite of chosen.filter((s) => !beside.includes(s))) {
    const limit = limitOf(suite);
    heading(suite, limit);
    report(suite, limit, await start(suite, limit, false));
    if (inCI) console.log('::endgroup::');
  }
  for (const [suite, limit, running] of alongside) {
    const result = await running;
    heading(suite, limit);
    process.stdout.write(result.out);
    report(suite, limit, result);
    if (inCI) console.log('::endgroup::');
  }
  const order = (r) => chosen.findIndex((s) => s.name === r.name);
  results.sort((a, b) => order(a) - order(b));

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
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Tests: ${tiers.join(', ')}\n\n| Suite | Result | ok | FAIL | skipped | Time |\n|---|---|---|---|---|---|\n${rows.join('\n')}\n\n`);
    }
  }
  const junitFile = arg('junit');
  if (junitFile) { fs.mkdirSync(path.dirname(path.resolve(junitFile)), { recursive: true }); fs.writeFileSync(junitFile, junit(results)); }

  process.exit(results.every((r) => r.passed) ? 0 : 1);
})();
