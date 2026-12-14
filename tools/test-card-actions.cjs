// GOALSITE=http://127.0.0.1:4371 node --test tools/test-card-actions.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const base = (process.env.GOALSITE || '').replace(/\/$/, '') + (process.env.TEST_BASE || '');

test('shared card menu keeps its anchor, focus and preview inside the viewport', { skip: !base }, async () => {
  const browser = await require('playwright-core').chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1280, height:820}, reducedMotion:'reduce'});
    page.setDefaultTimeout(7000);
    const sheet = page.locator('.card-actions');
    const firstCard = page.locator('.card:has(.card-options):visible').first();
    const fits = async () => {
      await page.waitForFunction(() => {
        const el = document.querySelector('.card-actions[open]');
        if (!el) return false;
        const box = el.getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
          el.scrollWidth <= el.clientWidth;
      });
    };
    for (const path of ['/', '/#projects', '/posts/', '/projects/']) {
      const homeProject = path === '/#projects';
      const card = homeProject ? page.locator('.project-grid .project-card').first() : firstCard;
      const trigger = card.locator('.card-options');
      await page.setViewportSize({width:1280, height:820});
      const mode = path === '/posts/' ? 'light' : 'dark';
      const url = new URL(base + path);
      url.searchParams.set('mode', mode);
      await page.goto(url.href);
      await page.waitForFunction(mode => {
        const root = getComputedStyle(document.documentElement);
        return root.colorScheme === mode && document.querySelector('meta[name="theme-color"]').content ===
          root.getPropertyValue('--bg').trim();
      }, mode);
      await page.evaluate(() => document.fonts.ready);
      if (homeProject) {
        assert.equal(await card.locator('.card-cover').count(), 0);
        assert(await card.locator('.project-sketch use').evaluate(el => el.getBBox().width > 0));
        assert.equal(await card.evaluate(el => el.matches('.reveal, [data-tiltable]')), false);
      }
      await trigger.evaluate(el => el.scrollIntoView({block:'end'}));
      await trigger.click();
      await fits();
      const bounds = await sheet.boundingBox();
      assert(bounds.y + bounds.height <= (await trigger.boundingBox()).y);
      await page.keyboard.press('ArrowUp');
      assert(await sheet.locator('[data-close]:focus').count());
      await page.keyboard.press('Home');
      await page.keyboard.press('Enter');
      await sheet.locator('section').waitFor();
      const meta = await sheet.locator('.card-preview-meta').textContent();
      const summary = card.locator('.card-summary');
      assert.equal(await sheet.locator('section > p').textContent(),
        (homeProject && await summary.getAttribute('data-preview-summary')) || await summary.textContent());
      assert(meta.includes(await card.locator('time').textContent()));
      assert.equal(meta.includes('分钟阅读'), !!(await card.getAttribute('data-minutes')));
      for (const viewport of [{width:320,height:640}, {width:600,height:240}]) {
        await page.setViewportSize(viewport);
        await fits();
        assert(await sheet.locator('[data-open]').isVisible());
      }
      await page.keyboard.press('Escape');
      await sheet.waitFor({state:'hidden'});
      await page.waitForFunction(() => document.activeElement.matches('.card-options[aria-expanded=false]'));
    }
    await page.setViewportSize({width:1280,height:820});
    await firstCard.locator('.card-options').click();
    const destination = await sheet.locator('[data-open]').getAttribute('href');
    await sheet.locator('[data-open]').click();
    await page.waitForURL(destination);
    await page.goBack();
    await sheet.waitFor({state:'hidden'});
  } finally { await browser.close(); }
});
