/* Isolate manuscript code from the trusted editor. All report text is plain text. */
(function () {
  'use strict';
  const preview = document.getElementById('preview');
  const sizes = document.querySelector('.preview-sizes');
  if (preview && sizes) {
    const buttons = sizes.querySelectorAll('[data-device]');
    const output = document.getElementById('previewSize');
    let width = 0;
    function fit() {
      const available = preview.clientWidth;
      const frame = preview.querySelector('iframe');
      if (!frame || !available) return;
      const scale = width ? Math.min(1, available / width) : 1;
      preview.classList.toggle('is-sized', !!width);
      preview.style.setProperty('--device-width', (width || available) + 'px');
      preview.style.setProperty('--device-height', Math.round(preview.clientHeight / scale) + 'px');
      preview.style.setProperty('--device-scale', scale);
      output.textContent = (width || available) + ' px' + (scale < 1 ? ' · ' + Math.round(100 * scale) + '%' : '');
    }
    buttons.forEach(button => button.addEventListener('click', () => {
      width = Number(button.dataset.device);
      buttons.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
      fit();
    }));
    if (window.ResizeObserver) new ResizeObserver(fit).observe(preview);
    else window.addEventListener('resize', fit);
    new MutationObserver(fit).observe(preview, {childList:true});
  }

  function element(tag, className, text) {
    const el = document.createElement(tag);
    el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  // Only an explicit click launches the same sandbox as the public page.
  // Wait for errors during initial rendering and promise callbacks as well.
  function probe(demo, signal) {
    return new Promise(resolve => {
      const token = crypto.getRandomValues(new Uint32Array(4)).join('.');
      const frame = element('iframe', 'proof-sandbox');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.tabIndex = -1;
      frame.setAttribute('aria-hidden', 'true');
      const deadline = setTimeout(() => finish('初始化超时，请单独运行检查'), 7000);
      let settle;
      function finish(reason) {
        clearTimeout(deadline); clearTimeout(settle);
        window.removeEventListener('message', receive);
        signal.removeEventListener('abort', stop);
        frame.remove();
        resolve(reason);
      }
      function stop() { finish('已停止'); }
      function receive(event) {
        const m = event.data;
        if (!m || event.source !== frame.contentWindow || m.__demoToken !== token) return;
        const p = m.payload || {};
        if (m.type === 'error' || (m.type === 'log' && p.level === 'error')) {
          finish(String(p.text || '脚本报错').slice(0,240));
        } else if (m.type === 'done') {
          if (p.ok === false) finish('脚本未完成');
          else settle = setTimeout(() => finish(''), 350);
        }
      }
      frame.srcdoc = window.BlogCheckFrame({code:demo.code, lang:demo.lang}, token);
      signal.addEventListener('abort', stop, {once:true});
      window.addEventListener('message', receive);
      document.body.append(frame);
    });
  }

  function checkMath(formula) {
    if (!window.katex) return '公式引擎未加载';
    if (!formula.tex.trim()) return '公式为空';
    try {
      window.katex.renderToString(formula.tex, {
        throwOnError:true, strict:false, trust:false, displayMode:formula.display, maxExpand:1000
      });
    } catch (e) { return String(e.message).replace(/^KaTeX parse error:\s*/, '').slice(0,210); }
    return '';
  }

  async function open(options) {
    if (document.querySelector('#proofDialog[open]')) return;
    const dialog = element('dialog', 'proof-dialog');
    dialog.id = 'proofDialog';
    dialog.setAttribute('aria-labelledby','proofHeading');
    dialog.innerHTML = '<header class="modal-head"><h2 id="proofHeading"></h2>' +
      '<button class="icon" aria-label="关闭体检">✕</button></header>' +
      '<div class="proof-main"><p class="proof-info"></p><div class="proof-counts"></div>' +
      '<p class="proof-state" role="status">正在读取文稿和检查引用…</p>' +
      '<div class="proof-actions"><button class="btn tiny" hidden data-test-demos>运行示例</button>' +
      '<button class="btn tiny" hidden data-test-links>联网检查外链</button></div>' +
      '<p class="proof-method"></p><div class="proof-results"></div></div>' +
      '<footer><button type="button" class="btn ghost" data-proof-dismiss>关闭</button>' +
      '<button type="button" class="btn primary" data-proof-next hidden>继续到发布确认</button></footer>';
    const find = s => dialog.querySelector(s);
    const state = find('.proof-state'), results = find('.proof-results'), next = find('[data-proof-next]');
    const run = find('[data-test-demos]'), links = find('[data-test-links]');
    const controller = new AbortController();
    const {signal} = controller;
    let running = false;
    find('#proofHeading').textContent = options.current ? '文档体检' : options.deploy ? '发布前检查' : '全站体检';
    find('.proof-info').textContent = options.current ? '包含编辑中的正文与文档信息，点击问题可以回到原文。'
      : '检查已保存的文章、项目、课件和页面，草稿与未保存改动不计入。';
    find('.icon').onclick = find('[data-proof-dismiss]').onclick = () => dialog.close();
    dialog.addEventListener('close', () => { controller.abort(); dialog.remove(); }, {once:true});
    dialog.addEventListener('keydown', e => e.stopPropagation());
    document.body.append(dialog);
    dialog.showModal();
    next.onclick = () => { if (!running) { dialog.close(); options.deploy(); } };
    try {
      const data = await options.api('/api/preflight', {body:{current:options.current}, signal});
      if (signal.aborted) return;
      const issues = data.issues;
      const urls = [...new Set(data.external.map(item => item.url))];
      for (const formula of data.formulas) {
        const message = checkMath(formula);
        if (message) issues.push({...formula, category:'公式', level:'error', message});
      }
      let demosChecked = !data.demos.length, externalChecked = !urls.length;
      function render() {
        const errors = issues.filter(i => i.level === 'error').length;
        state.textContent = errors ? errors + ' 处错误，建议修正后重新检查。' :
          '本地检查通过' + (issues.length ? '，有 ' + issues.length + ' 条建议可复核。' : '。');
        state.classList.toggle('has-errors', !!errors);
        const counts = find('.proof-counts');
        counts.replaceChildren();
        for (const [num,label] of [[data.count,'篇内容'],[data.references,'处引用'],[data.formulas.length,'个公式'],[data.demos.length,'个示例']]) {
          const cell = element('div','');
          cell.append(element('b','',String(num)),element('span','',label));
          counts.append(cell);
        }
        run.hidden = !data.demos.length;
        links.hidden = !urls.length;
        run.textContent = demosChecked ? '重新运行示例' : '运行 ' + data.demos.length + ' 个示例';
        links.textContent = externalChecked ? '复查外链' : '联网检查 ' + urls.length + ' 条外链';
        find('.proof-method').textContent = [
          '文字检查提示常见错字和重复标点。',
          data.demos.length ? (demosChecked ? '已检查示例启动和初始输出。' : '示例尚未执行，点击运行后在沙箱内检查。') : '',
          urls.length ? (externalChecked ? '外链已检查。受限或超时的地址需手动确认。'
            : '外链尚未验证。选择联网检查会向目标网站发送 HEAD 请求。') : ''
        ].join('');
        next.hidden = !options.deploy;
        next.disabled = running || errors > 0 || !demosChecked;
        next.title = errors ? '请修复错误再发布' : !demosChecked ? '请先运行示例' : '';
        results.replaceChildren();
        for (const issue of [...issues].sort((a,b) => Number(b.level === 'error') - Number(a.level === 'error'))) {
          const row = element('button','proof-row ' + issue.level);
          row.type = 'button';
          row.append(element('span','proof-tag',issue.category),
            element('strong','',issue.title + (issue.line ? ' · 第 ' + issue.line + ' 行' : ' · 文档信息')),
            element('span','proof-message',issue.message));
          row.onclick = () => { dialog.close(); options.jump(issue); };
          results.append(row);
        }
      }
      async function batch(button, tasks, concurrency, label, work, done) {
        if (running) return;
        running = run.disabled = links.disabled = next.disabled = true;
        let cursor = 0, count = 0;
        state.textContent = label + ' 0 / ' + tasks.length;
        const process = async () => {
          while (!signal.aborted && cursor < tasks.length) {
            await work(tasks[cursor++]);
            state.textContent = label + ' ' + (++count) + ' / ' + tasks.length;
          }
        };
        try {
          await Promise.all(Array.from({length:Math.min(concurrency,tasks.length)}, process));
          if (signal.aborted) return;
          done();
          render();
        } catch (e) {
          if (!signal.aborted) state.textContent = '检查未完成，请重试。' + e.message;
        } finally {
          running = run.disabled = links.disabled = false;
          button.focus();
          if (!signal.aborted) next.disabled = !demosChecked || issues.some(i => i.level === 'error');
        }
      }
      function replaceBatch(source, messages) {
        for (let i=issues.length-1; i>=0; i--) if (issues[i].source === source) issues.splice(i,1);
        issues.push(...messages);
      }
      run.onclick = () => {
        const messages = [];
        batch(run, data.demos, 3, '运行示例', async demo => {
          const message = await probe(demo, signal);
          if (message) messages.push({...demo, message, source:'demo', category:'实验', level:'error'});
        }, () => { replaceBatch('demo', messages); demosChecked = true; });
      };
      links.onclick = () => {
        const messages = [];
        batch(links, urls, 4, '检查外链', async url => {
          let result;
          try { result = await options.api('/api/preflight/link', {body:{url},signal}); }
          catch (e) { result = {state:'unknown',detail:e.message}; }
          if (result.state === 'ok') return;
          for (const item of data.external.filter(item => item.url === url)) {
            messages.push({...item, source:'remote', category:item.image ? '图片' : '外链',
              level:result.state === 'broken' ? 'error' : 'hint', message:result.detail + ' · ' + url});
          }
        }, () => { replaceBatch('remote', messages); externalChecked = true; });
      };
      render();
    } catch (e) {
      if (!signal.aborted) state.textContent = '读取失败，请重新检查。' + e.message;
    }
  }
  window.BlogPreflight = {open};
})();
