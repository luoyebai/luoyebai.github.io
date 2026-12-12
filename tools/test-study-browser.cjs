/* Optional real-browser checks: set GOALSITE to a local preview (with optional
   base path) and make playwright-core available via NODE_PATH. Uses private
   browser contexts and a dummy sync adapter. No existing profile is touched. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const target = process.env.GOALSITE?.replace(/\/$/, '');

test('reader gestures, mark editing, backup and restore in Edge', { skip: !target }, async () => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ channel:'msedge', headless:true });
  const url = target + '/posts/ros2-latency-benchmark/';
  const storage = 'blog.annotations.v1:' + new URL(target).pathname.replace(/\/$/, '');
  const errors = [];
  try {
    for (const width of [1340,320]) {
      const p = await browser.newPage({ viewport:{ width, height:850 }, reducedMotion:'reduce', hasTouch:true });
      p.setDefaultTimeout(5000);
      p.on('pageerror', e => errors.push(e.message));
      // A dummy adapter exercises the actual mount/apply contract in isolation.
      await p.addInitScript(() => {
        window.qaCopies = [];
        Object.defineProperty(navigator, 'clipboard', { value:{ writeText:async text => qaCopies.push(text) } });
      });
      await p.goto(url, {waitUntil:'domcontentloaded'});
      await p.evaluate(() => {
        window.BlogAnnotationSync = { mount(container, api) {
          const action = document.createElement('button');
          action.className = 'study-btn';
          action.textContent = '设备同步';
          action.onclick = () => {
            const before = api.read();
            const after = before.map((entry,i) => i ? entry : { ...entry, kind:'note',note:'来自另一设备' });
            window.qaSynced = api.apply(before, after);
          };
          container.append(action);
          return () => { window.qaClosed = true; };
        } };
      });
      const q = selector => p.locator(selector);
      const para = q('.post-main > .prose > p').first();
      const menu = q('.study-selection');
      const modal = q('.study-dialog[open]');
      const action = (label,node=menu) => node.getByRole('button',{name:label,exact:true}).click();
      const all = () => p.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), storage);
      const pos = n => para.evaluate((node,n) => {
        const range = document.createRange();
        range.setStart(node.firstChild,n); range.setEnd(node.firstChild,n+1);
        const r = range.getBoundingClientRect();
        return [r.left+r.width*.23,r.top+r.height*.5];
      },n);
      const hidden = async label => {
        await p.waitForTimeout(190);
        assert.equal(await menu.isVisible(),false,label);
      };
      const drag = async (start,end) => {
        await p.mouse.move(...await pos(start));
        await p.mouse.down();
        await p.mouse.move(...await pos(end),{steps:7});
        await hidden('nothing while dragging');
        await p.mouse.up();
        await menu.waitFor();
        assert.ok(await menu.evaluate(n => n.getBoundingClientRect().right <= innerWidth));
      };
      const hit = async index => { await p.mouse.click(...await pos(index)); await menu.waitFor(); };
      const screen = name => process.env.STUDY_SCREEN ? p.screenshot({path:'study-'+name+width+'.png'}) : null;
      await q('.study-notes-button').waitFor();
      await p.evaluate(() => document.fonts.ready);
      await para.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
      await p.waitForTimeout(450);
      await p.mouse.click(...await pos(2)); await hidden('single click');
      await p.mouse.dblclick(...await pos(6)); await hidden('double click');
      await p.mouse.click(...await pos(8),{clickCount:3}); await hidden('triple click');
      const pt = await pos(3);
      await p.mouse.move(...pt); await p.mouse.down();
      await p.mouse.move(pt[0]+3,pt[1],{steps:3}); await p.mouse.up(); await hidden('pointer jitter');
      await para.evaluate(e => {
        const s=getSelection(),r=document.createRange();
        r.setStart(e.firstChild,2); r.setEnd(e.firstChild,6);
        s.removeAllRanges(); s.addRange(r);
      });
      await hidden('selectionchange alone');
      await p.keyboard.press('Alt+n'); await action('复制');
      assert.deepEqual(await p.evaluate(()=>window.qaCopies),['订阅回调']);
      await p.mouse.click(...await pos(24)); await hidden('old selection');
      await drag(2,6); await action('薄荷高亮');
      assert.equal((await all())[0].color,'mint');
      await hit(3); await action('下划线');
      assert.equal((await all())[0].style,'underline');
      assert.equal(await p.evaluate(()=>CSS.highlights.get('study-underline-mint').size),1);
      await hit(4); await action('调整范围');
      const finish = q('[data-end="1"].study-handle');
      const start = q('[data-end="0"].study-handle');
      await finish.waitFor();
      const rect = await finish.boundingBox();
      await p.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
      await p.mouse.down(); await p.mouse.move(...await pos(8),{steps:6}); await p.mouse.up();
      await start.press('ArrowLeft'); await screen('bounds');
      await action('保存范围',q('.study-adjust'));
      assert.equal((await all())[0].text,'设订阅回调每隔');
      await p.keyboard.press('Control+z'); assert.equal((await all())[0].text,'订阅回调');
      await drag(6,8); await action('删除线');
      assert.equal((await all())[0].style,'strike');
      await hit(3); await action('合并相邻');
      assert.deepEqual((await all()).map(n=>n.text),['订阅回调每隔']);
      await p.keyboard.press('Control+z'); assert.equal((await all()).length,2);
      await hit(4); await action('批注栏');
      await q('.study-rail').waitFor();
      const cards = q('.study-margin-card');
      assert.equal(await cards.count(),2);
      assert.match(await q('.study-margin-card[aria-current]').innerText(),/订阅回调/);
      await cards.nth(1).locator('.study-margin-link').click();
      await q('.study-located').first().waitFor();
      await p.waitForTimeout(250);
      assert.match(await q('.study-margin-card[aria-current]').innerText(),/每隔/);
      await screen('margin');
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      const rail = q('.study-rail');
      const original = await all();
      const scroll = await p.evaluate(()=>scrollY);
      const remove = cards.first().getByRole('button',{name:'删除',exact:true});
      assert.equal(await remove.getAttribute('title'),'删除下划线');
      if (width === 320) await remove.tap();
      else await remove.click();
      assert.equal(await cards.count(),1);
      assert.match(await cards.first().innerText(),/每隔/);
      assert.equal(await rail.locator('.study-margin-link:focus').count(),1);
      assert.equal(await p.evaluate(()=>scrollY),scroll);
      assert.equal(await modal.count(),0);
      assert.equal(await menu.isVisible(),false);
      await q('.study-notice').filter({hasText:'已删除下划线'}).waitFor();
      await p.keyboard.press('Control+z');
      assert.equal(await cards.count(),2);
      assert.deepEqual((await all()).map(n=>n.id).sort(),original.map(n=>n.id).sort());
      await p.keyboard.press('Control+Shift+z');
      assert.equal(await cards.count(),1);
      await action('删除',rail);
      assert.equal(await cards.count(),0);
      assert.equal((await all()).length,0);
      assert.equal(await rail.locator('.study-dismiss:focus').count(),1);
      await action('撤销',q('.study-notice'));
      await p.keyboard.press('Control+z');
      assert.equal(await cards.count(),2);
      assert.equal(await q('.study-rail-button').getAttribute('aria-expanded'),'true');
      await action('关闭批注栏', q('.study-rail'));
      await q('.study-immersion').click();
      // Narrow screens can wrap the toolbar and move the first paragraph.
      await para.evaluate(el=>window.scrollBy({top:Math.max(300,el.getBoundingClientRect().top+140),behavior:'instant'}));
      await q('body.study-scrolling').waitFor();
      await p.evaluate(()=>window.scrollBy({top:-90,behavior:'instant'}));
      await q('body.study-scrolling').waitFor({state:'detached'});
      await p.keyboard.press('Escape');
      assert.equal(await q('.study-immersion').getAttribute('aria-pressed'),'false');
      await q('.study-notes-button').click();
      await modal.locator('.study-backup summary').click();
      await screen('backup');
      const pending = p.waitForEvent('download');
      await action('导出 JSON',modal);
      const data = fs.readFileSync(await (await pending).path());
      const json = JSON.parse(data);
      assert.equal(json.notes.length,2);
      await action('删除下划线',modal);
      assert.equal((await all()).length,1);
      async function upload(buffer) {
        const pending = p.waitForEvent('filechooser');
        await action('导入 JSON',modal);
        await (await pending).setFiles({name:'backup.json',mimeType:'application/json',buffer});
      }
      await upload(data);
      await p.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).length===2,storage);
      assert.equal(await modal.locator('.study-entry').count(),2);
      await action('撤销',q('.study-notice')); assert.equal((await all()).length,1);
      await action('重做',q('.study-notice')); assert.equal((await all()).length,2);
      await upload(Buffer.from('{"version":1,"base":"","notes":[{}]}'));
      await q('.study-notice').filter({hasText:'无效'}).waitFor();
      assert.equal((await all()).length,2);
      await action('设备同步',modal);
      assert.equal(await p.evaluate(()=>window.qaSynced),true);
      assert.equal((await all())[0].note,'来自另一设备');
      await action('关闭',modal);
      await p.waitForFunction(()=>window.qaClosed);
      await p.context().close();
    }
    const mobile = await browser.newPage({viewport:{width:390,height:800},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    mobile.on('pageerror',e=>errors.push(e.message));
    await mobile.goto(url, {waitUntil:'domcontentloaded'});
    const article=mobile.locator('.post-main>.prose>p').first();
    await mobile.evaluate(()=>document.fonts.ready);
    await article.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
    await mobile.waitForTimeout(400);
    const xy = await article.evaluate(e=>{
      const r=document.createRange(); r.setStart(e.firstChild,3); r.setEnd(e.firstChild,4);
      const rect=r.getBoundingClientRect();
      return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
    });
    const menu=mobile.locator('.study-selection');
    await mobile.touchscreen.tap(xy.x,xy.y);
    await mobile.waitForTimeout(240); assert.equal(await menu.isVisible(),false);
    const cdp=await mobile.context().newCDPSession(mobile);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[xy]});
    await mobile.waitForTimeout(790);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await menu.getByRole('button',{name:'高亮',exact:true}).tap({timeout:4000});
    await mobile.locator('.study-reverse').tap();
    assert.equal(await mobile.evaluate(key=>JSON.parse(localStorage.getItem(key)).length,storage),0);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
});

test('note links move keyboard focus and edits preserve list context', {skip:!target}, async () => {
  const {chromium} = require('playwright-core');
  const browser = await chromium.launch({channel:'msedge',headless:true});
  const url = target + '/posts/ros2-latency-benchmark/';
  const base = new URL(target).pathname.replace(/\/$/, '');
  const errors = [];
  try {
    for (const [width,height] of [[1280,790],[320,568]]) {
      const p = await browser.newPage({viewport:{width,height},isMobile:width===320,hasTouch:width===320,
        reducedMotion:'reduce',serviceWorkers:'block'});
      p.setDefaultTimeout(9000);
      p.on('pageerror', e=>errors.push(e.message));
      const button = (scope,name) => scope.getByRole('button',{name,exact:true});
      const activate = control => width===320 ? control.tap() : control.click();
      const notebook = p.getByRole('dialog',{name:'我的笔记',exact:true});
      const editor = p.getByRole('dialog',{name:'编辑笔记',exact:true});
      const open = () => activate(p.locator('.study-notes-button'));
      await p.goto(url,{waitUntil:'domcontentloaded'});
      await p.locator('.study-notes-button').waitFor();
      await p.evaluate(()=>document.fonts.ready);
      await p.locator('.post-main>.prose>p').last().evaluate(el=>{
        el.scrollIntoView({block:'center',behavior:'instant'});
        const text=Array.from(el.childNodes).find(n=>n.nodeType===3 && n.data.trim().length>4);
        const range=document.createRange();
        range.setStart(text,0); range.setEnd(text,5);
        getSelection().removeAllRanges(); getSelection().addRange(range);
      });
      await p.keyboard.press('Alt+n');
      await button(p.locator('.study-selection'),'高亮').click();
      const sample = await p.evaluate(key=>JSON.parse(localStorage.getItem(key))[0],'blog.annotations.v1:'+base);
      for (const cross of [false,true]) {
        if (cross) await p.goto(target+'/posts/mpc-qp-workshop/',{waitUntil:'domcontentloaded'});
        await open();
        await button(notebook,'查看原文').press('Enter');
        if (cross) await p.waitForURL(url);
        const paragraph = p.locator('.post-main>.prose>p').last();
        await p.locator('.prose [data-annotation]:focus').waitFor();
        assert.equal(await paragraph.getAttribute('tabindex'),'-1');
        assert.ok(await paragraph.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return el===document.activeElement && r.bottom>0 && r.top<innerHeight;
        }));
        await p.keyboard.press('Tab');
        assert.ok(await paragraph.evaluate(el=>
          !!(el.compareDocumentPosition(document.activeElement)&Node.DOCUMENT_POSITION_FOLLOWING)));
        assert.equal(await paragraph.getAttribute('tabindex'),null);
      }
      // Populate a scrollable notebook via the real JSON import in this private context.
      await open();
      const records = Array.from({length:12},(_,i)=>({...sample,id:'test-'+i,kind:'note',note:'校阅条目 '+i}));
      await notebook.locator('.study-backup summary').click();
      const pick = p.waitForEvent('filechooser');
      await button(notebook,'导入 JSON').click();
      await (await pick).setFiles({name:'notes.json',mimeType:'application/json',
        buffer:Buffer.from(JSON.stringify({version:1,base,notes:records}))});
      await notebook.locator('.study-entry').nth(12).waitFor();
      await button(notebook,'笔记').click();
      const search = notebook.getByRole('searchbox');
      await search.fill('校阅条目');
      const cards = notebook.locator('.study-entry');
      const source = cards.nth(6);
      const modify = button(source,'编辑');
      await modify.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      const before = await modify.boundingBox();
      assert.ok(await notebook.locator('.study-notes').evaluate(el=>el.scrollTop>0));
      for (const method of ['取消','Escape','保存']) {
        await activate(modify);
        await editor.waitFor();
        assert.equal(await p.locator('.study-dialog[open]').count(),2);
        await editor.locator('textarea').fill('校阅条目 6 修改后');
        if (method==='Escape') await p.keyboard.press('Escape');
        else await activate(button(editor,method));
        await editor.waitFor({state:'detached'});
        await notebook.locator('.study-entry button:focus').waitFor();
        assert.ok(await modify.evaluate(el=>document.activeElement===el));
        assert.equal(await source.locator('.study-text').innerText(),method==='保存'?'校阅条目 6 修改后':'校阅条目 6');
        assert.equal(await search.inputValue(),'校阅条目');
        assert.equal(await button(notebook,'笔记').getAttribute('aria-pressed'),'true');
        assert.equal(await cards.count(),12);
        assert.ok(Math.abs((await modify.boundingBox()).y-before.y)<4,'keep the edited row in place');
      }
      await activate(modify);
      await editor.locator('textarea').fill('离开筛选结果');
      await activate(button(editor,'保存'));
      await notebook.locator('.study-entry button:focus').waitFor();
      assert.equal(await cards.count(),11);
      assert.equal(await source.locator('.study-text').innerText(),'校阅条目 7');
      assert.ok(await modify.evaluate(el=>document.activeElement===el));
      await search.fill('校阅条目 7');
      await activate(button(notebook,'编辑'));
      await editor.locator('textarea').fill('移出最后一项');
      await activate(button(editor,'保存'));
      await notebook.locator('input[type=search]:focus').waitFor();
      assert.equal(await cards.count(),0);
      assert.equal(await search.inputValue(),'校阅条目 7');
      await p.context().close();
    }
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
});
