// SPDX-License-Identifier: AGPL-3.0-or-later
// Helpers the windows' pages share. A classic script: it adds window.pomeloUi.

window.pomeloUi = {
  fileSize: (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB` : `${(n / 1073741824).toFixed(2)} GB`),
  downloadText({ received = 0, total, left }) {
    const got = this.fileSize(received);
    return [total ? `${got} of ${this.fileSize(total)}` : got, left && `about ${left < 90 ? `${left} s` : `${Math.round(left / 60)} min`} left`].filter(Boolean).join(' · ');
  },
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
  reducedMotion: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  stepMenu(e, menu) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by) return;
    const items = [...menu.querySelectorAll('.mi:not(:disabled)')];
    items[(items.indexOf(document.activeElement) + by + items.length) % items.length]?.focus({ preventScroll: true });
    e.preventDefault();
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
