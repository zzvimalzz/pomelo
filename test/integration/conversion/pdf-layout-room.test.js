// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Word: what stands in Word takes no more room than in the PDF.
const convert = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const { layoutSuite } = require('../../support/pdf-layout');
const { read, parasOf, textOf, paraWith, shown } = require('../../support/word-xml');

const DRAWINGS = `
if kind == "loose":                                 # text and lines anywhere; extra: {"width", "text": [x, baseline, size, words, font], "lines": [x0, y0, x1, y1], "pixels": the same, as stencils of one pixel}; the fonts of a paper: "typed", "maths", "sign" (no text map), "tall" (brackets), "short" (its text map drops the fifth digit), "letters" (mathematical ones), "renamed" (its text map gives letters for signs)
    import json, re
    p = json.loads(sys.argv[3])
    page = doc.new_page(width=p.get("width", 595), height=842)
    for x0, y0, x1, y1 in p.get("lines", []):
        page.draw_line((x0, y0), (x1, y1), color=(0, 0, 0), width=1)
    paper = {"typed": ("cour.ttf", "CourierNew", {}), "maths": ("times.ttf", "CMMI10", {}), "sign": ("seguisym.ttf", "CMEX10", {"\u2211": 0xF8EE}), "tall": ("times.ttf", "STIXMathExtensions", {}), "short": ("timesi.ttf", "LibertineMathMI", {"p": 0xD45D, "q": 0xD45E}), "letters": ("seguisym.ttf", "CambriaMath", {"k": 0xD835DC58, "K": 0xD835DC3E, "|": 0x0338, "*": 0x2605, **{c: ord(c) for c in "\u2208\u221a\u00b7\u02c6=("}}), "renamed": ("tiro", "txsys", {"\u2265": ord("g")})}
    drawn = lambda file: pymupdf.Font(fontfile="C:/Windows/Fonts/" + file) if "." in file else pymupdf.Font(file)
    used = {t[4]: page.insert_font(fontname=t[4], fontbuffer=drawn(paper[t[4]][0]).buffer, set_simple=t[4] == "maths") for t in p["text"] if len(t) > 4 and t[4] in paper}
    for x, y, size, words, *font in p["text"]:
        page.insert_text((x, y), words, fontname=font[0] if font else "helv", fontsize=size)
    data = doc.tobytes(); doc.close(); doc = pymupdf.open("pdf", data)
    content = doc[0].get_contents()[-1]
    stencils = ["q %g 0 0 %g %g %g cm BI /W 1 /H 1 /IM true /BPC 1 ID \\0 EI Q" % (x1 - x0, y1 - y0, x0, 842 - y1) for x0, y0, x1, y1 in p.get("pixels", [])]
    doc.update_stream(content, doc.xref_stream(content) + ("\\n" + "\\n".join(stencils)).encode())
    for name, xref in used.items():
        file, base, letters = paper[name]
        doc.xref_set_key(xref, "BaseFont", "/" + base)
        if name in ("sign", "tall", "short", "letters", "renamed"):
            doc.xref_set_key(int(re.search(r"\\d+", doc.xref_get_key(xref, "DescendantFonts")[1]).group()), "BaseFont", "/" + base)
        if letters:
            glyphs = drawn(file)
            cmap = doc.get_new_xref(); doc.update_object(cmap, "<<>>")
            doc.update_stream(cmap, ("/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Test def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange %d beginbfchar %s endbfchar endcmap CMapName currentdict /CMap defineresource pop end end"
                % (len(letters), " ".join("<%04x> <%04x>" % (glyphs.has_glyph(ord(c)), u) for c, u in letters.items()))).encode())
            doc.xref_set_key(xref, "ToUnicode", "%d 0 R" % cmap)
    doc.save(sys.argv[1]); sys.exit()
`;

layoutSuite('layout-room', DRAWINGS, async ({ draw }) => {
  console.log('what stands in Word takes no more room than in the PDF');
  {
    const loose = async (name, how) => read((await convert.convertFile(draw(`loose-${name}`, 'loose', JSON.stringify(how)), 'docx'))[0]);
    const number = (xml, of) => Number((new RegExp(`w:${of}="(-?\\d+)"`).exec(xml) || [])[1] || 0);
    const lead = [[60, 90, 10, 'The office reads every form twice before the panel meets on Monday.'], [60, 104, 10, 'It then writes to the applicant within a week of that day, by post.']];

    let d = await loose('figures', {
      lines: [[60, 152, 540, 152]],
      text: [...lead, ...['2%', '1%', '0%', '3%'].map((t, i) => [60 + 130 * i, 190, 40, t]), ...['INDEX', 'SOURCES', 'PRINTS', 'STUDENTS'].map((t, i) => [60 + 130 * i, 210, 9, t])],
    });
    expect('large figures side by side under a rule that touches them: one line', parasOf(d.xml).includes('2%1%0%3%') && parasOf(d.xml).includes('INDEXSOURCESPRINTSSTUDENTS'), parasOf(d.xml).join(' | '));

    const charges = [['28 Nov to 27 Dec', '0400123456', 'Test charge with a pro rata'], ['28 Nov to 27 Dec', '0400123456', 'Test charge'], ['29 Nov to 30 Dec', '0400123456', 'Another one']];
    d = await loose('charges', { text: [...lead, [60, 150, 15, 'Other charges and credits of the month of May'], ...charges.flatMap((row, r) => row.map((t, c) => [[60, 148, 250][c], 161 + 10.5 * r, 10, t])), [60, 222.5, 10, 'What follows the list.']] });
    const paras = d.xml.match(/<w:p[ >].*?<\/w:p>/gs);
    const at = (words) => paras.findIndex((p) => textOf(p).includes(words));
    expect('a list set so tightly that its lines touch: each entry is one line', charges.every((row) => parasOf(d.xml).includes(row.join(''))), parasOf(d.xml).join(' | '));
    const tall = paras.slice(at('Other charges'), at('What follows') + 1).reduce((sum, p, i) => sum + (i && number(p, 'before')) + number(p, 'line'), 0) / 20;
    expect('and the gap under it gives back what its lines take beyond the PDF', Math.abs(tall - 91.5) < 2, `${tall} pt from the heading to the line under the list, not 91.5`);

    const columns = [['The office opened in May and', 'was moved to the harbour in', 'June, where it still stands.'], ['Visitors come on Mondays to', 'hand in forms and to ask for', 'help with the longer ones.']];
    d = await loose('columns', { text: [...lead, [60, 150, 15, 'What the harbour office does for the people of the town'], ...columns.flatMap((lines, c) => lines.map((t, r) => [60 + 160 * c, 161 + 10.5 * r, 10, t]))] });
    expect('columns of text set just as tightly: one is read to its end before the next', columns.flat().every((t, i, all) => d.text.includes(t) && (!i || d.text.indexOf(t) > d.text.indexOf(all[i - 1]))), parasOf(d.xml).join(' | '));

    d = await loose('mark', { text: [...lead, [60, 150, 11, 'A form that is late (by a week or more),'], [249.5, 144, 7, ' '], [251.5, 150, 11, 'is read by the panel in the month'], [60, 163.4, 11, 'after it came in, and the applicant hears of it by post within a week of that day.']] });
    expect('a line that goes on after the raised blank of a note mark is one line', !d.xml.includes('<w:tbl>') && parasOf(d.xml).some((p) => p.includes('(by a week or more), is read by the panel in the month')), parasOf(d.xml).join(' | '));

    const sources = [['[54]', 'A. Dhar and G. Mandal, Letters on the harbour, volume 388 of 1996, page 51;'], ['[55]', 'D. Birmingham, I. Sachs and S. Sen, The office and its forms.'], ['[56]', 'M. Cvetic and F. Larsen, Reviews of the town, volume 56 of 1997, and later;']];
    d = await loose('sources', { text: sources.flatMap((row, r) => row.map((t, c) => [[60, 85][c], 100 + 13 * r, 10, t])) });
    expect('a numbered source that fills its line starts right after its number', ['A. Dhar', 'M. Cvetic'].every((w) => !/w:val="right"/.test(paraWith(d.xml, w)) && paraWith(d.xml, w).includes('<w:tab/>')), paraWith(d.xml, 'A. Dhar'));

    const ports = [['Port', 'Name'], ['21', 'FTP'], ['22', 'SSH'], ['23', 'Telnet'], ['25', 'SMTP'], ['53', 'DNS'], ['80', 'HTTP'], ['1099', 'RMI']];
    const grid = (xs, y, high) => [...ports, 0].map((_, r) => [xs[0], y + high * r, xs.at(-1), y + high * r]).concat(xs.map((x) => [x, y, x, y + high * ports.length]));
    d = await loose('ports', { lines: grid([60, 150, 300], 140, 12), text: [...ports.flatMap((row, r) => row.map((t, c) => [[66, 156][c], 150 + 12 * r, 10, t])), [60, 300, 10, 'What follows the ports.']] });
    const high = (d.xml.match(/<w:tr>.*?<\/w:tr>/gs) || []).map((row) => Math.max(number(row, 'trHeight w:val'), number(row, 'before') + number(row, 'line')));
    const down = (high.reduce((sum, h) => sum + h, 0) + number(paraWith(d.xml, 'What follows'), 'before')) / 20;
    expect('a table whose rows Word sets taller: the gap under it is smaller by as much', high.length === 8 && Math.abs(down - 149.2) < 2, `${down} pt from the top of the table to the line under it, not 149.2`);

    d = await loose('codes', { lines: grid([72, 107, 200], 140, 18), text: [...lead, ...ports.flatMap((row, r) => row.map((t, c) => [[77.5, 112][c], 153 + 18 * r, 11, t]))] });
    expect('a number as wide as its cell may use the padding of the cell, so Word does not break it', number(paraWith(d.xml, '1099'), 'right') < 0, paraWith(d.xml, '1099'));

    const seen = (xml) => textOf(shown(xml));
    const pictures = (xml) => (xml.match(/<wp:inline /g) || []).length;
    const page = [40, 54, 68].map((y) => [60, y, 10, 'The router sends each request to the expert that answers it best and soonest.']);
    d = await loose('short-map', { text: [...page, [60, 82, 10, 'The success rate is'], [152, 82, 10, 'pq', 'short'], [166, 82, 10, 'for each of the models.']] });
    expect('letters of mathematics whose text map lost their fifth digit are read as those letters', seen(d.xml).includes('\u{1D45D}\u{1D45E}') && !/[\uac00-\ud7ff](?![\udc00-\udfff])/.test(seen(d.xml)), seen(paraWith(d.xml, 'success rate')));

    const tight = 'we use it at\u00a0 all of the ten towns on the coast'.split(' ');
    d = await loose('tight', { text: tight.reduce(({ x, out }, w) => ({ x: x + 6 * w.length + 1.44, out: [...out, [x, 100, 10, w, 'typed']] }), { x: 60, out: [] }).out });
    expect('the narrow gaps between the words of a tight line are blanks, and none is added to a blank', seen(d.xml).includes(tight.join(' ').replace('\u00a0 ', '\u00a0')), JSON.stringify(seen(d.xml)));

    d = await loose('scripts', { text: [...page, [60, 82, 10, 'The length of the queue Q', 'cour'], [210.5, 78, 7, 'run'], [226, 82, 10, 'at each step is read here.', 'cour'], [210.5, 84.5, 7, 'n,t']] });
    expect('two scripts on one letter stay in its line', /queue Q(?:run|n,t){2}\s*at each step/.test(seen(paraWith(d.xml, 'length of the queue'))), seen(d.xml));

    d = await loose('over-title', { text: [[60, 82, 24, '1040', 'cour'], [120, 82, 12, 'Return of the year', 'cour'], [120, 69, 6, 'Department of the paper mill'], ...page.map(([x, y, ...t]) => [x, y + 100, ...t])] });
    expect('a small line over the second part of a title is not a script of it', !/Department/.test(seen(paraWith(d.xml, 'Return of the year'))), seen(paraWith(d.xml, 'Return of the year')));

    d = await loose('sum', { text: [...page, [200, 150, 11, 'x =', 'maths'], [222, 152, 16, '\u2211', 'sign'], [224, 164, 7, 'i=1', 'maths'], [226, 136, 7, 'n', 'maths'], [240, 150, 11, 'y', 'maths'], ...page.map(([x, y, ...t]) => [x, y + 160, ...t])] });
    expect('a sum sign without a text map is part of the picture of its equation, with its limits', pictures(d.xml) === 1 && !/i=1|x =/.test(seen(d.xml)), `${pictures(d.xml)} pictures, ${seen(d.xml)}`);

    const spans = [1, 2, 3, 4, 5].map((n) => [`0.00${n}`, `[0.0${n} - 0.1${n}]`]);
    d = await loose('ruled', { lines: [[146, 112, 330, 112]], text: [[66, 107, 9, 'Router'], [150, 107, 9, 'Diff'], [240, 107, 9, 'Range'], ...spans.flatMap(([a, b], r) => [[66, 121 + 10 * r, 9, `Plan ${r}`], [150, 121 + 10 * r, 9, a, 'maths'], [240, 121 + 10 * r, 9, b, 'maths']]), ...page.map(([x, y, ...t]) => [x, y + 200, ...t])] });
    expect('the rule under the heads of a table is not a fraction bar: its figures stay text', !pictures(d.xml) && spans.flat().every((t) => seen(d.xml).includes(t)), `${pictures(d.xml)} pictures`);

    const fraction = (x) => [[x - 19, 126, 9, 'R =', 'maths'], [x, 119, 9, 'a+b', 'maths'], [x, 132, 9, 'c+d', 'maths']];
    d = await loose('tall-row', { lines: [[198, 123, 216, 123], [298, 123, 316, 123]], text: [...page, [60, 126, 9, 'Both rates'], ...fraction(200), ...fraction(300), ...page.map(([x, y, ...t]) => [x, y + 120, ...t])] });
    const row = paraWith(d.xml, 'Both rates');
    expect('a row of short pieces is as tall as the pictures of equations in it, and the gap above it is what is left', pictures(row) === 2 && number(row, 'line') > 400 && number(row, 'before') < 900, `${pictures(row)} pictures, ${number(row, 'before')} before, ${number(row, 'line')} high`);

    d = await loose('pixel-bar', { pixels: [[198, 122.8, 216, 123.3]], text: [...page, [200, 119, 9, 'a+b', 'maths'], [200, 132, 9, 'c+d', 'maths'], ...page.map(([x, y, ...t]) => [x, y + 120, ...t])] });
    expect('a fraction bar stored as an image of one pixel joins what stands over and under it', pictures(d.xml) === 1 && !/a\+b|c\+d/.test(seen(d.xml)), `${pictures(d.xml)} pictures, ${seen(d.xml).slice(230, 300)}`);

    d = await loose('brackets', { lines: [[198, 123, 216, 123]], text: [...page, [178, 126, 9, 'ln', 'maths'], [192, 117, 9, '(', 'tall'], [200, 119, 9, 'a+b', 'maths'], [200, 132, 9, 'c+d', 'maths'], [220, 126, 9, '+ 1', 'maths'], [236, 117, 9, ')', 'tall'], ...page.map(([x, y, ...t]) => [x, y + 120, ...t])] });
    expect('large brackets that hang from a line above the equation stay in its picture', pictures(d.xml) === 1 && !/[()]|ln|\+ 1/.test(seen(d.xml)), `${pictures(d.xml)} pictures, ${seen(d.xml).slice(230, 300)}`);

    d = await loose('deep-foot', { lines: [[198, 123, 242, 123]], text: [...page, [228, 119, 9, 'V', 'maths'], [199, 130, 9, '(', 'tall'], [205, 138, 9, 'exp(z + 1)', 'maths'], ...page.map(([x, y, ...t]) => [x, y + 120, ...t])] });
    expect('what stands under a fraction bar beside a large sign, with its foot below that of the sign, stays in the picture with what is over the bar', pictures(d.xml) === 1 && !/V|exp\(/.test(seen(d.xml)), `${pictures(d.xml)} pictures, ${seen(d.xml).slice(230, 300)}`);

    d = await loose('pixel-rule', { pixels: [[198, 122.8, 242, 123.3]], text: [...page, [214, 119, 9, 'V', 'maths'], [200, 132, 9, 'c+d = fixed'], ...page.map(([x, y, ...t]) => [x, y + 120, ...t])] });
    expect('a rule stored as an image of one pixel is drawn when it is in no equation', d.xml.includes('<wp:anchor'), textOf(d.xml).slice(230, 300));

    d = await loose('close', { lines: [[198, 123, 216, 123]], text: [...page, ...fraction(200), ...page.map(([x, y, ...t]) => [x, y + 100, ...t])] });
    const points = (/<wp:inline .*?<wp:extent cx="\d+" cy="(\d+)"/s.exec(d.xml) || [])[1] / 12700;
    expect('the picture of an equation ends where the equation does, without the tops of the letters of the line under it', points > 15 && points < 20.5, `${points} pt high`);

    const about = (more, lines = []) => ({ lines, text: [...page, ...more, ...page.map(([x, y, ...t]) => [x, y + 120, ...t])] });
    const runs = (xml, word) => [...paraWith(shown(xml), word).matchAll(/<w:r>.*?<\/w:r>/gs)].map(([r]) => ({ text: textOf(r), size: number(r, 'sz'), up: (/vertAlign w:val="(\w+)"/.exec(r) || [])[1] }));

    d = await loose('raised', about([[60, 110, 10, 'The rate of the pair is'], [168, 110, 10, 'x', 'maths'], [173, 112, 7, 'i', 'maths'], [180, 110, 10, 'y', 'maths'], [185, 106, 7, '2', 'maths'], [194, 110, 10, 'for each of the models.']]));
    const small = runs(d.xml, 'rate of the pair').filter((r) => r.up);
    expect('scripts of a formula in a sentence are Word sub- and superscripts in the size of their line, which gets no taller', small.map((r) => r.text.trim() + r.up).join() === 'isubscript,2superscript'
      && small.every((r) => [0, 20].includes(r.size)) && !paraWith(d.xml, 'rate of the pair').includes('w:position'), JSON.stringify(small));

    d = await loose('step', about([[60, 112, 14, '3'], [74, 109, 10, 'Write to the office with the same words.']]));
    expect('a sentence beside a larger number is no superscript', !runs(d.xml, 'Write to the office').some((r) => r.up && r.text.includes('office')), JSON.stringify(runs(d.xml, 'Write to the office')));

    d = await loose('signs', about([[60, 110, 10, 'It holds for all'], [135, 110, 10, 'a', 'maths'], [144, 110, 10, '\u2265', 'renamed'], [156, 110, 10, 'b', 'maths'], [164, 110, 10, 'in the town.']]));
    expect('a sign whose text map gives a letter is read by the name of its glyph', seen(d.xml).includes('a \u2265 b'), seen(paraWith(d.xml, 'It holds')));

    d = await loose('hat', about([[60, 110, 10, 'It holds for all'], [135, 110, 10, 'a', 'maths'], [139.6, 110, 10, ' and', 'maths'], [161, 107.4, 10, '\u02c6', 'letters'], [160, 110, 10, 'd', 'maths'], [165, 110, 10, ' in the town.', 'maths']]));
    expect('a raised accent stays with its letter', /and\s*\u02c6\s*d in the town/.test(seen(d.xml)), seen(paraWith(d.xml, 'It holds')));

    d = await loose('crossed', about([[60, 110, 10, 'It holds for all'], [135, 110, 10, 'a', 'maths'], [142, 110, 10, '|=', 'letters'], [156, 110, 10, 'b', 'maths'], [164, 110, 10, 'in the town.']]));
    expect('a stroke before the sign it crosses out is one sign with it', seen(d.xml).includes('\u2260') && !seen(d.xml).includes('\u0338'), seen(paraWith(d.xml, 'It holds')));

    d = await loose('gaps', about([[60, 110, 10, 'It holds for all'], [135, 110, 10, 'k', 'letters'], [142.5, 110, 10, '\u2208', 'letters'], [152.5, 110, 10, 'K', 'letters'], [160, 110, 10, '(', 'letters'], [163, 110, 10, 'here) and there.']]));
    expect('a gap after a mathematical letter is a blank, and the slant of a letter before a bracket is not', seen(d.xml).includes('\u{1D458} \u2208 \u{1D43E}('), seen(paraWith(d.xml, 'It holds')));

    d = await loose('stars', about([[60, 110, 10, 'The town gives it'], [145, 110, 10, '*', 'letters'], [155, 110, 10, '*', 'letters'], [165, 110, 10, '*', 'letters']]));
    expect('stars set apart get no blanks between them', seen(d.xml).includes('\u2605\u2605\u2605'), seen(paraWith(d.xml, 'The town gives')));

    const share = [[60, 110, 10, 'We set the rate to'], [148, 106, 7, 'a+b', 'maths'], [148, 116, 7, 'c+d', 'maths'], [164, 110, 10, 'for each of the models.']];
    d = await loose('share', about(share, [[147, 107.5, 160, 107.5]]));
    let sentence = paraWith(d.xml, 'We set the rate');
    expect('a small fraction in a sentence is one picture in it, with a blank on each side', pictures(sentence) === 1 && /rate to \ufffc? ?for each/.test(seen(sentence)) && !/a\+b|c\+d/.test(seen(d.xml)), seen(sentence));

    d = await loose('shares', about([...share, ...share.map(([x, y, ...t]) => [x, y + 14, ...t])], [[147, 107.5, 160, 107.5], [147, 121.5, 160, 121.5]]));
    expect('two of them on neighbouring rows are two pictures', pictures(d.xml) === 2 && !/a\+b|c\+d/.test(seen(d.xml)), `${pictures(d.xml)} pictures, ${seen(paraWith(d.xml, 'We set the rate'))}`);

    d = await loose('words', about([[60, 110, 10, 'We set the rate to'], [148, 106, 7, 'forms read'], [150, 116, 7, 'forms sent'], [190, 110, 10, 'for each of the models.']], [[147, 107.5, 185, 107.5]]));
    expect('a small fraction of words is a picture too', pictures(d.xml) === 1 && !/forms (read|sent)/.test(seen(d.xml)), seen(d.xml).slice(230, 330));

    d = await loose('root', about([[60, 110, 10, 'We set the rate to'], [146, 110, 10, '\u221a', 'letters'], [154.5, 110, 10, 'x+y', 'maths'], [174, 110, 10, 'for each of the models.']], [[154.5, 101.5, 171, 101.5]]));
    expect('a root in a sentence is one picture', pictures(paraWith(d.xml, 'We set the rate')) === 1 && !/x\+y|\u221a/.test(seen(d.xml)), seen(d.xml).slice(230, 330));

    d = await loose('underlined', about([[60, 110, 10, 'The office opened in the town in May', 'helv'], [225, 106, 7, '[21]'], [240, 110, 10, 'and it is still open.']], [[225, 107.5, 236, 107.5]]));
    expect('an underlined note mark is no fraction and is not lost', !pictures(d.xml) && seen(d.xml).includes('[21]'), seen(paraWith(d.xml, 'The office opened')));

    d = await loose('amounts', about([[60, 110, 10, 'What the office owes to the bank'], [222, 110, 10, '3,361'], [60, 122, 10, 'What the office owes'], [208, 122, 10, '$'], [222, 122, 10, '14,155'], [60, 136, 10, 'What is left'], [208, 136, 10, '$'], [222, 136, 10, '14,365']],
      [112.5, 124.5, 126, 138.5].map((y) => [208, y, 250, y])));
    expect('the amounts of a sum are text, not a fraction', !pictures(d.xml) && ['3,361', '14,155', '14,365'].every((a) => seen(d.xml).includes(a)), `${pictures(d.xml)} pictures, ${seen(d.xml).slice(230, 330)}`);

    d = await loose('cases', about([[120, 130, 10, 'f =', 'maths'], ...[117.5, 126, 134.5].map((y) => [140, y, 10, '{', 'tall']), [152, 122, 10, 'one, if the form is late'], [152, 138, 10, 'two, otherwise'], [510, 130, 10, '(12)']]));
    const numbered = paraWith(d.xml, '\\(12\\)');
    expect('the cases beside a large brace are one picture, words included, and the number of the equation is on its line', pictures(numbered) === 1 && numbered.includes('<w:tab/>') && !/otherwise|if the form/.test(seen(d.xml)), `${pictures(d.xml)} pictures, ${seen(numbered)}`);

    const column = (x) => [60, 74, 88, 116, 130, 144].map((y) => [x, y, 10, 'The office reads every form that comes in here.']);
    d = await loose('beside', { text: [...column(60), ...column(300), [80, 102, 10, 'a = b', 'maths'], [257.3, 102, 10, '(9)'], [300, 102, 10, 'The office reads every form that comes in here.']] });
    const ninth = paraWith(d.xml, '\\(9\\)');
    expect('the number of an equation is no list number of the column beside it', /a ?= ?b/.test(seen(ninth)), seen(ninth) || seen(d.xml));

    const rows = [0, 1, 2, 3, 4].map((i) => 252 + 16.5 * i);
    const scores = (from) => ({
      lines: [[54, 248.5, 294, 248.5], ...rows.flatMap((y) => [[54, y + 13.2, 294, y + 13.2], [116, y, 116, y + 11]])],
      text: [...rows.flatMap((y, i) => [`${i + 1}.0`, '95.37', '94.91', '96.06', '95.14'].map((t, k) => [[70, 122, 156, 189, 263][k], y + 9, 10, t])),
        ...Array.from({ length: 12 }, (_, i) => [310, from + 12 * i, 10, 'The office reads every form that comes in here.'])],
    });
    for (const [name, from, place] of [['scores', 230, '<wps:txbx>'], ['scores-first', 400, '<w:framePr']]) {
      d = await loose(name, scores(from));
      const [, at, width, height] = (/<wp:positionV relativeFrom="page"><wp:posOffset>(\d+)<\/wp:posOffset><\/wp:positionV><wp:extent cx="(\d+)" cy="(\d+)"\/>(?:(?!<\/wp:anchor>).)*<pic:pic/s.exec(d.xml) || []).map((v) => v / 12700);
      expect(`${name}: the lines of a table whose words stand at fixed places are fixed as well, and drawn once`, d.xml.includes(place) && !/<w:(pBdr|tcBorders)>/.test(d.xml) && at <= 249 && at + height >= 331 && width >= 239, [at, width, height].join());
    }

    d = await loose('double', { lines: [[60, 204, 540, 204], [60, 208.8, 540, 208.8]], text: [...lead, [60, 198, 16, 'Culture'], [60, 230, 10, 'The town reads the forms that come in from the villages around it.']] });
    expect('a double rule under a heading is lines in the text and no picture', !d.xml.includes('<pic:pic') && (d.xml.match(/<w:pBdr>/g) || []).length === 2, `${(d.xml.match(/<pic:pic/g) || []).length} pictures, ${(d.xml.match(/<w:pBdr>/g) || []).length} lines`);

    d = await loose('months', {
      lines: [[100, 240, 100, 340], [100, 340, 280, 340], [100, 320, 160, 290], [160, 290, 220, 310], [220, 310, 280, 250], [100, 352, 280, 352], [100, 366, 280, 366], ...[100, 160, 220, 280].map((x) => [x, 352, x, 366])],
      text: [...['40', '30', '20', '10'].map((t, i) => [82, 244 + 24 * i, 9, t]), ...['May', 'June', 'July'].map((t, i) => [110 + 60 * i, 362, 9, t]), [150, 270, 9, 'Forms'],
        ...Array.from({ length: 14 }, (_, i) => [310, 210 + 12 * i, 10, 'The office reads every form that comes in here.'])],
    });
    const upright = [...d.xml.matchAll(/<wp:positionV relativeFrom="page"><wp:posOffset>(\d+)<\/wp:posOffset><\/wp:positionV><wp:extent cx="0" cy="(\d+)"/g)].filter((m) => Math.abs(m[1] / 12700 - 352) <= 1 && Math.abs(m[2] / 12700 - 14) <= 1);
    expect('so are the lines of the small grid under a chart', d.xml.includes('<wps:txbx>') && upright.length >= 4, `${upright.length} upright lines`);

    d = await loose('product', about([[60, 110, 10, 'We read the rate as the product of'], [60, 124, 10, '\u00b7', 'letters'], [68, 124, 10, 'and the length of the queue at each step.']]));
    expect('the dot of a product at the start of a line is not a bullet', !d.xml.includes('<w:numPr>') && seen(d.xml).includes('\u00b7'), seen(paraWith(d.xml, 'length of the queue')));

    d = await loose('title', { width: 960, text: [...['Reading the traffic of a network with', 'protocols, ports and the flags that tell', 'an analyst what happened'].map((t, i) => [80, 120 + 44 * i, 40, t]), [80, 300, 14, 'A short course in four parts']] });
    const title = paraWith(d.xml, 'Reading the traffic');
    const [, wide, right, left] = /<w:pgSz w:w="(\d+)".*?<w:pgMar [^>]*w:right="(\d+)"[^>]*w:left="(\d+)"/s.exec(d.xml).map(Number);
    const room = (wide - left - right - number(title, 'left') - number(title, 'right')) / 20;
    expect('a heading that sets the width of the page: its lines have room to spare', room > 660, `${room} pt for a line of 653.7`);
  }
});
