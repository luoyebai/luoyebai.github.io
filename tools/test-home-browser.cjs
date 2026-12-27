// GOALSITE=http://127.0.0.1:4201 node --test tools/test-home-browser.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const base = process.env.GOALSITE?.replace(/\/$/, '');
const key = 'blog.reading.v1';

test('homepage background keeps moving at the top and each section settles after entering', { skip: !base }, async () => {
  const browser = await require('playwright-core').chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1366,height:768}, reducedMotion:'no-preference'});
    page.setDefaultTimeout(8500);
    await page.addInitScript(() => {
      window.arrivals = new Set();
      document.addEventListener('animationstart', e => {
        if (e.animationName.startsWith('home-')) window.arrivals.add(e.target);
      });
    });
    await page.goto(base + '/?motion=on&theme=bocchi&mode=light');
    await page.evaluate(() => document.fonts.ready);
    async function checkTop() {
      await page.waitForFunction(() => scrollY === 0 && window.__orbitField.info().running && !window.__orbitField.info().flow.visible);
      const moves = await page.evaluate(async () => {
        const canvas = document.getElementById('flow-field');
        const snap = () => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        const before = snap();
        await new Promise(resolve => setTimeout(resolve, 240));
        const after = snap();
        return before.some((a, i) => i % 4 === 3 && a && after[i] !== a);
      });
      assert.ok(moves, 'background pixels should change behind the illustration at scrollY=0');
    }
    await checkTop();
    for (const selector of ['.latest-entry','.featured-notes .post-card','.direction-card','.response-line','.project-card']) {
      await page.locator(selector).first().evaluate(el => el.scrollIntoView({behavior:'instant', block:'center'}));
      await page.waitForFunction(sel => window.arrivals.has(document.querySelector(sel)), selector);
    }
    await page.waitForFunction(() => [...window.arrivals].every(el => !el.getAnimations().some(a => a.animationName?.startsWith('home-'))));
    assert.ok(await page.locator('.project-card').evaluateAll(cards => cards.every(c =>
      getComputedStyle(c).opacity === '1' && c.getBoundingClientRect().top === cards[0].getBoundingClientRect().top)));
    await page.evaluate(() => scrollTo({top:0, behavior:'instant'}));
    await checkTop();
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(() => !window.__orbitField.info().running);
    assert.equal(await page.locator('.project-card').first().evaluate(el => getComputedStyle(el).animationName), 'none');
  } finally { await browser.close(); }
});

test('the reading shelf deduplicates stories, preserves progress on removal and supports undo', {skip:!base}, async () => {
  const browser = await require('playwright-core').chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
    page.setDefaultTimeout(9000);
    await page.goto(base + '/');
    const journal = page.locator('.home-journal');
    assert.equal(await journal.locator(':scope > :first-child').getAttribute('class'), 'featured-notes');
    const latest = await journal.locator('.latest-entry').first().getAttribute('data-reading-url');
    const featured = await journal.locator('.post-card').first().getAttribute('data-reading-url');
    const doc = new URL(base + '/docs/pointers/').pathname;
    const before = {kind:'post', ratio:.43, title:'续读中的文章', label:'实验结果', updated:3};
    const entries = {
      [latest]: before, [featured]:{...before, title:'续读中的精选', updated:2},
      [doc]:{kind:'doc', title:'指针', page:4, total:13, updated:1}
    };
    await page.evaluate(([key,entries]) => {
      localStorage.setItem(key, JSON.stringify({version:1,entries}));
      dispatchEvent(new StorageEvent('storage',{key}));
    }, [key,entries]);
    const assertDistinct = async n => {
      const urls = await page.evaluate(() => Array.from(document.querySelectorAll(
        '.home-journal [data-reading-url],.recent-item'), el => el.dataset.readingUrl || el.dataset.entry));
      assert.equal(urls.length, 9+n);
      assert.equal(new Set(urls).size, urls.length);
      assert.equal(await journal.locator('.post-card').count(),3);
      assert.equal(await journal.locator('.latest-entry').count(),6);
      assert.equal(await journal.locator('.home-entry').count(),9);
    };
    await assertDistinct(3);
    const recent = page.locator('.recent-item');
    const sheet = page.locator('.card-actions');
    const notice = page.locator('.reading-feedback');
    const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).entries, key);
    await page.locator('[data-recent-toggle]').tap();
    assert.equal(await recent.last().locator('.card-progress').textContent(),'第 5 页 / 共 13 页');
    assert.equal(await recent.first().locator('a').getAttribute('href'),latest+'#@resume');
    assert.ok(await journal.evaluate(el => el.firstElementChild.classList.contains('recent-notes')));
    await recent.first().locator('.card-options').tap();
    assert.equal(await sheet.locator('[data-open]').getAttribute('href'),latest);
    assert.equal(await sheet.locator('[data-tab]').getAttribute('href'),latest);
    assert.ok(await sheet.locator('[data-preview]').isHidden());
    await sheet.locator('[data-reading-action=complete]').tap();
    assert.equal((await read())[latest].complete,true);
    await assertDistinct(2);
    await notice.locator('[data-undo]').tap();
    assert.deepEqual((await read())[latest],before);
    await assertDistinct(3);
    await recent.first().locator('.card-options').tap();
    await sheet.locator('[data-reading-action=dismiss]').tap();
    assert.deepEqual((await read())[latest],{...before,dismissed:true});
    await assertDistinct(2);
    await page.reload();
    await assertDistinct(2);
    assert.equal(await recent.first().getAttribute('data-entry'),featured);
    assert.ok(await recent.last().isVisible());
    assert.equal(await journal.locator('.latest-entry').first().getAttribute('data-reading-url'),latest);
    assert.equal(await journal.locator('.latest-entry .card-progress').first().textContent(),'读至 43%');
    await recent.first().locator('.card-options').tap();
    await sheet.locator('[data-reading-action=complete]').tap();
    // A newer bookmark written in a different tab must win over an old Undo.
    await page.evaluate(([key,path]) => {
      const state = JSON.parse(localStorage.getItem(key));
      state.entries[path] = {kind:'post', updated:42, title:'新记录', ratio:.8};
      localStorage.setItem(key,JSON.stringify(state));
      dispatchEvent(new StorageEvent('storage',{key}));
    },[key,featured]);
    await notice.locator('[data-undo]').tap();
    assert.equal((await read())[featured].ratio,.8);
    assert.match(await notice.innerText(),/已保留最新记录/);
    await assertDistinct(2);
  } finally { await browser.close(); }
});

test('learning paths resume the most recent unfinished step then offer the next unread one', {skip:!base}, async () => {
  const browser = await require('playwright-core').chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:320,height:568},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    await page.goto(base+'/learning/#motion');
    const path = page.locator('[data-learning-path=motion]');
    const urls = await path.locator('[data-reading-url]').evaluateAll(steps => steps.map(a=>a.dataset.readingUrl));
    const next = path.locator('.path-progress a');
    const entries = {
      [urls[0]]:{kind:'doc',updated:1,complete:true},
      [urls[1]]:{kind:'post',updated:3,ratio:.7},
      [urls[2]]:{kind:'post',updated:2,ratio:.25}
    };
    const refresh = () => page.evaluate(([key,entries]) => {
      localStorage.setItem(key,JSON.stringify({version:1,entries}));
      dispatchEvent(new StorageEvent('storage',{key}));
    }, [key,entries]);
    await refresh();
    assert.equal(await next.getAttribute('href'),urls[1]+'#@resume');
    entries[urls[1]].complete=true;
    await refresh();
    assert.equal(await next.getAttribute('href'),urls[2]+'#@resume');
    entries[urls[2]].complete=true;
    await refresh();
    assert.equal(await next.getAttribute('href'),urls[3]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),320);
    for(const url of urls) entries[url]={kind:'post',updated:4,complete:true};
    await refresh();
    assert.equal(await next.count(),0);
    assert.equal(await path.locator('.path-progress').textContent(),'已读完 '+urls.length+' / '+urls.length);
  } finally { await browser.close(); }
});

test('every orbit opens the matching path, article and experiment and can be shared in both directions', { skip: !base }, async () => {
  const browser = await require('playwright-core').chromium.launch({channel:'msedge', headless:true});
  const routes = [
    ['signal','middleware','dds-qos-tuning','#小实验消息到了为什么还是旧的'],
    ['motion','motion','parallel-ankle-kinematics','/lab/ankle/'],
    ['policy','rl','sim2real-policy-checklist','#找到第一个不同的数']
  ];
  try {
    for (const width of [390,1366]) {
      const page = await browser.newPage({viewport:{width,height:844}, isMobile:width<600, hasTouch:width<600,
        reducedMotion:width<600 ? 'reduce' : 'no-preference', serviceWorkers:'block'});
      page.setDefaultTimeout(11000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(base + '/?orbit=unknown&mode=dark');
      const current = () => page.locator('.hero').getAttribute('data-scene');
      assert.equal(await current(), 'art');
      for (const [mode,slug,article,demo] of routes) {
        const card = page.locator('.direction-card.route-' + slug);
        const button = page.locator('[data-orbit-mode="' + mode + '"]');
        await button.click();
        assert.equal(await current(), mode);
        assert.equal(new URL(page.url()).searchParams.get('orbit'), mode);
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
        assert.equal(await page.locator('.direction-card.is-linked').count(), 1);
        assert.ok(await card.evaluate(el => el.matches('.is-linked')));
        const question = (await page.locator('.hero-title .line').allTextContents()).join('，');
        assert.equal(await card.locator('h3').textContent(), question);
        const articleUrl = base + '/posts/' + article + '/';
        assert.equal(await page.locator('.hero-cta .ghost').evaluate(a => a.href), articleUrl);
        assert.equal(await page.locator('.hero-demo').evaluate(a => decodeURI(a.href)),
          demo.startsWith('#') ? articleUrl + demo : base + demo);
        const home = page.url();
        const route = base + '/learning/#' + slug;
        assert.equal(await card.locator('.direction-go').evaluate(a => a.href), route);
        await page.locator('.hero-cta .primary').click();
        await page.waitForURL(route);
        await page.evaluate(() => document.fonts.ready);
        const active = page.locator('[data-learning-path]:visible');
        assert.equal(await active.count(), 1);
        assert.equal(await active.getAttribute('id'), slug);
        assert.equal(await active.locator('h2').textContent(), question);
        assert.equal(await page.locator('[data-route-filter][aria-pressed=true]').getAttribute('data-route-filter'), slug);
        await page.waitForFunction(() => {
          const y = document.querySelector('[data-route-controls]').getBoundingClientRect().top;
          return y >= parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) && y < 145;
        });
        await active.locator('.path-demo').click();
        await page.waitForURL(url => url.searchParams.get('orbit') === mode);
        assert.equal(await current(), mode);
        await page.goBack();
        await page.waitForURL(route);
        await page.goBack();
        await page.waitForURL(home);
        assert.equal(await current(), mode);
        await page.locator('[data-scene-toggle]').click();
        assert.equal(await current(), 'art');
        assert.equal(new URL(page.url()).searchParams.get('mode'), 'dark');
        assert.equal(new URL(page.url()).searchParams.has('orbit'), false);
      }
      await page.locator('.orbit-overview').click();
      await page.waitForURL(url => url.hash === '#explore');
      await page.locator('[data-orbit-jump=motion]').click();
      await page.waitForFunction(() => scrollY < 2);
      assert.equal(await current(), 'motion');
      assert.equal(new URL(page.url()).hash, '');
      assert.equal(await page.locator('[data-orbit-mode]:focus').getAttribute('data-orbit-mode'), 'motion');
      await page.reload();
      assert.equal(await current(), 'motion');
      // The stretched card link should also work over its description, outside the play button.
      await page.locator('.route-rl p').evaluate(p => p.scrollIntoView({block:'center',behavior:'instant'}));
      await page.waitForFunction(() => {
        const box = document.querySelector('.route-rl p').getBoundingClientRect();
        return document.elementFromPoint(box.x+8, box.y+8)?.matches('.direction-go');
      });
      const box = await page.locator('.route-rl p').boundingBox();
      await page.mouse.click(box.x+8, box.y+8);
      await page.waitForURL(base + '/learning/#rl');
      await page.locator('[data-route-filter=motion]').click();
      assert.equal(await page.locator('[data-learning-path]:visible').getAttribute('id'), 'motion');
      await page.locator('[data-route-filter=all]').click();
      assert.equal(await page.locator('[data-learning-path]:visible').count(), 3);
      assert.equal(new URL(page.url()).hash, '');
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('orbit controls stay under the canvas and clear of the reading shelf at every breakpoint', { skip: !base }, async () => {
  const browser = await require('playwright-core').chromium.launch({channel:'msedge', headless:true});
  try {
    for (const mobile of [false,true]) {
      const page = await browser.newPage({isMobile:mobile, hasTouch:mobile, serviceWorkers:'block'});
      page.setDefaultTimeout(10000);
      await page.addInitScript(key => {
        const entries = {'/posts/orbit-example/':{kind:'post',title:'测试文章',updated:1,ratio:.3}};
        localStorage.setItem(key, JSON.stringify({version:1, entries}));
      }, key);
      await page.goto(base + '/?mode=light&theme=bocchi&bg=on&motion=on&scale=1.25');
      await page.evaluate(() => document.fonts.ready);
      const toggle = page.locator('[data-scene-toggle]');
      assert.ok(await toggle.isHidden());
      await page.locator('[data-orbit-mode="motion"]').click();
      for (const width of mobile ? [820,441,390,361,320] : [1920,1440,1020,821]) {
        await page.setViewportSize({width,height:850});
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const checks = await page.evaluate(() => {
          const rect = s => document.querySelector(s).getBoundingClientRect();
          const canvas = rect('#hero-orbit'), toolbar = rect('.orbit-toolbar'), hint = rect('.orbit-status');
          const first = rect('.orbit-modes'), last = rect('.orbit-pause');
          return {
            centered: Math.abs((first.left + last.right) - (canvas.left + canvas.right)) < 2,
            fits: first.left >= canvas.left - 1 && last.right <= canvas.right + 1 && first.right <= last.left,
            space: canvas.bottom <= toolbar.top && toolbar.bottom <= hint.top && hint.bottom + 16 <= rect('.reading-shelf').top,
            resolution: Math.abs(window.__orbitField.info().height - canvas.height) <= 1
          };
        });
        for (const [name,value] of Object.entries(checks)) assert.ok(value, name + ' at ' + width);
      }
      if (mobile) await page.setViewportSize({width:320,height:568});
      for (const mode of ['signal','policy','motion']) {
        const button = page.locator('[data-orbit-mode="' + mode + '"]');
        await button.click();
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
        if (mobile) {
          assert.ok(await page.locator('.hero-cta').evaluate(el =>
            el.getBoundingClientRect().bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1),
          mode + ' links should fit on a small screen with enlarged text');
        }
      }
      const pause = page.locator('[data-orbit-pause]');
      await pause.click();
      await page.evaluate(() => scrollTo({top: document.body.scrollHeight, behavior:'instant'}));
      await page.waitForFunction(() => !window.__orbitField.info().running);
      await page.setViewportSize({width:mobile ? 390 : 1366,height:850});
      await page.waitForFunction(() => Math.abs(document.querySelector('#hero-orbit').clientWidth - window.__orbitField.info().width) < 2);
      await page.evaluate(() => scrollTo({top:0,behavior:'instant'}));
      await page.waitForFunction(() => {
        const canvas = document.getElementById('hero-orbit');
        return canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.some(v => v > 0);
      });
      assert.equal(await pause.getAttribute('aria-label'), '继续演示');
      await toggle.click();
      assert.ok(await page.locator('.hero-illustration').isVisible());
      await page.waitForFunction(() => window.__orbitField.info().running);
      assert.ok(await page.locator('.orbit-overview').isVisible());
      assert.ok(await page.locator('.orbit-modes').isVisible());
      assert.ok(await pause.isHidden() && await page.locator('.orbit-status').isHidden());
      assert.equal(await page.locator('[data-orbit-mode][aria-pressed=true]').count(), 0);
      await page.locator('[data-orbit-mode="motion"]').click();
      assert.equal(await pause.getAttribute('aria-label'), '继续演示');
      await pause.click();
      await page.waitForFunction(() => window.__orbitField.info().running);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('mobile policy scene distinguishes horizontal rotation, tap pulses and native vertical scrolling', { skip: !base }, async () => {
  const browser = await require('playwright-core').chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}, isMobile:true, hasTouch:true, serviceWorkers:'block'});
    page.setDefaultTimeout(9000);
    await page.goto(base + '/?motion=on');
    await page.evaluate(() => document.fonts.ready);
    await page.locator('[data-orbit-mode="policy"]').click();
    const canvas = page.locator('#hero-orbit');
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height * .65);
    const top = await page.evaluate(() => scrollY);

    // Real touch input lets the browser arbitrate pan-y and issue pointercancel.
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, dx = 0, dy = 0) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{x:x + dx, y:y + dy}]
    });
    await touch('touchStart');
    for (let dx = 20; dx <= 100; dx += 20) await touch('touchMove', dx);
    await page.waitForFunction(() => Math.abs(window.__orbitField.info().rotation[0]) > .3);
    await touch('touchEnd');
    assert.equal(await page.evaluate(() => scrollY), top);
    assert.equal(await page.evaluate(() => window.__orbitField.info().interaction.kind), 'idle');

    await page.touchscreen.tap(x, y);
    await page.waitForFunction(() => {
      const {interaction} = window.__orbitField.info();
      return interaction.kind === 'pulse' && interaction.strength > .01;
    });
    await page.waitForFunction(() => window.__orbitField.info().interaction.kind === 'idle');
    await touch('touchStart');
    for (let dy = 20; dy <= 100; dy += 20) await touch('touchMove', 0, -dy);
    await touch('touchEnd');
    await page.waitForFunction(start => scrollY > start + 30, top);
    const state = await page.evaluate(() => window.__orbitField.info());
    assert.equal(state.interaction.kind, 'idle');
    assert.ok(Math.abs(state.rotation[1]) < .001, 'scrolling through the scene must not tilt it');
  } finally { await browser.close(); }
});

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
        titleBottom: document.querySelector('.featured-notes .card-title').getBoundingClientRect().bottom,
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
      assert.ok(fresh.titleBottom < height && fresh.featured < fresh.first && !fresh.shelf, JSON.stringify(fresh));
      assert.equal(new Set(fresh.urls).size, fresh.urls.length);
      assert.equal(fresh.overflow, false);
    }

    // Capture a real mid-section offset and leave before the periodic save.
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
    await page.evaluate(() => scrollTo({top:280, behavior:'instant'}));
    await page.waitForFunction(() => scrollY === 280);
    assert.ok(await page.locator('.reading-resume').isVisible(), 'the prompt is still usable before the article');
    await page.locator('.post-main > .prose').evaluate(el => scrollBy({top:el.getBoundingClientRect().top - 110, behavior:'instant'}));
    await page.locator('.reading-resume').waitFor({state:'hidden'});
    await page.goto(post + '#' + encodeURIComponent(saved.anchor));
    assert.ok(page.url().includes('#'));

    const doc = base + '/docs/pointers/';
    await page.goto(doc);
    await page.evaluate(() => window.__deck.go(2));
    await home();
    await recent.first().waitFor();
    assert.equal(await recent.count(), 2);
    assert.match(await recent.first().innerText(), /第 3 页/);
    assert.match(await recent.first().innerText(), /共 \d+ 页/);
    const toggle = page.locator('[data-recent-toggle]');
    assert.ok(await recent.nth(1).isHidden());
    await toggle.tap();
    assert.ok(await recent.nth(1).isVisible());
    assert.match(await recent.nth(1).innerText(), /\d+%/);
    await toggle.tap();
    assert.ok(await recent.nth(1).isHidden());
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

test('home shortcuts, hints and mobile article expansion survive navigation and rotation', { skip: !base }, async () => {
  const browser = await require('playwright-core').chromium.launch({channel:'msedge', headless:true});
  try {
    const phone = {width:390, height:844};
    const page = await browser.newPage({viewport:phone, isMobile:true, hasTouch:true, reducedMotion:'reduce'});
    page.setDefaultTimeout(9000);
    const home = base + '/?scale=1.25&bg=on';
    await page.goto(home);
    await page.evaluate(() => document.fonts.ready);
    const stat = page.locator('.hero-stats .stat').first();
    assert.equal(await stat.locator('dt').textContent(), await page.locator('.footer-stats dt').first().textContent());
    const label = await stat.locator('dd').boundingBox();
    const tapLabel = () => page.touchscreen.tap(label.x + label.width / 2, label.y + label.height / 2);
    await tapLabel();
    await stat.locator('.stat-tip').waitFor();
    await tapLabel();
    await stat.locator('.stat-tip').waitFor({state:'hidden'});
    const experiment = page.locator('.hero-demo');
    await experiment.tap();
    await page.waitForURL(url => url.hash === '#experiment');
    assert.ok(await page.evaluate(() => {
      const target = document.getElementById('experiment');
      const top = target.getBoundingClientRect().top;
      return document.activeElement === target && top >= document.querySelector('.nav').getBoundingClientRect().bottom && top < innerHeight / 2;
    }));
    await page.keyboard.press('Tab');
    assert.ok(await page.locator('#experiment [data-step-preset]:focus').count());
    await page.goBack();

    const rest = page.locator('.latest-more');
    const summary = rest.locator('summary');
    const last = rest.locator('.latest-link').last();
    assert.equal(await page.locator('.latest-list > .latest-entry').count(), 3);
    assert.ok(await rest.evaluate(el => !el.open));
    await summary.press('Enter');
    await page.waitForFunction(() => history.state?.latestExpanded);
    await page.setViewportSize({width:1024, height:768});
    await summary.waitFor({state:'hidden'});
    await page.setViewportSize(phone);
    await summary.waitFor();
    assert.ok(await rest.evaluate(el => el.open));
    const dest = await last.evaluate(el => el.href);
    await last.tap();
    await page.waitForURL(dest);
    await page.goBack();
    assert.ok(await rest.evaluate(el => el.open));
    await summary.tap();
    await page.waitForFunction(() => history.state?.latestExpanded === false);
    assert.ok(await rest.evaluate(el => !el.open));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), phone.width);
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

test('step response plays, pauses, resumes and stops on manual seek', { skip: !base }, async () => {
  const browser = await require('playwright-core').chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1366,height:850}, reducedMotion:'no-preference'});
    page.setDefaultTimeout(9000);
    await page.goto(base + '/?motion=on');
    const play = page.locator('#explore [data-step-play]');
    const time = page.locator('#explore [data-step-time]');
    await play.scrollIntoViewIfNeeded();
    assert.equal(await time.inputValue(), '3');
    const advancing = from => page.waitForFunction(start => {
      const t = document.querySelector('#explore [data-step-time]').valueAsNumber;
      return t > start && t < 3;
    }, from);
    const checkStill = async value => {
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.equal(await time.inputValue(), value);
    };
    await play.click();
    await advancing(.1);
    await play.click();
    const paused = await time.inputValue();
    assert.ok(+paused > 0 && +paused < 3);
    await checkStill(paused);
    await play.click();
    await advancing(+paused);
    await time.fill('0.56');
    await checkStill('0.56');
    assert.match(await page.locator('#explore [data-step-position]').textContent(), /1\.31/);
    await time.press('ArrowRight');
    assert.equal(await time.inputValue(), '0.57');
    await time.press('Home');
    assert.equal(await time.inputValue(), '0');
    await time.press('End');
    assert.equal(await time.inputValue(), '3');
    await play.click();
    await advancing(.1);
    await page.evaluate(() => window.scrollTo({top: 0, behavior: 'instant'}));
    await page.waitForFunction(() => !document.querySelector('[data-step-play]').classList.contains('is-playing'));
    const offscreen = await time.inputValue();
    assert.ok(+offscreen < 3, 'leaving the experiment pauses playback');
    await checkStill(offscreen);
  } finally { await browser.close(); }
});

test('touch scrubbing and changing damping preserve the sample time and transfer the chosen ratio', { skip: !base }, async () => {
  const browser = await require('playwright-core').chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}, isMobile:true, hasTouch:true});
    page.setDefaultTimeout(9000);
    await page.goto(base + '/');
    const lab = page.locator('#explore');
    const time = lab.locator('[data-step-time]');
    await time.tap();
    assert.ok(Math.abs(Number(await time.inputValue()) - 1.5) < .1, 'midpoint tap on the plot selects 1.5 s');
    await time.fill('1');
    await lab.locator('[data-step-preset="1"]').tap();
    assert.equal(await time.inputValue(), '1');
    assert.match(await lab.locator('[data-step-position]').textContent(), /0\.98/);
    await lab.locator('#damping').fill('0.35');
    assert.equal(await time.inputValue(), '1');
    assert.match(await lab.locator('[data-step-position]').textContent(), /0\.93/);
    const damping = lab.locator('#damping');
    const measure = () => damping.evaluate(el => el.getBoundingClientRect().top - el.closest('.lab-invitation').getBoundingClientRect().top);
    const top = await measure();
    await damping.fill('0.95');
    assert.equal(await measure(), top, 'the small overshoot readout must not move the slider');
    await lab.locator('[data-step-preset="1.4"]').tap();
    const line = await lab.locator('.response-line').getAttribute('d');
    const sample = await lab.locator('[data-step-position]').textContent();
    await lab.locator('[data-step-transfer]').tap();
    await page.waitForURL(url => url.pathname.endsWith('/lab/') && url.searchParams.get('zeta') === '1.40');
    await page.locator('[data-step-lab]').waitFor({state:'visible'});
    assert.equal(await page.locator('#damping').inputValue(), '1.4');
    assert.match(await page.locator('#step-value').innerText(), /过阻尼/);
    assert.equal(await page.locator('[data-step-time]').count(), 0);
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('#step-value')?.textContent === '1.40');
    assert.equal(await damping.inputValue(), '1.4');
    assert.equal(await time.inputValue(), '1');
    assert.equal(await lab.locator('.response-line').getAttribute('d'), line);
    assert.equal(await lab.locator('[data-step-position]').textContent(), sample);
    assert.equal(await lab.locator('[data-step-preset="1.4"]').getAttribute('aria-pressed'), 'true');
    await lab.locator('[data-step-transfer]').tap();
    await page.waitForURL(url => url.pathname.endsWith('/lab/') && url.searchParams.get('zeta') === '1.40');
  } finally { await browser.close(); }
});
