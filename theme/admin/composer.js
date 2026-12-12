/* Shared form controls and Markdown transactions for both writing modes. */
(function (global) {
  'use strict';
  const titles = { math: '公式', plot: '交互实验', columns: '双栏排版', album: '图片与图组', lab: '实验室', template: '模板库' };
  const ratios = [['1:1', '左右等宽'], ['1:2', '右栏较宽'], ['2:1', '左栏较宽']];
  function make(tag, parent, text, cls) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    if (parent) parent.append(node);
    return node;
  }
  const row = (parent, cls = '') => make('div', parent, null, 'composer-row ' + cls);
  const hint = (parent, text) => make('p', parent, text, 'composer-hint');
  function button(parent, text, handler, style = 'ghost') {
    const b = make('button', parent, text, 'btn ' + style);
    b.type = 'button'; b.onclick = handler;
    return b;
  }
  function field(parent, name, value, type = 'text', options) {
    const label = make('label', parent, '', 'composer-field');
    make('span', label, name);
    const input = make(type === 'textarea' || type === 'select' ? type : 'input', label);
    if (input.tagName === 'INPUT') input.type = type;
    if (type === 'select') for (const [key, title] of options) input.add(new Option(title, key));
    if (type === 'number') input.step = 'any';
    if (type !== 'checkbox') input.value = value == null ? '' : value;
    else input.checked = !!value;
    input.setAttribute('aria-label', name);
    input.autocomplete = 'off';
    return input;
  }
  function identify(text) {
    const raw = text.trim();
    if (raw.startsWith(global.BlogStudioPlot.prefix)) return 'plot';
    if (/^\$\$[\s\S]+\$\$$/.test(raw) || /^\$[^$\n]+\$$/.test(raw)) return 'math';
    if (/^:::\s*columns\b/.test(raw)) return 'columns';
    if (labId(raw)) return 'lab';
    if (global.BlogStudioAlbum.parse(raw)) return 'album';
    return '';
  }
  // Use the editor's parsed top-level boundaries. Never treat an image or a
  // formula inside a script, code sample or another container as its own block.
  function sourceTarget(parsed, start, end, action) {
    let offset = 0;
    for (const block of parsed.blocks) {
      offset += block.before.length;
      const raw = block.raw.trimEnd();
      const from = offset, to = from + raw.length;
      offset += block.raw.length;
      if (start < from || end > offset) continue;
      if (['rawBlock', 'image'].includes(block.node.type)) {
        const type = identify(raw);
        if (type === action) return { start: from, end: to, raw };
        if (start > from && end < to) throw new Error('光标在另一个特殊块中，请移到块外再插入。');
      }
      if (block.node.type === 'codeBlock' && start > from && end < to) {
        throw new Error('光标在代码里，请移到代码块以外。');
      }
      if (action === 'math' && ['paragraph', 'heading'].includes(block.node.type)) {
        for (const item of raw.matchAll(/(`+)[\s\S]*?\1|(?<!\\)\$(?!\s)[^$\n]+?(?<!\s)\$/g)) {
          if (item[1]) continue;
          const a = from + item.index, b = a + item[0].length;
          if (start >= a && end <= b) return { start: a, end: b, raw: item[0], inline: true };
        }
      }
    }
    return { start, end: start, raw: '' };
  }
  function sourceChange(text, target, markdown, inline) {
    const before = text.slice(0, target.start);
    const after = text.slice(target.end);
    const pad = (edge, left) => {
      if (target.raw || inline || !edge) return '';
      const count = (left ? /\n*$/.exec(edge) : /^\n*/.exec(edge))[0].length;
      return '\n'.repeat(Math.max(0, 2 - count));
    };
    const replacement = pad(before, true) + markdown + pad(after, false);
    return { value: before + replacement + after, caret: before.length + replacement.length };
  }
  function mountMath(ui) {
    const { controls, preview, raw } = ui;
    const display = raw ? raw.startsWith('$$') : !ui.inline;
    const mode = field(controls, '显示位置', display ? 'block' : 'inline', 'select', [['inline', '行内公式'], ['block', '独立公式']]);
    mode.disabled = !!raw || !!ui.inlineOnly;
    const source = field(controls, 'LaTeX', raw ? raw.slice(display ? 2 : 1, display ? -2 : -1).trim() : 'E=mc^2', 'textarea');
    source.rows = 5;
    source.spellcheck = false;
    source.className = 'composer-mono';
    source.maxLength = 6000;
    const snippets = row(controls, 'composer-actions');
    for (const [label, template] of [
      ['分数', '\\frac{□}{b}'], ['根号', '\\sqrt{□}'], ['上标', '^{□}'], ['下标', '_{□}'],
      ['求和', '\\sum_{i=1}^{n} □'], ['积分', '\\int_{a}^{b} □\\,dx'], ['矩阵', '\\begin{bmatrix}□ & b \\\\ c & d\\end{bmatrix}'],
      ['向量', '\\vec{□}'], ['偏导', '\\frac{\\partial □}{\\partial t}'], ['α', '\\alpha '], ['θ', '\\theta '], ['π', '\\pi '], ['Δ', '\\Delta '], ['≤', '\\le ']
    ]) {
      const b = button(snippets, label, () => {
        const first = source.selectionStart, last = source.selectionEnd;
        const text = source.value.slice(first, last) || 'x';
        const inserted = template.replace('□', () => text);
        source.setRangeText(inserted, first, last, 'end');
        source.focus();
        if (template.includes('□')) {
          const pos = first + template.indexOf('□');
          source.setSelectionRange(pos, pos + text.length);
        }
        ui.update();
      });
      b.title = template;
    }
    hint(controls, '选中一段表达式后点击分数、根号等符号，可直接套用。无需输入 $ 分隔符。');
    const output = make('div', preview, '', 'composer-equation');
    function value() {
      const inline = mode.value === 'inline';
      const text = source.value.trim();
      output.replaceChildren();
      if (!text || text.includes('$')) throw new Error('请输入不含 $ 分隔符的 LaTeX。');
      if (inline && text.includes('\n')) throw new Error('行内公式只能写一行。');
      if (!global.katex) throw new Error('公式渲染器未加载。');
      global.katex.render(text, output, { displayMode: !inline, throwOnError: true, trust: false, maxExpand: 500, maxSize: 20, strict: false });
      return { markdown: inline ? '$' + text + '$' : '$$\n' + text + '\n$$', inline };
    }
    return { focus: source, update: value, save: value };
  }

  function mountPlot(ui) {
    const { controls, preview, raw } = ui;
    const plot = global.BlogStudioPlot;
    const { chart, changed } = raw ? plot.read(raw) : { chart: plot.defaults() };
    let confirm;
    if (changed) {
      confirm = field(controls, '生成后代码有变化，同意用配置重新生成并覆盖手工修改', false, 'checkbox');
    }
    const title = field(controls, '实验标题', chart.title);
    const labels = row(controls);
    const xLabel = field(labels, '横轴名称', chart.xLabel);
    const yLabel = field(labels, '纵轴名称', chart.yLabel);
    const range = row(controls);
    const min = field(range, '横轴起点', chart.min, 'number');
    const max = field(range, '横轴终点', chart.max, 'number');
    const inputs = [], formulas = [];
    function section(label, max, rows, create) {
      const head = row(controls, 'composer-actions');
      make('h4', head, label);
      const add = button(head, '＋ 添加' + label, () => { append(); ui.update(); });
      const group = make('div', controls, '', 'composer-group');
      function append(item) {
        if (rows.length >= max) return;
        const card = make('div', group, '', 'composer-card');
        const fields = create(card, item);
        rows.push(fields); add.disabled = rows.length >= max;
        const remove = button(card, '移除', () => {
          rows.splice(rows.indexOf(fields), 1); card.remove(); add.disabled = false; ui.update();
        });
        remove.setAttribute('aria-label', '移除' + label);
      }
      return append;
    }
    const slider = section('滑块', 6, inputs, (card, s) => {
      const chosen = inputs.map(item => item.name.value);
      const name = ['a','b','c','d','f','g'].find(n => !chosen.includes(n));
      s ||= { name, label: name, min: 0, max: 10, step: .1, value: 1 };
      const main = row(card), limits = row(card, 'composer-limits');
      return { name: field(main, '变量', s.name), label: field(main, '名称', s.label),
        min: field(limits, '最小值', s.min, 'number'), max: field(limits, '最大值', s.max, 'number'),
        step: field(limits, '步长', s.step, 'number'), value: field(limits, '初值', s.value, 'number') };
    });
    chart.sliders.forEach(slider);
    const curve = section('曲线', 4, formulas, (card, c) => {
      c ||= { label: '曲线 ' + (formulas.length + 1), color: plot.colors[formulas.length], expr: 'sin(x)' };
      const name = row(card, 'composer-colour');
      return { label: field(name, '图例', c.label), color: field(name, '颜色', c.color, 'color'),
        expr: field(card, '表达式 y =', c.expr) };
    });
    chart.curves.forEach(curve);
    hint(controls, '支持变量 x、滑块变量、pi、e、四则运算、^ 幂和圆括号。乘法要写 *。可用函数有 ' + plot.functions.join('、') + '。');
    const stage = make('div', preview, '', 'composer-chart');
    hint(preview, '拖动滑块会同步修改初值。插入后读者点击「运行」就能体验。');
    let dispose;
    function data() {
      const read = fields => Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value]));
      return plot.compile({ ...read({ title, xLabel, yLabel, min, max }), sliders: inputs.map(read), curves: formulas.map(read) });
    }
    function update() {
      const config = data();
      dispose?.();
      stage.replaceChildren();
      dispose = plot.draw(stage, config, (index, value) => { inputs[index].value.value = value; });
    }
    return { focus: title, update, destroy: () => dispose?.(),
      save() {
        if (confirm && !confirm.checked) throw new Error('请先确认是否覆盖手工修改。');
        return { markdown: plot.markdown(data()) };
      } };
  }

  function mountColumns(ui) {
    const { controls, preview, raw, context } = ui;
    let ratio = '1:1', content = ['**观察**\n\n先记录改变参数之前的曲线。', '**对照**\n\n只改一项，再比较峰值与响应时间。'];
    if (raw) {
      const match = raw.match(/^:::\s*columns[ \t]*(1:1|1:2|2:1)?[ \t]*\n([\s\S]*)\n\s*:::$/);
      if (!match) throw new Error('双栏格式不完整，请切到源码检查。');
      ratio = match[1] || ratio;
      content = match[2].split(/^[ \t]*\|\|\|[ \t]*$/m).map(x => x.trim());
      if (content.length !== 2) throw new Error('需要一行 ||| 分隔两栏，请切到源码检查。');
    }
    const mode = field(controls, '列宽比例', ratio, 'select', ratios);
    const left = field(controls, '左栏 Markdown', content[0], 'textarea');
    const right = field(controls, '右栏 Markdown', content[1], 'textarea');
    left.rows = right.rows = 5;
    const tools = row(controls, 'composer-actions');
    button(tools, '对调左右', () => { [left.value, right.value] = [right.value, left.value]; ui.update(); });
    const gallery = field(controls, '从图片库选择', '', 'select', [['', '选择一张图片…'], ...context.images.map(im => [im.src, im.name])]);
    const pick = row(controls, 'composer-actions');
    for (const [text, input] of [['插入左栏', left], ['插入右栏', right]]) {
      button(pick, text, () => {
        if (!gallery.value) { gallery.focus(); ui.message('请先选择图片。'); return; }
        const name = gallery.selectedOptions[0].textContent.replace(/\.[a-z0-9]+$/i, '').replace(/[[\]]/g, '');
        const pad = input.value.trim() ? '\n\n' : '';
        input.setRangeText(pad + '![' + name + '](' + gallery.value + ')' + pad, input.selectionStart, input.selectionEnd, 'end');
        input.focus(); ui.update();
      });
    }
    hint(controls, '支持 Markdown 图文、列表、代码块和公式。窄屏按左栏、右栏顺序展示。');
    const stage = make('div', preview, '', 'composer-layout');
    function value() {
      if (!left.value.trim() && !right.value.trim()) throw new Error('请至少填写一栏内容。');
      for (const input of [left, right]) {
        if (/^\s*\|\|\|\s*$/m.test(input.value)) throw new Error('||| 是双栏分隔符，请勿单独占一行。');
        let level = 0;
        for (const line of input.value.split('\n')) {
          if (/^\s*:::\s*[\w\u4e00-\u9fff]+/.test(line)) level++;
          if (line.trim() === ':::' && --level < 0) break;
        }
        if (level) throw new Error('请检查每一栏中的 ::: 容器是否成对。');
        if (context.kind === 'doc' && /^\s*(?:--|---|----|\+{4})\s*$/m.test(input.value)) throw new Error('课件分步和分页标记请放到双栏外。');
      }
      return { markdown: '::: columns ' + mode.value + '\n' + left.value.trim() + '\n\n|||\n\n' + right.value.trim() + '\n:::' };
    }
    let timer;
    return { focus: left, update() {
      clearTimeout(timer);
      const raw = value().markdown;
      timer = setTimeout(() => global.BlogBlockPreview.render(stage, raw, context.kind), 150);
    }, async save() {
      const result = value();
      await context.validate(result.markdown);
      return result;
    }, destroy() { clearTimeout(timer); global.BlogBlockPreview.clear(stage); } };
  }

  const fence = String.fromCharCode(96).repeat(3);
  function labId(raw) {
    return raw.match(new RegExp('^' + fence + 'lab\\s+([a-z0-9_-]+)\\s*\\n' + fence + '$', 'i'))?.[1];
  }
  function labBlock(id) { return fence + 'lab ' + id + '\n' + fence; }

  // Use exactly the article renderer and sandbox for both the chooser and
  // inserted blocks. No pasted URL or user-provided iframe is executed here.
  function previewPane(ui) {
    const stage = make('div', ui.preview, '', 'composer-layout');
    let timer, last = null;
    return {
      show(text) {
        if (last === text) return;
        last = text;
        clearTimeout(timer);
        global.BlogBlockPreview.clear(stage);
        stage.replaceChildren();
        if (text) timer = setTimeout(() => global.BlogBlockPreview.render(stage, text, ui.context.kind), 140);
      },
      destroy() { clearTimeout(timer); global.BlogBlockPreview.clear(stage); },
    };
  }
  function mountLab(ui) {
    const scenes = ui.context.labScenes || [];
    if (!scenes.length) throw new Error('实验列表暂不可用，请刷新页面。');
    const pane = previewPane(ui);
    let id = labId(ui.raw) || scenes[0].id;
    make('h4', ui.controls, '选择实验');
    const grid = make('div', ui.controls, '', 'composer-scene-list');
    for (const scene of scenes) {
      const tile = button(grid, '', () => { id = scene.id; ui.update(); });
      tile.dataset.labScene = scene.id;
      make('span', tile, scene.id.toUpperCase());
      make('strong', tile, scene.title);
    }
    hint(ui.controls, '在预览里点击“加载实验”即可试用。插入时保存场景，读者打开后可以自行调整参数。');
    function value() {
      if (!scenes.some(scene => scene.id === id)) throw new Error('请选择一个可用的实验。');
      return labBlock(id);
    }
    return { focus: grid.querySelector('button'), update() {
      for (const tile of grid.children) tile.setAttribute('aria-pressed', String(tile.dataset.labScene === id));
      pane.show(value());
    }, save() { return { markdown: value() }; }, destroy: pane.destroy };
  }

  const builtins = [
    { name: '实验记录', text: '## 实验目标\n\n记录要验证的问题。\n\n## 实验条件\n\n| 参数 | 设定值 | 单位 |\n| --- | --- | --- |\n| 采样周期 | 10 | ms |\n\n## 观察与结论\n\n比较实测结果和预期，并说明可能的误差来源。' },
    { name: '左右对照', text: '::: columns 1:1\n**调整前**\n\n记录原始条件。\n\n|||\n\n**调整后**\n\n说明修改和效果。\n:::' },
    { name: '排查清单', text: '## 排查记录\n\n- [ ] 确认复现步骤\n- [ ] 记录输入和日志\n- [ ] 仅修改一个变量\n- [ ] 验证修复结果' },
    { name: '阅读提示', text: '::: tip 阅读提示\n先了解文中使用的符号和坐标系，再尝试后面的实验。\n:::' },
  ];
  function mountTemplates(ui) {
    const key = 'blog.admin.templates.v1.' + encodeURIComponent(ui.context.workspace);
    const pane = previewPane(ui);
    const selection = (ui.selection || '').trim();
    let records = [], available = true, selected = null, deleting = false, initial;
    try {
      initial = localStorage.getItem(key);
      records = JSON.parse(initial || '[]');
      if (!Array.isArray(records) || records.some(x => !x || typeof x.name !== 'string' || typeof x.text !== 'string')) throw Error();
    } catch { records = []; available = false; }
    function commit(next) {
      try {
        if (!available) throw Error();
        if (localStorage.getItem(key) !== initial) {
          ui.message('其他窗口已更新模板库，请重新打开后再保存。'); return false;
        }
        const value = JSON.stringify(next);
        localStorage.setItem(key, value);
        initial = value; records = next;
        return true;
      } catch { ui.message('本机存储不可用或空间不足，请复制内容留存。'); return false; }
    }
    const search = field(ui.controls, '搜索模板', '', 'search');
    const list = make('div', ui.controls, '', 'composer-template-list');
    const quick = row(ui.controls, 'composer-actions');
    if (selection) button(quick, '取自选中内容', () => choose({ name: '', text: selection }));
    if (ui.context.body?.trim()) button(quick, '取自当前正文', () => choose({ name: '', text: ui.context.body }));
    button(quick, '新建空白模板', () => choose({ name: '', text: '' }));
    const name = field(ui.controls, '模板名称', '');
    name.maxLength = 50; name.placeholder = '给常用内容起个名字';
    const text = field(ui.controls, '模板内容（Markdown）', '', 'textarea');
    text.rows = 6; text.spellcheck = false;
    const actions = row(ui.controls, 'composer-actions');
    const store = button(actions, '保存到模板库', () => saveLocal());
    const remove = button(actions, '删除模板', () => {
      if (!deleting) {
        deleting = true; remove.textContent = '确认删除';
        ui.message('再次点击删除本机模板，已插入的内容会保留。'); return;
      }
      if (commit(records.filter(x => x !== selected))) {
        choose(records[0] || builtins[0]);
        ui.message('已删除本机模板。');
      }
    });
    store.hidden = !!ui.saveOnly;
    hint(ui.controls, available ? '自定义模板仅保存在当前浏览器和工作区。插入后可以单独修改。' : '本机模板库不可用，仍可使用内置模板。');
    function renderList() {
      list.replaceChildren();
      for (const [title, items] of [['我的模板', records], ['内置模板', builtins]]) {
        const matches = items.filter(item => item.name.toLowerCase().includes(search.value.toLowerCase().trim()));
        if (!matches.length) continue;
        make('h4', list, title);
        for (const item of matches) {
          const option = button(list, item.name, () => choose(item));
          option.setAttribute('aria-pressed', String(item === selected));
        }
      }
      if (!list.childElementCount) hint(list, '没有找到匹配的模板。');
    }
    function choose(item) {
      selected = item; name.value = item.name; text.value = item.text;
      renderList(); ui.update();
    }
    search.oninput = renderList;
    function saveLocal() {
      const item = { name: name.value.trim(), text: text.value.trim() };
      if (!item.name || !item.text) { ui.message('请填写模板名称和内容。'); return false; }
      const conflict = records.find(x => x.name === item.name);
      if (conflict && conflict !== selected) { ui.message('已有同名模板，请改名或选中原模板后修改。'); return false; }
      if (!commit([item, ...records.filter(x => x !== conflict)])) return false;
      search.value = ''; choose(item); ui.message('已保存到本机模板库。'); return true;
    }
    choose(selection ? { name: '', text: selection } : records[0] || builtins[0]);
    return { focus: ui.saveOnly ? name : search, update() {
      deleting = false; remove.textContent = '删除模板';
      remove.hidden = !records.includes(selected);
      store.textContent = !remove.hidden && selected.name === name.value.trim() ? '更新模板' : '保存到模板库';
      pane.show(text.value.trim());
      if (!text.value.trim()) throw new Error('请先填写模板内容。');
    }, async save() {
      if (ui.saveOnly) return { saved: saveLocal() };
      await ui.context.validate(text.value);
      return { markdown: text.value.trim() };
    }, destroy: pane.destroy };
  }

  function open(context, request) {
    const { action, apply } = request;
    const raw = (request.raw || '').trim();
    if (!titles[action] || document.querySelector('.composer-dialog[open]')) return Promise.resolve(false);
    const dialog = make('dialog', document.body, null, 'composer-dialog');
    dialog.dataset.composer = action;
    dialog.setAttribute('aria-labelledby', 'composer-title');
    const heading = make('header', dialog);
    make('h3', heading, action === 'template' ? (request.saveOnly ? '将选中内容存为模板' : '模板库') : (raw ? '编辑' : '插入') + titles[action]).id = 'composer-title';
    const switcher = button(heading, '预览', () => {
      const on = dialog.classList.toggle('show-composer-preview');
      switcher.textContent = on ? '编辑' : '预览';
      switcher.setAttribute('aria-pressed', String(on));
    });
    switcher.classList.add('composer-switch');
    switcher.setAttribute('aria-pressed', 'false');
    const close = button(heading, '×', () => dialog.close(), 'icon');
    close.setAttribute('aria-label', '关闭编辑器');
    const body = make('div', dialog, null, 'composer-body');
    const controls = make('div', body, null, 'composer-controls');
    const preview = make('section', body, null, 'composer-preview');
    make('h4', preview, '实时预览');
    const foot = make('footer', dialog);
    const alert = make('p', foot, '', 'composer-message'); alert.setAttribute('role', 'status');
    const cancel = button(foot, '取消', () => dialog.close());
    const submit = button(foot, request.saveOnly ? '保存到模板库' : raw ? '应用修改' : '插入正文', save, 'primary');
    submit.dataset.composeSave = '';
    let handler, busy = false, saved = false;
    function message(text) { alert.textContent = text || ''; }
    function update() {
      if (busy || !handler) return;
      try { handler.update(); message(''); submit.disabled = false; }
      catch (error) { message(error.message); submit.disabled = true; }
    }
    async function save() {
      if (busy || !handler) return;
      busy = true; body.inert = true;
      cancel.disabled = close.disabled = submit.disabled = true;
      message('正在应用…');
      try {
        const result = await handler.save();
        if (request.saveOnly) {
          if (!result?.saved) return;
        } else if (!result || !(await apply(result.markdown, Boolean(result.inline)))) throw new Error('编辑位置已变化，请重新打开。');
        saved = true;
        dialog.close();
      } catch (error) {
        message(error.message || '插入失败，请重试。');
      } finally {
        busy = false; body.inert = false;
        cancel.disabled = close.disabled = submit.disabled = false;
      }
    }
    const ui = { ...request, raw, make, row, button, field, hint, controls, preview, context, update, message };
    try {
      handler = ({ math: mountMath, plot: mountPlot, columns: mountColumns, album: global.BlogStudioAlbum.mount, lab: mountLab, template: mountTemplates })[action](ui);
    } catch (error) {
      dialog.remove();
      return Promise.reject(error);
    }
    controls.addEventListener('input', update);
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    dialog.addEventListener('keydown', event => {
      event.stopPropagation();
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault(); if (!submit.disabled) save();
      }
    });
    dialog.showModal();
    handler.focus?.focus(); update();
    return new Promise(resolve => {
      dialog.addEventListener('close', () => { handler.destroy?.(); dialog.remove(); resolve(saved); }, { once: true });
    });
  }
  const api = { open, identify, sourceTarget, sourceChange };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BlogComposer = api;
})(typeof window !== 'undefined' ? window : globalThis);
