// SPDX-License-Identifier: AGPL-3.0-or-later
// Updating from inside Pomelo: download the new installer, check it is the file the release says it is, run it quietly over
// the installed copy and start Pomelo again. Only ever reached when the user presses "Download update". No Electron in
// here, so it can be tested on its own.
//
// Safety: https only, only from GitHub (or the configured feed's own host), and the file is thrown away unless its SHA-256
// (published with the release) and its size match. A release without a published checksum is not installed from here: the
// browser download is offered instead.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { allowedUrl } = require('./url-policy');
const { download: verifiedDownload } = require('#shared/node/download');

const DIR = () => path.join(os.tmpdir(), 'pomelo-update');

// Resolves with the path of the verified installer. `rules` are the ones of url-policy.js.
const download = ({ rules, dir = DIR(), name = 'Pomelo-Setup-x64.exe', ...options }) => verifiedDownload({ ...options, dir, name, allowed: (url) => allowedUrl(url, rules) });

// The command line that runs the installer to completion and then starts Pomelo again:
//   start /wait "" "setup.exe" /SILENT ...   then   start "" "Pomelo.exe" --updated=<version>
// /SILENT (not /VERYSILENT) shows the installer's small progress window: Pomelo has quit by then and copying the files can take a
// couple of minutes on a slow PC, so without it nothing on screen says an update is under way. It asks nothing. /TASKS= selects
// none of the optional tasks, so an update never re-creates a desktop shortcut the user removed. Pomelo-Update-x64.exe carries
// no engines, so it leaves them alone and Pomelo fetches what the new version needs when it starts again. The full
// Pomelo-Setup-x64.exe, which a release without an update file offers instead, installs the packs that are not current.
// /WAITPID makes the installer wait until this Pomelo has exited before it looks for a running copy to stop: the installer
// must not still be a child of the process it stops. Nothing here may be a console program: cmd runs without a console
// (it has to outlive Pomelo), and Windows opens a visible one for any console program it starts, which is what a `ping` used as
// the pause did. Pomelo is started again even if the installer failed, so the user is never left without it; --updated=<version>
// lets the new process tell "now on <version>" from "still on the old one", and it opens Settings on the Updates page either way.
function installCommand(installer, pomeloExe, logFile, version = '', { waitPid = 0 } = {}) {
  const q = (p) => `"${p}"`;
  const v = /^[\w.-]{1,32}$/.test(version) ? version : '';
  const wait = Number.isInteger(waitPid) && waitPid > 0 ? `/WAITPID=${waitPid} ` : '';
  return `start "" /wait ${q(installer)} /SILENT /SUPPRESSMSGBOXES /NORESTART /TASKS= ${wait}${logFile ? `/LOG=${q(logFile)}` : ''} & start "" ${q(pomeloExe)} ${v ? `--updated=${v}` : '--updated'}`;
}

// Starts it detached from this process (Pomelo exits right after, and the installer must outlive it). Returns the command.
function launch(installer, pomeloExe, { version = '', pid = process.pid, spawn = require('child_process').spawn, logFile = path.join(os.tmpdir(), 'pomelo-update.log') } = {}) {
  const cmd = installCommand(installer, pomeloExe, logFile, version, { waitPid: pid });
  const child = spawn('cmd.exe', ['/d', '/s', '/c', `"${cmd}"`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
  child.unref();
  return cmd;
}

const cleanup = (dir = DIR()) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* still in use: next time */ } };

module.exports = { download, installCommand, launch, cleanup };
