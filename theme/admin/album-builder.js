/* Non-destructive photo workspace. Crops become new media on confirmation. */
(function (global) {
  'use strict';
  function parse(text) {
    const sized = text.trim().match(/^(!\[.*\]\(.*\))\{width=([2-9]\d|100)%\}$/);
    const raw = sized ? sized[1] : text.trim();
    if (!raw.startsWith('![') && !raw.startsWith(':::')) return null;
    const block = raw.match(/^:::\s*(?:gallery|media|图组)(?=[ \t\n])[ \t]*([^\n]*)\n([\s\S]+)\n\s*:::$/i);
    const header = (block?.[1] || '').trim();
    const count = /^(\d+)(?:\s+|$)/.exec(header);
    const caption = header.slice(count?.[0].length || 0);
    const items = [];
    let max = 1;
    for (const line of (block ? block[2] : raw).split('\n')) {
      if (!line.trim()) continue;
      const initial = items.length;
      const rest = line.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_, alt, src, title) => {
        items.push({ src, alt, title: title || '' });
        return '';
      });
      if (rest.trim()) return null;
      max = Math.max(max, items.length - initial);
    }
    if (!items.length || items.some(i => !valid(i.src))) return null;
    return { items, caption, columns: count ? +count[1] : max, ...(sized && { widthPercent: +sized[2] }) };
  }
  function valid(url) {
    return typeof url === 'string' && !/[\\<>\s\x00-\x1f")]/.test(url) &&
      /^(?:https?:\/\/[^/]+\/|\/?assets\/|\.{1,2}\/)/i.test(url) && !/\.(?:mov|webm|mp4|mkv|ogg)(?:\?|$)/i.test(url);
  }
  function pack(model) {
    if (!model.items.length) throw new Error('请至少添加一张图片。');
    const rows = model.items.map(item => {
      if (!valid(item.src)) throw new Error('图片地址无效。');
      if (/[[\]\r\n]/.test(item.alt)) throw new Error('图注请勿使用方括号或换行。');
      if (/["\r\n]/.test(item.title)) throw new Error('图片标题请使用中文引号，勿换行。');
      return '![' + item.alt + '](' + item.src + (item.title ? ' "' + item.title + '"' : '') + ')';
    });
    if (model.single && rows.length === 1 && !model.caption) {
      return rows[0] + (model.widthPercent ? '{width=' + model.widthPercent + '%}' : '');
    }
    const columns = Math.max(1, Math.min(model.items.length, Number(model.columns) || 1));
    return '::: gallery ' + columns + (model.caption ? ' ' + model.caption : '') + '\n' + rows.join('\n') + '\n:::';
  }
  function full(width, height) {
    return { x: 0, y: 0, w: width, h: height, width, height };
  }
  function clamp(v, min, max) { return Math.round(Math.min(max, Math.max(min, v))); }
  function geometry(rect, width, height) {
    const x = clamp(rect.x, 0, width - 1), y = clamp(rect.y, 0, height - 1);
    return { x, y, w: clamp(rect.w, 1, width - x), h: clamp(rect.h, 1, height - y) };
  }
  function original(item) {
    const r = item.rect;
    return !r || (!r.x && !r.y && r.w === item.photo.naturalWidth && r.h === item.photo.naturalHeight &&
      r.w === r.width && r.h === r.height);
  }
  async function outputFile(item) {
    if (original(item)) return item.file;
    const { x, y, w, h, width, height } = item.rect;
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(item.photo, x, y, w, h, 0, 0, width, height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    canvas.width = 1; canvas.height = 1;
    if (!blob) throw new Error('无法生成新图片，请缩小输出尺寸。');
    if (blob.size > 12 * 1024 * 1024) throw new Error('裁剪结果超过 12 MB，请缩小输出尺寸。');
    const stem = (item.file?.name || item.src.split('/').pop()).split('?')[0].replace(/\.[^.]+$/, '').slice(0, 35);
    return new File([blob], stem + '-crop.png', { type: blob.type });
  }

  function mount(ui) {
    const { controls, preview, raw, context, button, hint, row, make, field } = ui;
    const initial = raw ? parse(raw) : { items: [], columns: 2, caption: '' };
    if (!initial) throw new Error('无法读取这组图片，请使用源码编辑。');
    const items = initial.items, blobs = [];
    let selected = null, drag, frame;
    const actions = row(controls, 'composer-actions');
    const upload = make('input', controls);
    upload.hidden = true; upload.type = 'file'; upload.multiple = true;
    upload.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif';
    const choose = button(actions, '选择本地图片', () => upload.click());
    const browser = make('details', controls, '', 'composer-library');
    make('summary', browser, '从图片库添加');
    const search = field(browser, '搜索文件名', '', 'search');
    const grid = make('div', browser, '', 'album-library');
    hint(controls, '可多选本地文件。应用时上传新图，原图保留。裁剪动图会生成静态 PNG。');
    const group = row(controls);
    const columns = field(group, '每行张数', initial.columns, 'select',
      [...new Set([1, 2, 3, 4, initial.columns])].map(n => [n, n + ' 张']));
    const caption = field(group, '整组图注', initial.caption);
    const list = make('div', controls, '', 'album-thumbs');
    const edit = make('div', controls, '', 'album-fields');
    const order = row(edit, 'composer-actions');
    const prev = button(order, '向前移', () => move(-1));
    const next = button(order, '向后移', () => move(1));
    button(order, '移除本图', () => {
      if (selected.photo) selected.photo.onload = selected.photo.onerror = null;
      const i = items.indexOf(selected); items.splice(i, 1); activate(items[Math.min(i, items.length - 1)]);
    });
    const title = field(edit, '图片标题', '');
    const alt = field(edit, '图注与替代文字', '');
    const crop = make('section', edit, '', 'album-crop');
    const selection = row(crop, 'composer-limits');
    const numeric = {};
    for (const [key, name] of Object.entries({ x: '左边距', y: '上边距', w: '裁剪宽度', h: '裁剪高度' })) {
      numeric[key] = field(selection, name, 0, 'number');
      numeric[key].step = '1'; numeric[key].min = ['x','y'].includes(key) ? 0 : 1;
    }
    const size = row(crop);
    numeric.width = field(size, '输出宽度 px', 0, 'number');
    numeric.height = field(size, '输出高度 px', 0, 'number');
    const lock = field(crop, '等比缩放', true, 'checkbox');
    const ratios = row(crop, 'composer-actions');
    for (const [name, aspect] of [['1:1', 1], ['4:3', 4/3], ['16:9', 16/9], ['3:4', 3/4]]) {
      button(ratios, name, () => {
        const { naturalWidth: a, naturalHeight: b } = selected.photo;
        const w = Math.min(a, Math.round(b * aspect)), h = Math.min(b, Math.round(a / aspect));
        recrop({ x: (a - w) / 2, y: (b - h) / 2, w, h });
      });
    }
    button(ratios, '恢复原图', () => recrop(full(selected.photo.naturalWidth, selected.photo.naturalHeight)));
    const imagePane = make('section', preview, '', 'album-image');
    imagePane.hidden = crop.hidden = true;
    const canvas = make('canvas', imagePane);
    canvas.setAttribute('aria-label', '拖动选框裁剪图片，也可在左侧输入精确像素。');
    const note = hint(preview, '');
    const gallery = make('div', preview, '', 'album-result');
    const summary = hint(preview, '');

    function add(item) { items.push(item); activate(item); }
    function showItems() {
      if (!browser.open) return;
      grid.replaceChildren();
      for (const image of context.images.filter(im => im.name.toLowerCase().includes(search.value.toLowerCase()))) {
        const b = button(grid, '', () => add({ src: image.src, title: '', alt: '' }));
        b.title = image.name;
        const img = make('img', b);
        img.alt = image.name; img.loading = 'lazy'; img.src = image.src;
      }
      if (!grid.childElementCount) hint(grid, '找不到匹配的图片。');
    }
    browser.ontoggle = showItems;
    search.oninput = showItems;
    upload.onchange = () => {
      const files = Array.from(upload.files);
      upload.value = '';
      if (files.some(f => f.size > 12 * 1024 * 1024 || !upload.accept.split(',').includes(f.type))) {
        ui.message('请选择 PNG、JPEG、WebP、GIF 或 AVIF 文件，每张不超过 12 MB。');
        return;
      }
      for (const file of files) {
        const url = URL.createObjectURL(file);
        const item = { file, src: url, title: '', alt: '' };
        blobs.push(url); items.push(item); prepare(item);
      }
      if (files.length) activate(items.at(-1));
    };
    function move(direction) {
      const i = items.indexOf(selected), j = i + direction;
      if (j < 0 || j >= items.length) return;
      [items[i], items[j]] = [items[j], items[i]]; activate(selected);
    }
    function prepare(item) {
      if (item.photo) return;
      const photo = item.photo = new Image();
      photo.onload = () => {
        if (new URL(item.src, location.href).origin === location.origin) item.rect = full(photo.naturalWidth, photo.naturalHeight);
        if (item === selected) sync();
        ui.update();
      };
      photo.onerror = () => { item.error = true; ui.update(); };
      photo.src = item.src;
    }
    function activate(item) {
      selected = item;
      edit.hidden = !item; drag = null;
      list.replaceChildren();
      items.forEach((entry, i) => {
        const b = button(list, '', () => activate(entry));
        b.setAttribute('aria-pressed', String(entry === selected));
        const img = make('img', b);
        img.src = entry.src; img.alt = '第 ' + (i + 1) + ' 张';
      });
      if (item) {
        prev.disabled = item === items[0]; next.disabled = item === items.at(-1);
        alt.value = item.alt; title.value = item.title;
        prepare(item);
      }
      sync(); ui.update();
    }
    function sync(skip) {
      if (!selected?.rect) return;
      for (const [key, field] of Object.entries(numeric)) if (key !== skip) field.value = selected.rect[key];
    }
    function recrop(next, skip) {
      const { naturalWidth: w, naturalHeight: h } = selected.photo;
      const r = geometry(next, w, h);
      selected.rect = { ...r, width: r.w, height: r.h };
      sync(skip); ui.update();
    }
    title.oninput = () => { selected.title = title.value; };
    alt.oninput = () => { selected.alt = alt.value; };
    for (const [key, input] of Object.entries(numeric)) {
      input.oninput = () => {
        const n = input.valueAsNumber;
        if (!Number.isFinite(n)) return;
        const rect = selected.rect;
        if (key === 'width' || key === 'height') {
          rect[key] = Math.round(n);
          if (lock.checked) {
            if (key === 'width') rect.height = Math.max(1, Math.round(n * rect.h / rect.w));
            else rect.width = Math.max(1, Math.round(n * rect.w / rect.h));
          }
          sync(key);
        } else recrop({ ...rect, [key]: n }, key);
      };
      input.onchange = () => { sync(); ui.update(); };
    }
    function point(event) {
      const box = canvas.getBoundingClientRect(), img = selected.photo;
      return {
        x: clamp((event.clientX - box.left) * img.naturalWidth / box.width, 0, img.naturalWidth),
        y: clamp((event.clientY - box.top) * img.naturalHeight / box.height, 0, img.naturalHeight)
      };
    }
    canvas.onpointerdown = event => {
      if (event.button !== 0 || drag || !selected?.rect) return;
      const { x, y } = point(event), r = selected.rect, img = selected.photo;
      const full = r.w === img.naturalWidth && r.h === img.naturalHeight;
      const moving = !full && x > r.x && x < r.x+r.w && y > r.y && y < r.y+r.h;
      drag = { id: event.pointerId, moving, x, y, rect: { ...r } };
      canvas.setPointerCapture(event.pointerId);
    };
    canvas.onpointermove = event => {
      if (!drag || drag.id !== event.pointerId) return;
      const p = point(event), img = selected.photo;
      const { x, y, rect: r } = drag;
      if (drag.moving) {
        selected.rect = { ...r, x: clamp(r.x + p.x - x, 0, img.naturalWidth - r.w), y: clamp(r.y + p.y - y, 0, img.naturalHeight - r.h) };
        sync(); ui.update();
      } else {
        recrop({ x: Math.min(x, p.x), y: Math.min(y, p.y), w: Math.abs(x - p.x), h: Math.abs(y - p.y) });
      }
    };
    canvas.onlostpointercapture = canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };
    function draw() {
      const item = selected;
      imagePane.hidden = crop.hidden = !item?.rect;
      if (!item) { note.textContent = '从图库或本地添加图片，选择一张即可裁剪。'; return; }
      if (!item.rect) {
        note.textContent = item.error ? '图片无法载入。' : item.photo.complete ? '外链图片可设置图注和排序。裁剪请上传本地文件。' : '正在打开图片…';
        return;
      }
      const r = item.rect, img = item.photo, w = img.naturalWidth, h = img.naturalHeight;
      const ratio = Math.min(1280 / w, 810 / h, 2);
      const cw = Math.max(1, Math.round(w * ratio)), ch = Math.max(1, Math.round(h * ratio));
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(cw/w,0,0,ch/h,0,0);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0); ctx.fillStyle = '#0009'; ctx.beginPath();
      ctx.rect(0, 0, w, h); ctx.rect(r.x, r.y, r.w, r.h); ctx.fill('evenodd');
      // Mobile opens the control tab first. A hidden canvas has no CSS width;
      // never let that produce a selection border as wide as the image.
      ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, cw / (canvas.clientWidth || cw)) / ratio * 1.6;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      note.textContent = w + ' × ' + h + ' → ' + r.width + ' × ' + r.height + ' px。拖动框内可平移，在框外拖动可重新选区。';
    }
    function renderLayout() {
      gallery.style.setProperty('--album-count', Math.max(1, Math.min(items.length, +columns.value)));
      // Moving the crop rectangle only invalidates this image's thumbnail.
      // Leave the remaining images mounted, including external and animated ones.
      for (const [index, item] of items.entries()) {
        const figure = item.figure ||= make('figure');
        if (gallery.children[index] !== figure) gallery.insertBefore(figure, gallery.children[index] || null);
        const stamp = JSON.stringify([item.alt, item.title, item.rect]);
        if (stamp === item.rendered) continue;
        item.rendered = stamp;
        figure.replaceChildren();
        if (item.rect && !original(item)) {
          const { x, y, w, h, width, height } = item.rect;
          const thumb = make('canvas', figure);
          if (width < 1 || height < 1) continue;
          const ratio = Math.min(512 / width, 320 / height, 1);
          thumb.width = Math.max(1, Math.round(width * ratio)); thumb.height = Math.max(1, Math.round(height * ratio));
          thumb.getContext('2d').drawImage(item.photo, x, y, w, h, 0, 0, thumb.width, thumb.height);
        } else {
          const thumb = make('img', figure); thumb.src = item.src; thumb.alt = item.alt;
        }
        figure.title = item.title;
        if (item.alt || item.title) make('figcaption', figure, item.alt || item.title);
      }
      while (gallery.children.length > items.length) gallery.lastElementChild.remove();
      summary.textContent = caption.value;
    }
    function check() {
      if (!items.length) throw new Error('请至少添加一张图片。');
      for (const item of items) {
        if (item.error || item.file && !item.rect) throw new Error('图片尚未就绪，请检查文件。');
        if (item.rect && !original(item)) {
          const { width, height } = item.rect;
          if (width < 1 || height < 1 || width > 8192 || height > 8192 || width * height > 16777216) {
            throw new Error('请检查输出尺寸，最长边 8192 px，最多 1600 万像素。');
          }
        }
      }
      pack({ items: items.map(i => i.file ? { ...i, src: '/assets/temp.png' } : i), columns: columns.value, caption: caption.value });
    }
    function update() {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = null; draw(); renderLayout();
      });
      if (selected?.rect && Object.values(numeric).some(input => !input.value)) throw new Error('请填写图片尺寸。');
      check();
    }
    async function save() {
      check();
      const result = [];
      for (const item of items) {
        const stamp = JSON.stringify(item.rect);
        let src = item.src;
        if (item.file || !original(item)) {
          if (item.saved?.stamp !== stamp) {
            const file = await outputFile(item);
            item.saved = { stamp, path: await context.upload(file) };
          }
          src = item.saved.path;
        }
        result.push({ src, alt: item.alt, title: item.title });
      }
      return { markdown: pack({ items: result, columns: columns.value, caption: caption.value.trim(),
        single: raw.startsWith('!['), widthPercent: initial.widthPercent }) };
    }
    activate(items[0]);
    const observer = window.ResizeObserver && new ResizeObserver(draw);
    observer?.observe(canvas);
    return { focus: choose, update, save, destroy() {
      if (frame) cancelAnimationFrame(frame);
      for (const item of items) if (item.photo) item.photo.onload = item.photo.onerror = null;
      observer?.disconnect();
      blobs.forEach(url => URL.revokeObjectURL(url));
    } };
  }
  const api = { mount, parse, pack, geometry };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BlogStudioAlbum = api;
})(typeof window !== 'undefined' ? window : globalThis);
