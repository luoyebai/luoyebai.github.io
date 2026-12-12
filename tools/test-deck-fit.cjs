/* Slide geometry checks against a local build.
   GOALSITE=http://127.0.0.1:4201 node tools/test-deck-fit.cjs
   Options: --url URL, --slug ros-intro, --zoom (extra short landscape pass).
   Uses only a disposable Edge context and the public deck controls. */
'use strict';
const { parseArgs } = require('node:util');
const path = require('node:path');
const test = require('node:test');
const {values} = parseArgs({options:{
  url:{type:'string',default:(process.env.GOALSITE || '').replace(/\/$/,'') + (process.env.TEST_BASE || '')},
  slug:{type:'string'}, zoom:{type:'boolean'}, details:{type:'boolean'},
}});
const base = new URL(values.url || 'http://127.0.0.1:4201/');
if (!['localhost','127.0.0.1','[::1]'].includes(base.hostname) || !/^https?:$/.test(base.protocol)) {
  throw Error('请使用本机预览地址。');
}
if (!base.pathname.endsWith('/')) base.pathname += '/';
const desktop = {width:1440,height:860}, phone = {width:390,height:844};
const failures = [], results = new Map();
const settled = async page => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
});

// Runs in the browser to avoid a round-trip per slide. Measure actual painted
// rectangles including CSS transforms, then check the reading order and
// verify that the slide number and code inspector are still available.
function measure({full, sample}) {
  const api = window.__deck;
  const slides = Array.from(document.querySelectorAll('#deck .slide'));
  const stage = document.querySelector('[data-deck-stage]');
  const name = location.pathname.split('/').filter(Boolean).at(-1);
  const issues = [], coverage = [], fonts = [], metrics = [];
  let count = 0, reveals = 0, longCode = 0, diagrams = 0, memes = 0, inspected = false;
  const phase = innerWidth + 'x' + innerHeight + (full ? ' full' : ' paged');
  function report(page, message) { issues.push(name + '#' + (page+1) + ' ' + phase + ' ' + message); }
  const outside = (r, box) => Math.max(box.left-r.left,box.top-r.top,r.right-box.right,r.bottom-box.bottom);
  function check(i) {
    const slide = slides[i], inner = slide.querySelector(':scope > .slide-inner');
    const box = slide.getBoundingClientRect(), boundary = stage.getBoundingClientRect();
    const rect = inner.getBoundingClientRect();
    const textStyle = getComputedStyle(inner);
    fonts.push(parseFloat(textStyle.fontSize) * (parseFloat(textStyle.zoom)||1));
    if (!['auto','1'].includes(textStyle.columnCount)) report(i,'正文出现多栏');
    if (!slide.dataset.pageLabel || ['none','normal'].includes(getComputedStyle(slide,'::after').content)) {
      report(i,'页码缺失');
    }
    let previous = -Infinity;
    for (const child of inner.children) {
      const r = child.getBoundingClientRect();
      if (!r.height || !r.width) continue;
      if (r.top < previous - 2) report(i,'正文没有按原顺序自上而下排列');
      previous = r.bottom;
    }
    if (!slide.classList.contains('is-current') || slide.getAttribute('aria-hidden') === 'true' ||
        !rect.width || !rect.height || !box.height || getComputedStyle(inner).visibility === 'hidden') {
      report(i,'当前页不可见'); return;
    }
    if (outside(box,boundary) > 2 || (full && (box.bottom > innerHeight+2 || box.top < -2 ||
      box.left < -2 || box.right > innerWidth+2))) report(i,'幻灯片越出舞台');
    const excess = Math.max(slide.scrollWidth-slide.clientWidth,slide.scrollHeight-slide.clientHeight);
    if (excess > 2) report(i,'幻灯片滚动溢出 ' + excess + 'px');
    let worst = outside(rect,box), source = '.slide-inner', bottom = 0, top = Infinity;
    const content = inner.querySelectorAll('h1,h2,h3,h4,h5,h6,p,ul,ol,li,pre,table,blockquote,video,img,figure,figcaption,.math-block,.katex-display,.demo,.deck-fragment');
    for (const node of content) {
      if (node.closest('[hidden]')) continue;
      for (const r of node.getClientRects()) {
        if (!r.width || !r.height) continue;
        const delta = outside(r,box);
        if (delta > worst) { worst = delta; source = node.className || node.tagName; }
        top = Math.min(top,r.top); bottom = Math.max(bottom,r.bottom);
      }
    }
    // A long unbroken string can overrun its paragraph without changing
    // the paragraph's border box. Inspect the laid-out text fragments too.
    const range = document.createRange();
    range.selectNodeContents(inner);
    for (const r of range.getClientRects()) {
      if (!r.width || !r.height) continue;
      const delta = outside(r,box);
      if (delta > worst) { worst = delta; source = '行内内容'; }
    }
    if (worst > 2) report(i,source + ' 越出边界 ' + Math.ceil(worst) + 'px');
    for (const figure of inner.querySelectorAll('.deck-meme')) {
      const image = figure.querySelector('img'), caption = figure.querySelector('figcaption');
      if (!image?.complete || !image.naturalWidth || !image.naturalHeight) {
        report(i,'梗图加载失败 ' + (image?.src || '缺少图片')); continue;
      }
      if (!caption?.textContent.trim()) { report(i,'梗图缺少图注'); continue; }
      const frame = figure.getBoundingClientRect(), picture = image.getBoundingClientRect();
      const label = caption.getBoundingClientRect();
      if (!picture.width || !picture.height || !label.width || !label.height) report(i,'梗图或图注未排版');
      if (label.top < picture.bottom - 1) report(i,'图注未排在梗图下方');
      if (outside(picture,frame) > 2 || outside(label,frame) > 2 ||
          caption.scrollWidth > caption.clientWidth+2 || caption.scrollHeight > caption.clientHeight+2) {
        report(i,'梗图或图注越出图文区域');
      }
    }
    for (const block of inner.querySelectorAll('pre:not([hidden]),.table-wrap,.math-block')) {
      if (block.matches('pre') && block.clientHeight) {
        const style = getComputedStyle(block);
        if (!['auto','1'].includes(style.columnCount)) report(i,'代码出现多栏');
        const lines = block.textContent.trimEnd().split('\n').length;
        if (block.clientHeight+2 < lines * parseFloat(style.lineHeight)) report(i,'代码行未完整显示');
      }
      if (block.clientWidth && (block.scrollWidth > block.clientWidth+2 || block.scrollHeight > block.clientHeight+2)) {
        report(i,(block.className || block.tagName) + ' 内部滚动 ' +
          (block.scrollWidth-block.clientWidth) + '×' + (block.scrollHeight-block.clientHeight));
      }
    }
    if (top !== Infinity) {
      coverage.push((bottom-top)/box.height);
      metrics.push({id:name+'#'+(i+1),font:fonts.at(-1),ratio:coverage.at(-1)});
    }
  }
  if (api.state().full !== full || api.state().mode !== 'paged' || api.state().stepped) throw Error(phase+' 模式切换失败');
  // Check the existing page after resize before go() can force a fresh fit.
  check(api.state().current);
  for (const [i,slide] of slides.entries()) {
    if (sample && i !== 0 && i !== sample && i !== slides.length-1) continue;
    api.go(i);
    const state = api.state();
    if (state.current !== i || state.visible !== 1) report(i,'页码或同时可见页数不正确');
    if (!i && !sample && state.stepCount) {
      if (slide.querySelector('.deck-fragment.is-pending')) report(i,'默认模式没有显示整页');
      api.mode('steps');
      if (!api.state().stepped || !slide.querySelector('.deck-fragment.is-pending')) report(i,'未进入分步模式');
      check(i);
      const arrow = key => document.dispatchEvent(new KeyboardEvent('keydown',{key,cancelable:true,bubbles:true}));
      arrow('ArrowRight');
      if (api.state().step !== 1 || api.state().current !== i) report(i,'逐步展开失败');
      reveals++;
      check(i);
      arrow('ArrowLeft');
      if (api.state().step !== 0 || api.state().current !== i) report(i,'逐步收起失败');
      api.mode('paged');
      arrow('ArrowRight');
      if (api.state().current !== i+1 || api.state().stepped) report(i,'整页翻页失败');
      arrow('ArrowLeft');
      if (api.state().current !== i) report(i,'返回上一页失败');
    }
    if (slide.querySelector('.deck-fragment.is-pending,[inert].deck-fragment')) report(i,'仍有未展开内容');
    if (slide.querySelector('pre:not([hidden])')) longCode++;
    const listing = slide.querySelector('.code-block');
    if (listing && !inspected) {
      const open = listing.querySelector('.deck-inspect-code');
      if (!open?.getClientRects().length) report(i,'代码放大入口缺失');
      else {
        open.click();
        const dialog = document.querySelector('.deck-code-view[open]');
        const enlarged = dialog?.querySelector('pre');
        if (!enlarged || enlarged.textContent !== listing.querySelector('pre').textContent ||
            !['auto','1'].includes(getComputedStyle(enlarged).columnCount)) report(i,'放大后的代码有缺失或分栏');
        dialog?.close();
        if (api.state().current !== i || api.state().full !== full) report(i,'关闭代码后页码或全屏状态改变');
      }
      inspected = true;
    }
    if (slide.querySelector('img,.docfig-wrap,video')) diagrams++;
    memes += slide.querySelectorAll('.deck-meme').length;
    check(i);
    count++;
  }
  if (document.documentElement.scrollWidth > innerWidth+2) report(0,'页面横向溢出');
  return {phase,count,issues,coverage,reveals,longCode,diagrams,memes,fonts,metrics};
}

async function verify(page, url) {
  const target = new URL(url);
  target.searchParams.set('motion','off');
  const response = await page.goto(target.href,{waitUntil:'domcontentloaded'});
  if (!response?.ok()) throw Error('HTTP '+response?.status());
  await page.waitForFunction(() => !!window.__deck);
  await page.evaluate(async () => {
    await Promise.all([...document.querySelectorAll('#deck img')].map(image => {
      image.loading='eager';
      return image.decode().catch(() => { throw Error('课件图片解码失败 ' + image.src); });
    }));
    window.__deck.go(0);
  });
  const sample = await page.evaluate(() => {
    const slides = [...document.querySelectorAll('#deck .slide')];
    return slides.reduce((best,slide,i)=>slide.textContent.length > slides[best].textContent.length ? i : best,1);
  });
  async function sweep(viewport,full,subset=0) {
    await page.setViewportSize(viewport);
    if (await page.evaluate(() => __deck.state().full) !== full) {
      await page.evaluate(() => __deck.full());
      await page.waitForFunction(expect => __deck.state().full === expect,full);
    }
    await settled(page);
    const row = await page.evaluate(measure,{full,sample:subset});
    failures.push(...row.issues);
    if (!results.has(row.phase)) results.set(row.phase,[]);
    results.get(row.phase).push(row);
  }
  await sweep(desktop,false);
  await sweep(desktop,true);
  await sweep(phone,true);
  await sweep(phone,false);
  if (values.zoom) {
    // Smaller CSS viewport plus larger text approximates a zoomed browser.
    await page.evaluate(() => document.documentElement.style.setProperty('--font-scale','1.25'));
    await sweep({width:768,height:432},false);
    await sweep({width:768,height:432},true);
    await page.evaluate(() => document.documentElement.style.removeProperty('--font-scale'));
    await sweep({width:320,height:640},false);
  }
  await page.evaluate(() => __deck.restore({mode:'scroll',page:2,step:0}));
  await settled(page);
  const continuous = await page.evaluate(() => {
    const api = window.__deck, state = api.state();
    const slides = document.querySelectorAll('#deck .slide');
    return state.visible === slides.length && api.bookmark().page === 2 &&
      !document.querySelector('.deck-fragment.is-pending') &&
      [...slides].every(el=>el.scrollHeight<=el.clientHeight+2 && getComputedStyle(el.querySelector('.slide-inner')).transform==='none');
  });
  if (!continuous) failures.push(url+' 通读时排版、页码或分步未恢复');
  const resumed = await page.evaluate(() => {
    __deck.restore({mode:'paged',page:2,step:1,stepped:true});
    const state = __deck.state();
    __deck.mode('paged');
    return state.stepped && state.current === 2 && state.step === Math.min(state.stepCount,1);
  });
  if (!resumed) failures.push(url+' 分步进度未恢复');
  await sweep(desktop,false,sample||2);
}

async function run() {
  const { chromium } = require(require.resolve('playwright-core', {
    paths: [__dirname, path.resolve(__dirname, '../.cache/ui-review')],
  }));
  const response = await fetch(new URL('search-index.json',base));
  if (!response.ok) throw Error('搜索索引 HTTP '+response.status);
  const urls = [...new Set((await response.json()).filter(item=>item.t==='doc').map(item=>{
    const url = new URL(item.url,base);
    if (url.origin!==base.origin) throw Error('课件链接不是本机预览地址');
    return url.origin+url.pathname;
  }))].filter(url=>!values.slug || url.endsWith('/'+values.slug+'/'));
  if (!urls.length) throw Error('找不到课件');
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    let next = 0;
    await Promise.all(Array.from({length:Math.min(2,urls.length)},async()=>{
      const context = await browser.newContext({viewport:desktop,reducedMotion:'reduce',locale:'zh-CN'});
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror',error=>failures.push(page.url()+' '+error.message));
      while (next < urls.length) {
        const url = urls[next++];
        try { await verify(page,url); }
        catch (error) { failures.push(url+' '+error.message); }
      }
      await context.close();
    }));
  } finally { await browser.close(); }
  for (const [phase,rows] of results) {
    const percentages = rows.flatMap(row=>row.coverage).sort((a,b)=>a-b);
    const fonts = rows.flatMap(row=>row.fonts).sort((a,b)=>a-b);
    const total = field=>rows.reduce((sum,row)=>sum+row[field],0);
    console.log(phase, total('count')+' views', total('longCode')+' code', total('diagrams')+' figures',
      total('memes')+' memes', total('reveals')+' reveals', 'median content height '+Math.round(100*percentages[Math.floor(percentages.length/2)])+'%',
      'font min/median '+fonts[0].toFixed(1)+'/'+fonts[Math.floor(fonts.length/2)].toFixed(1)+'px',
      rows.reduce((n,row)=>n+row.issues.length,0)+' issues');
    if (values.details) {
      const metrics = Array.from(new Map(rows.flatMap(row=>row.metrics.map(x=>[x.id,x]))).values());
      for (const field of ['font','ratio']) {
        console.log('  lowest '+field,metrics.sort((a,b)=>a[field]-b[field]).slice(0,4)
          .map(x=>x.id+' '+x.font.toFixed(1)+'px/'+Math.round(x.ratio*100)+'%').join(', '));
      }
    }
  }
  console.log(urls.length+' decks, '+failures.length+' failures');
  if (failures.length) {
    console.error(failures.slice(0,30).join('\n'));
    if (failures.length>30) console.error('... '+(failures.length-30)+' more');
    throw Error('课件边界或阅读模式检查未通过');
  }
}
test('slide fit, navigation and reading modes', { skip: !values.url && !!process.env.NODE_TEST_CONTEXT }, run);
