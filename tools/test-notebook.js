'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { configs, incoming, readSample } = require('../theme/static/js/notebook.js');
const { simulate } = require('../theme/static/js/dynamics.js');

test('home damping transfers K, D and a separate ideal reference', () => {
  const load = s => incoming('control', configs.control, s);
  for (const [z,d] of [[.1,1.2],[.35,4.2],[.55,6.6],[1,12],[1.5,18]]) {
    assert.deepEqual(load('?zeta='+z), {params:[0,36,d],reference:[4,36,d]});
  }
  assert.deepEqual(load('?zeta=1.51'), {});
  assert.deepEqual(load('?exp=control&values=4,36,4.2'), {});
  assert.deepEqual(load('?exp=control&values=1,36,4.2&compare=4,36,4.2'),
    {params:[1,36,4.2],reference:[4,36,4.2]});
});

test('shared parameters must match the selected model, limits and slider increments', () => {
  const load = s => incoming('mpc', configs.mpc, s);
  const params=[8,100,100,.1,400,-400,0];
  const other=[5,1,400,.01,-500,500,1];
  assert.deepEqual(load('?exp=mpc&values='+params+'&compare='+other), {params,reference:other});
  assert.deepEqual(load('?exp=slide&values='+params), {});
  for(const bad of ['','1e999','25,1,1,0,0,0,0','1,100,100,1,1,500,1','8,400,100,1,0,0,2']) {
    assert.deepEqual(load('?exp=mpc&values='+bad+'&compare='+other), {});
  }
  assert.equal(load('?exp=mpc&values='+params+'&compare=NaN').reference,null);
});

test('malformed history and sandbox data cannot become results', () => {
  const read = sample => readSample(configs.control,sample);
  const base={params:[0,18,2],rows:[[0,0,0],[.02,1,.1]],metrics:[1,1,0]};
  assert(read(base));
  for(const change of [
    {params:[0,18,{}]}, {params:[0,18,,]}, {rows:[Array(3),Array(3)]},
    {rows:[[0,0,0],[.01,1,Infinity]]}, {rows:[[0,0,0],[0,0,1]]},
    {rows:[[0,0,0],[.01,0,null]]}, {metrics:Array(3)}, {metrics:[1,2]}, {rows:Array(601)}
  ]) assert.equal(read({...base,...change}), null);
  const mpc={params:[1,1,1,.1,0,0,0],rows:[[0,0,0,1,2],[1,3,4,null,null]],metrics:[3,4,1]};
  assert(readSample(configs.mpc,mpc));
  mpc.rows[0][3]=null;
  assert.equal(readSample(configs.mpc,mpc),null);
});

test('the actual WASM trace obeys Newton’s law and the analytic step response', async () => {
  const { loadXML } = await import('../assets/tools/ankle/mujoco-engine.js');
  let handle;
  const load = async xml => (handle = await loadXML(xml));
  for (const [u,d] of [[4,2],[6,0],[1,8],[4,10]]) {
    const result = await simulate(load,[u,d]);
    assert(handle.disposed);
    assert(readSample(configs.slide,result));
    assert.equal(result.rows.length,501);
    for (const [t,x,v,a,spring,damper] of result.rows) {
      assert(Math.abs(2*a-(u+spring+damper))<1e-10);
      assert.equal(spring,-8*x);
      assert.equal(damper,-d*v);
      const z=d/8, b=Math.sqrt(Math.abs(1-z*z)), w=2*t*b;
      const wave=z===1 ? 1+2*t : z<1 ? Math.cos(w)+z/b*Math.sin(w) : Math.cosh(w)+z/b*Math.sinh(w);
      const expected=u/8*(1-Math.exp(-2*t*z)*wave);
      assert(Math.abs(x-expected)<2e-8);
    }
  }
});
