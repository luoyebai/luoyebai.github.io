/* Run with node --test tools/test-motion-examples.js. Exercise the article code in place. */
'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

function run(slug, root, globals = {}) {
  const filename = join(__dirname, '../content/posts', slug + '.md');
  const blocks = [...readFileSync(filename, 'utf8').matchAll(/^```js run\s*\r?\n([\s\S]*?)^```\s*$/gm)];
  assert.equal(blocks.length, 1, slug + ': expected one runnable example');
  const context = vm.createContext({ demo: { root, log() {} }, ...globals });
  vm.runInContext(blocks[0][1], context, { filename, timeout: 3000 });
  return context;
}

function near(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected} ± ${tolerance}`);
}

function mpc(options = {}) {
  // Allow the complete example to initialise, without testing canvas drawing commands.
  const pen = new Proxy({}, { get: (obj, key) => obj[key] ?? (() => {}) });
  const panel = {
    width: 1040, height: 500, getContext: () => pen,
    appendChild() {}, querySelector: () => panel, querySelectorAll: () => []
  };
  const model = run('quadruped-mpc-kinematics', panel, {
    document: { head: panel, createElement: () => panel },
    window: {}, getComputedStyle: () => ({ getPropertyValue: () => '' })
  });
  return Object.assign(model, options);
}

test('MPC weights the current, intermediate and terminal states and both input channels', () => {
  const model = mpc({ N: 2, Q: 3, F: 7, R: 2, TARGET: [2, 0] });
  const x = [2, -1], previous = [-2, 5], plan = [1, 2, 4, -3];
  // The two predicted states are (4.1, 4.5) and (2.35, -17.1).
  const tracking = 3 * (1 + 2.1 ** 2 + 4.5 ** 2) + 7 * (0.35 ** 2 + 17.1 ** 2);
  near(model.horizonCost(x, previous, plan), tracking + 2 * (1 + 4 + 16 + 9));
  model.incremental = true;
  near(model.horizonCost(x, previous, plan), tracking + 2 * (9 + 9 + 9 + 25));
});

test('MPC re-plans from the actual first input, including the second incremental solve', () => {
  const model = mpc({ N: 4, STEPS: 2, incremental: true, Q: 3, F: 9, R: 2, TARGET: [8, -5] });
  const history = model.simulate();
  let x = [0, 0], previous = [0, 0];
  for (let k = 0; k < 2; k++) {
    const plan = model.solveMPC(x, previous);
    const cost = u => model.horizonCost(x, previous, u);
    if (k === 0) near(history.initialCost, cost(plan));
    // For this strictly convex quadratic, opposite perturbations at the optimum
    // have equal cost. Check every channel against the *applied* previous pair.
    for (let i = 0; i < 2 * model.N; i++) {
      const plus = plan.slice(), minus = plan.slice();
      plus[i] += 1;
      minus[i] -= 1;
      near(cost(plus), cost(minus));
      assert.ok(cost(plus) > cost(plan));
    }
    previous = [history.u1[k], history.u2[k]];
    near(previous[0], plan[0]);
    near(previous[1], plan[1]);
    x = model.advance(x, previous);
    near(history.x1[k + 1], x[0]);
    near(history.x2[k + 1], x[1]);
  }
});

test('MPC reproduces the 60-step comparison and stays finite at both horizon limits', () => {
  const model = mpc();
  for (const [incremental, x1, x2] of [[false, 442.21, -264.85], [true, 400, -400]]) {
    model.incremental = incremental;
    const history = model.simulate();
    near(history.x1[60], x1, 0.005);
    near(history.x2[60], x2, 0.005);
  }
  for (const N of [1, 25]) {
    Object.assign(model, { N, incremental: true, R: 0.01 });
    const x = [10, -8], previous = [1, -2];
    const plan = model.solveMPC(x, previous);
    assert.equal(plan.length, 2 * N);
    assert.ok(plan.every(Number.isFinite));
    const cost = model.horizonCost(x, previous, plan);
    assert.ok(cost < model.horizonCost(x, previous, Array(2 * N).fill(0)));
  }
});

function addEventListener(type, handler) {
  this['on' + type] = handler;
}

function slider(id, valueAsNumber) {
  return { id, valueAsNumber, previousElementSibling: {}, setAttribute() {}, addEventListener };
}

function percent(value) {
  assert.match(value, /^\d+(?:\.\d+)?%$/);
  return parseFloat(value);
}

test('Trot support wraps around the cycle and switches between flight and overlap at 50%', () => {
  const duty = slider('duty', 55), status = {}, output = {};
  const bars = [[], []].map(spans => ({
    spans, replaceChildren() { spans.length = 0; }, append(span) { spans.push(span.style); }
  }));
  run('legacy-gait-tuning', {
    querySelector: key => ({ input: duty, output, p: status })[key],
    querySelectorAll: () => bars
  }, { document: { createElement: () => ({ style: {} }) } });

  for (let d = 35; d <= 70; d++) {
    duty.valueAsNumber = d;
    duty.oninput();
    const contacts = new Uint8Array(100);
    for (const [i, bar] of bars.entries()) {
      let total = 0;
      for (const span of bar.spans) {
        const left = percent(span.left), width = percent(span.width);
        assert.ok(left >= 0 && width > 0 && left + width <= 100);
        total += width;
        // Each bin represents one percent of the cycle, sampled at its centre.
        for (let t = 0; t < 100; t++) {
          if (t + 0.5 >= left && t + 0.5 < left + width) contacts[t] |= 1 << i;
        }
      }
      near(total, d);
    }
    for (let t = 0; t < 100; t++) {
      const first = t < d, second = (t + 50) % 100 < d;
      assert.equal(contacts[t], Number(first) + 2 * Number(second), `duty=${d}%, phase=${t}%`);
    }
    if (d !== 50) assert.equal(Number(/(\d+)%/.exec(status.textContent)?.[1]), Math.abs(2 * d - 100));
  }
});

test('1 kHz budget counts wake-up delay and finishes on time at exactly 1000 µs', () => {
  const late = slider('late', 80), work = slider('work', 730);
  const nodes = { '.late': { style: {} }, '.work': { style: {} }, p: {} };
  const root = {
    querySelector: key => nodes[key], querySelectorAll: () => [late, work],
    addEventListener
  };
  run('realtime-control-loop', root);
  const outcomes = new Set();
  for (const [delay, duration] of [[80, 730], [260, 730], [270, 730], [280, 730], [0, 100], [500, 1000]]) {
    late.valueAsNumber = delay;
    work.valueAsNumber = duration;
    root.oninput();
    const finish = delay + duration;
    near(percent(nodes['.late'].style.width), delay / 1500 * 100);
    near(percent(nodes['.work'].style.width), duration / 1500 * 100);
    const report = nodes.p.textContent;
    const times = Array.from(report.matchAll(/(\d+)\s*[μµ]s/g), m => Number(m[1]));
    assert.deepEqual(times, finish === 1000 ? [finish] : [finish, Math.abs(1000 - finish)]);
    if (Math.abs(finish - 1000) <= 10) outcomes.add(report.replace(/\d+/g, '#'));
  }
  assert.equal(outcomes.size, 3, 'Early, on-time and late finishes must be distinguishable');
});
