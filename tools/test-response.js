// 直接运行首页脚本，验证输入、无障碍读数和三种阻尼下绘制的曲线。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const node = () => ({
  setAttribute(key, value) { this[key] = value; },
  addEventListener(key, fn) { this[key] = fn; }
});
const slider = {
  ...node(), valueAsNumber: .35, min: '0.1', max: '1.5',
  style: { setProperty(key, value) { this[key] = value; } }
};
const line = node(), area = node(), peakLabel = node();
const marker = { ...node(), querySelector: key => key === 'text' && peakLabel };
const presets = ['0.35', '1', '1.4'].map(stepPreset => ({...node(), dataset: {stepPreset}}));
const output = {};
const guide = { hidden: true };
const lab = {
  hidden: true,
  querySelector: key => ({ input: slider, output, '.response-line': line,
    '.response-area': area, '.response-peak': marker })[key],
};
const document = {
  querySelector: key => ({ '[data-step-lab]': lab, '[data-step-guide]': guide })[key],
  querySelectorAll: key => key === '[data-step-preset]' ? presets : [],
};
const source = fs.readFileSync(path.join(__dirname, '../theme/static/js/response.js'), 'utf8');
vm.runInNewContext(source, { document });
assert.equal(lab.hidden || guide.hidden, false);
assert.equal(output.value, '0.35 · 欠阻尼 · 超调 30.9%');
assert.match(guide.textContent, /折返/);

function sample(z) {
  slider.valueAsNumber = z;
  slider.input();
  assert.equal(slider['aria-valuetext'], output.value);
  assert.equal(area.d, line.d + 'L392 113Z');
  const active = presets.filter(button => button['aria-pressed'] === 'true');
  assert.deepEqual(active, [presets[z < 1 ? 0 : z > 1 ? 2 : 1]]);
  const y = line.d.split('L').map(pair => (113 - Number(pair.split(' ')[1])) / 60);
  assert.equal(y.length, 181);
  assert.equal(y[0], 0);
  assert.ok(y.every(Number.isFinite));
  return y;
}

assert.ok(Math.abs(Math.max(...sample(0.35)) - 1.309) < 0.001);
assert.equal(marker.visibility, 'visible');
assert.equal(peakLabel.textContent, '峰值 1.31 m');
const [, x, y] = marker.transform.match(/^translate\(([\d.]+) ([\d.]+)\)$/).map(Number);
assert.ok(Math.abs((x - 32) / 120 - Math.PI / (6 * Math.sqrt(1 - .35 ** 2))) < 1e-6);
assert.ok(Math.abs((113 - y) / 60 - 1.309) < .001);
sample(.1);
assert.equal(slider.style['--step-progress'], '0.00%');
sample(.95);
assert.equal(marker.visibility, 'hidden');
const critical = sample(1);
assert.match(guide.textContent, /刚好不越过/);
assert.equal(marker.visibility, 'hidden');
assert.match(output.value, /临界阻尼 · 超调 0.0%/);
assert.ok(Math.abs(critical[60] - (1 - 7 * Math.exp(-6))) < 0.0001);
const slow = sample(1.5);
assert.match(guide.textContent, /更慢/);
assert.equal(slider.style['--step-progress'], '100.00%');
assert.match(output.value, /过阻尼 · 超调 0.0%/);
assert.ok(slow[60] < critical[60]);
for (const y of [critical, slow]) {
  assert.ok(y.every((v, i) => v <= 1 && (i === 0 || v >= y[i - 1])));
  assert.ok(y[180] > 0.998);
}
for (const button of presets) {
  button.click();
  assert.equal(button['aria-pressed'], 'true');
  assert.equal(slider.valueAsNumber, Number(button.dataset.stepPreset));
  assert.equal(slider['aria-valuetext'], output.value);
  assert.equal(marker.visibility, slider.valueAsNumber < 1 ? 'visible' : 'hidden');
}
// 实验室共用同一个组件，页面没有首页预设或提示语。
document.querySelectorAll = () => [];
document.querySelector = key => key === '[data-step-lab]' && lab;
vm.runInNewContext(source, { document });
slider.valueAsNumber = .35;
slider.input();
assert.equal(marker.visibility, 'visible');
assert.equal(peakLabel.textContent, '峰值 1.31 m');
console.log('PASS: shared step chart, analytical peak, fill, presets and accessible readout');
