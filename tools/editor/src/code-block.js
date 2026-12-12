import CodeBlock from '@tiptap/extension-code-block';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// These tables mirror tools/highlight.py. The parity test checks all published
// fenced code and language fixtures against the Python renderer.

const ALIASES = {
  "py": "python",
  "python3": "python",
  "c++": "cpp",
  "cc": "cpp",
  "cxx": "cpp",
  "hpp": "cpp",
  "h": "cpp",
  "js": "javascript",
  "jsx": "javascript",
  "mjs": "javascript",
  "cjs": "javascript",
  "ts": "typescript",
  "tsx": "typescript",
  "sh": "bash",
  "shell": "bash",
  "zsh": "bash",
  "console": "bash",
  "ps1": "powershell",
  "yml": "yaml",
  "rs": "rust",
  "golang": "go",
  "mlx": "matlab",
  "dockerfile": "docker",
  "docker": "docker",
  "make": "makefile",
  "mk": "makefile",
  "jsonc": "json",
  "htm": "html",
  "xml": "html",
  "svg": "html",
  "text": "plain",
  "txt": "plain",
  "": "plain",
  "none": "plain"
};

const KEYWORDS = {
  "python": "False None True and as assert async await break class continue def del elif else\n        except finally for from global if import in is lambda nonlocal not or pass raise return\n        try while with yield match case self cls",
  "cpp": "alignas alignof auto bool break case catch char class const constexpr continue\n        decltype default delete do double else enum explicit export extern false float for friend\n        goto if inline int long mutable namespace new noexcept nullptr operator private protected\n        public register return short signed sizeof static static_cast struct switch template this\n        throw true try typedef typename union unsigned using virtual void volatile while\n        override final const_cast dynamic_cast reinterpret_cast consteval constinit concept requires\n        co_await co_return co_yield char8_t char16_t char32_t wchar_t",
  "rust": "as async await break const continue crate dyn else enum extern false fn for if impl\n        in let loop match mod move mut pub ref return self Self static struct super trait true type\n        unsafe use where while union macro_rules",
  "javascript": "async await break case catch class const continue debugger default delete do\n        else export extends finally for function if import in instanceof let new return static\n        super switch this throw try typeof var void while with yield of get set",
  "typescript": "abstract any as asserts async await bigint boolean break case catch class const\n        constructor continue declare default delete do else enum export extends finally for from\n        function get if implements import in infer instanceof interface is keyof let module\n        namespace never new null number object of package private protected public readonly require\n        return satisfies set static string super switch symbol this throw try type typeof undefined\n        unique unknown var void while yield",
  "go": "break case chan const continue default defer else fallthrough for func go goto if\n        import interface map package range return select struct switch type var",
  "bash": "if then else elif fi for while until do done case esac function in select time\n        return break continue local export readonly declare unset shift trap set eval exec source",
  "yaml": "true false null yes no on off",
  "toml": "true false",
  "json": "true false null",
  "sql": "select from where group by order having limit offset insert into values update set\n        delete create table index view join left right inner outer on as and or not null distinct\n        count sum avg min max union all case when then else end primary key foreign references",
  "matlab": "function end if elseif else switch case otherwise for while break continue return\n        try catch global persistent classdef properties methods events enumeration parfor spmd",
  "cmake": "if elseif else endif foreach endforeach while endwhile function endfunction macro\n        endmacro set unset list include add_executable add_library target_link_libraries\n        find_package project cmake_minimum_required option message return",
  "docker": "FROM RUN CMD LABEL MAINTAINER EXPOSE ENV ADD COPY ENTRYPOINT VOLUME USER WORKDIR\n        ARG ONBUILD STOPSIGNAL HEALTHCHECK SHELL AS",
  "makefile": "ifeq ifneq ifdef ifndef else endif include export unexport define endef\n        override vpath",
  "plain": ""
};

const BUILTINS = {
  "python": "abs all any ascii bin bool bytearray bytes callable chr classmethod compile\n        complex delattr dict dir divmod enumerate eval exec filter float format frozenset getattr\n        globals hasattr hash help hex id input int isinstance issubclass iter len list locals map\n        max memoryview min next object oct open ord pow print property range repr reversed round\n        set setattr slice sorted staticmethod str sum super tuple type vars zip Exception",
  "cpp": "std vector string map unordered_map set pair shared_ptr unique_ptr make_shared\n        make_unique size_t uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t\n        printf scanf malloc free memcpy memset",
  "rust": "Vec String Option Some None Result Ok Err Box Rc Arc RefCell HashMap HashSet\n        println print format vec panic assert assert_eq derive",
  "javascript": "console document window Math JSON Object Array String Number Boolean Promise\n        Map Set Symbol Error RegExp Date require module exports process"
};

const RULES = {
  "python": [
    [
      "(?P<comment>#[^\\n]*)",
      "comment"
    ],
    [
      "(?P<string>'''[\\s\\S]*?'''|\\\"\\\"\\\"[\\s\\S]*?\\\"\\\"\\\")",
      "string"
    ],
    [
      "(?P<string>[rbfu]{0,2}'(?:\\\\.|[^'\\\\\\n])*'|[rbfu]{0,2}\\\"(?:\\\\.|[^\\\"\\\\\\n])*\\\")",
      "string"
    ],
    [
      "(?P<decorator>@[A-Za-z_][\\w.]*)",
      "decorator"
    ],
    [
      "(?P<number>\\b0[xXbBoO][0-9a-fA-F_]+\\b|\\b\\d[\\d_]*\\.?[\\d_]*(?:[eE][+-]?\\d+)?[jJ]?\\b)",
      "number"
    ],
    [
      "(?P<word>[A-Za-z_]\\w*)",
      "word"
    ],
    [
      "(?P<operator>[-+*/%=<>!&|^~@]+)",
      "operator"
    ],
    [
      "(?P<punct>[\\[\\]{}(),.:;])",
      "punct"
    ]
  ],
  "cpp": [
    [
      "(?P<comment>//[^\\n]*|/\\*[\\s\\S]*?\\*/)",
      "comment"
    ],
    [
      "(?P<preproc>^[ \\t]*#[ \\t]*\\w+)",
      "preproc"
    ],
    [
      "(?P<string>R\\\"[^(]*\\([\\s\\S]*?\\)[^\\\"]*\\\"|'(?:\\\\.|[^'\\\\\\n])*'|\\\"(?:\\\\.|[^\\\"\\\\\\n])*\\\")",
      "string"
    ],
    [
      "(?P<number>\\b0[xX][0-9a-fA-F']+\\b|\\b\\d[\\d']*\\.?[\\d']*(?:[eE][+-]?\\d+)?[fFuUlL]*\\b)",
      "number"
    ],
    [
      "(?P<word>[A-Za-z_]\\w*)",
      "word"
    ],
    [
      "(?P<operator>[-+*/%=<>!&|^~?:]+)",
      "operator"
    ],
    [
      "(?P<punct>[\\[\\]{}(),;.])",
      "punct"
    ]
  ],
  "rust": [
    [
      "(?P<comment>//[^\\n]*|/\\*[\\s\\S]*?\\*/)",
      "comment"
    ],
    [
      "(?P<attribute>#!?\\[[^\\]]*\\])",
      "decorator"
    ],
    [
      "(?P<string>r#*\\\"[\\s\\S]*?\\\"#*|'(?:\\\\.|[^'\\\\\\n])'|\\\"(?:\\\\.|[^\\\"\\\\\\n])*\\\")",
      "string"
    ],
    [
      "(?P<number>\\b0[xXbBoO][0-9a-fA-F_]+\\b|\\b\\d[\\d_]*\\.?[\\d_]*(?:[eE][+-]?\\d+)?(?:f32|f64|u8|u16|u32|u64|usize|i8|i16|i32|i64|isize)?\\b)",
      "number"
    ],
    [
      "(?P<macro>\\b[a-z_]\\w*!)",
      "macro"
    ],
    [
      "(?P<word>[A-Za-z_]\\w*)",
      "word"
    ],
    [
      "(?P<operator>[-+*/%=<>!&|^~?:]+)",
      "operator"
    ],
    [
      "(?P<punct>[\\[\\]{}(),;.#])",
      "punct"
    ]
  ],
  "javascript": [
    [
      "(?P<comment>//[^\\n]*|/\\*[\\s\\S]*?\\*/)",
      "comment"
    ],
    [
      "(?P<string>`(?:\\\\[\\s\\S]|[^`\\\\])*`|'(?:\\\\.|[^'\\\\\\n])*'|\\\"(?:\\\\.|[^\\\"\\\\\\n])*\\\")",
      "string"
    ],
    [
      "(?P<number>\\b0[xXbBoO][0-9a-fA-F_]+\\b|\\b\\d[\\d_]*\\.?[\\d_]*(?:[eE][+-]?\\d+)?n?\\b)",
      "number"
    ],
    [
      "(?P<regex>/(?![*/])(?:\\\\.|\\[(?:\\\\.|[^\\]\\\\])*\\]|[^/\\\\\\n])+/[gimsuy]*)",
      "string"
    ],
    [
      "(?P<word>[A-Za-z_$][\\w$]*)",
      "word"
    ],
    [
      "(?P<operator>[-+*/%=<>!&|^~?:]+)",
      "operator"
    ],
    [
      "(?P<punct>[\\[\\]{}(),;.])",
      "punct"
    ]
  ],
  "bash": [
    [
      "(?P<comment>#[^\\n]*)",
      "comment"
    ],
    [
      "(?P<string><<[-~]?'?\\w+'?|'(?:[^']*)'|\\\"(?:\\\\.|[^\\\"\\\\])*\\\")",
      "string"
    ],
    [
      "(?P<variable>\\$\\{[^}]*\\}|\\$[A-Za-z_]\\w*|\\$[?#@*!$0-9])",
      "variable"
    ],
    [
      "(?P<number>\\b\\d+\\b)",
      "number"
    ],
    [
      "(?P<word>[A-Za-z_][\\w-]*)",
      "word"
    ],
    [
      "(?P<operator>[-+*/%=<>!&|^~]+|&&|\\|\\|)",
      "operator"
    ],
    [
      "(?P<punct>[\\[\\]{}(),;])",
      "punct"
    ]
  ],
  "yaml": [
    [
      "(?P<comment>#[^\\n]*)",
      "comment"
    ],
    [
      "(?P<key>^[ \\t-]*[A-Za-z_][\\w.\\- ]*(?=:))",
      "key"
    ],
    [
      "(?P<string>'(?:[^']*)'|\\\"(?:\\\\.|[^\\\"\\\\])*\\\")",
      "string"
    ],
    [
      "(?P<number>\\b\\d[\\d_]*\\.?[\\d_]*\\b)",
      "number"
    ],
    [
      "(?P<word>[A-Za-z_][\\w.\\-]*)",
      "word"
    ],
    [
      "(?P<punct>[:\\[\\]{},|-])",
      "punct"
    ]
  ],
  "json": [
    [
      "(?P<key>\\\"(?:\\\\.|[^\\\"\\\\])*\\\"(?=\\s*:))",
      "key"
    ],
    [
      "(?P<string>\\\"(?:\\\\.|[^\\\"\\\\])*\\\")",
      "string"
    ],
    [
      "(?P<number>-?\\b\\d+\\.?\\d*(?:[eE][+-]?\\d+)?\\b)",
      "number"
    ],
    [
      "(?P<word>[A-Za-z_]\\w*)",
      "word"
    ],
    [
      "(?P<punct>[\\[\\]{},:])",
      "punct"
    ]
  ],
  "matlab": [
    [
      "(?P<comment>%[^\\n]*)",
      "comment"
    ],
    [
      "(?P<string>'(?:[^'\\n]|'')*')",
      "string"
    ],
    [
      "(?P<number>\\b\\d+\\.?\\d*(?:[eE][+-]?\\d+)?\\b)",
      "number"
    ],
    [
      "(?P<word>[A-Za-z_]\\w*)",
      "word"
    ],
    [
      "(?P<operator>[-+*/\\\\^<>=~&|]+|\\.\\*|\\./|\\.\\^)",
      "operator"
    ],
    [
      "(?P<punct>[\\[\\]{}(),;:])",
      "punct"
    ]
  ],
  "docker": [
    [
      "(?P<comment>#[^\\n]*)",
      "comment"
    ],
    [
      "(?P<string>'(?:[^']*)'|\\\"(?:\\\\.|[^\\\"\\\\])*\\\")",
      "string"
    ],
    [
      "(?P<word>[A-Za-z_][\\w-]*)",
      "word"
    ],
    [
      "(?P<punct>[=\\\\/:.])",
      "punct"
    ]
  ],
  "makefile": [
    [
      "(?P<comment>#[^\\n]*)",
      "comment"
    ],
    [
      "(?P<variable>\\$\\([^)]*\\)|\\$\\{[^}]*\\})",
      "variable"
    ],
    [
      "(?P<target>^[A-Za-z_][\\w./\\- ]*(?=:))",
      "key"
    ],
    [
      "(?P<string>'(?:[^']*)'|\\\"(?:\\\\.|[^\\\"\\\\])*\\\")",
      "string"
    ],
    [
      "(?P<word>[A-Za-z_][\\w.\\-]*)",
      "word"
    ],
    [
      "(?P<punct>[:=])",
      "punct"
    ]
  ],
  "html": [
    [
      "(?P<comment><!--[\\s\\S]*?-->)",
      "comment"
    ],
    [
      "(?P<tag></?[A-Za-z][\\w:-]*)",
      "keyword"
    ],
    [
      "(?P<attr>[A-Za-z_:][\\w:.-]*(?==))",
      "key"
    ],
    [
      "(?P<string>\\\"(?:[^\\\"]*)\\\"|'(?:[^']*)')",
      "string"
    ],
    [
      "(?P<punct>[<>=/])",
      "punct"
    ]
  ],
  "sql": [
    [
      "(?P<comment>--[^\\n]*|/\\*[\\s\\S]*?\\*/)",
      "comment"
    ],
    [
      "(?P<string>'(?:[^']|'')*')",
      "string"
    ],
    [
      "(?P<number>\\b\\d+\\.?\\d*\\b)",
      "number"
    ],
    [
      "(?P<word>[A-Za-z_]\\w*)",
      "word"
    ],
    [
      "(?P<punct>[(),;.*=<>+\\-])",
      "punct"
    ]
  ],
  "powershell": [
    [
      "(?P<comment>#[^\\n]*)",
      "comment"
    ],
    [
      "(?P<string>'(?:[^']|'')*'|\\\"(?:\\\\.|[^\\\"\\\\])*\\\")",
      "string"
    ],
    [
      "(?P<variable>\\$[\\w:]+)",
      "variable"
    ],
    [
      "(?P<number>\\b\\d+\\.?\\d*\\b)",
      "number"
    ],
    [
      "(?P<word>[A-Za-z_][\\w-]*)",
      "word"
    ],
    [
      "(?P<operator>[-+*/%=<>!&|]+)",
      "operator"
    ],
    [
      "(?P<punct>[\\[\\]{}(),;.])",
      "punct"
    ]
  ],
  "typescript": [
    [
      "(?P<comment>//[^\\n]*|/\\*[\\s\\S]*?\\*/)",
      "comment"
    ],
    [
      "(?P<string>`(?:\\\\[\\s\\S]|[^`\\\\])*`|'(?:\\\\.|[^'\\\\\\n])*'|\\\"(?:\\\\.|[^\\\"\\\\\\n])*\\\")",
      "string"
    ],
    [
      "(?P<number>\\b0[xXbBoO][0-9a-fA-F_]+\\b|\\b\\d[\\d_]*\\.?[\\d_]*(?:[eE][+-]?\\d+)?n?\\b)",
      "number"
    ],
    [
      "(?P<regex>/(?![*/])(?:\\\\.|\\[(?:\\\\.|[^\\]\\\\])*\\]|[^/\\\\\\n])+/[gimsuy]*)",
      "string"
    ],
    [
      "(?P<word>[A-Za-z_$][\\w$]*)",
      "word"
    ],
    [
      "(?P<operator>[-+*/%=<>!&|^~?:]+)",
      "operator"
    ],
    [
      "(?P<punct>[\\[\\]{}(),;.])",
      "punct"
    ]
  ],
  "toml": [
    [
      "(?P<comment>#[^\\n]*)",
      "comment"
    ],
    [
      "(?P<key>^[ \\t-]*[A-Za-z_][\\w.\\- ]*(?=:))",
      "key"
    ],
    [
      "(?P<string>'(?:[^']*)'|\\\"(?:\\\\.|[^\\\"\\\\])*\\\")",
      "string"
    ],
    [
      "(?P<number>\\b\\d[\\d_]*\\.?[\\d_]*\\b)",
      "number"
    ],
    [
      "(?P<word>[A-Za-z_][\\w.\\-]*)",
      "word"
    ],
    [
      "(?P<punct>[:\\[\\]{},|-])",
      "punct"
    ]
  ],
  "go": [
    [
      "(?P<comment>//[^\\n]*|/\\*[\\s\\S]*?\\*/)",
      "comment"
    ],
    [
      "(?P<preproc>^[ \\t]*#[ \\t]*\\w+)",
      "preproc"
    ],
    [
      "(?P<string>R\\\"[^(]*\\([\\s\\S]*?\\)[^\\\"]*\\\"|'(?:\\\\.|[^'\\\\\\n])*'|\\\"(?:\\\\.|[^\\\"\\\\\\n])*\\\")",
      "string"
    ],
    [
      "(?P<number>\\b0[xX][0-9a-fA-F']+\\b|\\b\\d[\\d']*\\.?[\\d']*(?:[eE][+-]?\\d+)?[fFuUlL]*\\b)",
      "number"
    ],
    [
      "(?P<word>[A-Za-z_]\\w*)",
      "word"
    ],
    [
      "(?P<operator>[-+*/%=<>!&|^~?:]+)",
      "operator"
    ],
    [
      "(?P<punct>[\\[\\]{}(),;.])",
      "punct"
    ]
  ],
  "cmake": [
    [
      "(?P<comment>#[^\\n]*)",
      "comment"
    ],
    [
      "(?P<string><<[-~]?'?\\w+'?|'(?:[^']*)'|\\\"(?:\\\\.|[^\\\"\\\\])*\\\")",
      "string"
    ],
    [
      "(?P<variable>\\$\\{[^}]*\\}|\\$[A-Za-z_]\\w*|\\$[?#@*!$0-9])",
      "variable"
    ],
    [
      "(?P<number>\\b\\d+\\b)",
      "number"
    ],
    [
      "(?P<word>[A-Za-z_][\\w-]*)",
      "word"
    ],
    [
      "(?P<operator>[-+*/%=<>!&|^~]+|&&|\\|\\|)",
      "operator"
    ],
    [
      "(?P<punct>[\\[\\]{}(),;])",
      "punct"
    ]
  ]
};

// Python's \w and word boundary are Unicode-aware. Preserve that behavior for
// identifiers such as "value中文", and return UTF-16 offsets for ProseMirror.
const WORD = '[\\p{L}\\p{N}_]';
const BOUNDARY = `(?:(?<!${WORD})(?=${WORD})|(?<=${WORD})(?!${WORD}))`;
function compileRule(pattern) {
  let source = pattern.replace(/\(\?P<\w+>/g, '(?:');
  let insideClass = false, result = '';
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '\\' && i + 1 < source.length) {
      const next = source[++i];
      result += next === 'w' ? (insideClass ? '\\p{L}\\p{N}_' : WORD)
        : next === 'd' ? '\\p{Nd}' : next === 'b' && !insideClass ? BOUNDARY : next === '"' || next === "'" ? next : '\\' + next;
    } else {
      if (char === '[') insideClass = true;
      if (char === ']') insideClass = false;
      result += char;
    }
  }
  return new RegExp(result, 'muy');
}
const compiled = Object.fromEntries(Object.entries(RULES).map(([language, rules]) =>
  [language, rules.map(([pattern, type]) => [compileRule(pattern), type])]));
const keywords = Object.fromEntries(Object.entries(KEYWORDS).map(([language, words]) => [language, new Set(words.split(/\s+/))]));
const builtins = Object.fromEntries(Object.entries(BUILTINS).map(([language, words]) => [language, new Set(words.split(/\s+/))]));

export function normalizeLanguage(value) {
  const name = String(value || '').trim().toLowerCase();
  const language = ALIASES[name] ?? name;
  return compiled[language] ? language : 'plain';
}

export function tokenizeCode(value, language) {
  const code = String(value || ''), normalized = normalizeLanguage(language);
  const rules = compiled[normalized];
  if (!rules) return [];
  const tokens = [];
  for (let position = 0; position < code.length;) {
    let best = null;
    for (const [regex, type] of rules) {
      regex.lastIndex = position;
      const match = regex.exec(code);
      if (match && (!best || match[0].length > best.text.length)) best = { text: match[0], type };
    }
    if (!best || !best.text.length) {
      position += code.codePointAt(position) > 0xffff ? 2 : 1;
      continue;
    }
    let type = best.type;
    if (type === 'word') {
      type = keywords[normalized]?.has(best.text) ? 'keyword'
        : builtins[normalized]?.has(best.text) ? 'builtin'
          : code[position + best.text.length] === '(' ? 'function'
            : /^[A-Z]/.test(best.text) ? 'type' : 'plain';
    }
    if (type !== 'plain') tokens.push({ from: position, to: position + best.text.length, type });
    position += best.text.length;
  }
  return tokens;
}

const codeHighlightKey = new PluginKey('blogCodeHighlight');
export const CODE_LANGUAGES = [
  ['', '纯文本'], ['python', 'Python'], ['cpp', 'C++'], ['javascript', 'JavaScript'],
  ['typescript', 'TypeScript'], ['rust', 'Rust'], ['go', 'Go'], ['bash', 'Bash'],
  ['powershell', 'PowerShell'], ['json', 'JSON'], ['yaml', 'YAML'], ['toml', 'TOML'],
  ['html', 'HTML / XML'], ['sql', 'SQL'], ['matlab', 'MATLAB'], ['cmake', 'CMake'],
  ['docker', 'Dockerfile'], ['makefile', 'Makefile'],
];

export const BlogCodeBlock = CodeBlock.extend({
  addOptions() { return { ...this.parent?.(), enableTabIndentation: true, tabSize: 4 }; },
  addProseMirrorPlugins() {
    // Unchanged ProseMirror nodes retain their identity. Only a code block whose
    // content or language changed needs tokenizing; cursor movement does no work.
    const cache = new WeakMap();
    const decorate = doc => {
      const decorations = [];
      doc.descendants((node, position) => {
        if (node.type.name !== this.name) return;
        let tokens = cache.get(node);
        if (!tokens) { tokens = tokenizeCode(node.textContent, node.attrs.language); cache.set(node, tokens); }
        for (const token of tokens) decorations.push(Decoration.inline(
          position + 1 + token.from, position + 1 + token.to, { class: 'tok-' + token.type },
        ));
        return false;
      });
      return DecorationSet.create(doc, decorations);
    };
    return [...(this.parent?.() || []), new Plugin({
      key: codeHighlightKey,
      state: { init: (_, state) => decorate(state.doc), apply: (transaction, previous) => transaction.docChanged ? decorate(transaction.doc) : previous },
      props: { decorations: state => codeHighlightKey.getState(state) },
    })];
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      let current = node;
      const dom = document.createElement('div'); dom.className = 'rich-code-block';
      const head = document.createElement('div'); head.className = 'rich-code-head'; head.contentEditable = 'false';
      const language = document.createElement('select'); language.className = 'rich-code-language';
      language.setAttribute('aria-label', '代码语言'); language.title = '选择代码语言';
      for (const [value, label] of CODE_LANGUAGES) {
        const option = document.createElement('option'); option.value = value; option.textContent = label; language.append(option);
      }
      const hint = document.createElement('span'); hint.className = 'rich-code-hint'; hint.textContent = 'Tab 缩进';
      head.append(language, hint);
      const pre = document.createElement('pre'); pre.className = 'rich-code-pre';
      const code = document.createElement('code'); pre.append(code); dom.append(head, pre);
      function updateLanguage() {
        const value = current.attrs.language || '';
        language.querySelector('[data-custom-language]')?.remove();
        if (![...language.options].some(option => option.value === value)) {
          const option = document.createElement('option'); option.value = value; option.textContent = value;
          option.dataset.customLanguage = ''; language.append(option);
        }
        language.value = value;
        code.className = value ? 'language-' + value : '';
        dom.dataset.lang = value || 'text';
      }
      language.addEventListener('change', () => {
        const position = getPos();
        if (typeof position !== 'number') return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...current.attrs, language: language.value || null }));
        editor.view.focus();
      });
      updateLanguage();
      return {
        dom, contentDOM: code,
        update(next) {
          if (next.type !== current.type) return false;
          const changed = next.attrs.language !== current.attrs.language; current = next;
          if (changed) updateLanguage();
          return true;
        },
        stopEvent: event => head.contains(event.target),
        ignoreMutation: mutation => mutation.type !== 'selection' && (head.contains(mutation.target) || mutation.type === 'attributes' && (mutation.target === dom || mutation.target === code)),
      };
    };
  },
});
