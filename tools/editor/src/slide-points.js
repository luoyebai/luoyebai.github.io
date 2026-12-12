import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';

// Offsets below are ProseMirror positions within one paragraph. Mask inline
// objects, code and links without changing their UTF-16 length, then cut the
// original fragment so that marks and formulas survive the conversion.
const pairs = new Map(['（）', '()', '「」', '『』', '“”', '‘’', '《》', '【】', '[]', '""'].map(pair => [...pair]));
const terminal = /[。！？；]/;

export function pointRanges(selection) {
  const { $from, $to } = selection;
  if ($from.depth !== 1 || !$from.sameParent($to) || $from.parent.type.name !== 'paragraph') return [];
  let text = '';
  $from.parent.forEach(child => {
    if (child.type.name === 'hardBreak') text += '\n';
    else if (child.isText && !child.marks.some(m => ['code', 'link'].includes(m.type.name))) text += child.text;
    else text += '\uFFFC'.repeat(child.nodeSize);
  });
  const ranges = [], stack = [];
  let start = 0;
  function cut(end) {
    const segment = text.slice(start, end);
    const from = start + segment.length - segment.trimStart().length;
    const to = start + segment.trimEnd().length;
    if (from < to) ranges.push([from, to]);
    start = end;
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === stack.at(-1)) stack.pop();
    else if (pairs.has(ch)) stack.push(pairs.get(ch));
    else if (!stack.length && (ch === '\n' || (terminal.test(ch) && !terminal.test(text[i + 1])))) cut(i + 1);
  }
  cut(text.length);
  return ranges;
}

export function splitPoints(editor) {
  const { state, view, schema } = editor;
  const ranges = pointRanges(state.selection);
  if (ranges.length < 2) return false;
  const { $from } = state.selection;
  const items = ranges.map(([start, end]) => {
    const content = $from.parent.content.cut(start, end);
    return schema.nodes.listItem.createChecked(null, schema.nodes.paragraph.createChecked(null, content));
  });
  const list = schema.nodes.bulletList.createChecked({ sourceId: $from.parent.attrs.sourceId }, items);
  const start = $from.before();
  const tr = closeHistory(state.tr).replaceWith(start, $from.after(), list);
  tr.setSelection(TextSelection.near(tr.doc.resolve(start + 1)));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}
