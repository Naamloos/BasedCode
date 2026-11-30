import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import type { DefineTool, ToolContext, ToolServices } from './definitions.js';
import { reportHtml } from './reportViews.js';
import { createVisualTools } from './visualTools.js';

const definition: DefineTool = (name, description, shape, handler) => ({
  name, description, shape,
  execute: async input => handler(z.object(shape).parse(input), () => {}),
});
const suggest = createVisualTools({} as ToolContext, {} as ToolServices, definition)
  .find(tool => tool.name === 'suggest_prompts')!;
const item = (label: string, action = 'send') => ({ label, prompt: `Do ${label}`, action });

test('suggest_prompts accepts 1 to 3 labelled send or draft suggestions', async () => {
  assert.deepEqual(await suggest.execute({ suggestions: [item('Run tests'), item('Edit', 'draft')] }), { suggested: 2 });
  await assert.rejects(suggest.execute({ suggestions: [] }));
  await assert.rejects(suggest.execute({ suggestions: [item('a'), item('b'), item('c'), item('d')] }));
  await assert.rejects(suggest.execute({ suggestions: [item('x'.repeat(61))] }));
  await assert.rejects(suggest.execute({ suggestions: [item('Go', 'run')] }));
  await assert.rejects(suggest.execute({ suggestions: [{ label: 'Go', prompt: '  ', action: 'send' }] }));
  await assert.rejects(suggest.execute({ suggestions: [item('Run tests'), item('run TESTS')] }), /different label/);
});

test('render_matrix needs one cell per column and a known highlight', async () => {
  const matrix = createVisualTools({} as ToolContext, {} as ToolServices, definition).find(tool => tool.name === 'render_matrix')!;
  const base = { title: 'Compare', columns: ['A', 'B'] };
  assert.deepEqual(await matrix.execute({ ...base, rows: [{ label: 'Speed', cells: ['fast', 'slow'] }], highlight: 'A' }), { rendered: true, title: 'Compare' });
  await assert.rejects(matrix.execute({ ...base, rows: [{ label: 'Speed', cells: ['fast'] }] }), /one cell per column/);
  await assert.rejects(matrix.execute({ ...base, rows: [{ label: 'Speed', cells: ['a', 'b'] }], highlight: 'C' }), /highlight/);
});

test('report boards escape all model data and sort by severity', () => {
  const evil = '<script>bad()</script>';
  const review = reportHtml('render_review', {
    title: evil, verdict: 'request_changes',
    comments: [{ severity: 'nit', title: 'Nit' }, { severity: 'blocker', title: evil, path: 'a.ts', line: 3 }],
  })!;
  assert.ok(!review.includes('<script>bad'));
  assert.ok(review.indexOf('&lt;script&gt;bad()&lt;/script&gt;</strong>') < review.indexOf('Nit</strong>'));
  assert.ok(review.includes('a.ts:3'));
  assert.ok(review.includes('data-prompt='));
  for (const [name, args] of [
    ['render_findings', { title: 't', findings: [{ severity: 'high', title: evil, evidence: evil }] }],
    ['render_timeline', { title: 't', events: [{ when: evil, title: evil, kind: 'deploy' }] }],
    ['render_matrix', { title: 't', columns: [evil], rows: [{ label: evil, cells: [evil] }] }],
  ] as const) assert.ok(!reportHtml(name, args as Record<string, unknown>)!.includes('<script>bad'), name);
  assert.equal(reportHtml('render_ui', {}), undefined);
});
