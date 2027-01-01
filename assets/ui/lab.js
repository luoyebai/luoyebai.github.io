// 站点实验共用的原生控件。保留表单、焦点、键盘与屏幕阅读器语义。
export function node(tag, name = '', label = '') {
  const el = document.createElement(tag);
  if (name) el.className = name;
  if (label) el.textContent = label;
  return el;
}

export function text(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

export function button(parent, name, label, click) {
  const el = node('button', name, label);
  el.type = 'button';
  el.addEventListener('click', click);
  parent.append(el);
  return el;
}

// 一个可截断的按钮显示当前值，展开后保留完整选项。旧版浏览器使用系统选择器。
export function fitChoice(menu) {
  if (CSS.supports('appearance:base-select') && 'HTMLSelectedContentElement' in window) {
    const trigger = node('button');
    trigger.type = 'button';
    trigger.append(node('selectedcontent'));
    menu.prepend(trigger);
  }
}

export function choice(parent, {id, label, describe, change}) {
  const field = node('label','',label);
  const menu = node('select');
  menu.id = id;
  fitChoice(menu);
  menu.addEventListener('change', () => change(menu.value));
  field.append(menu);
  parent.append(field);
  return (items, value) => {
    const names = items.map(describe);
    const options = menu.options;
    if (options.length !== items.length || items.some((item, i) =>
      options[i].value !== item.id || options[i].textContent !== names[i])) {
      menu.options.length = 0;
      menu.append(...items.map((item,i) => new Option(names[i], item.id)));
    }
    if (menu.value !== value) menu.value = value;
    menu.title = menu.selectedOptions[0]?.textContent || '';
  };
}

// A paused graph still needs repainting when the user changes the palette or accent.
// Ignore unrelated root style mutations (cursor, scroll progress, backdrop).
export function watchPalette(redraw) {
  const root = document.documentElement;
  const key = () => [root.dataset.theme, root.dataset.mode, root.style.getPropertyValue('--accent')].join('/');
  let last = key();
  const observer = new MutationObserver(() => {
    const next = key();
    if (next === last) return;
    last = next;
    redraw();
  });
  observer.observe(root, {attributes:true, attributeFilter:['data-theme','data-mode','style']});
  return () => observer.disconnect();
}

export function fillRange(input, spokenValue) {
  if (!input.hasAttribute('data-lab-range')) input.dataset.labRange = '';
  const min = Number(input.min || 0), max = Number(input.max || 100);
  const value = input.valueAsNumber;
  const ratio = max > min ? Math.min(1, Math.max(0, (value-min)/(max-min))) : 0;
  const width = (ratio * 100).toFixed(3)+'%';
  if (input.style.getPropertyValue('--progress') !== width) input.style.setProperty('--progress',width);
  if (spokenValue != null && input.getAttribute('aria-valuetext') !== spokenValue) {
    input.setAttribute('aria-valuetext',spokenValue);
  }
}

// The caller owns the numeric state. Return a setter so presets, undo, drags and URL
// restores update the same label, track and accessible value without firing input.
export function slider(parent, {id, label, min, max, step, format, input, commit}) {
  const row = node('div','kv-field');
  const caption = node('label','',label);
  caption.htmlFor = id;
  const value = node('span','kv-value');
  value.setAttribute('aria-hidden','true');
  const field = node('input');
  Object.assign(field, {id, type:'range', min, max, step});
  const update = n => {
    if (field.valueAsNumber !== n) field.value = String(n);
    const shown = format(n);
    fillRange(field, shown);
    text(value, shown);
  };
  field.addEventListener('input', () => {
    update(field.valueAsNumber);
    input(field.valueAsNumber);
  });
  if (commit) field.addEventListener('change', () => commit(field.valueAsNumber));
  row.append(caption,value,field);
  parent.append(row);
  return update;
}

// Prefer a regular page on short screens and while a software keyboard is open.
// Re-measure when translated labels, font scale or controls change the scene height.
export function followControls(root) {
  if (document.documentElement.classList.contains('lab-embed')) return;
  const zone = root.querySelector('.lab-workspace');
  const pin = zone?.querySelector('.lab-pin');
  if (!pin) return;
  const narrow = matchMedia('(max-width:820px) and (min-height:600px)');
  function measure() {
    const height = pin.offsetHeight;
    const available = window.visualViewport?.height || innerHeight;
    const populated = !zone.querySelector('fieldset:disabled');
    const visible = narrow.matches && populated && available-height >= 230;
    zone.classList.toggle('is-pinned',visible);
    if (visible) zone.style.setProperty('--lab-pin-height',height+'px');
    else zone.style.removeProperty('--lab-pin-height');
  }
  // A one-pixel sliver at the viewport edge can count as visible for native Tab
  // navigation. Keep the whole active control between the model and bottom edge.
  zone.addEventListener('focusin', ({target}) => {
    if (!target.closest('.lab-controls') || !zone.classList.contains('is-pinned')) return;
    requestAnimationFrame(() => {
      if (document.activeElement !== target || !target.matches(':focus-visible') ||
          !zone.classList.contains('is-pinned')) return;
      const rect = target.getBoundingClientRect();
      const top = pin.getBoundingClientRect().bottom + 12;
      const bottom = (window.visualViewport?.height || innerHeight) - 12;
      const offset = rect.top < top ? rect.top - top : Math.max(0, rect.bottom - bottom);
      if (offset) window.scrollBy({top:offset, behavior:'instant'});
    });
  });
  const resize = new ResizeObserver(measure);
  resize.observe(pin);
  narrow.addEventListener('change',measure);
  window.visualViewport?.addEventListener('resize',measure);
  measure();
}

// Work with the visible units of a known set of controls. Do not look up selectors
// or property names supplied by the URL. Native ranges enforce the configured step.
export function writeInputs(params, controls) {
  for (const field of controls) {
    const name=field.id || field.name;
    if (name) params.set(name,field.type==='checkbox' ? String(Number(field.checked)) : field.value);
  }
}

export function readInputs(params, controls, emit=false) {
  const restored = [];
  for (const field of controls) {
    const name=field.id || field.name;
    const raw=params.get(name);
    if (!name || raw==null || !raw.trim()) continue;
    if (field.type==='checkbox') {
      if (raw!=='0' && raw!=='1') continue;
      field.checked = raw==='1';
    } else if (field.tagName==='SELECT') {
      if (![...field.options].some(o=>o.value===raw)) continue;
      field.value=raw;
    } else {
      const n=Number(raw);
      if (!Number.isFinite(n) || field.min!=='' && n<Number(field.min) ||
          field.max!=='' && n>Number(field.max)) continue;
      field.value=String(n);
    }
    restored.push(name);
    if (emit) {
      const type=field.type==='checkbox' || field.tagName==='SELECT' ? 'change' : 'input';
      field.dispatchEvent(new Event(type,{bubbles:true}));
    }
  }
  return restored;
}

export function shareLink(root,getLink,success='已复制当前实验和参数') {
  const trigger=root.querySelector('[data-lab-share]');
  const share=node('label','kv-share-field','复制本组参数的链接');
  const input=node('input');
  input.type='text';
  input.readOnly=true;
  share.append(input);
  share.hidden=true;
  const notice=node('div','kv-alert');
  notice.setAttribute('role','status');
  notice.setAttribute('aria-live','polite');
  (trigger.closest('[data-lab-actions]') || trigger).after(share,notice);
  let timer, revision = 0;
  function notify(message) {
    text(notice, message);
    clearTimeout(timer);
    timer = setTimeout(() => text(notice,''), 2800);
  }
  function clearLink() {
    revision++;
    share.hidden = true;
  }
  trigger.addEventListener('click', async () => {
    const url = getLink();
    clearLink();
    const request = revision;
    try {
      await navigator.clipboard.writeText(url);
      if (revision === request) notify(success);
    } catch {
      if (revision !== request) return;
      input.value = url;
      share.hidden = false;
      input.focus({preventScroll:true});
      input.select();
      notify('链接已选中，请手动复制');
    }
  });
  return {notify,clearLink};
}

export function toolbar(root, getLink) {
  followControls(root);
  const {notify,clearLink} = shareLink(root,getLink);

  const tabs = root.querySelectorAll('[data-scene]');
  const guides = root.querySelectorAll('[data-guide]');
  arrowNavigation(root.querySelector('.ui-tabs'));
  function select(scene) {
    clearLink();
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.scene === scene));
    for (const guide of guides) guide.hidden = guide.dataset.guide !== scene;
  }
  return {tabs, select, notify, clearLink};
}

// Click and keyboard navigation both activate the actual native button.
export function arrowNavigation(group) {
  group.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!['ArrowRight','ArrowLeft','Home','End'].includes(event.key)) return;
    const options = [...group.querySelectorAll('button:enabled')];
    const i = options.indexOf(event.target);
    if (i < 0 || options.length < 2) return;
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 :
      (i + (event.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length;
    event.preventDefault();
    options[index].focus({preventScroll:true});
    if (index !== i) options[index].click();
  });
}
