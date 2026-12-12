// GOALSITE=http://127.0.0.1:4371 node --test tools/test-offline-browser.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const base = (process.env.GOALSITE||'').replace(/\/$/,'') + (process.env.TEST_BASE||'');
test('public pages, responsive media, card menu and offline fallback',{skip:!base}, async()=>{
 const browser=await require('playwright-core').chromium.launch({channel:'msedge',headless:true});
 const errors=[];
 try {
  const p=await browser.newPage({viewport:{width:1280,height:820},reducedMotion:'reduce'});
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(9000);
  const article=base+'/posts/arm-impedance-control/';
  await p.goto(article);
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await p.waitForFunction(async()=>!!(await caches.match(location.href)));
  const json=await p.locator('script[type="application/ld+json"]').evaluate(node=>JSON.parse(node.textContent));
  assert.equal(json['@type'],'BlogPosting');
  assert(json.url.endsWith(new URL(article).pathname));
  assert(json.datePublished && json.image && json.author.name);
  await p.goto(base+'/posts/');
  await p.evaluate(()=>document.fonts.ready);
  const card=p.locator('.card:has(.card-link):visible').first();
  const media=p.locator('.card img[srcset]').first();
  if(await media.count()) {
    assert.match(await media.getAttribute('srcset'),/responsive\//);
    assert(Number(await media.getAttribute('width'))>500);
  }
  const menu=p.locator('dialog.card-actions');
  await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
    writeText:async url=>{if(window.denyClipboard)throw new Error('blocked');window.copiedUrl=url;}
  }}));
  await card.locator('.card-link').click({button:'right',position:{x:10,y:10}});
  await menu.waitFor();
  assert.equal(await menu.locator('input').count(),0);
  await p.keyboard.press('Enter');
  await menu.locator('section').waitFor();
  assert.equal(await menu.locator('h2').textContent(),await card.locator('.card-title').textContent());
  await menu.locator('[data-copy]').click();
  await menu.getByText('已复制链接',{exact:true}).waitFor();
  assert.equal(await p.evaluate(()=>window.copiedUrl),await menu.locator('[data-open]').getAttribute('href'));
  assert.equal(await menu.locator('input').count(),0);
  await p.keyboard.press('Escape');
  await p.setViewportSize({width:320,height:760});
  await card.locator('.card-options').click();
  await menu.waitFor();
  const box=await menu.boundingBox();
  assert(box.x>=0 && box.x+box.width<=320 && box.y>=0 && box.y+box.height<=760);
  assert.equal(await menu.locator('input').count(),0);
  await p.evaluate(()=>window.denyClipboard=true);
  await menu.locator('[data-copy]').click();
  const manual = menu.getByRole('textbox',{name:'手动复制链接'});
  await manual.waitFor();
  assert.equal(await manual.inputValue(),await menu.locator('[data-open]').getAttribute('href'));
  assert(await manual.evaluate(el=>el.readOnly && document.activeElement===el &&
    el.selectionStart===0 && el.selectionEnd===el.value.length && el.getBoundingClientRect().bottom<=innerHeight));
  await menu.locator('[data-close]').click();
  await card.locator('.card-options').click();
  assert.equal(await menu.locator('input').count(),0);
  assert.equal(await menu.locator('[role=status]').textContent(),'');
  await menu.locator('[data-close]').click();
  await p.setViewportSize({width:1280,height:820});
  await p.goto(article);
  await p.locator('[data-lab-load]').first().click();
  const frame=p.frameLocator('[data-lab-mount] iframe').first();
  await frame.locator('#kv-bz').waitFor();
  await frame.locator('#kv-play').click();
  await frame.locator('#kv-play').filter({hasText:'暂停'}).waitFor();
  await p.locator('[data-lab-unload]').first().click();
  assert.equal(await p.locator('[data-lab-mount] iframe').count(),0);
  await p.waitForFunction(async()=>!!(await caches.match(document.querySelector('script[src*="study.js"]').src)));
  await p.context().setOffline(true);
  const r=await p.reload();
  assert(r.fromServiceWorker());
  await p.locator('.post-main > .prose').waitFor();
  await p.keyboard.press('Alt+n');
  await p.locator('dialog.study-dialog[open]').waitFor();
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+k');
  await p.locator('.search-count').filter({hasText:'离线可读'}).waitFor();
  assert.equal(await p.locator('.search-item').count(),1);
  await p.locator('[data-search-input]').fill('机械臂  一个滑块');
  const hit = p.locator('.search-item').filter({hasText:'先用一个滑块感受阻尼'}).first();
  await hit.locator('.search-section').waitFor();
  assert.equal(decodeURIComponent(await hit.getAttribute('href')),new URL(article).pathname+'#先用一个滑块感受阻尼');
  await p.keyboard.press('Enter');
  await p.waitForFunction(()=>document.querySelector(':target')?.id==='先用一个滑块感受阻尼');
  await p.waitForFunction(()=>{
    const r=document.querySelector(':target').getBoundingClientRect();
    return r.top>0 && r.bottom<innerHeight;
  });
  await p.goto(base+'/posts/legacy-gait-tuning/');
  assert.match(await p.locator('h1').textContent(),/还没有离线副本/);
  await p.locator('section li a').first().waitFor();
  assert.deepEqual(await p.locator('section li a').evaluateAll(links=>links.map(a=>a.href)),[article]);
  await p.context().setOffline(false);
  await p.reload();
  await p.locator('.post-main > .prose').waitFor();
  await p.keyboard.press('Control+k');
  await p.locator('[data-search-input]').fill('初识 ROS 节点不等于进程');
  await p.locator('.search-item .search-section').filter({hasText:'第 3 页'}).first().waitFor();
  await p.keyboard.press('Enter');
  await p.waitForURL(base+'/docs/ros-intro/#3');
  await p.waitForFunction(()=>window.__deck?.state().current===2);
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
});
