// SPDX-License-Identifier: AGPL-3.0-or-later
// The Sign tool: the signatures kept for next time, and putting a chosen one on a page as a picture that the pdf.js editor can move and resize.
// It is a picture of a signature and is never called a digital signature. A classic script that adds window.workspaceSignature.
(() => {
  const { el } = window.pomeloUi;
  const ui = window.pomeloMarkupBar;
  const { base64, encode, thumbnail, placeable } = window.workspaceSignaturePicture;
  const MAX_KEPT = 10;
  let library = { signatures: [], default: null };
  let armed = null;
  let on = false;
  let hooks = { redraw() {}, cancel() {} };

  const record = (id) => library.signatures.find((s) => s.id === id);

  const redraw = () => { window.workspaceSignatures.refresh(); hooks.redraw(); };

  async function arm(kept) {
    const next = await placeable(kept.png, kept.id);
    if (!on) return;
    armed = next;
    redraw();
  }

  // Takes a new state of the kept signatures. The one waiting to be placed gives way to the default when it has gone.
  async function adopt(state) {
    library = state;
    if (armed?.id && !record(armed.id)) armed = null;
    if (on && !armed && record(library.default)) await arm(record(library.default));
    else redraw();
  }

  // Takes what the main process answers: the new state of the kept signatures, or { error } with the sentence that says why not.
  // Resolves that sentence, or '' when it was done.
  async function change(call) {
    const result = await call.catch(() => ({ error: 'The signatures could not be saved' }));
    if (result?.error) {
      window.workspaceSignatures.say(result.error);
      return result.error;
    }
    window.workspaceSignatures.say('');
    await adopt(result);
    return '';
  }

  async function add() {
    const answer = await window.workspaceSignatureCard.ask(null, library.signatures.length >= MAX_KEPT);
    if (!answer) return;
    const { made, keep, ...kind } = answer;
    const png = await base64(made.blob);
    if (!keep) {
      armed = await placeable(png);
      redraw();
      return;
    }
    if (await change(window.workspaceApi.saveSignature({ png, ...kind }))) return;
    const kept = library.signatures.at(-1);
    if (kept?.png === png) await arm(kept);
  }

  async function edit(kept) {
    const answer = await window.workspaceSignatureCard.ask(kept);
    if (!answer) return;
    const { made, ...kind } = answer;
    if (await change(window.workspaceApi.saveSignature({ id: kept.id, name: kept.name, png: await base64(made.blob), ...kind }))) return;
    if (armed?.id === kept.id) await arm(record(kept.id));
  }

  const button = (name, title, pressed, run) => {
    const b = ui.option(name, title, pressed, run);
    if (pressed === null) b.removeAttribute('aria-pressed');
    return b;
  };

  const panel = (open) => window.workspaceSignatures.show(open);

  function bar() {
    const hint = armed ? 'Click the page to place it' : library.signatures.length ? 'Choose a signature' : 'Add a signature';
    return [
      el('span', 'hint', hint), el('span', 'sep'),
      button('sign', 'Signatures', window.workspaceSignatures.isOpen(), () => panel(!window.workspaceSignatures.isOpen())),
      button('close', 'Cancel', null, hooks.cancel),
    ];
  }

  function place(viewer, e) {
    const page = e.target.closest?.('.page');
    const layer = page && armed && viewer.getPageView(Number(page.dataset.pageNumber) - 1)?.annotationEditorLayer?.annotationEditorLayer;
    if (!layer) return false;
    const at = layer.div.getBoundingClientRect();
    const [across, down] = [e.clientX - at.left, e.clientY - at.top];
    // The editor counts a turned page's offsets from the page's own corner, as pdf.js does for the middle of the page.
    const sideways = viewer.getPageView(Number(page.dataset.pageNumber) - 1).viewport.rotation % 180 !== 0;
    const editor = layer.createAndAddNewEditor({ offsetX: sideways ? down : across, offsetY: sideways ? across : down }, true, { bitmapFile: new File([armed.blob], 'signature.png', { type: 'image/png' }) });
    const [width, height] = editor.pageDimensions;
    editor.width = armed.width / width;
    editor.height = armed.height / height;
    layer.setSelected(editor);
    return true;
  }

  async function enter() {
    on = true;
    armed = null;
    window.workspaceSignatures.show(true);
    library = await window.workspaceApi.signatures().catch(() => library);
    if (on) await adopt(library);
  }

  function leave() {
    on = false;
    armed = null;
    window.workspaceSignatures.show(false);
  }

  window.workspaceSignature = {
    bar, place, encode, enter, leave, panel, add, edit, thumbnail,
    bind: (given) => {
      hooks = given;
      window.workspaceSignatures.onchange(() => hooks.redraw());
    },
    library: () => library,
    armedId: () => armed?.id ?? null,
    use: (kept) => arm(kept),
    rename: (kept, name) => change(window.workspaceApi.saveSignature({ ...kept, name })),
    remove: (kept) => change(window.workspaceApi.forgetSignature(kept.id)),
    reorder: (ids) => change(window.workspaceApi.orderSignatures(ids)),
    makeDefault: (kept) => change(window.workspaceApi.defaultSignature(kept.id)),
  };
})();
