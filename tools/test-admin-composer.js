'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');

const plot = globalThis.BlogStudioPlot = require('../theme/admin/plot-builder.js');
const album = globalThis.BlogStudioAlbum = require('../theme/admin/album-builder.js');
const {sourceTarget, sourceChange} = require('../theme/admin/composer.js');

test('curve expressions allow math, independent sliders and right-associative powers', () => {
  const evaluate = expr => {
    const chart = plot.compile({...plot.defaults(), curves: [{expr}]});
    return plot.evaluate(chart.curves[0].tree, 0.25, {k:.5,w:5});
  };
  assert.equal(evaluate('exp(-k*x)*cos(w*x)'), Math.exp(-.125)*Math.cos(1.25));
  assert.equal(evaluate('-2^2 + 2^-2 + 2^3^2'), -4+.25+512);
  for (const expr of ['foo(1)', 'Math.sin(x)', 'x=2', 'window', 'sin.constructor', '1/0', 'sqrt(-1)', 'x+']) {
    assert.throws(() => evaluate(expr), undefined, expr);
  }
});

test('plot settings reject invalid sliders and report edited script bodies', () => {
  for (const value of [{name:'x'}, {name:'w'}, {step:0}, {min:5}, {value:.32}]) {
    const config = plot.defaults();
    Object.assign(config.sliders[0], value);
    assert.throws(() => plot.compile(config));
  }
  const config = {...plot.defaults(),title:'</script>```'};
  const md = plot.markdown(config);
  assert.ok(!md.includes('</script>'));
  assert.equal(plot.read(md).changed,false);
  assert.equal(plot.read(md).chart.title, config.title);
  assert.ok(plot.read(md.replace('showChart(demo.root','showChart (demo.root')).changed);
});

test('image and gallery captions round-trip, invalid paths and crop bounds are constrained', () => {
  const raw = '::: gallery 2 读数\n![左](/assets/a.png "起点")\n![右](/assets/b%20c.jpg)\n:::';
  assert.equal(album.pack(album.parse(raw)),raw);
  assert.equal(album.parse('![标题](javascript:alert)'),null);
  assert.deepEqual(album.geometry({x:601,y:-1,w:800,h:900},600,320), {x:599,y:0,w:1,h:320});
});

test('source edits preserve neighbouring Markdown, including surrogate pairs', () => {
  const raw = '前面🤖 $a$';
  const display = '$$\nz=2\n$$';
  const md = raw + '\n\n' + display + '\n';
  const parsed = { blocks: [
    {before:'',raw,node:{type:'paragraph'}},
    {before:'\n\n',raw:display,node:{type:'rawBlock'}}
  ]};
  const pos = raw.indexOf('$') + 1;
  const inline = sourceTarget(parsed,pos,pos,'math');
  assert.equal(inline.raw,'$a$');
  assert.equal(sourceChange(md,inline,'$b$',true).value,md.replace('$a$','$b$'));
  const block = sourceTarget(parsed,md.length-3,md.length-3,'math');
  assert.equal(block.raw,display);
  assert.equal(sourceChange(md,block,'$$z$$',false).value,md.replace(display,()=>'$$z$$'));
  parsed.blocks[0].node.type = 'codeBlock';
  assert.throws(() => sourceTarget(parsed,pos,pos,'math'));
});

test('known lab fences can be edited in place and percentages survive a single-image crop', () => {
  const fence = String.fromCharCode(96).repeat(3);
  const raw = fence + 'lab gait\n' + fence;
  const model = {blocks:[{node:{type:'rawBlock'}, before:'', raw}]};
  const target = sourceTarget(model, 5, 5, 'lab');
  assert.equal(target.raw, raw);
  const image = '![图](/assets/img.png){width=43%}';
  const state = album.parse(image);
  assert.equal(state.widthPercent, 43);
  assert.equal(album.pack({...state, single:true}), image);
});

test('history comparison matches modified, inserted and removed lines across separate hunks', () => {
  const {parse} = require('../theme/admin/revision-view.js');
  const delta = parse('--- current\n+++ selected\n@@ -3,3 +3,2 @@\n before\n-old\n-unwanted\n+new\n@@ -101 +100,2 @@\n last\n+<script>');
  assert.equal(delta.removed, 2);
  assert.equal(delta.added, 2);
  assert.deepEqual(delta.rows[2], {changed:true,before:{n:4,text:'old'},after:{n:4,text:'new'}});
  assert.equal(delta.rows[3].after, undefined);
  assert.deepEqual(delta.rows.at(-1).after, {n:101,text:'<script>'});
  assert.equal(parse('版本相同').rows.length, 0);
});
