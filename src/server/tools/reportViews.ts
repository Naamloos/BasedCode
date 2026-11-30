/**
 * Structured report boards: render_review, render_findings, render_timeline and render_matrix. The model sends
 * data, not HTML; everything is escaped here, so these views run no agent-authored script. Follow-up buttons use
 * the inline UI bridge's data-prompt.
 */

export const reportToolNames = ['render_review', 'render_findings', 'render_timeline', 'render_matrix'] as const;

const escape = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

type Item = Record<string, unknown>;
const list = (value: unknown): Item[] =>
  Array.isArray(value) ? value.filter((item): item is Item => Boolean(item) && typeof item === 'object') : [];
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map((item) => String(item)) : []);
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : '');

const tones: Record<string, string> = {
  critical: '#dc2626', blocker: '#dc2626', high: '#ea580c', major: '#ea580c', request_changes: '#dc2626',
  medium: '#d97706', minor: '#ca8a04', comment: '#d97706',
  low: '#2563eb', nit: '#64748b', info: '#64748b', note: '#64748b',
  praise: '#16a34a', approve: '#16a34a', fix: '#16a34a', deploy: '#7c3aed', incident: '#dc2626', commit: '#2563eb',
};
const tone = (key: string) => tones[key] ?? 'var(--muted)';
const badge = (key: string, label = key.replace(/_/g, ' ')) =>
  key ? `<span class="badge" style="--tone:${tone(key)}">${escape(label)}</span>` : '';

const style = `<style>
.rb{display:grid;gap:12px;font-size:13px;line-height:1.45}
.rb-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.rb-head h3{margin:0;font-size:15px}
.rb-muted{color:var(--muted);font-size:12px}
.rb-summary{margin:0}
.counts{display:flex;gap:6px;flex-wrap:wrap}
.badge{display:inline-block;font-size:11px;font-weight:600;padding:1px 7px;border-radius:999px;border:1px solid var(--tone);color:var(--tone);text-transform:capitalize;white-space:nowrap}
.cards{display:grid;gap:8px}
.card{display:grid;gap:6px;padding:10px 12px;border:1px solid var(--border);border-left:3px solid var(--tone,var(--border));border-radius:6px;background:var(--surface)}
.card-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.card-top strong{flex:1;min-width:120px}
.loc{font:12px ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--muted)}
.body{margin:0;white-space:pre-wrap}
pre{margin:0;padding:8px 10px;border-radius:6px;border:1px solid var(--border);background:var(--bg,transparent);font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-x:auto;white-space:pre}
.fix{border-left:2px solid #16a34a;padding-left:8px}
.go{justify-self:start;padding:3px 10px;font-size:12px}
.tl{display:grid;gap:0;margin:0;padding:0;list-style:none}
.tl li{display:grid;grid-template-columns:110px 14px 1fr;gap:10px}
.tl .when{text-align:right;font-size:12px;color:var(--muted);padding-top:2px}
.tl .rail{position:relative}
.tl .rail::before{content:'';position:absolute;left:6px;top:0;bottom:0;width:2px;background:var(--border)}
.tl .dot{position:absolute;left:1px;top:5px;width:12px;height:12px;border-radius:50%;background:var(--tone)}
.tl .ev{padding-bottom:14px;display:grid;gap:3px}
table{border-collapse:collapse;width:100%;font-size:12.5px}
th,td{border:1px solid var(--border);padding:6px 8px;text-align:left;vertical-align:top}
th{background:var(--surface)}
th.hl,td.hl{box-shadow:inset 0 0 0 9999px color-mix(in srgb,var(--accent) 12%,transparent)}
.wrap{overflow-x:auto}
</style>`;

function frame(title: unknown, aside: string, body: string, summary?: unknown): string {
  return `${style}<div class="rb"><div class="rb-head"><h3>${escape(title)}</h3>${aside}</div>${
    text(summary) ? `<p class="rb-summary">${escape(summary)}</p>` : ''
  }${body}</div>`;
}

function counts(items: Item[], field: string, order: string[]): string {
  const tally = new Map<string, number>();
  for (const item of items) tally.set(String(item[field] ?? ''), (tally.get(String(item[field] ?? '')) ?? 0) + 1);
  return `<div class="counts">${order
    .filter((key) => tally.get(key))
    .map((key) => badge(key, `${tally.get(key)} ${key}`))
    .join('')}</div>`;
}

function location(item: Item): string {
  const path = text(item.path) || text(item.location);
  if (!path) return '';
  return typeof item.line === 'number' ? `${path}:${item.line}` : path;
}

const reviewOrder = ['blocker', 'major', 'minor', 'nit', 'praise'];
function reviewHtml(args: Item): string {
  const comments = list(args.comments).sort(
    (a, b) => reviewOrder.indexOf(String(a.severity)) - reviewOrder.indexOf(String(b.severity)),
  );
  const verdict = String(args.verdict ?? '');
  const cards = comments.map((comment) => {
    const severity = String(comment.severity ?? '');
    const where = location(comment);
    const suggestion = text(comment.suggestion);
    const prompt = `Address the review comment "${String(comment.title ?? '')}"${where ? ` at ${where}` : ''}.`;
    return `<div class="card" style="--tone:${tone(severity)}"><div class="card-top">${badge(severity)}<strong>${escape(comment.title)}</strong>${
      where ? `<span class="loc">${escape(where)}</span>` : ''
    }</div>${text(comment.body) ? `<p class="body">${escape(comment.body)}</p>` : ''}${
      suggestion ? `<pre>${escape(suggestion)}</pre>` : ''
    }${severity === 'praise' ? '' : `<button type="button" class="go" data-prompt="${escape(prompt)}">Fix this</button>`}</div>`;
  });
  return frame(
    args.title,
    `${badge(verdict)}${counts(comments, 'severity', reviewOrder)}`,
    `<div class="cards">${cards.join('') || '<span class="rb-muted">No comments.</span>'}</div>`,
    args.summary,
  );
}

const findingOrder = ['critical', 'high', 'medium', 'low', 'info'];
function findingsHtml(args: Item): string {
  const findings = list(args.findings).sort(
    (a, b) => findingOrder.indexOf(String(a.severity)) - findingOrder.indexOf(String(b.severity)),
  );
  const cards = findings.map((finding) => {
    const severity = String(finding.severity ?? '');
    const where = location(finding);
    const prompt = `Fix the finding "${String(finding.title ?? '')}"${where ? ` at ${where}` : ''}.`;
    return `<div class="card" style="--tone:${tone(severity)}"><div class="card-top">${badge(severity)}<strong>${escape(finding.title)}</strong>${
      text(finding.category) ? `<span class="rb-muted">${escape(finding.category)}</span>` : ''
    }</div>${where ? `<span class="loc">${escape(where)}</span>` : ''}${
      text(finding.detail) ? `<p class="body">${escape(finding.detail)}</p>` : ''
    }${text(finding.evidence) ? `<pre>${escape(finding.evidence)}</pre>` : ''}${
      text(finding.fix) ? `<p class="body fix">${escape(finding.fix)}</p>` : ''
    }${severity === 'info' ? '' : `<button type="button" class="go" data-prompt="${escape(prompt)}">Fix this</button>`}</div>`;
  });
  return frame(
    args.title,
    counts(findings, 'severity', findingOrder),
    `<div class="cards">${cards.join('') || '<span class="rb-muted">Nothing found.</span>'}</div>`,
    args.summary,
  );
}

function timelineHtml(args: Item): string {
  const events = list(args.events).map((event) => {
    const kind = String(event.kind ?? 'note');
    return `<li style="--tone:${tone(kind)}"><span class="when">${escape(event.when)}</span><span class="rail"><span class="dot"></span></span><div class="ev"><div class="card-top"><strong>${escape(event.title)}</strong>${badge(kind)}${
      text(event.ref) ? `<span class="loc">${escape(event.ref)}</span>` : ''
    }</div>${text(event.detail) ? `<p class="body rb-muted">${escape(event.detail)}</p>` : ''}</div></li>`;
  });
  return frame(args.title, '', `<ol class="tl">${events.join('')}</ol>`, args.summary);
}

function matrixHtml(args: Item): string {
  const columns = strings(args.columns);
  const highlight = text(args.highlight);
  const cls = (column: string) => (column === highlight ? ' class="hl"' : '');
  const head = `<tr><th></th>${columns.map((column) => `<th${cls(column)}>${escape(column)}</th>`).join('')}</tr>`;
  const rows = list(args.rows).map((row) => {
    const cells = strings(row.cells);
    return `<tr><th>${escape(row.label)}${text(row.note) ? `<div class="rb-muted">${escape(row.note)}</div>` : ''}</th>${columns
      .map((column, index) => `<td${cls(column)}>${escape(cells[index] ?? '')}</td>`)
      .join('')}</tr>`;
  });
  return frame(
    args.title,
    highlight ? badge('approve', `Pick: ${highlight}`) : '',
    `<div class="wrap"><table><thead>${head}</thead><tbody>${rows.join('')}</tbody></table></div>`,
    args.summary,
  );
}

/** The HTML fragment for a report tool, or undefined when the name is not one. */
export function reportHtml(name: string, args: Record<string, unknown>): string | undefined {
  if (name === 'render_review') return reviewHtml(args);
  if (name === 'render_findings') return findingsHtml(args);
  if (name === 'render_timeline') return timelineHtml(args);
  if (name === 'render_matrix') return matrixHtml(args);
  return undefined;
}
