// SPDX-License-Identifier: AGPL-3.0-or-later
// Form filling and signed documents with the real PDF engine: what each kind of field is given, what each kind of change is told on
// each kind of signature, that a signature still verifies after a change is appended, and that nothing is written without agreement.
// Needs the PDF engine (skipped without it).   node test/integration/pdf-workspace/signatures.test.js
const crypto = require('crypto');
const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');
const conversion = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');
const { makeForm, sign, check } = require('../../support/signed-pdf');

const py = conversion.detectEngines().pdf;
if (!py) { console.log('  PDF engine not installed: skipped'); finish(0); return; }

const dir = tmp.dir('signatures');
const at = (name) => path.join(dir, name);
const fresh = (ext = 'pdf') => at(`${crypto.randomBytes(6).toString('hex')}.${ext}`);
const python = (code, ...args) => {
  const r = childProcess.spawnSync(py, ['-W', 'ignore', '-X', 'utf8', '-c', code, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};
const list = (ops, accept) => { const file = fresh('json'); fs.writeFileSync(file, JSON.stringify({ version: 1, ops, ...(accept && { accept }) })); return file; };
// What a run of the editing helper leaves: the lines it printed, the file when it wrote one, and its reason when it failed.
async function edit(src, ops, accept) {
  const out = fresh();
  const run = await conversion.runPdfTool('pdf_edit.py', [src, out, list(ops, accept)], { src }).then((said) => ({ said }), (e) => ({ said: '', failed: e.message }));
  const told = (key) => new RegExp(`^\\{"${key}": "(\\w+)"\\}`, 'm').exec(run.said)?.[1] ?? null;
  return { ...run, out: fs.existsSync(out) ? out : null, ask: told('ask'), signed: told('signed'), saved: told('saved') };
}
const facts = async (file) => {
  const out = fresh('json');
  await conversion.runPdfTool('pdf_info.py', [file, out, 'properties'], { src: file });
  return JSON.parse(fs.readFileSync(out, 'utf8')).signatures;
};

// Every kind of field, written as plainly as other programs write them. Prints the object number of each widget by a name of its own.
const FIELDS = `import json, sys, pymupdf
d = pymupdf.open()
page = d.new_page(width=400, height=500)
def add(body):
    x = d.get_new_xref()
    d.update_object(x, body)
    return x
def picture(content):
    x = add("<</Type/XObject/Subtype/Form/BBox[0 0 20 20]>>")
    d.update_stream(x, content)
    return x
on, off = picture(b"0 g 4 4 12 12 re f"), picture(b" ")
def widget(top, body, height=20, left=20, width=200):
    return add("<</Type/Annot/Subtype/Widget/Rect[%d %d %d %d]/F 4/P %d 0 R%s>>" % (left, 500 - top - height, left + width, 500 - top, page.xref, body))
def button(top, state, body, left=20):
    return widget(top, "/AS/Off/AP<</N<</%s %d 0 R/Off %d 0 R>>>>%s" % (state, on, off, body), left=left, width=20)
group = d.get_new_xref()
ids = {
    "name": widget(20, "/FT/Tx/T(name)/DA(/Helv 0 Tf 0 g)"),
    "notes": widget(50, "/FT/Tx/T(notes)/Ff 4096/DA(/Helv 10 Tf 0 g)", height=50),
    "arabic": widget(110, "/FT/Tx/T(arabic)/DA(/Helv 0 Tf 0 g)"),
    "agree": button(140, "Yes", "/FT/Btn/T(agree)/V/Off"),
    "red": button(170, "Red", "/Parent %d 0 R" % group),
    "blue": button(170, "Blue", "/Parent %d 0 R" % group, left=60),
    "size": widget(200, "/FT/Ch/Ff 131072/T(size)/DA(/Helv 10 Tf 0 g)/Opt[[(s)(Small)][(l)(Large)]]/V(s)"),
    "other": widget(230, "/FT/Ch/Ff 393216/T(other)/DA(/Helv 10 Tf 0 g)/Opt[(one)(two)]"),
    "fruit": widget(260, "/FT/Ch/Ff 2097152/T(fruit)/DA(/Helv 12 Tf 0 g)/Opt[[(a)(Apple)][(b)(Banana)][(c)(Cherry)]]", height=60),
    "fixed": widget(330, "/FT/Tx/Ff 1/T(fixed)/DA(/Helv 10 Tf 0 g)"),
    "push": widget(360, "/FT/Btn/Ff 65536/T(push)"),
}
d.update_object(group, "<</FT/Btn/Ff 49152/T(colour)/V/Off/Kids[%d 0 R %d 0 R]>>" % (ids["red"], ids["blue"]))
d.xref_set_key(page.xref, "Annots", "[%s]" % " ".join("%d 0 R" % x for x in ids.values()))
top = [x for name, x in ids.items() if name not in ("red", "blue")] + [group]
d.xref_set_key(d.pdf_catalog(), "AcroForm", "<</Fields[%s]/DR<</Font<</Helv<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>>>" % " ".join("%d 0 R" % x for x in top))
d.save(sys.argv[1])
ids["pictures"] = [on, off]
print(json.dumps(ids))
`;

// What a file says about each widget, as another program would read it.
const READ = `import json, re, sys, pymupdf
d = pymupdf.open(sys.argv[1])
ids = json.loads(sys.argv[2])
page = d[0]
found = {}
for name, x in ids.items():
    if name == "pictures":
        continue
    get = lambda key, x=x: d.xref_get_key(x, key)[1]
    ap = d.xref_get_key(x, "AP/N")
    clip = page.load_widget(x).rect
    pix = page.get_pixmap(clip=clip, dpi=96)
    found[name] = {"v": get("V"), "parent": get("Parent/V"), "as": get("AS"), "i": get("I"), "da": get("DA"), "ff": get("Ff"), "bs": get("BS"),
                   "pictures": ap[1], "stream": d.xref_stream(int(ap[1].split()[0])).decode("latin-1") if ap[0] == "xref" else "",
                   "ink": sum(1 for i in range(0, len(pix.samples), pix.n) if pix.samples[i] < 128)}
print(json.dumps(found))
`;

(async () => {
  console.log('values in form fields');
  const form = at('fields.pdf');
  const ids = JSON.parse(python(FIELDS, form));
  const original = fs.readFileSync(form);
  const read = (file) => JSON.parse(python(READ, file, JSON.stringify(ids)));
  const fill = (name, value) => ({ op: 'form.fill', page: 1, xref: ids[name], value });
  const before = read(form);
  const done = await edit(form, [fill('name', 'Alice Brown'), fill('notes', 'one\ntwo'), fill('arabic', 'مرحبا'), fill('agree', true), fill('blue', true), fill('size', 'l'), fill('other', 'three'), fill('fruit', ['a', 'c'])]);
  expect('a list of values is appended to the file, with nothing said about signatures', done.saved === 'incremental' && done.signed === null && fs.readFileSync(done.out).subarray(0, original.length).equals(original), done.failed ?? done.said);
  const after = read(done.out);
  expect('a text field holds what was typed and draws it', after.name.v === 'Alice Brown' && after.name.stream.includes('(Alice Brown)') && after.name.ink > 20, JSON.stringify(after.name));
  expect('its dictionary gains a value and a picture and nothing else', after.name.da === before.name.da && after.name.ff === 'null' && after.name.bs === 'null', JSON.stringify(after.name));
  expect('a field of several lines keeps both', after.notes.v === 'one\ntwo' && after.notes.stream.includes('(one)') && after.notes.stream.includes('(two)'), after.notes.stream);
  expect('Arabic in a field with an automatic size can be seen, and the size stays automatic', after.arabic.v === 'مرحبا' && after.arabic.ink > 5 && after.arabic.da === before.arabic.da, JSON.stringify(after.arabic));
  expect('a ticked box is on, and keeps its own pictures', after.agree.v === '/Yes' && after.agree.as === '/Yes' && after.agree.pictures === before.agree.pictures && after.agree.ink > 20, JSON.stringify(after.agree));
  expect('a chosen radio button sets the value of its group and only its own picture', after.blue.parent === '/Blue' && after.blue.as === '/Blue' && after.red.as === '/Off' && after.blue.v === 'null' && after.blue.pictures === before.blue.pictures, JSON.stringify([after.red, after.blue]));
  expect('a drop-down shows the label of the choice and stores the value it exports', after.size.v === 'l' && after.size.stream.includes('(Large)'), JSON.stringify(after.size));
  expect('a drop-down that can be typed in takes other words', after.other.v === 'three' && after.other.stream.includes('(three)'), JSON.stringify(after.other));
  expect('a list holds both choices and shades both lines', after.fruit.v === '[(a)(c)]' && after.fruit.i === '[0 2]' && after.fruit.stream.match(/ rg 1 /g)?.length === 2, JSON.stringify(after.fruit));

  const undone = await edit(done.out, [fill('red', true), fill('agree', false), fill('name', ''), fill('fruit', [])]);
  const back = read(undone.out);
  expect('another radio button takes the value over', back.red.parent === '/Red' && back.red.as === '/Red' && back.blue.as === '/Off', JSON.stringify([back.red, back.blue]));
  expect('a box can be cleared, and a text field and a list emptied', back.agree.v === '/Off' && back.agree.as === '/Off' && back.name.v === '' && back.name.ink < before.name.ink + 5 && back.fruit.i === 'null', JSON.stringify([back.agree, back.name, back.fruit]));

  for (const [what, op, why] of [
    ['a read-only field', fill('fixed', 'x'), 'read only'], ['a push button', fill('push', true), 'cannot be filled in'], ['text in a box', fill('agree', 'yes'), 'on or off'],
    ['a value that is not a choice', fill('size', 'xl'), 'not one of the choices'], ['two choices where one is allowed', fill('size', ['s', 'l']), 'a list where several'],
    ['a field that is not on the page', { op: 'form.fill', page: 1, xref: 99999, value: 'x' }, 'no form field'], ['a page that is not there', { op: 'form.fill', page: 9, xref: ids.name, value: 'x' }, 'no page 9'],
  ]) {
    const refused = await edit(form, [op]);
    expect(`${what} is refused with a reason and nothing is written`, refused.failed?.includes(why) && !refused.out, refused.failed ?? refused.said);
  }

  console.log('what each signature says to each kind of change');
  const base = at('form.pdf');
  const unsigned = makeForm(py, base);
  const widgets = JSON.parse(python('import json, sys, pymupdf\nd = pymupdf.open(sys.argv[1])\nprint(json.dumps({w.field_name: w.xref for w in d[0].widgets()}))', base));
  const saveAs = (name, bytes) => { const file = at(`${name}.pdf`); fs.writeFileSync(file, bytes); return file; };
  const fixtures = {
    approval: saveAs('approval', sign(unsigned)),
    'certified 1': saveAs('p1', sign(unsigned, { certify: 1 })),
    'certified 2': saveAs('p2', sign(unsigned, { certify: 2 })),
    'certified 3': saveAs('p3', sign(unsigned, { certify: 3 })),
    'field lock': saveAs('lock', sign(unsigned, { lock: ['name'] })),
    'two signatures': saveAs('two', sign(sign(unsigned, { signer: 'First Signer' }), { field: 'Sig2', signer: 'Second Signer' })),
  };
  const value = (field) => ({ op: 'form.fill', page: 1, xref: widgets[field], value: 'Alice' });
  const changes = {
    'filling the locked name': value('name'), 'filling the city': value('city'),
    'a note': { op: 'annot.add', type: 'note', page: 1, color: [255, 220, 0], at: [400, 100], contents: 'Seen' },
    'the document information': { op: 'meta.set', title: 'Signed', author: '', subject: '', keywords: '' },
    'a blank page': { op: 'pages.blank', before: 3 }, 'a page deleted': { op: 'pages.delete', pages: [2] }, 'a page taken out': { op: 'pages.extract', pages: [1] },
  };
  const usual = ['info', 'info', 'info', 'changed', 'changed', 'rewrite', null];
  const wanted = {
    approval: usual, 'two signatures': usual, 'certified 3': usual,
    'certified 1': ['forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'rewrite', null],
    'certified 2': ['info', 'info', 'forbidden', 'forbidden', 'forbidden', 'rewrite', null],
    'field lock': ['forbidden', 'info', 'info', 'changed', 'changed', 'rewrite', null],
  };

  const said = await facts(fixtures['two signatures']);
  const lockFacts = await facts(fixtures['field lock']);
  expect('the facts name both signatures, the lock and each certification level',
    said.fields.filter((f) => f.signed && f.intact).map((f) => f.signer).join() === 'First Signer,Second Signer'
    && JSON.stringify(lockFacts.fields.find((f) => f.lock)?.lock) === '{"action":"Include","fields":["name"]}'
    && (await Promise.all([1, 2, 3].map((p) => facts(fixtures[`certified ${p}`])))).map((s) => s.certification).join() === '1,2,3' && said.certification === null,
    JSON.stringify([said, lockFacts]));
  expect('every fixture verifies as it is made', Object.values(fixtures).every((file) => check(fs.readFileSync(file)).every((row) => row.verifies)));

  for (const [fixture, file] of Object.entries(fixtures)) {
    const bytes = fs.readFileSync(file);
    const signed = check(bytes);
    for (const [i, [what, op]] of Object.entries(changes).entries()) {
      const rule = wanted[fixture][i];
      const asks = ['changed', 'forbidden', 'rewrite'].includes(rule);
      const first = await edit(file, [op]);
      if (asks) expect(`${fixture}, ${what}: asks (${rule}) and writes nothing`, first.ask === rule && !first.out, first.failed ?? first.said);
      else expect(`${fixture}, ${what}: ${rule ? 'is made, with the information line' : 'is made without a word'}`, first.signed === rule && !first.ask && !!first.out, first.failed ?? first.said);
      if (rule === null) continue;
      const made = asks ? await edit(file, [op], [rule]) : first;
      const result = made.out ? fs.readFileSync(made.out) : Buffer.alloc(0);
      const intact = signed.every((row) => result.subarray(0, row.end).equals(bytes.subarray(0, row.end)));
      if (rule === 'rewrite') {
        const broken = check(result);
        expect(`${fixture}, ${what}: agreed to, the file is written whole and the signatures no longer verify`, made.saved === 'full' && !intact && broken.some((row) => !row.verifies), made.failed ?? JSON.stringify(broken));
      } else {
        const held = check(result).slice(0, signed.length);
        const told = made.out ? await facts(made.out) : null;
        expect(`${fixture}, ${what}: the change is appended, the signed bytes are the same and every signature verifies`,
          made.saved === 'incremental' && intact && held.length === signed.length && held.every((row) => row.verifies) && told.changedAfterSigning && told.fields.filter((f) => f.signed).every((f) => f.intact),
          made.failed ?? JSON.stringify([held, told]));
      }
    }
  }

  const mixed = await edit(fixtures['certified 2'], [value('city'), changes['a note']]);
  expect('a list is told the strictest thing any of its changes is told', mixed.ask === 'forbidden' && !mixed.out, mixed.said);
  const rewritten = await edit(fixtures.approval, [changes['a page deleted']], ['rewrite']);
  const again = await edit(rewritten.out, [{ op: 'pages.blank', before: 1 }], ['changed', 'forbidden', 'rewrite']);
  expect('a file already rewritten takes further changes when all of it is agreed to', !!again.out && !again.failed, again.failed ?? again.said);
  expect('agreeing to one thing is not agreeing to another', (await edit(fixtures.approval, [changes['a page deleted']], ['changed', 'forbidden'])).ask === 'rewrite');
  const unknown = await edit(fixtures.approval, [changes['a note']], ['everything']);
  expect('an agreement that is not one of the three is refused', unknown.failed?.includes('not valid') && !unknown.out, unknown.failed);

  console.log('a signed file that was damaged and repaired');
  const damaged = saveAs('damaged', Buffer.concat([fs.readFileSync(fixtures.approval), Buffer.from('\n% damaged update\nstartxref\n99999999\n%%EOF\n')]));
  for (const [what, op] of Object.entries(changes).slice(0, 5)) {
    for (const accept of [undefined, ['changed', 'forbidden']]) {
      const refused = await edit(damaged, [op], accept);
      expect(`${what}${accept ? ', agreed to' : ''}: refused with the reason and nothing is written`, refused.failed?.includes('had to be repaired') && !refused.out, refused.failed ?? refused.said);
    }
  }
  const whole = await edit(damaged, [changes['a page deleted']]);
  expect('a change that rewrites it asks as it does for any signed file', whole.ask === 'rewrite' && !whole.out, whole.failed ?? whole.said);

  console.log('what the window says about signatures');
  const ui = path.join(__dirname, '..', '..', '..', 'src', 'features', 'pdf-workspace', 'ui');
  const words = fs.readdirSync(ui).filter((f) => f.endsWith('.js')).flatMap((f) => fs.readFileSync(path.join(ui, f), 'utf8').match(/'[^'\n]*[Ss]ign(?:ed|ature|er)[^'\n]*'|`[^`\n]*[Ss]ign(?:ed|ature|er)[^`\n]*`/g) ?? []);
  expect('no string about a signature says valid or verified', words.length > 3 && !words.some((w) => /\bvalid|\bverif/i.test(w)), words.join(' | '));

  finish();
})();
