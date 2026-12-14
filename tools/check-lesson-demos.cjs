/* Invoked by check-lessons.py with the rendered demo panels on stdin.
   One isolated iframe per example, including lessons with multiple examples. */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(require.resolve('playwright-core', {
  paths: [__dirname, path.resolve(__dirname, '../.cache/ui-review')],
}));

// Keys are lesson slug and one-based demo number, not slide number.
const checks = {
  async 'mini-sh#1'(frame) {
    const results = await frame.evaluate(() => [
      'echo ""', 'echo "bad', 'echo \\', "echo 'a b'", 'echo a\\ b',
    ].map(command => tokenize(command)));
    assert.deepEqual(results[0].tokens, ['echo', '']);
    assert.equal(results[1].error, '引号未闭合');
    assert.ok(results[2].error, 'trailing escape accepted');
    assert.deepEqual(results[3].tokens, ['echo', 'a b']);
    assert.deepEqual(results[4].tokens, ['echo', 'a b']);
  },
  async 'ros-intro#1'(frame, panel) {
    const lines = await panel.locator('.demo-line').allTextContents();
    assert.deepEqual(lines, [
      '检测器收到 1', '录制器收到 1', '检测器收到 2', '录制器收到 2', '录制器收到 3', '录制器收到 4',
    ]);
  },
  async 'ros-tools#1'(frame) {
    const output = frame.locator('output');
    const toggle = id => frame.locator(id).evaluate(box => box.click());
    assert.match(await output.textContent(), /不匹配.*可靠传输/);
    await toggle('#pubR');
    assert.match(await output.textContent(), /^匹配.*新消息/);
    await toggle('#subD');
    assert.match(await output.textContent(), /不匹配.*历史样本/);
    await toggle('#pubD');
    assert.match(await output.textContent(), /^匹配.*历史消息/);
  },
  async 'face-recognition#1'(frame) {
    assert.ok(Math.abs(await frame.evaluate(() => cosine([1, 2], [2, 4])) - 1) < 1e-12);
    await assert.rejects(frame.evaluate(() => cosine([0], [1])), /零向量/);
  },
  async 'face-recognition#2'(frame) {
    const output = frame.locator('output');
    assert.match(await output.textContent(), /误匹配 1\/5，误拒 1\/5/);
    await frame.locator('input[type=range]').fill('0.90');
    assert.match(await output.textContent(), /误匹配 0\/5，误拒 4\/5/);
  },
};

async function run(demos) {
  const browser = await chromium.launch({channel: process.platform === 'win32' ? 'msedge' : undefined});
  try {
    const page = await browser.newPage();
    const failures = [];
    page.setDefaultTimeout(8000);
    page.on('pageerror', err => failures.push(err.message));
    // Give the sandbox frames a real parent origin, with no server or external requests.
    const url = 'http://lessons.test/';
    await page.route('**/*', route => route.request().url() === url
      ? route.fulfill({contentType: 'text/html; charset=utf-8', body: demos.map(d => d.html).join('')})
      : route.abort());
    await page.goto(url);
    await page.addScriptTag({path: path.resolve(__dirname, '../theme/static/js/demo.js')});
    const panels = page.locator('.demo[data-demo]');
    assert.equal(await panels.count(), demos.length);
    for (const [i, {id}] of demos.entries()) {
      const panel = panels.nth(i);
      try {
        // Other frames resize asynchronously. Trigger this button independently of layout.
        await panel.locator('[data-demo-run]').dispatchEvent('click');
        const status = panel.locator('[data-demo-status]:is(.is-done,.is-error)');
        await status.waitFor({state: 'attached'});
        assert.match(await status.getAttribute('class'), /is-done/, await status.textContent());
        if (checks[id]) {
          const frame = await (await panel.locator('iframe').elementHandle()).contentFrame();
          await checks[id](frame, panel);
        }
      } catch (err) {
        failures.push(id + ' ' + err.message);
      }
    }
    for (const id of Object.keys(checks)) {
      if (!demos.some(d => d.id === id)) failures.push('缺少演练 ' + id);
    }
    if (failures.length) throw Error(failures.join('\n'));
  } finally {
    await browser.close();
  }
}

run(JSON.parse(fs.readFileSync(0, 'utf8'))).catch(err => {
  console.error(err);
  process.exitCode = 1;
});
