// SPDX-License-Identifier: AGPL-3.0-or-later
// Helpers the windows' pages share. A classic script: it adds window.pomeloUi.

window.pomeloUi = {
  fileSize: (n) => (n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`),
  degrees: ({ lat, lon }) => `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? 'W' : 'E'}`,
  // The heading for the details that ExifTool puts in `group`.
  detailGroup: (group) => [[/^(IFD|ExifIFD|SubIFD|InteropIFD)/, 'EXIF'], [/^XMP/, 'XMP'], [/^ICC/, 'Colour profile'], [/^IPTC/, 'IPTC']].find(([is]) => is.test(group))?.[1] ?? group,
  // A new element with an optional class and text.
  el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  },
  // An address as [site or mail address, the rest of it, the icon of its kind].
  addressParts(url) {
    try {
      const u = new URL(url);
      if (u.protocol === 'mailto:') return [decodeURIComponent(u.pathname), '', 'mail'];
      return [u.host, `${u.pathname === '/' ? '' : u.pathname}${u.search}${u.hash}`, 'globe'];
    } catch {
      return [url, '', 'globe'];
    }
  },
  // When the page started and each of its performance.mark()s, as { name: ms since 1970 }. The first mark of a name counts.
  times() {
    const at = { page: performance.timeOrigin };
    for (const mark of performance.getEntriesByType('mark')) at[mark.name] ??= performance.timeOrigin + mark.startTime;
    return at;
  },
};
