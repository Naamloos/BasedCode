/**
 * Interactive mode-focused query widgets: query_quiz, query_code, query_tradeoffs and query_checklist.
 * Each returns an HTML fragment; queryDocument wraps it with the inline UI bridge and app theme.
 */

const escape = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

const json = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');

const baseStyle = `<style>
.iq{display:grid;gap:12px}
.iq-q{font-weight:600;line-height:1.4}
.iq-muted{color:var(--muted);font-size:12px}
.iq-code{margin:0;padding:10px 12px;border-radius:6px;border:1px solid var(--border);background:var(--surface);font:12.5px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-x:auto;white-space:pre}
.iq-actions{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.iq-primary{background:var(--accent);color:#111;border-color:transparent;font-weight:600}
.iq-primary:disabled{opacity:.45;cursor:not-allowed}
.iq-input,textarea.iq-editor{font:inherit;color:var(--fg);background:var(--surface);border:1px solid var(--border);border-radius:6px;padding:8px;box-sizing:border-box;width:100%}
</style>`;

export function quizHtml(args: Record<string, unknown>): string {
  const options = Array.isArray(args.options) ? args.options.map((o) => String(o)) : [];
  const code = typeof args.code === 'string' && args.code.trim() ? args.code : '';
  const language = typeof args.language === 'string' ? args.language : '';
  const correctIndex = typeof args.correctIndex === 'number' ? args.correctIndex : -1;
  const explanation = typeof args.explanation === 'string' ? args.explanation : '';
  const askConfidence = Boolean(args.askConfidence);
  return `${baseStyle}<style>
.opts{display:grid;gap:6px}
.opt{display:flex;gap:10px;align-items:flex-start;text-align:left;padding:9px 11px}
.opt[aria-pressed=true]{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.opt.right{border-color:#22c55e;box-shadow:0 0 0 1px #22c55e}
.opt.wrong{border-color:#ef4444;box-shadow:0 0 0 1px #ef4444}
.opt-key{font-weight:700;font-size:12px;color:var(--muted);min-width:16px}
.conf{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.conf button{padding:4px 10px;font-size:12px}
.conf button[aria-pressed=true]{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.feedback{padding:10px 12px;border-radius:6px;border:1px solid var(--border);background:var(--surface);display:grid;gap:4px}
.feedback.right{border-color:#22c55e}
.feedback.wrong{border-color:#ef4444}
</style>
<form class="iq">
  <div class="iq-q">${escape(args.question)}</div>
  ${code ? `<div>${language ? `<div class="iq-muted" style="margin-bottom:4px">${escape(language)}</div>` : ''}<pre class="iq-code">${escape(code)}</pre></div>` : ''}
  <div class="opts" id="opts" role="radiogroup"></div>
  ${askConfidence ? '<div class="conf" id="conf"><span class="iq-muted">Confidence:</span><button type="button" data-c="low">Guessing</button><button type="button" data-c="medium" aria-pressed="true">Somewhat sure</button><button type="button" data-c="high">Certain</button></div>' : ''}
  <div id="feedback" class="feedback" hidden></div>
  <div class="iq-actions">
    <span class="iq-muted" id="status">Pick one option.</span>
    <button type="submit" class="iq-primary" id="submit" disabled>${correctIndex >= 0 ? 'Check answer' : 'Submit'}</button>
  </div>
</form>
<script>
const options = ${json(options)}, correctIndex = ${json(correctIndex)}, explanation = ${json(explanation)}, askConfidence = ${json(askConfidence)};
let selected = -1, confidence = askConfidence ? 'medium' : undefined, checked = false;
const optsEl = document.getElementById('opts'), submitBtn = document.getElementById('submit'), statusEl = document.getElementById('status'), fbEl = document.getElementById('feedback');
options.forEach((opt, i) => {
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'opt'; btn.dataset.i = String(i);
  const key = document.createElement('span'); key.className = 'opt-key'; key.textContent = String.fromCharCode(65 + i);
  const txt = document.createElement('span'); txt.textContent = opt;
  btn.append(key, txt);
  btn.onclick = () => {
    if (checked) return;
    selected = i;
    submitBtn.disabled = false;
    statusEl.textContent = '';
    for (const el of optsEl.children) el.setAttribute('aria-pressed', String(Number(el.dataset.i) === i));
  };
  optsEl.append(btn);
});
const confEl = document.getElementById('conf');
if (confEl) {
  for (const b of confEl.querySelectorAll('button')) {
    b.onclick = () => {
      if (checked) return;
      confidence = b.dataset.c;
      for (const other of confEl.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === b));
    };
  }
}
function payload() {
  const out = { choice: options[selected], index: selected };
  if (correctIndex >= 0) out.correct = selected === correctIndex;
  if (confidence) out.confidence = confidence;
  return out;
}
document.querySelector('form').onsubmit = (event) => {
  event.preventDefault();
  if (selected < 0) return;
  if (correctIndex >= 0 && !checked) {
    checked = true;
    const right = selected === correctIndex;
    for (const el of optsEl.children) {
      const idx = Number(el.dataset.i);
      if (idx === correctIndex) el.classList.add('right');
      else if (idx === selected && !right) el.classList.add('wrong');
    }
    fbEl.hidden = false;
    fbEl.className = 'feedback ' + (right ? 'right' : 'wrong');
    const heading = document.createElement('strong');
    heading.textContent = right ? 'Correct!' : 'Not quite — expected ' + String.fromCharCode(65 + correctIndex) + '.';
    fbEl.replaceChildren(heading);
    if (explanation) { const p = document.createElement('div'); p.textContent = explanation; fbEl.append(p); }
    submitBtn.textContent = 'Continue';
    return;
  }
  basedcode.submit(payload());
};
</script>`;
}

export function codeQueryHtml(args: Record<string, unknown>): string {
  const starter = typeof args.starter === 'string' ? args.starter : '';
  const language = typeof args.language === 'string' ? args.language : '';
  const hint = typeof args.hint === 'string' ? args.hint : '';
  const placeholder = typeof args.placeholder === 'string' ? args.placeholder : 'Write your code here…';
  return `${baseStyle}<style>
textarea.iq-editor{min-height:140px;resize:vertical;font:13px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;tab-size:2}
.hint-box{padding:8px 10px;border-radius:6px;border:1px dashed var(--border);background:var(--surface);font-size:13px}
.toolbar{display:flex;gap:8px;align-items:center;justify-content:space-between}
</style>
<form class="iq">
  <div class="toolbar">
    <label class="iq-q" for="ed">${escape(args.question)}</label>
    ${language ? `<span class="iq-muted">${escape(language)}</span>` : ''}
  </div>
  <textarea id="ed" class="iq-editor" spellcheck="false" placeholder="${escape(placeholder)}">${escape(starter)}</textarea>
  ${hint ? `<div id="hint-box" class="hint-box" hidden>${escape(hint)}</div>` : ''}
  <div class="iq-actions">
    <div style="display:flex;gap:6px">
      ${starter ? '<button type="button" id="reset">Reset</button>' : ''}
      ${hint ? '<button type="button" id="hint-btn">Show hint</button>' : ''}
    </div>
    <button type="submit" class="iq-primary">Submit code</button>
  </div>
</form>
<script>
const starter = ${json(starter)};
const ed = document.getElementById('ed');
let usedHint = false;
ed.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const s = ed.selectionStart, end = ed.selectionEnd;
    ed.value = ed.value.slice(0, s) + '  ' + ed.value.slice(end);
    ed.selectionStart = ed.selectionEnd = s + 2;
  }
});
const resetBtn = document.getElementById('reset');
if (resetBtn) resetBtn.onclick = () => { ed.value = starter; ed.focus(); };
const hintBtn = document.getElementById('hint-btn');
if (hintBtn) hintBtn.onclick = () => { usedHint = true; document.getElementById('hint-box').hidden = false; hintBtn.disabled = true; };
document.querySelector('form').onsubmit = (e) => {
  e.preventDefault();
  if (!ed.value.trim()) { ed.focus(); return; }
  basedcode.submit({ code: ed.value, usedHint });
};
</script>`;
}

export function tradeoffsHtml(args: Record<string, unknown>): string {
  const options = Array.isArray(args.options) ? args.options : [];
  const allowNote = args.allowNote !== false;
  return `${baseStyle}<style>
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}
.card{display:grid;gap:8px;padding:12px;border:1px solid var(--border);border-radius:8px;background:var(--surface);cursor:pointer;text-align:left;align-content:start}
.card:hover{border-color:var(--accent)}
.card[aria-pressed=true]{border-color:var(--accent);box-shadow:0 0 0 1.5px var(--accent)}
.head{display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap}
.badges{display:flex;gap:4px;flex-wrap:wrap}
.badge{font-size:11px;padding:2px 6px;border-radius:999px;border:1px solid var(--border);color:var(--muted)}
.badge.rec{border-color:var(--accent);color:var(--accent);font-weight:600}
.list{margin:0;padding-left:16px;font-size:12.5px;display:grid;gap:2px}
.pros li::marker{color:#22c55e}
.cons li::marker{color:#ef4444}
</style>
<form class="iq">
  <div class="iq-q">${escape(args.question)}</div>
  <div class="cards" id="cards" role="radiogroup"></div>
  ${allowNote ? '<input id="note" class="iq-input" maxlength="1000" placeholder="Optional note or constraint…">' : ''}
  <div class="iq-actions">
    <span class="iq-muted" id="picked">Select an approach to continue.</span>
    <button type="submit" class="iq-primary" id="submit" disabled>Choose approach</button>
  </div>
</form>
<script>
const options = ${json(options)};
const cardsEl = document.getElementById('cards'), submitBtn = document.getElementById('submit'), pickedEl = document.getElementById('picked');
let chosen = '';
options.forEach((opt) => {
  const card = document.createElement('button'); card.type = 'button'; card.className = 'card'; card.dataset.name = opt.name;
  const head = document.createElement('div'); head.className = 'head';
  const title = document.createElement('strong'); title.textContent = opt.name;
  const badges = document.createElement('div'); badges.className = 'badges';
  if (opt.recommended) { const b = document.createElement('span'); b.className = 'badge rec'; b.textContent = 'Recommended'; badges.append(b); }
  if (opt.effort) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = 'Effort: ' + opt.effort; badges.append(b); }
  if (opt.risk) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = 'Risk: ' + opt.risk; badges.append(b); }
  head.append(title, badges);
  const summary = document.createElement('div'); summary.className = 'iq-muted'; summary.textContent = opt.summary;
  card.append(head, summary);
  if (Array.isArray(opt.pros) && opt.pros.length) {
    const ul = document.createElement('ul'); ul.className = 'list pros';
    opt.pros.forEach((p) => { const li = document.createElement('li'); li.textContent = p; ul.append(li); });
    card.append(ul);
  }
  if (Array.isArray(opt.cons) && opt.cons.length) {
    const ul = document.createElement('ul'); ul.className = 'list cons';
    opt.cons.forEach((c) => { const li = document.createElement('li'); li.textContent = c; ul.append(li); });
    card.append(ul);
  }
  card.onclick = () => {
    chosen = opt.name;
    submitBtn.disabled = false;
    pickedEl.textContent = 'Selected: ' + opt.name;
    for (const el of cardsEl.children) el.setAttribute('aria-pressed', String(el.dataset.name === opt.name));
  };
  cardsEl.append(card);
});
document.querySelector('form').onsubmit = (e) => {
  e.preventDefault();
  if (!chosen) return;
  const noteEl = document.getElementById('note');
  const note = noteEl ? noteEl.value.trim() : '';
  basedcode.submit(note ? { choice: chosen, note } : { choice: chosen });
};
</script>`;
}

export function checklistHtml(args: Record<string, unknown>): string {
  const items = Array.isArray(args.items) ? args.items : [];
  const minSelected = typeof args.minSelected === 'number' ? Math.max(0, Math.floor(args.minSelected)) : 0;
  const allowNote = args.allowNote !== false;
  return `${baseStyle}<style>
.items{display:grid;gap:6px}
.item{display:flex;gap:10px;align-items:flex-start;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--surface);cursor:pointer}
.item:hover{border-color:var(--accent)}
.item input{margin-top:3px;accent-color:var(--accent)}
.item-body{display:grid;gap:2px;flex:1;min-width:0}
.item-top{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.tag{font-size:11px;padding:1px 6px;border-radius:999px;border:1px solid var(--border);color:var(--muted)}
.bulk{display:flex;gap:6px}
.bulk button{padding:4px 8px;font-size:12px}
</style>
<form class="iq">
  <div class="iq-actions">
    <span class="iq-q">${escape(args.question)}</span>
    <div class="bulk"><button type="button" id="all">All</button><button type="button" id="none">None</button></div>
  </div>
  <div class="items" id="items"></div>
  ${allowNote ? '<input id="note" class="iq-input" maxlength="1000" placeholder="Optional note…">' : ''}
  <div class="iq-actions">
    <span class="iq-muted" id="count"></span>
    <button type="submit" class="iq-primary" id="submit">Confirm selection</button>
  </div>
</form>
<script>
const items = ${json(items)}, minSelected = ${json(minSelected)};
const itemsEl = document.getElementById('items'), countEl = document.getElementById('count'), submitBtn = document.getElementById('submit');
const boxes = [];
function refresh() {
  const n = boxes.filter((b) => b.checked).length;
  countEl.textContent = n + ' of ' + boxes.length + ' selected' + (minSelected > 0 ? ' (min ' + minSelected + ')' : '');
  submitBtn.disabled = n < minSelected;
}
items.forEach((item, i) => {
  const row = document.createElement('label'); row.className = 'item';
  const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = item.checked !== false;
  cb.onchange = refresh;
  boxes.push(cb);
  const body = document.createElement('div'); body.className = 'item-body';
  const top = document.createElement('div'); top.className = 'item-top';
  const lbl = document.createElement('span'); lbl.textContent = item.label;
  top.append(lbl);
  if (item.tag) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = item.tag; top.append(t); }
  body.append(top);
  if (item.detail) { const d = document.createElement('div'); d.className = 'iq-muted'; d.textContent = item.detail; body.append(d); }
  row.append(cb, body);
  itemsEl.append(row);
});
document.getElementById('all').onclick = () => { boxes.forEach((b) => { b.checked = true; }); refresh(); };
document.getElementById('none').onclick = () => { boxes.forEach((b) => { b.checked = false; }); refresh(); };
document.querySelector('form').onsubmit = (e) => {
  e.preventDefault();
  const selected = [], unselected = [];
  items.forEach((item, i) => {
    const key = item.id || item.label;
    (boxes[i].checked ? selected : unselected).push(key);
  });
  if (selected.length < minSelected) return;
  const noteEl = document.getElementById('note');
  const note = noteEl ? noteEl.value.trim() : '';
  basedcode.submit(note ? { selected, unselected, note } : { selected, unselected });
};
refresh();
</script>`;
}
