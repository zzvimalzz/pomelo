// SPDX-License-Identifier: AGPL-3.0-or-later
// The views under More: which of them fit a picture, their words, and what some need besides the pixels, which is read from the file when one of
// them is wanted. more-planes.js draws them. A classic script that adds window.forensicsMore.
(() => {
  const VIEWS = [
    { id: 'palette', name: 'Palette', fits: ({ listed }) => listed, about: 'The number of each colour in place of the colour. Two numbers can have the same colour, and a message can hide between them.', limit: 'Programs number the colours as they like, so an odd look is normal.' },
    { id: 'lower', name: 'Lower 8 bits', fits: ({ deep }) => deep, about: 'This picture has 16 bits for each colour, and a screen shows the upper 8. These are the others.', limit: 'In a photo they are noise.' },
    { id: 'white', name: 'On white', fits: ({ alpha }) => alpha, about: 'The picture on white. Some show one thing on white and another on black.', limit: 'Soft edges look different too.' },
    { id: 'black', name: 'On black', fits: ({ alpha }) => alpha, about: 'The picture on black. Some show one thing on white and another on black.', limit: 'Soft edges look different too.' },
    { id: 'average', name: 'Average', fits: ({ moves }) => moves, about: 'All frames mixed into one. Noise goes, and what is in every frame stays.', limit: 'What moves becomes a blur.' },
    { id: 'brightest', name: 'Brightest', fits: ({ moves }) => moves, about: 'The brightest each point gets in any frame. Pieces that light up one after the other come together.', limit: 'Moving lights leave trails.' },
    { id: 'smaller', name: 'Smaller', about: 'One pixel out of every few, as some programs make a picture smaller. Words can hide in just those pixels.', limit: 'Fine patterns look different too.' },
    { id: 'repeats', name: 'Repeats', about: 'The picture taken away from itself, one repeat further along. The shape in a Magic Eye picture stays.', limit: 'Only for a pattern that repeats.' },
    { id: 'yellow', name: 'Faint yellow', about: 'Yellow too faint to see, as black. Many colour printers add tiny yellow dots that hold their number and the time.', limit: 'Warm paper and the edges of letters show too.' },
  ];
  const STORED = ['palette', 'lower'], MIXED = ['average', 'brightest'];

  // What decides which views there are. ExifTool says how a PNG is stored; the page turns a picture upright, but not the rows of the file.
  function factsOf(t, kind, times) {
    const told = (name) => t.details?.rows?.find((row) => row.name === name)?.value, plain = kind === 'png' && !times && /^non/i.test(told('Interlace') ?? '') && /^(Horizontal|$)/.test(told('Orientation') ?? '');
    return { alpha: t.picture.alpha, moves: !!times, listed: plain && /palette/i.test(told('Color Type') ?? ''), deep: plain && told('Bit Depth') === '16' };
  }

  // bytesOf(t): see fetch.js. pictures: see pictures.js. kindOf, timesOf: as there. took(what, ms, count): for the log.
  function create({ bytesOf, pictures, kindOf, timesOf, took }) {
    let loads = {}, stored = null;
    const nameOf = (id) => (MIXED.includes(id) ? 'mixed' : STORED.includes(id) ? id : null);
    const viewsOf = (t) => { const facts = factsOf(t, kindOf(t), timesOf(t)); return VIEWS.filter(({ fits }) => !fits || fits(facts)); };

    async function storedOf(t) {
      const bytes = await bytesOf(t), started = performance.now(), { width, height } = t.picture;
      if (!bytes) return null;
      const worker = stored = window.forensicsWorker.open('png-rows.js', async () => [{ bytes: bytes.buffer, width, height }, [bytes.buffer]], () => worker.end()), found = await worker.ask({});
      worker.end();
      if (!found?.data) return null;
      took('stored', performance.now() - started, width * height);
      return found;
    }
    async function mixedOf(t) {
      const started = performance.now(), { length } = timesOf(t), found = await pictures.read(t, 'mixed', { mix: length });
      pictures.end('mixed');
      if (!found?.average) return null;
      took('mixed', performance.now() - started, length);
      return found;
    }

    // Resolves whether the worker of the views has what this one needs. ask(what, transfer): puts it to that worker.
    function ready(t, id, ask) {
      const name = nameOf(id);
      if (!name) return true;
      const load = async () => {
        const found = await (name === 'mixed' ? mixedOf(t) : storedOf(t)), kept = found && (name === 'mixed' ? found : { [id]: found });
        return !!kept && !!await ask({ kept }, Object.values(kept).map(({ data }) => data.buffer));
      };
      if (!loads[name]) {
        const mine = loads[name] = { ended: false };
        mine.answer = load().catch(() => false).then((there) => { mine.ended = true; return there; });
      }
      return loads[name].answer;
    }
    // Ends what is still being read, when nobody wants it any more.
    function stop() {
      loads = Object.fromEntries(Object.entries(loads).filter(([, { ended }]) => ended));
      stored?.end();
      pictures.end('mixed');
    }
    // The worker of the views has ended, and what it had.
    function forget() {
      stop();
      loads = {};
    }

    return { viewsOf, ready, stop, forget, isSlow: (id) => !!nameOf(id), wordsOf: (id) => VIEWS.find((view) => view.id === id) };
  }

  window.forensicsMore = { create, factsOf };
})();
