// Deliberately small serializer for this repository's Python Markdown dialect.
// Untouched source blocks never pass through it (see SourceDocument below).
export function semantic(node) {
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'attrs') {
      const attrs = Object.fromEntries(Object.entries(value || {}).filter(([name]) => name !== 'sourceId'));
      if (Object.keys(attrs).length) out.attrs = attrs;
    } else if (Array.isArray(value)) out[key] = value.map(semantic);
    else out[key] = value;
  }
  return out;
}
export const fingerprint = node => JSON.stringify(semantic(node));

export function escapeText(text) {
  return String(text || '').replace(/\\/g, '\\\\').replace(/([`*_[\]$<>|!~])/g, '\\$1')
    .replace(/^(\s*)(#{1,6}|[-+])(?=\s|$)/gm, '$1\\$2')
    .replace(/^(\s*)(-{2,}|\+{4,}|:{3,})/gm, '$1\\$2')
    .replace(/^(\s*\d+)([.)])(?=\s)/gm, '$1\\$2');
}
const destination = value => String(value || '').replace(/\s/g, c => encodeURIComponent(c)).replace(/[()"<>]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const title = value => value ? ' "' + String(value).replace(/"/g, "'").replace(/\r?\n/g, ' ') + '"' : '';
function inlineContent(content = []) {
  const formatted = node => (node.marks || []).some(mark => ['bold', 'italic', 'strike'].includes(mark.type));
  // The site's lightweight parser cannot disambiguate touching star runs or an
  // italic opener directly after a word. Its fixed inline tag whitelist can.
  const needsTags = content.some((node, index) => index > 0 && ((formatted(node) && formatted(content[index - 1])) ||
    ((node.marks || []).some(mark => mark.type === 'italic') && /\S$/.test(content[index - 1].text || ''))));
  return content.map(node => inline(node, needsTags)).join('');
}
function inline(node, useTags = false) {
  if (node.type === 'hardBreak') return '  \n';
  if (node.type === 'inlineMath') return '$' + String(node.attrs?.tex || '') + '$';
  if (node.type === 'image') return '![' + escapeText(node.attrs?.alt || '') + '](' + destination(node.attrs?.src) + title(node.attrs?.title) + ')';
  if (node.type !== 'text') return inlineContent(node.content);
  const marks = node.marks || [];
  const code = marks.find(mark => mark.type === 'code');
  let value = escapeText(node.text);
  if (code) {
    const text = node.text || '';
    const longest = Math.max(0, ...(text.match(/`+/g) || []).map(s => s.length));
    const fence = '`'.repeat(longest + 1);
    // A padding space disambiguates a literal backtick at either edge. Add it
    // for existing edge spaces too, so CommonMark's one-space trim is lossless.
    const padding = /^`|`$/.test(text) || (/^ .+ $/s.test(text) && /[^ ]/.test(text)) ? ' ' : '';
    value = fence + padding + text + padding + fence;
  }
  const strong = marks.some(mark => mark.type === 'bold');
  const em = marks.some(mark => mark.type === 'italic');
  // Keep spaces outside emphasis delimiters: mdparse requires non-space edges.
  const wrap = delimiter => { value = value.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, a, b, c) => a + (b ? delimiter + b + delimiter : '') + c); };
  if (useTags) {
    if (em) value = '<em>' + value + '</em>';
    if (strong) value = '<strong>' + value + '</strong>';
    if (marks.some(mark => mark.type === 'strike')) value = '<del>' + value + '</del>';
  } else {
    if (strong && em) wrap('***'); else if (strong) wrap('**'); else if (em) wrap('*');
    if (marks.some(mark => mark.type === 'strike')) wrap('~~');
  }
  const link = marks.find(mark => mark.type === 'link');
  if (link) value = '[' + value + '](' + destination(link.attrs?.href) + title(link.attrs?.title) + ')';
  return value;
}
function list(node, options) {
  const start = Number(node.attrs?.start) || 1;
  return (node.content || []).map((item, index) => {
    const marker = node.type === 'orderedList' ? `${start + index}. ` : node.type === 'taskList' ? `- [${item.attrs?.checked ? 'x' : ' '}] ` : '- ';
    const content = (item.content || []).map(child => serializeNode(child, options)).join('\n');
    const lines = content.split('\n');
    return marker + (lines.shift() || '') + lines.map(line => '\n' + ' '.repeat(marker.length) + line).join('');
  }).join('\n');
}
export function serializeNode(node, options = {}) {
  const text = () => inlineContent(node.content);
  switch (node.type) {
    case 'paragraph': return text();
    case 'heading': return '#'.repeat(Math.max(1, Math.min(6, node.attrs?.level || 1))) + ' ' + text();
    case 'text': case 'inlineMath': case 'hardBreak': return inline(node);
    case 'image': {
      const width = node.attrs?.widthPercent;
      return inline(node) + (Number.isInteger(width) && width >= 20 && width <= 100 ? '{width=' + width + '%}' : '');
    }
    case 'columns': {
      const columns = node.content.map(col => col.content.map(child => serializeNode(child, options).trimEnd()).join('\n\n'));
      return '::: columns ' + node.attrs.ratio + '\n' + columns.join('\n\n|||\n\n') + '\n:::';
    }
    case 'horizontalRule': return '***'; // Safe in lesson documents: --- means a new slide.
    case 'stepBreak': return node.attrs?.raw || '--';
    case 'rawBlock': return node.attrs?.raw || '';
    case 'bulletList': case 'orderedList': case 'taskList': return list(node, options);
    case 'blockquote': return (node.content || []).map(child => serializeNode(child, options)).join('\n\n').split('\n').map(line => '> ' + line).join('\n');
    case 'codeBlock': {
      const body = (node.content || []).map(child => child.text || '').join('');
      const longest = Math.max(2, ...(body.match(/`+/g) || []).map(s => s.length));
      const fence = '`'.repeat(longest + 1);
      return fence + (node.attrs?.language || '') + '\n' + body + '\n' + fence;
    }
    case 'table': {
      const rows = node.content || [];
      if (!rows.length) return '';
      // Markdown pipe tables cannot express spans, moved headers or multiple
      // paragraphs. Only opt into the extended representation when necessary.
      if (rows.some((row, y) => (row.content || []).some((cell, x) =>
        cell.attrs?.colspan > 1 || cell.attrs?.rowspan > 1 || cell.content?.length > 1 ||
        (cell.type === 'tableHeader') !== (y === 0) ||
        (cell.attrs?.textAlign && cell.attrs.textAlign !== rows[0].content?.[x]?.attrs?.textAlign)))) {
        const lines = rows.map(row => JSON.stringify((row.content || []).map(cell => [
          cell.attrs?.colspan || 1, cell.attrs?.rowspan || 1, cell.type === 'tableHeader',
          cell.attrs?.textAlign || null, (cell.content || []).map(child => serializeNode(child, options)),
        ])));
        return '::: gridtable\n' + lines.join('\n') + '\n:::';
      }
      const width = Math.max(...rows.map(row => row.content?.length || 0));
      const row = cells => '| ' + Array.from({ length: width }, (_, index) => (cells[index]?.content || []).map(child => serializeNode(child, options)).join('<br>').replace(/\r?\n/g, '<br>')).join(' | ') + ' |';
      const separator = '| ' + Array.from({ length: width }, (_, index) => ({ left: ':---', right: '---:', center: ':---:' }[rows[0].content?.[index]?.attrs?.textAlign] || '---')).join(' | ') + ' |';
      return [row(rows[0].content || []), separator, ...rows.slice(1).map(r => row(r.content || []))].join('\n');
    }
    default: throw new Error('无法保存的编辑节点：' + node.type);
  }
}

export class SourceDocument {
  constructor(source, parsed, loadedNodes) {
    this.original = source;
    this.tail = parsed.tail || '';
    this.nodes = new Map();
    this.initial = JSON.stringify(loadedNodes.map(semantic));
    parsed.blocks.forEach((block, index) => {
      const loaded = loadedNodes[index];
      if (!loaded) return;
      this.nodes.set(block.id, { ...block, signature: fingerprint(loaded), previous: index ? parsed.blocks[index - 1].id : null });
    });
  }
  get(nodes, options = {}) {
    if (JSON.stringify(nodes.map(semantic)) === this.initial) return this.original;
    let result = '', previous = null, previousSame = false;
    nodes.forEach((node, index) => {
      const id = node.attrs?.sourceId;
      const source = id && this.nodes.get(id);
      const same = source && source.signature === fingerprint(node);
      const body = same ? source.raw : serializeNode(node, options);
      const adjacent = source && source.previous === previous;
      let gap = adjacent ? source.before : '';
      // An empty original gap is meaningful too (e.g. consecutive headings).
      // Only normalize a boundary when one of its blocks/order has changed.
      if (index && !gap && !(adjacent && same && previousSame)) {
        const trailing = (result.match(/(?:\r?\n)*$/) || [''])[0].replace(/\r/g, '').length;
        const leading = (body.match(/^(?:\r?\n)*/) || [''])[0].replace(/\r/g, '').length;
        gap = '\n'.repeat(Math.max(0, 2 - trailing - leading));
      }
      // A changed preceding block might have lost the old terminal newline.
      if (index && gap && !/\n$/.test(result) && !/^\r?\n\r?\n/.test(gap)) gap = '\n' + gap;
      result += gap + body;
      previous = id || null;
      previousSame = same;
    });
    if (this.tail) result += this.tail;
    return result;
  }
}
