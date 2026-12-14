/* Browser checks for direct links into slide decks.
   node tools/test-doc-anchors.cjs --url http://127.0.0.1:4201/
   Uses local Edge + playwright-core, with a fresh context per mode. */
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { parseArgs } = require('node:util');

const { values } = parseArgs({ options: { url: { type: 'string', default: 'http://127.0.0.1:4201/' } } });
const base = new URL(values.url);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) || !/^https?:$/.test(base.protocol)) {
  throw Error('请使用站内预览服务器。');
}
if (!base.pathname.endsWith('/')) base.pathname += '/';
const url = new URL('docs/ros-intro/', base);
const { chromium } = require(require.resolve('playwright-core', { paths: [__dirname, path.resolve(__dirname, '../.cache/ui-review')] }));

async function check(browser, mode, viewport) {
  const context = await browser.newContext({ viewport, locale: 'zh-CN',
    reducedMotion: viewport.width < 500 ? 'reduce' : 'no-preference' });
  try {
    await context.addInitScript(({mode, route}) => {
      if (location.pathname !== route) return;
      localStorage.setItem('blog.deck.mode', mode);
      localStorage.setItem('blog.reading.v1', JSON.stringify({version:1, entries:{
        [route]: {kind:'doc', title:'已有进度', page:1, step:1, updated:Date.now(), mode},
      }}));
    }, {mode, route:url.pathname});
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const failures = [];
    page.on('pageerror', error => failures.push(error.message));
    async function verify(label, number) {
      await page.waitForFunction(n => window.__deck?.state().current === n - 1, number);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(650); // allow the slide transition and viewport to settle
      const state = await page.evaluate(n => {
        const slide = document.querySelectorAll('#deck .slide')[n - 1];
        const title = slide.querySelector('h1,h2,h3') || slide;
        const rect = slide.getBoundingClientRect();
        const heading = title.getBoundingClientRect();
        const middle = document.elementFromPoint(heading.x + heading.width / 2, heading.y + Math.min(20, heading.height / 2));
        return {
          hash: location.hash, mode: window.__deck.state().mode,
          page: window.__deck.bookmark().page + 1, step: window.__deck.state().step,
          resume: !document.querySelector('.reading-resume')?.hidden,
          firstLineVisible: slide.contains(middle), titleTop: Math.round(heading.top),
          top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height),
          area: Math.min(innerHeight,rect.bottom) - Math.max(rect.top,0),
        };
      }, number);
      console.log(mode, viewport.width, label, JSON.stringify(state));
      if (state.hash !== '#' + number || state.mode !== mode || state.page !== number || state.resume ||
          !state.firstLineVisible || state.top < 0 || state.area < Math.min(350, state.height) - 1) failures.push(label);
    }
    await page.goto(url.href + '#3');
    await verify('open', 3);
    if (mode === 'paged') {
      assert.equal(await page.locator('.slide.is-current .deck-fragment.is-pending').count(), 0);
      await page.locator('.deck-nav [data-deck-next]').click();
      await page.keyboard.press('Shift+Space');
      assert.equal(await page.evaluate(() => __deck.state().current), 2);
      await page.locator('[data-deck-mode="steps"]').click();
      assert.equal(await page.locator('.slide.is-current .deck-fragment.is-pending').count() > 0, true);
      await page.keyboard.press('Space');
      assert.equal(await page.evaluate(() => __deck.state().step), 1);
      await page.keyboard.press('Shift+Space');
      assert.equal(await page.evaluate(() => __deck.state().step), 0);
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.evaluate(() => __deck.state().step), 1);
      assert.equal(await page.evaluate(() => __deck.state().current), 2);
    } else assert.equal(await page.locator('.slide .deck-fragment.is-pending').count(), 0);

    await page.evaluate(() => { location.hash = '#4'; });
    await verify('hashchange #4', 4);
    await page.evaluate(() => {
      window.scrollTo({ top:document.body.scrollHeight, behavior:'instant' });
      location.hash = '#3';
    });
    await verify('hashchange #3', 3);

    // Without an explicit link the local resume offer still works.
    await page.goto('about:blank');
    await page.goto(url.href);
    await page.locator('.reading-resume').getByText('继续阅读').click();
    assert.equal(await page.evaluate(() => __deck.state().current), 1);
    assert.equal(await page.evaluate(() => __deck.state().step), 1);
    assert.equal(new URL(page.url()).hash, '');
    assert.deepEqual(failures, []);
  } finally { await context.close(); }
}

async function inspectCode(browser, viewport) {
  const context = await browser.newContext({viewport, reducedMotion:'reduce', serviceWorkers:'block'});
  try {
    await context.addInitScript(() => {
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{ window.copiedCode = value; }}});
    });
    const p = await context.newPage();
    p.setDefaultTimeout(6500);
    const errors = [];
    p.on('pageerror', e=>errors.push(e.message));
    for (const slug of ['ros-intro','ros-tools']) {
      await p.goto(new URL('docs/'+slug+'/#7',base).href);
      await p.evaluate(()=>document.fonts.ready);
      const slide = p.locator('.slide.is-current');
      const demo = slug === 'ros-tools';
      if (demo) {
        await slide.locator('[data-demo-run]').click();
        await slide.locator('.demo.is-done iframe').waitFor();
      } else {
        await p.locator('[data-deck-full]').click();
        await p.locator('.deck.is-full').waitFor();
      }
      const pre = slide.locator('.code-pre code').first();
      const text = await pre.textContent();
      const open = slide.locator('.deck-inspect-code').first();
      await open.click();
      const viewer = p.locator('.deck-code-view[open]');
      assert.equal(await viewer.locator('pre code').textContent(),text);
      await viewer.locator('[data-copy]').click();
      assert.equal(await p.evaluate(()=>window.copiedCode),text);
      await p.keyboard.press('ArrowRight');
      await p.keyboard.press('Escape');
      await viewer.waitFor({state:'detached'});
      const state = await p.evaluate(()=>window.__deck.state());
      assert.equal(state.current,6);
      assert.equal(state.full,!demo);
      assert(await open.evaluate(el=>document.activeElement===el));
      if (demo) {
        assert(await slide.locator('iframe').isVisible());
        assert.equal(await pre.isVisible(),false);
      }
      assert(await slide.evaluate(el=>el.scrollHeight<=el.clientHeight+2));
    }
    assert.deepEqual(errors,[]);
    console.log('Code viewer and interactive example OK',viewport.width);
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ channel:'msedge', headless:true });
  try {
    for (const viewport of [{ width:1280,height:760 }, { width:390,height:844 }]) {
      await inspectCode(browser, viewport);
      for (const mode of ['paged','scroll']) {
        try { await check(browser, mode, viewport); }
        catch (error) { process.exitCode=1; console.error(mode, viewport.width, error.message); }
      }
    }
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
