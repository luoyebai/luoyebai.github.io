// GOALSITE=http://127.0.0.1:4201 node --test tools/test-home-browser.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const base = process.env.GOALSITE?.replace(/\/$/, '');
const key = 'blog.reading.v1';

test('home exposes stories without scrolling and resumes only on explicit request', { skip: !base }, async () => {
  const browser = await require('playwright-core').chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}, isMobile:true, hasTouch:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(9000);
    const home = () => page.goto(base + '/');
    const position = () => page.evaluate(() => {
      const top = el => el.getBoundingClientRect().top;
      return {
        titleBottom: document.querySelector('.latest-entry strong').getBoundingClientRect().bottom,
        first: top(document.querySelector('.latest-entry')),
        featured: top(document.querySelector('.featured-notes .post-card')),
        overflow: document.documentElement.scrollWidth > innerWidth,
        shelf: !document.querySelector('[data-reading-recent]').hidden,
        urls: [...document.querySelectorAll('.home-journal [data-reading-url]')].map(el => el.dataset.readingUrl)
      };
    });
    await home();
    await page.evaluate(() => document.fonts.ready);
    for (const [width,height] of [[320,568],[390,844]]) {
      await page.setViewportSize({width,height});
      const fresh = await position();
      assert.ok(fresh.titleBottom < height && fresh.first < fresh.featured && !fresh.shelf);
      assert.equal(new Set(fresh.urls).size, fresh.urls.length);
      assert.equal(fresh.overflow, false);
    }

    // Capture a real mid-section offset. Pagehide should persist it even before the throttle fires.
    const post = base + '/posts/dds-qos-tuning/';
    await page.goto(post);
    await page.evaluate(() => document.fonts.ready);
    const headings = page.locator('.post-main > .prose h2[id]');
    const target = headings.nth(1);
    await target.evaluate(el => scrollTo({top:scrollY + el.getBoundingClientRect().top - 64, behavior:'instant'}));
    await page.waitForFunction(() => document.querySelectorAll('.post-main > .prose h2[id]')[1].getBoundingClientRect().top < 90);
    await page.waitForTimeout(180);
    await home();
    const recent = page.locator('.reading-recent-link');
    await recent.first().waitFor();
    const saved = await page.evaluate(([key,url]) => JSON.parse(localStorage.getItem(key)).entries[url], [key,new URL(post).pathname]);
    assert.equal(saved.kind, 'post');
    assert.ok(saved.anchor && saved.offset > 0 && !saved.complete);
    assert.ok((await recent.first().boundingBox()).y < 844);
    await recent.first().click();
    await page.waitForURL(post);
    await page.waitForFunction(entry => Math.abs(document.getElementById(entry.anchor).getBoundingClientRect().top - (120 - entry.offset)) < 6, saved);
    await page.waitForTimeout(500);
    assert.ok(Math.abs((await target.boundingBox()).y - (120 - saved.offset)) < 6);

    // Direct links and section links keep their normal semantics.
    await home();
    await page.goto(post);
    await page.locator('.reading-resume').waitFor();
    assert.equal(await page.evaluate(() => scrollY), 0);
    await page.goto(post + '#' + encodeURIComponent(saved.anchor));
    assert.ok(page.url().includes('#'));

    const doc = base + '/docs/pointers/';
    await page.goto(doc);
    await page.evaluate(() => window.__deck.go(2));
    await home();
    await recent.first().waitFor();
    assert.equal(await recent.count(), 2);
    assert.match(await recent.first().innerText(), /第 3 页/);
    await recent.first().click();
    await page.waitForURL(doc);
    await page.waitForFunction(() => window.__deck?.state().current === 2);
    await home();
    for (const width of [320,390,768,980,1440]) {
      await page.setViewportSize({width,height:900});
      const state = await position();
      assert.ok(state.shelf && !state.overflow, 'recent reading fits width ' + width);
      if (width >= 980) assert.ok(Math.abs(state.first - state.featured) < 12);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('catalog queries share full-site spelling and keep context across search', { skip: !base }, async () => {
  const browser = await require('playwright-core').chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:320,height:640}, reducedMotion:'reduce'});
    page.setDefaultTimeout(9000);
    for (const [route,word,hit] of [['/posts/','ＲＯＳ２通信','ROS 2 通信'], ['/lab/','PID调参','PID 调参']]) {
      await page.goto(base + route);
      const query = page.locator('[data-query]');
      await query.fill(word);
      await page.locator('[data-library-grid] h3').filter({hasText:hit}).first().waitFor();
      assert.ok(await page.locator('[data-search-all]').isHidden());
      await query.fill('C++指针');
      const more = page.locator('[data-search-all]');
      await more.click();
      assert.equal(await page.locator('[data-search-input]').inputValue(), 'C++指针');
      await page.locator('.search-item').first().waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#search').waitFor({state:'hidden'});
      assert.equal(await query.inputValue(), 'C++指针');
      assert.ok(await more.evaluate(el => document.activeElement === el));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    }
  } finally { await browser.close(); }
});
