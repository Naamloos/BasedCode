import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { DefineTool, ToolContext, ToolDefinition } from './definitions.js';
import { fontNamePattern, hexColorPattern } from './designPickers.js';
import { libraryUsage, widgetLibraryNames } from './widgetLibraries.js';

/** Shared by render_ui and query_ui: chat attachments a widget may load (e.g. a .wasm engine or a game data file). */
export const filesField = z
  .array(z.string().uuid())
  .max(20)
  .optional()
  .describe(
    'Attachment ids from this chat the widget may load. They appear as basedcode.files["name.ext"] = URL; use fetch(url), WebAssembly.instantiateStreaming(fetch(url)) or <script src>. Only files the user attached to this chat work.',
  );

/** Shared by render_ui and query_ui. */
export const librariesField = z
  .array(z.enum(widgetLibraryNames))
  .max(widgetLibraryNames.length)
  .optional()
  .describe(`Bundled libraries to load (served locally, loaded before your code runs):\n${libraryUsage()}`);

const pending = new Map<string, { answer: (value: unknown) => void }>();

const choiceOptions = z.array(z.string().trim().min(1).max(300)).min(2).max(30);

const asyncQuestions = new Map<string, { id: string; close: () => void }>();

export function answerAsyncQuery(
  runId: string,
  queryId: string,
  value: unknown,
  deliver: (answer: string) => void,
): string {
  const question = asyncQuestions.get(runId);
  if (question?.id !== queryId) throw new Error('This question is no longer active.');
  const answer = z.string().trim().min(1).max(20000).parse(value);
  deliver(answer);
  question.close();
  return answer;
}

export function answerQuery(queryId: string, value: unknown): void {
  const query = pending.get(queryId);
  if (!query) throw new Error('This query is no longer active.');
  query.answer(value);
}

export function createQueryTools(context: ToolContext, definition: DefineTool): ToolDefinition[] {
  const wait = (
    validate: (value: unknown) => unknown,
    progress: (result: unknown) => void,
  ): Promise<unknown> => new Promise((resolve, reject) => {
    const queryId = randomUUID();
    const cleanup = () => {
      pending.delete(queryId);
      context.signal.removeEventListener('abort', abort);
    };
    const abort = () => { cleanup(); reject(new Error('Query cancelled.')); };
    pending.set(queryId, { answer: (value) => {
      const answer = validate(value);
      cleanup();
      resolve({ answer });
    } });
    context.signal.addEventListener('abort', abort, { once: true });
    if (context.signal.aborted) { abort(); return; }
    progress({ queryId });
  });
  const question = z.string().min(1).max(1000);
  return [
    definition('query_async', 'Ask a text or multiple-choice question and continue independent work. Options are suggestions and the user may type a custom answer. One pending question per run. The answer arrives as steering. Requires a provider that accepts live steering. Use query_text when work depends on the answer.',
      { question, options: choiceOptions.optional() },
      async () => {
        const { run, signal, canSteer } = context;
        signal.throwIfAborted();
        if (!canSteer?.()) throw new Error('Live steering is unavailable. Use query_text to wait for an answer.');
        if (asyncQuestions.has(run.id)) throw new Error('This run already has a pending question.');
        const queryId = randomUUID();
        const close = () => {
          asyncQuestions.delete(run.id);
          signal.removeEventListener('abort', close);
        };
        asyncQuestions.set(run.id, { id: queryId, close });
        signal.addEventListener('abort', close, { once: true });
        return { queryId };
      }),
    definition('query_text', 'Ask an in-chat text question and wait for the answer. The answered query stays visible and inactive.',
      { question, placeholder: z.string().max(300).optional() },
      async (_args, progress) => wait(value => z.string().trim().min(1).max(20000).parse(value), progress)),
    definition('query_yes_no', 'Ask an in-chat yes/no question and wait for a boolean answer.',
      { question },
      async (_args, progress) => wait(value => z.boolean().parse(value), progress)),
    definition('query_choice', 'Ask an in-chat multiple choice question. Users can select one option or enter a custom answer.',
      { question, options: z.array(z.string().min(1).max(300)).min(2).max(30) },
      async (_args, progress) => wait(value => z.string().trim().min(1).max(20000).parse(value), progress)),
    definition('query_preview', 'Ask a multiple choice question with a live preview: the option the user selects is rendered in your small HTML/CSS/JS preview, and they confirm with Submit. In preview, register basedcode.onPreview((value, option) => { ... }) and update the DOM; value is the option\'s value (or its label), option is {label, value, index, custom}. Typed custom answers are previewed too (custom: true, value = text). No network access. Returns the chosen label or the custom text.',
      {
        question,
        options: z.array(z.object({
          label: z.string().min(1).max(300),
          value: z.unknown().optional().describe('JSON data passed to the preview, e.g. {"accent":"#e11d48","layout":"grid"}. Defaults to the label.'),
        })).min(2).max(30),
        preview: z.string().min(1).max(100000).describe('HTML with <style> and <script> rendered under the options. Keep it small; it must call basedcode.onPreview.'),
        libraries: librariesField,
      },
      async (_args, progress) => wait(value => z.string().trim().min(1).max(20000).parse(value), progress)),
    definition('query_slider', 'Ask for a number using an in-chat slider and wait for submission.',
      { question, min: z.number().finite(), max: z.number().finite(), step: z.number().positive().finite().optional(), value: z.number().finite().optional() },
      async ({ min, max, step = 1, value }, progress) => {
        if (max <= min || (value !== undefined && (value < min || value > max))) throw new Error('Invalid slider range or initial value.');
        return wait(input => {
          const answer = z.number().finite().min(min).max(max).parse(input);
          const units = (answer - min) / step;
          if (Math.abs(units - Math.round(units)) > 1e-7) throw new Error('Answer does not match the slider step.');
          return answer;
        }, progress);
      }),
    definition('query_color', 'Ask the user to pick a color with an in-chat color picker (color wheel, hex input, your suggested swatches and a contrast preview). Returns a lowercase hex color like "#6366f1".',
      {
        question,
        suggestions: z.array(z.string().regex(hexColorPattern)).max(16).optional().describe('Hex colors to offer as swatches, e.g. a few palette options.'),
        value: z.string().regex(hexColorPattern).optional().describe('Initially selected hex color.'),
      },
      async (_args, progress) => wait(value => z.string().regex(hexColorPattern).parse(value).toLowerCase(), progress)),
    definition('query_font', 'Ask the user to pick a Google Font with an in-chat font picker that previews each font live. It lists popular Google Fonts by category and lets the user type any other Google Font name. Returns the font family name, e.g. "Inter".',
      {
        question,
        fonts: z.array(z.string().regex(fontNamePattern)).max(30).optional().describe('Google Font family names to list first as suggestions.'),
        sampleText: z.string().max(120).optional().describe('Preview text, e.g. the site name or a sample heading.'),
      },
      async (_args, progress) => wait(value => z.string().regex(fontNamePattern).parse(value), progress)),
    definition('query_radius', 'Ask the user how rounded corners should be, with an in-chat slider, presets and a live preview on a card, button and input. Returns a number of pixels (0-48) or "pill".',
      { question, value: z.number().int().min(0).max(48).optional().describe('Initial radius in pixels.') },
      async (_args, progress) => wait(value => z.union([z.literal('pill'), z.number().int().min(0).max(48)]).parse(value), progress)),
    definition('query_palette', 'Ask the user to pick a full color palette in one go: one color per role (e.g. background, surface, text, accent), with optional presets and a live preview with contrast ratio. Returns {colors: {role: hex}, preset?: name}; preset is set when the user kept a preset unchanged.',
      {
        question,
        roles: z.array(z.string().min(1).max(40)).min(2).max(8).optional().describe('Color roles, in order. Defaults to background, surface, text, accent. The preview reads role 1 as background, 2 surface, 3 text, 4 accent.'),
        presets: z.array(z.object({
          name: z.string().min(1).max(60),
          colors: z.array(z.string().regex(hexColorPattern)).min(2).max(8).describe('One hex color per role, in role order.'),
        })).max(8).optional(),
      },
      async ({ roles, presets }, progress) => {
        const count = roles?.length ?? 4;
        if (presets?.some((preset) => preset.colors.length !== count)) throw new Error('Each preset needs exactly one color per role.');
        return wait(value => z.object({
          colors: z.record(z.string(), z.string().regex(hexColorPattern)),
          preset: z.string().max(60).optional(),
        }).parse(value), progress);
      }),
    definition('query_quiz', 'Quiz the user with a multiple choice question, optionally about a code snippet. With correctIndex the widget reveals right/wrong and your explanation before the user continues; with askConfidence it also asks how sure they were. Returns {choice, index, correct?, confidence?}. Use it to check understanding, not to make decisions (use query_choice for that).',
      {
        question,
        options: z.array(z.string().min(1).max(500)).min(2).max(8),
        code: z.string().max(8000).optional().describe('Snippet shown above the options.'),
        language: z.string().max(40).optional(),
        correctIndex: z.number().int().min(0).max(7).optional().describe('Zero-based index of the right answer. Omit for opinion questions.'),
        explanation: z.string().max(2000).optional().describe('Shown after the answer is checked.'),
        askConfidence: z.boolean().optional(),
      },
      async ({ options, correctIndex }, progress) => {
        if (correctIndex !== undefined && correctIndex >= options.length) throw new Error('correctIndex is outside the options.');
        return wait(value => z.object({
          choice: z.string(),
          index: z.number().int().min(0).max(options.length - 1),
          correct: z.boolean().optional(),
          confidence: z.enum(['low', 'medium', 'high']).optional(),
        }).parse(value), progress);
      }),
    definition('query_code', 'Ask the user to write or fix code in an in-chat editor (monospace, Tab indents, optional starter code, reset and a hint they can reveal). Returns {code, usedHint}. Good for exercises, kata and "you try it" moments; review what they wrote before moving on.',
      {
        question,
        starter: z.string().max(20000).optional().describe('Code the editor starts with, e.g. a broken function to fix.'),
        language: z.string().max(40).optional(),
        hint: z.string().max(2000).optional(),
        placeholder: z.string().max(200).optional(),
      },
      async (_args, progress) => wait(value => z.object({ code: z.string().min(1).max(50000), usedHint: z.boolean() }).parse(value), progress)),
    definition('query_tradeoffs', 'Let the user pick between approaches shown as side-by-side cards with summary, pros, cons, effort, risk and an optional recommended badge, plus an optional note. Returns {choice, note?} with the chosen option name. Use it for design and architecture decisions instead of a wall of text.',
      {
        question,
        options: z.array(z.object({
          name: z.string().min(1).max(80),
          summary: z.string().min(1).max(500),
          pros: z.array(z.string().min(1).max(200)).max(6).optional(),
          cons: z.array(z.string().min(1).max(200)).max(6).optional(),
          effort: z.enum(['low', 'medium', 'high']).optional(),
          risk: z.enum(['low', 'medium', 'high']).optional(),
          recommended: z.boolean().optional(),
        })).min(2).max(5),
        allowNote: z.boolean().optional().describe('Show a free-text note field. Default true.'),
      },
      async ({ options }, progress) => {
        const names = options.map((option) => option.name);
        if (new Set(names).size !== names.length) throw new Error('Option names must be unique.');
        return wait(value => z.object({
          choice: z.string().refine((choice) => names.includes(choice), 'Unknown option.'),
          note: z.string().max(1000).optional(),
        }).parse(value), progress);
      }),
    definition('query_checklist', 'Ask the user to confirm a set of items with checkboxes (scope of a change, steps to run, findings to fix, files to migrate). Each item can carry a detail line and a tag. Returns {selected, unselected, note?} as item ids (or labels when no id).',
      {
        question,
        items: z.array(z.object({
          id: z.string().min(1).max(100).optional(),
          label: z.string().min(1).max(300),
          detail: z.string().max(500).optional(),
          tag: z.string().max(40).optional().describe('Short label such as "high", "breaking" or a file area.'),
          checked: z.boolean().optional().describe('Initially checked. Default true.'),
        })).min(1).max(40),
        minSelected: z.number().int().min(0).max(40).optional(),
        allowNote: z.boolean().optional().describe('Show a free-text note field. Default true.'),
      },
      async ({ items, minSelected = 0 }, progress) => {
        const keys = items.map((item) => item.id ?? item.label);
        if (new Set(keys).size !== keys.length) throw new Error('Item ids (or labels) must be unique.');
        if (minSelected > items.length) throw new Error('minSelected is larger than the number of items.');
        const key = z.string().refine((value) => keys.includes(value), 'Unknown item.');
        return wait(value => z.object({
          selected: z.array(key).min(minSelected),
          unselected: z.array(key),
          note: z.string().max(1000).optional(),
        }).parse(value), progress);
      }),
    definition('query_ui', 'Show a custom sandboxed HTML/CSS/JS query and wait for a JSON result. Call basedcode.submit(value) from your JavaScript function after user interaction. No network access. The view becomes inactive after submission.',
      { title: z.string().min(1).max(120), html: z.string().min(1).max(200000), libraries: librariesField, files: filesField },
      async (_args, progress) => wait(value => {
        const encoded = JSON.stringify(value);
        if (encoded === undefined || encoded.length > 20000) throw new Error('Submit a JSON result of at most 20000 characters.');
        return JSON.parse(encoded) as unknown;
      }, progress)),
  ];
}
