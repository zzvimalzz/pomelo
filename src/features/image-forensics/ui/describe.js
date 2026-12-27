// SPDX-License-Identifier: AGPL-3.0-or-later
// What a file is, for the file explorer: by its name until it is opened, and then by its bytes. No DOM. Adds window.forensicsDescribe.
(() => {
  const { nameOf } = window.forensicsFindings;
  const READ = 1e6;
  const PICTURES = ['jpg', 'png', 'gif', 'webp', 'bmp', 'tiff', 'avif', 'heic'], SOUNDS = ['wav', 'mp3', 'ogg', 'flac'];
  const WORDS = { text: 'Plain text', web: 'Web page', pdf: 'PDF document', program: 'Program', sqlite: 'SQLite database', data: 'Data' };
  const SIGNS = { text: 'file', web: 'globe', pdf: 'leaves', picture: 'image', sound: 'note', zip: 'box', program: 'terminal' };
  const ENDINGS = {
    text: ['txt', 'md', 'csv', 'log', 'json', 'xml', 'svg', 'css', 'js', 'py', 'ini', 'srt'], web: ['html', 'htm', 'xhtml'], pdf: ['pdf'], picture: [...PICTURES, 'jpeg', 'tif', 'heif'], sound: [...SOUNDS, 'm4a'],
    zip: ['zip', 'docx', 'xlsx', 'pptx', 'jar', 'apk'], program: ['exe', 'dll', 'com', 'bat', 'cmd', 'msi', 'sys', 'scr'],
  };
  const endingOf = (path) => /\.([^./\\]+)$/.exec(path)?.[1].toLowerCase();

  const groupByName = (path) => { const ending = endingOf(path); return Object.keys(ENDINGS).find((group) => ENDINGS[group].includes(ending)) ?? 'data'; };
  const signOf = (group) => SIGNS[group] ?? 'bits';

  function textOf(bytes) {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, READ), { stream: true });
      return /[^\P{Cc}\r\n\t]/u.test(text) ? null : text;
    } catch { return null; }
  }

  // told: what the main process says of its first bytes. Gives { kind, group, words, text }: group is what it is shown as, and text the first of it, or
  // null for something else.
  function describe(bytes, told) {
    const text = told === 'pdf' ? null : textOf(bytes);
    const kind = text === null ? told ?? 'data' : /^\s*<(!doctype\s+html|html)[\s>]/i.test(text) ? 'web' : 'text';
    const group = PICTURES.includes(kind) ? 'picture' : SOUNDS.includes(kind) ? 'sound' : kind;
    return { kind, group, text, words: WORDS[kind] ?? `${nameOf(kind)} ${['picture', 'sound'].includes(group) ? group : 'file'}` };
  }

  window.forensicsDescribe = { READ, describe, groupByName, signOf };
})();
