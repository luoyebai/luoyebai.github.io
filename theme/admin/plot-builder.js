/* A small arithmetic grammar, shared by the editor preview and runnable blocks.
   Only the evaluated number tree and the drawing functions leave the editor. */
(function (global) {
  'use strict';
  const colors = ['#3385ed', '#f28042', '#12ac95', '#ac76ec'];
  const functions = ['sin', 'cos', 'tan', 'abs', 'sqrt', 'exp', 'log', 'log10', 'floor', 'ceil', 'round'];
  const constants = { pi: Math.PI, e: Math.E };
  function parse(expression, names) {
    if (typeof expression !== 'string' || !expression.trim()) throw new Error('请输入曲线表达式。');
    if (expression.length > 240) throw new Error('每条表达式最多 240 个字符。');
    const tokens = [];
    const lex = /\s+|(?:\d+\.?\d*|\.\d+)(?:[eE][+\-]?\d+)?|[a-zA-Z][a-zA-Z0-9_]*|[()+\-*/^]/gy;
    for (let i = 0; i < expression.length;) {
      const found = lex.exec(expression);
      if (!found) throw new Error('第 ' + (i + 1) + ' 个字符无法识别，请用 * 表示乘法。');
      if (found[0].trim()) tokens.push(found[0]);
      i = lex.lastIndex;
    }
    if (tokens.length > 120) throw new Error('表达式太长，请拆成更简单的函数。');
    let cursor = 0;
    const match = t => tokens[cursor] === t && ++cursor;
    function atom() {
      const token = tokens[cursor++];
      if (token === '(' || functions.includes(token)) {
        if (token !== '(' && !match('(')) throw new Error(token + ' 后需要一对圆括号。');
        const value = sum();
        if (!match(')')) throw new Error('请检查右括号和乘号。');
        return token === '(' ? value : [token, value];
      }
      if (names.includes(token) || token === 'x') return token;
      if (Object.prototype.hasOwnProperty.call(constants, token)) return constants[token];
      if (Number.isFinite(Number(token))) return Number(token);
      throw new Error(token ? '无法识别「' + token + '」，请检查变量名和运算符。' : '表达式还缺少一个数值或变量。');
    }
    function unary() {
      if (match('-')) return ['neg', unary()];
      if (match('+')) return unary();
      const n = atom();
      return match('^') ? ['^', n, unary()] : n;
    }
    function product() {
      let result = unary();
      while (match('*') || match('/')) result = [tokens[cursor - 1], result, unary()];
      return result;
    }
    function sum() {
      let result = product();
      while (match('+') || match('-')) result = [tokens[cursor - 1], result, product()];
      return result;
    }
    const tree = sum();
    if (cursor !== tokens.length) throw new Error('请检查「' + tokens[cursor] + '」附近的运算符，乘法要写 *。');
    return tree;
  }
  // Kept self-contained so the exported example also works offline.
  function evaluate(node, x, vars) {
    if (typeof node === 'number') return node;
    if (typeof node === 'string') return node === 'x' ? x : vars[node];
    const a = evaluate(node[1], x, vars);
    if (node.length === 2) return node[0] === 'neg' ? -a : Math[node[0]](a);
    const b = evaluate(node[2], x, vars);
    switch (node[0]) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return a / b;
      case '^': return Math.pow(a, b);
    }
  }

  function defaults() {
    return {
      title: '振幅为什么会逐渐变小？', xLabel: '时间 / s', yLabel: '位移 / m', min: 0, max: 6,
      sliders: [
        { name: 'k', label: '衰减系数', min: 0, max: 2, step: 0.05, value: 0.5 },
        { name: 'w', label: '角频率', min: 1, max: 12, step: 0.5, value: 5 },
      ],
      curves: [
        { label: '位移', expr: 'exp(-k*x)*cos(w*x)', color: colors[0] },
        { label: '上包络', expr: 'exp(-k*x)', color: colors[1] },
      ]
    };
  }
  function compile(input) {
    function words(value, fallback, limit = 40) {
      if (value == null || value === '') return fallback;
      if (typeof value !== 'string' || value.length > limit || /[\r\n]/.test(value)) throw new Error('请检查文字长度。');
      return value.trim() || fallback;
    }
    function numeric(value) {
      if ((typeof value !== 'number' && typeof value !== 'string') || !String(value).trim() ||
          !Number.isFinite(+value) || Math.abs(+value) > 1e9) throw new Error('数值不能为空，绝对值不能超过 10⁹。');
      return +value;
    }
    const names = [];
    const min = numeric(input.min), max = numeric(input.max);
    if (min >= max) throw new Error('横轴终点必须大于起点。');
    if (!Array.isArray(input.sliders) || input.sliders.length > 6) throw new Error('最多可放 6 个滑块。');
    if (!Array.isArray(input.curves) || !input.curves.length || input.curves.length > 4) throw new Error('请设置 1 至 4 条曲线。');
    const sliders = input.sliders.map((s, i) => {
      const name = words(s.name, '', 12);
      if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name) || ['x','pi','e',...functions].includes(name)) {
        throw new Error('滑块 ' + (i + 1) + ' 的变量要以字母开头，不能与 x、常数或函数重名。');
      }
      if (names.includes(name)) throw new Error('变量 ' + name + ' 已使用，请换一个名称。');
      names.push(name);
      const min = numeric(s.min), max = numeric(s.max), step = numeric(s.step), value = numeric(s.value);
      if (min >= max || step <= 0 || step > max - min || min + step === min) throw new Error(name + ' 的范围或步长无效。');
      const count = (value - min) / step;
      if (value < min || value > max || Math.abs(count - Math.round(count)) > 1e-6) throw new Error(name + ' 的初值应在范围内，并从最小值起按步长递增。');
      return { name, label: words(s.label, name), min, max, step, value };
    });
    const vars = Object.fromEntries(sliders.map(s => [s.name, s.value]));
    const curves = input.curves.map((c, i) => {
      const label = words(c.label, '曲线 ' + (i + 1)), expr = words(c.expr, '', 240);
      const color = /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : colors[i];
      const tree = parse(expr, names);
      let valid = 0;
      for (let j = 0; j <= 128; j++) {
        const y = evaluate(tree, min + (max - min) * j / 128, vars);
        if (Number.isFinite(y) && Math.abs(y) < 1e100) valid++;
      }
      if (valid < 2) throw new Error(label + ' 在当前范围内无可绘制的曲线，请检查定义域。');
      return { label, expr, color, tree };
    });
    return { title: words(input.title, '函数实验', 80), xLabel: words(input.xLabel, 'x'), yLabel: words(input.yLabel, 'y'), min, max, sliders, curves };
  }

  function showChart(root, chart, calculate, onValue) {
    const node = (tag, text, parent = root) => {
      const el = document.createElement(tag);
      if (text) el.textContent = text;
      parent.appendChild(el);
      return el;
    };
    const line = (parent = root) => {
      const el = node('div', '', parent);
      el.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;min-width:0';
      return el;
    };
    const number = n => Number(n.toPrecision(4)).toString();
    const wrap = node('section');
    wrap.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr);gap:12px;font:14px/1.5 system-ui,sans-serif;overflow-wrap:anywhere';
    node('strong', chart.title, wrap);
    const legend = line(wrap);
    for (const c of chart.curves) {
      const key = node('span', '', legend);
      const dot = node('span', '', key);
      dot.style.cssText = 'display:inline-block;width:16px;border-top:3px solid;margin:0 6px 3px 0';
      dot.style.borderColor = c.color;
      key.append(document.createTextNode(c.label));
    }
    const plot = node('canvas', '', wrap);
    plot.style.cssText = 'display:block;width:100%;height:252px;border-radius:10px;background:rgba(128,128,154,.07)';
    plot.setAttribute('role', 'img');
    plot.setAttribute('aria-label', chart.title + '，' + chart.curves.map(c => c.label + ' ' + c.expr).join('，'));
    const warning = node('small', '', wrap);
    warning.setAttribute('role', 'status');
    const controls = node('div', '', wrap);
    controls.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:12px 20px';
    const values = Object.create(null);
    function draw() {
      const w = plot.clientWidth, h = plot.clientHeight;
      if (!w || !h) return;
      const scale = Math.min(3, window.devicePixelRatio || 1);
      plot.width = Math.round(w * scale);
      plot.height = Math.round(h * scale);
      const ctx = plot.getContext('2d');
      ctx.setTransform(plot.width / w, 0, 0, plot.height / h, 0, 0);
      const samples = Math.max(240, Math.min(960, Math.ceil(w)));
      const sampleX = i => chart.min + i * (chart.max - chart.min) / samples;
      let lo = Infinity, hi = -Infinity;
      const missing = [];
      const series = chart.curves.map(c => {
        const points = [];
        let valid = 0;
        for (let i = 0; i <= samples; i++) {
          const y = calculate(c.tree, sampleX(i), values);
          if (Number.isFinite(y) && Math.abs(y) < 1e100) {
            lo = Math.min(lo, y); hi = Math.max(hi, y); valid++; points.push(y);
          } else points.push(null);
        }
        if (valid < 2) missing.push(c.label);
        return points;
      });
      warning.hidden = !missing.length;
      warning.textContent = missing.length ? missing.join('、') + ' 在当前参数下无有效曲线。' : '';
      if (lo > hi) return;
      const margin = lo === hi ? Math.max(1, Math.abs(lo) * .05) : (hi - lo) * .07;
      lo -= margin; hi += margin;
      const left = w < 350 ? 52 : 64, right = w - 14, top = 32, bottom = h - 48;
      const px = i => left + (right - left) * i / samples;
      const py = y => bottom - (y - lo) * (bottom - top) / (hi - lo);
      const ink = getComputedStyle(wrap).color;
      ctx.font = '12px system-ui, sans-serif'; ctx.fillStyle = ink;
      ctx.fillText(chart.yLabel, 10, 19, w - 16);
      ctx.textAlign = 'right'; ctx.fillText(chart.xLabel, right, h - 8, w - 16);
      for (let i = 0; i <= 4; i++) {
        const y = top + (bottom - top) * i / 4;
        const value = hi - (hi - lo) * i / 4;
        ctx.fillText(number(Math.abs(value) < (hi - lo) * 1e-5 ? 0 : value), left - 6, y + 4, left - 9);
        ctx.strokeStyle = ink; ctx.globalAlpha = .14;
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke(); ctx.globalAlpha = 1;
      }
      const ticks = w < 340 ? 2 : 4;
      for (let i = 0; i <= ticks; i++) {
        ctx.textAlign = !i ? 'left' : i === ticks ? 'right' : 'center';
        ctx.fillText(number(sampleX(samples * i / ticks)), px(samples * i / ticks), bottom + 19, (right - left) / ticks * .65);
      }
      series.forEach((points, i) => {
        ctx.beginPath(); ctx.lineWidth = 2.3; ctx.strokeStyle = chart.curves[i].color;
        let previous = null;
        points.forEach((y, j) => {
          if (y !== null) {
            if (previous === null || (Math.abs(y - previous) > (hi - lo) * .75 && y * previous < 0)) ctx.moveTo(px(j), py(y));
            else ctx.lineTo(px(j), py(y));
          }
          previous = y;
        });
        ctx.stroke();
      });
    }
    chart.sliders.forEach((s, index) => {
      values[s.name] = s.value;
      const label = node('label', '', controls);
      label.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 8px;align-items:center';
      node('span', s.label === s.name ? s.label : s.label + ' · ' + s.name, label);
      const out = node('output', String(s.value), label);
      const field = node('input', '', label);
      field.type = 'range'; field.min = s.min; field.max = s.max; field.step = s.step; field.value = s.value;
      field.setAttribute('aria-label', s.label);
      field.style.cssText = 'width:100%;min-height:30px;margin:0;grid-column:1/-1';
      field.oninput = () => {
        values[s.name] = field.valueAsNumber;
        out.value = field.value;
        draw();
        if (onValue) onValue(index, field.valueAsNumber);
      };
    });
    draw();
    if (!window.ResizeObserver) return () => {};
    const observer = new ResizeObserver(draw);
    observer.observe(plot);
    return () => observer.disconnect();
  }

  const prefix = '```js run\n// blog-plot:v1 ';
  const safe = data => JSON.stringify(data).replace(/</g, '\\u003c').replace(/`/g, '\\u0060').replace(/[\u2028\u2029]/g, t => '\\u' + t.charCodeAt(0).toString(16));
  function markdown(input) {
    const chart = compile(input);
    // Store editable settings once. Keep derived syntax trees separate from
    // the editable data, and never treat Markdown as executable editor code.
    const config = { ...chart, curves: chart.curves.map(({ label, expr, color }) => ({ label, expr, color })) };
    return prefix + safe(config) + '\n' +
      'const chart = ' + safe(chart) + ';\n' + evaluate.toString() + '\n' + showChart.toString() +
      '\nshowChart(demo.root, chart, evaluate);\n```';
  }
  function read(markdown) {
    if (!markdown.startsWith(prefix)) throw new Error('未找到实验配置，请用源码编辑这个示例。');
    const data = JSON.parse(markdown.slice(prefix.length).split('\n')[0]);
    const chart = compile(data);
    return { chart, changed: markdown.trim() !== api.markdown(chart) };
  }
  const api = { compile, evaluate, defaults, colors, functions, markdown, read, prefix,
    draw: (root, chart, update) => showChart(root, chart, evaluate, update) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BlogStudioPlot = api;
})(typeof window !== 'undefined' ? window : globalThis);
