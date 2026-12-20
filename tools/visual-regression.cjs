#!/usr/bin/env node
/* Compare isolated blog components using a local server and Edge.
   npm install --prefix .cache/ui-review --no-save playwright-core
   node tools/visual-regression.cjs --url http://127.0.0.1:4201/
   node tools/visual-regression.cjs --url http://127.0.0.1:4201/ --update
   --update overwrites reference images only after every capture succeeds.
   No user profile, remote service or image-processing package is required. */
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { parseArgs } = require('node:util');

const root = path.resolve(__dirname, '..');
const cases = [
  ['article-tools', 'posts/', '.catalog-tools[data-catalog="articles"]'],
  ['lab-arm', 'lab/', '.lab-scene.scene-arm'],
  ['route-picker', 'learning/', '.route-controls'],
  ['home-damping', '', '.step-presets'],
];
const devices = [
  ['desktop', { width: 1440, height: 960 }],
  ['phone', { width: 390, height: 844 }],
];

function chromium() {
  for (const pkg of ['playwright', 'playwright-core']) {
    let found;
    try { found = require.resolve(pkg, { paths: [__dirname, path.join(root, '.cache/ui-review')] }); }
    catch { continue; }
    return require(found).chromium;
  }
  throw new Error('请运行 npm install --prefix .cache/ui-review --no-save playwright-core');
}

// Canvas decodes the original PNGs. Ignore tiny subpixel colour changes. Any
// changed dimensions are a failure, even when the pixel count is low.
async function compare([reference, current]) {
  const images = await Promise.all([reference, current].map(async src => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + src;
    await image.decode();
    return image;
  }));
  const width = Math.max(...images.map(i => i.width)), height = Math.max(...images.map(i => i.height));
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const [before, after] = images.map(image => {
    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, width, height).data;
  });
  const result = context.createImageData(width, height);
  let changed = 0;
  for (let i = 0; i < before.length; i += 4) {
    const delta = Math.max(Math.abs(before[i] - after[i]), Math.abs(before[i + 1] - after[i + 1]),
      Math.abs(before[i + 2] - after[i + 2]), Math.abs(before[i + 3] - after[i + 3]));
    const gray = 150 + Math.round((after[i] + after[i + 1] + after[i + 2]) / 8);
    if (delta > 20) {
      changed++;
      result.data.set([218, 18, 84, 255], i);
    } else result.data.set([gray, gray, gray, 255], i);
  }
  const sizes = images.map(i => i.width + 'x' + i.height);
  const ratio = changed / (width * height);
  if (sizes[0] === sizes[1] && ratio <= 0.002) return null;
  context.putImageData(result, 0, 0);
  return { sizes, ratio, changed, png: canvas.toDataURL().split(',')[1] };
}

async function capture(page, base, mode, route, selector) {
  const url = new URL(route, base);
  // Fix all user-configurable appearance values relevant to these components.
  url.search = new URLSearchParams({ theme: 'void', mode, bg: 'off', motion: 'off', tilt: '0',
    cursor: 'off', font: 'sans', width: 'normal', glass: 'med' });
  const response = await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  if (!response?.ok()) throw new Error(route + ' HTTP ' + response?.status());
  await page.addStyleTag({ content: [
    '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }',
    '.bg-layer, .spotlight, .flow-field, .scroll-progress, .catalog-feedback { visibility: hidden !important; }',
    'html { scroll-behavior: auto !important; }',
  ].join('\n') });
  if (await page.locator('html').getAttribute('data-mode') !== mode) throw new Error('外观模式未生效');
  const target = page.locator(selector);
  await target.waitFor({ state: 'visible' });
  await target.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const box = await target.boundingBox();
  if (!box || box.x < -1 || box.x + box.width > page.viewportSize().width + 1) {
    throw new Error(selector + ' 超出可视宽度');
  }
  // 首页上方的文章换行会改变控件的亚像素位置，边框和文字可能分别取整。
  // 截图前将整页内容平移至多半个像素，不改变组件自身尺寸、字形或比对阈值。
  if (!route) {
    await target.evaluate(el => {
      const main = el.closest('main');
      const { x, y } = el.getBoundingClientRect();
      main.style.left = (Math.round(x) - x) + 'px';
      main.style.top = (Math.round(y) - y) + 'px';
    });
  }
  return target.screenshot({ type: 'png', animations: 'disabled', scale: 'css' });
}

async function main() {
  const { values } = parseArgs({ options: {
    url: { type: 'string', default: 'http://127.0.0.1:4201/' }, update: { type: 'boolean' },
  } });
  const base = new URL(values.url);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) || !/^https?:$/.test(base.protocol)) {
    throw new Error('请提供本机预览地址。');
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const refs = path.join(__dirname, 'visual-baselines');
  const browser = await chromium().launch({ headless: true, channel: 'msedge' });
  const snapshots = new Map();
  let failures = 0, output;
  try {
    for (const [device, viewport] of devices) for (const mode of ['dark', 'light']) {
      const context = await browser.newContext({ viewport, colorScheme: mode, reducedMotion: 'reduce',
        locale: 'zh-CN', deviceScaleFactor: 1, serviceWorkers: 'block' });
      try {
        await context.route('**/*', route => {
          const url = new URL(route.request().url());
          return url.origin === base.origin ? route.continue() : route.abort();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(12000);
        for (const [name, route, selector] of cases) {
          const key = [name, device, mode].join('-');
          try { snapshots.set(key, await capture(page, base, mode, route, selector)); }
          catch (error) { failures++; console.error('FAIL', key, error.message); }
        }
      } finally { await context.close(); }
    }
    if (values.update) {
      if (failures) throw new Error('部分截图失败，保留原有基线。');
      await fs.mkdir(refs, { recursive: true });
      for (const [key, data] of snapshots) await fs.writeFile(path.join(refs, key + '.png'), data);
      console.log('已更新', snapshots.size, '张基线截图', refs);
      return;
    }
    const canvas = await browser.newPage();
    for (const [key, data] of snapshots) {
      const expected = await fs.readFile(path.join(refs, key + '.png')).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (expected?.equals(data)) continue;
      const diff = expected && await canvas.evaluate(compare, [expected.toString('base64'), data.toString('base64')]);
      if (expected && !diff) continue;
      failures++;
      if (!output) {
        const folder = path.join(root, '.cache/visual-regression');
        await fs.mkdir(folder, { recursive: true });
        output = await fs.mkdtemp(path.join(folder, 'run-'));
      }
      await fs.writeFile(path.join(output, key + '-actual.png'), data);
      if (diff) {
        await fs.writeFile(path.join(output, key + '-diff.png'), Buffer.from(diff.png, 'base64'));
        console.error('FAIL', key, diff.sizes.join(' → '), diff.changed, '像素', (diff.ratio * 100).toFixed(3) + '%');
      } else console.error('FAIL', key, '缺少基线');
    }
    if (output) console.error('实际截图与差异图', output);
    console.log('检查', cases.length * devices.length * 2, '个组件视图，失败', failures);
    if (failures) process.exitCode = 1;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
