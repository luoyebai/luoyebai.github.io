// Opt-in, manual synchronization. The relay sees the channel and sealed data only.
(() => {
  'use strict';
  const cap = 4 * 1024 * 1024;
  const digest = /^[0-9a-f]{64}$/;
  const serialize = JSON.stringify;
  const index = items => new Map(items.map(item => [item.id, item]));
  const prefix = base => 'blog.annotations.sync.v1:' + base + ':';
  const offline = '此站点未启用设备同步，可使用 JSON 备份。';
  class SyncError extends Error {}
  function requireValid(ok) {
    if (!ok) throw new SyncError('数据校验失败，请检查密钥或备份。');
  }
  function encode(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decode(text) {
    requireValid(typeof text === 'string' && /^[A-Za-z0-9_-]+$/.test(text) && text.length % 4 !== 1);
    const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    requireValid(encode(bytes) === text);
    return bytes;
  }
  async function pairing(text) {
    requireValid(text.length === 43);
    const bytes = decode(text);
    requireValid(bytes.length === 32);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const channel = Array.from(hash, v => v.toString(16).padStart(2, '0')).join('');
    const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
    const params = iv => ({name:'AES-GCM', iv, additionalData:hash});
    return {
      channel,
      async seal(payload) {
        const plain = new TextEncoder().encode(serialize(payload));
        if (plain.length + 28 > cap * .75) throw new SyncError('笔记超过同步上限，请先导出 JSON 备份。');
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = new Uint8Array(12 + plain.length + 16);
        data.set(iv);
        data.set(new Uint8Array(await crypto.subtle.encrypt(params(iv), key, plain)), 12);
        return encode(data);
      },
      async open(text) {
        requireValid(typeof text === 'string' && text.length >= 38 && text.length <= cap);
        const bytes = decode(text);
        try {
          const result = await crypto.subtle.decrypt(params(bytes.subarray(0,12)), key, bytes.subarray(12));
          return JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(result));
        } catch (_) { throw new SyncError('无法解密，请检查密钥。未写入任何笔记。'); }
      }
    };
  }

  // Keep IDs and logical clocks per paired device, never a second copy of the
  // note text. Undo restores an old record verbatim, but counts as a new edit.
  function clocks(raw) {
    if (!raw) return [];
    const rows = JSON.parse(raw);
    requireValid(Array.isArray(rows) && rows.every(r => r && typeof r.id === 'string' &&
      /^[\w.-]{1,128}$/.test(r.id) && Number.isSafeInteger(r.updated) && r.updated >= 0 &&
      typeof r.deleted === 'boolean') && index(rows).size === rows.length);
    return rows;
  }
  function changed(base, before, after) {
    try {
      const channels = Object.keys(localStorage).filter(k => k.startsWith(prefix(base)));
      if (!channels.length) return;
      const previous = index(before), next = index(after);
      for (const key of channels) {
        const rows = clocks(localStorage.getItem(key));
        let dirty = false;
        for (const row of rows) {
          const a = previous.get(row.id), b = next.get(row.id);
          if (a === b || serialize(a) === serialize(b)) continue;
          row.updated = Math.max(Date.now(), row.updated + 1, b?.updated || 0);
          row.deleted = !b;
          dirty = true;
        }
        if (dirty) localStorage.setItem(key, serialize(rows));
      }
    } catch (_) { /* Sync also reconciles missing IDs against the last snapshot. */ }
  }
  function merge(notes, versions, remote, validate, now = Date.now()) {
    requireValid(remote?.version === 1 && Array.isArray(remote.deleted));
    try { validate(remote.notes); } catch (_) { throw new SyncError('远端笔记格式无效，已停止同步。'); }
    const current = index(notes), prior = index(versions), merged = index(remote.notes);
    for (const row of remote.deleted) {
      requireValid(row && typeof row.id === 'string' && /^[\w.-]{1,128}$/.test(row.id) &&
        Number.isSafeInteger(row.updated) && row.updated >= 0 && !merged.has(row.id));
      merged.set(row.id, {id:row.id, updated:row.updated, deleted:true});
    }
    // A deletion wins a tied clock. Resolve simultaneous edits in either order.
    function offer(row) {
      const other = merged.get(row.id);
      if (!other || row.updated > other.updated || (row.updated === other.updated &&
        (row.deleted || (!other.deleted && serialize(row) > serialize(other))))) merged.set(row.id, row);
    }
    for (const note of notes) {
      const was = prior.get(note.id);
      const clock = was?.deleted ? Math.max(now, was.updated + 1) : was?.updated || 0;
      offer({...note, updated:Math.max(note.updated, clock)});
    }
    for (const {id, updated, deleted} of versions) {
      if (!current.has(id)) offer({id, updated:deleted ? updated : Math.max(now, updated + 1), deleted:true});
    }
    const rows = Array.from(merged.values()).sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const payload = { version:1, notes:rows.filter(n => !n.deleted),
      deleted:rows.filter(n => n.deleted).map(({id, updated}) => ({id, updated})) };
    const snapshot = rows.map(({id, updated, deleted}) => ({id, updated, deleted:!!deleted}));
    const local = payload.notes.map(n => {
      // Suppress a timestamp-only undo entry. Store the effective time in the snapshot.
      const item = current.get(n.id);
      return item && serialize({...item,updated:n.updated}) === serialize(n) ? item : n;
    }).sort((a,b) => b.updated - a.updated);
    return {payload, snapshot, local};
  }

  async function exchange(api, text, signal) {
    const {channel, seal, open} = await pairing(text);
    const url = api.base + '/notes-sync/v1/' + channel;
    const storage = prefix(api.base) + channel;
    const get = {signal, cache:'no-store', credentials:'omit', redirect:'error', mode:'same-origin', referrerPolicy:'no-referrer'};
    function check(response) {
      if ([413,507].includes(response.status)) throw new SyncError('同步空间不足，请先导出 JSON 备份。');
      if ([404,405,501].includes(response.status) || !response.headers.get('content-type')?.includes('application/json')) {
        throw new SyncError(offline);
      }
      if (response.status !== 200) throw new SyncError('同步服务暂不可用，请稍后再试。');
    }
    for (let retry = 0; retry < 4; retry++) {
      const response = await fetch(url, get);
      check(response);
      const {revision, data} = await response.json();
      requireValid((revision === '' && data === '') || (typeof revision === 'string' && digest.test(revision) && !!data));
      const remote = data ? await open(data) : {version:1, notes:[], deleted:[]};
      const before = api.read();
      let saved = localStorage.getItem(storage);
      const versions = clocks(saved);
      const {payload, snapshot, local} = merge(before, versions, remote, api.validate);
      const stale = () => saved !== localStorage.getItem(storage) || serialize(before) !== serialize(api.read());
      if (serialize(remote) !== serialize(payload)) {
        const body = serialize({revision, data:await seal(payload)});
        if (stale()) continue;
        // Another tab may delete a first-time upload while the PUT is in
        // flight. Record that ID before sending, so the retry cannot revive it.
        const known = index(versions);
        const additions = before.filter(n => !known.has(n.id)).map(({id,updated}) => ({id,updated,deleted:false}));
        if (additions.length) {
          saved = serialize(versions.concat(additions));
          localStorage.setItem(storage, saved);
        }
        const write = await fetch(url, {...get, method:'PUT', headers:{'Content-Type':'application/json'}, body});
        if (write.status === 409) continue;
        check(write);
        requireValid(digest.test((await write.json())?.revision));
      }
      if (stale()) continue;
      if (!api.apply(before, local)) throw new SyncError('本机写入失败，请检查浏览器存储空间后重试。');
      localStorage.setItem(storage, serialize(snapshot));
      return local.length;
    }
    throw new SyncError('其他设备正在修改笔记，请稍后再同步。');
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = {encode, pairing, merge, changed, clocks};
    return;
  }

  function element(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  function button(label, fn, cls = 'study-btn') {
    const node = element('button', cls, label);
    node.type = 'button';
    node.addEventListener('click', fn);
    return node;
  }
  let memory = '';
  function mount(container, api) {
    const rememberKey = 'blog.annotations.key.v1:' + api.base;
    let shell;
    function show() {
      if (shell?.open) return;
      shell = element('dialog', 'study-dialog study-sync');
      const head = element('header','study-header');
      const title = element('h2', '', '设备同步');
      title.id = 'study-sync-title';
      shell.setAttribute('aria-labelledby', title.id);
      const dismiss = button('×', () => shell.close(), 'study-dismiss');
      dismiss.setAttribute('aria-label', '关闭');
      head.append(title, dismiss);
      const body = element('div', 'study-body');
      shell.append(head, body);
      let saved = '', available = !!window.crypto?.subtle, pending;
      const feedback = element('p','study-sync-status study-dim');
      feedback.setAttribute('role','status');
      function say(message, error = false) {
        feedback.textContent = message;
        feedback.classList.toggle('is-error', error);
      }
      try { saved = localStorage.getItem(rememberKey) || ''; }
      catch (_) { available = false; }
      const intro = element('p','study-dim','首台设备生成密钥，其他设备粘贴同一把密钥。每次点击「立即同步」才会合并笔记和删除记录。');
      const label = element('label','', '配对密钥');
      label.htmlFor = 'study-sync-key';
      const key = element('input', 'study-search');
      key.id = label.htmlFor;
      key.type = 'password';
      key.autocomplete = 'new-password';
      key.spellcheck = false;
      key.autocapitalize = 'off';
      key.placeholder = '粘贴 43 位密钥';
      key.value = memory || saved;
      const reveal = button('显示', () => {
        const hidden = key.type === 'password';
        key.type = hidden ? 'text' : 'password';
        reveal.textContent = hidden ? '隐藏' : '显示';
      });
      const line = element('div', 'study-sync-input');
      line.append(key, reveal);
      const remember = element('input');
      remember.type = 'checkbox';
      remember.checked = !!saved;
      const choice = element('label', 'study-flex study-dim');
      choice.append(remember, '同步成功后在本机记住密钥');
      const generate = button('生成密钥', () => {
        key.value = encode(crypto.getRandomValues(new Uint8Array(32)));
        update();
        say('请先复制密钥并妥善保管，丢失后无法找回。');
      });
      const copy = button('复制密钥', async () => {
        try {
          await navigator.clipboard.writeText(key.value.trim());
          say('已复制密钥，请勿与他人分享。');
        } catch (_) {
          key.type = 'text'; reveal.textContent = '隐藏';
          key.focus(); key.select(); say('请手动复制选中的密钥。');
        }
      });
      const forget = button('忘记密钥', () => {
        try { localStorage.removeItem(rememberKey); }
        catch (_) { say('无法移除本机密钥，请检查存储设置。', true); return; }
        key.value = saved = memory = '';
        key.type = 'password'; reveal.textContent = '显示';
        remember.checked = false;
        update();
        say('已清除本机密钥，笔记和删除记录仍保留。');
      });
      const tools = element('div','study-flex');
      tools.append(generate, copy, forget);
      const sync = button('立即同步', async () => {
        if (pending) return;
        pending = new AbortController();
        const timer = setTimeout(() => pending.abort(), 20000);
        update();
        say('正在安全合并笔记…');
        try {
          const text = key.value.trim();
          const total = await exchange(api, text, pending.signal);
          memory = text;
          saved = remember.checked ? text : '';
          if (saved) localStorage.setItem(rememberKey, text);
          else localStorage.removeItem(rememberKey);
          say('同步完成，共 ' + total + ' 条笔记。');
        } catch (error) {
          const message = error instanceof SyncError ? error.message :
            error.name === 'QuotaExceededError' ? '本机存储空间不足，请导出备份并重试。' :
              '同步未完成，请检查网络和同步服务后重试。';
          say(message, true);
        } finally {
          clearTimeout(timer);
          pending = null;
          update();
        }
      }, 'study-btn study-sync-run');
      const warning = element('p','study-dim study-sync-warning',
        '仅向本站发送加密后的内容。持有密钥即可读写全部笔记，请妥善保存。共用设备请勿记住密钥。');
      function update() {
        const busy = !!pending, empty = !key.value.trim();
        generate.disabled = busy || !available || !empty;
        reveal.disabled = busy || empty;
        copy.disabled = busy || empty;
        forget.disabled = busy || (empty && !memory && !saved);
        remember.disabled = key.disabled = busy || !available;
        sync.disabled = busy || !available || empty;
        sync.textContent = busy ? '同步中…' : '立即同步';
      }
      key.addEventListener('input', () => { update(); say(''); });
      key.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) sync.click(); });
      body.append(intro, label, line, tools, warning, choice, sync, feedback);
      update();
      if (!available) say('需要 HTTPS 或本机地址，并允许浏览器存储。', true);
      document.body.append(shell);
      shell.addEventListener('keydown', e => e.stopPropagation());
      shell.addEventListener('close', () => {
        pending?.abort();
        key.value = '';
        shell.remove();
      }, {once:true});
      shell.showModal();
    }
    const open = button('设备同步', show);
    container.append(open);
    return () => { shell?.close(); open.remove(); };
  }
  window.BlogAnnotationSync = {mount, changed};
})();
