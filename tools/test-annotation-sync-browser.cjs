// Use the isolated local preview server and a disposable relay database only.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const target = process.env.GOALSITE?.replace(/\/$/, '');
const local = target && ['127.0.0.1','localhost','[::1]'].includes(new URL(target).hostname);

test('manual encrypted sync, retry, undo and deletion across two Edge profiles', { skip: !local }, async () => {
  const {chromium} = require('playwright-core');
  const browser = await chromium.launch({channel:'msedge',headless:true});
  const errors = [], traffic = [];
  const base = new URL(target).pathname.replace(/\/$/, '');
  const url = target + '/posts/ros2-latency-benchmark/';
  const storage = 'blog.annotations.v1:' + base;
  const relay = '**/notes-sync/v1/*';
  const action = (scope,name) => scope.getByRole('button',{name,exact:true}).click();
  async function profile(width) {
    const page = await browser.newPage({viewport:{width,height:820},reducedMotion:'reduce',serviceWorkers:'block'});
    page.setDefaultTimeout(9000);
    page.on('pageerror', e=>errors.push(e.message));
    page.on('request', request=>{
      if (request.url().includes('/notes-sync/')) traffic.push([request.method(),request.url(),request.postData()]);
    });
    await page.route('**/*', route=>{
      const request = route.request();
      return request.url().startsWith(target + '/') && !['media','image'].includes(request.resourceType()) ?
        route.continue() : route.abort();
    });
    await page.addInitScript(()=>{
      Object.defineProperty(navigator, 'clipboard', {value:{writeText:async text=>window.copied=text}});
    });
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.locator('.study-notes-button').waitFor();
    const dialog = page.locator('dialog.study-sync[open]');
    const book = page.locator('dialog.study-dialog[open]:not(.study-sync)');
    const key = dialog.getByLabel('配对密钥');
    const status = dialog.locator('[role=status]');
    const read = () => page.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'),storage);
    async function show() {
      if (!(await book.isVisible())) await page.locator('.study-notes-button').click();
      await action(book, '设备同步');
      await dialog.waitFor();
      assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
    }
    async function sync(pattern=/同步完成/) {
      await action(dialog,'立即同步');
      await dialog.getByRole('button',{name:'立即同步'}).waitFor();
      assert.match(await status.innerText(),pattern);
    }
    return {page, book, dialog, key, show, read, sync, close:()=>action(dialog,'关闭')};
  }
  try {
    const a = await profile(1320), b = await profile(320);
    await a.page.locator('.post-main>.prose>p').first().evaluate(p=>{
      const s=getSelection(),r=document.createRange();
      r.setStart(p.firstChild,2);r.setEnd(p.firstChild,6);
      s.removeAllRanges();s.addRange(r);
    });
    await a.page.keyboard.press('Alt+n');
    await action(a.page.locator('.study-selection'),'高亮');
    await a.show();
    await action(a.dialog,'生成密钥');
    await action(a.dialog,'复制密钥');
    const key = await a.page.evaluate(()=>window.copied);
    assert.match(key,/^[a-z0-9_-]{43}$/i);
    const hash = createHash('sha256').update(Buffer.from(key,'base64url')).digest('hex');
    const endpoint = target + '/notes-sync/v1/' + hash;
    assert.equal(traffic.length,0,'no network on mount, pairing or key copy');
    await a.sync();
    assert.deepEqual(traffic.map(t=>t[0]),['GET','PUT']);
    assert.equal(await a.page.evaluate(k=>JSON.stringify(localStorage).includes(k), key),false,'no stored key by default');
    await b.show();
    await b.key.fill('bad-key');
    await b.sync(/校验失败/);
    assert.equal(traffic.length,2);
    await b.key.fill(key);
    await b.dialog.getByRole('checkbox').check();
    await b.sync();
    assert.deepEqual(await b.read(),await a.read());
    if (process.env.STUDY_SCREEN) await b.page.screenshot({path:'.cache/ui-review/study-sync320.png'});
    await b.page.reload({waitUntil:'domcontentloaded'});
    await b.show();
    assert.equal(await b.key.inputValue(),key,'explicit opt-in survives reload');
    await a.close();
    await action(a.book,'删除高亮');
    assert.equal((await a.read()).length,0);
    let conflicts = 0;
    await a.page.route(relay,route=>{
      if (route.request().method()==='PUT' && conflicts++===0) {
        return route.fulfill({status:409,contentType:'application/json',body:'{"error":"revision"}'});
      }
      return route.continue();
    });
    await a.show();
    await a.sync();
    assert.equal(conflicts,2,'retry CAS after revision conflict');
    await b.sync();
    assert.equal((await b.read()).length,0,'stale device respects remote deletion');
    await b.close();
    await action(b.book,'撤销');
    assert.equal((await b.read()).length,1);
    await b.show();
    await b.sync();
    await a.sync();
    assert.equal((await a.read()).length,1,'undo becomes a newer edit on other devices');
    await b.sync();
    await action(b.dialog,'忘记密钥');
    assert.equal(await b.key.inputValue(),'');
    assert.equal(await b.page.evaluate(k=>JSON.stringify(localStorage).includes(k),key), false);
    const original = await b.read();
    await b.key.fill(key);
    await b.page.route(relay,route=>route.fulfill({status:200,contentType:'application/json',
      json:{revision:'a'.repeat(64),data:'a'.repeat(40)}}),{times:1});
    await b.sync(/无法解密/);
    assert.deepEqual(await b.read(),original);
    await b.page.route(relay,route=>route.fulfill({status:404,body:''}),{times:1});
    await b.sync(/未启用设备同步/);
    assert.deepEqual(await b.read(),original);
    for (const [method, address, body] of traffic) {
      assert.equal(address,endpoint);
      if (method==='PUT') {
        const payload=JSON.parse(body);
        assert.deepEqual(Object.keys(payload).sort(),['data','revision']);
        assert.match(payload.data,/^[A-Za-z0-9_-]{38,}$/);
        assert.equal(body.includes(key),false);
        assert.equal(body.includes(original[0].text),false);
        assert.equal(body.includes(original[0].id),false);
      } else assert.equal(method,'GET');
    }
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
});
