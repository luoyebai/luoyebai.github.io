import { joinTextblockBackward } from '@tiptap/pm/commands';
import { TextSelection } from '@tiptap/pm/state';

const listTypes = new Set(['bulletList', 'orderedList', 'taskList']);

// ListKeymap moves the following paragraph into the last list item before
// joining it. Our Markdown schema permits only one paragraph per item, so
// that intermediate document is invalid. Join the textblocks in one step.
export function handleListBoundaryBackspace(view, event) {
  if (event.key !== 'Backspace' || event.ctrlKey || event.metaKey || event.altKey ||
      event.isComposing || event.keyCode === 229 || view.composing) return false;

  const { selection, doc } = view.state;
  if (!(selection instanceof TextSelection) || !selection.empty) return false;
  const { $from } = selection;
  if (!$from.depth || !$from.parent.isTextblock || $from.parent.type.spec.code || $from.parentOffset !== 0) return false;
  // Let isolated containers (notably table cells) keep their own key handling.
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.spec.isolating) return false;
  }
  const previous = doc.resolve($from.before()).nodeBefore;
  if (!previous || !listTypes.has(previous.type.name)) return false;
  if (!joinTextblockBackward(view.state, view.dispatch, view)) return false;
  event.preventDefault();
  return true;
}
