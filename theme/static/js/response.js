/* 归一化二阶系统的单位阶跃。只在输入时更新，页面静止时没有动画循环。 */
(function () {
  'use strict';
  const lab = document.querySelector('[data-step-lab]');
  if (!lab) return;
  const slider = lab.querySelector('input');
  const output = lab.querySelector('output');
  const line = lab.querySelector('.response-line');
  const area = lab.querySelector('.response-area');
  const marker = lab.querySelector('.response-peak');
  const peakLabel = marker.querySelector('text');
  const presets = document.querySelectorAll('[data-step-preset]');
  const guide = document.querySelector('[data-step-guide]');
  const transfer = document.querySelector('[data-step-transfer]');
  if (transfer && typeof location !== 'undefined') {
    const incoming = Number(new URLSearchParams(location.search).get('zeta'));
    if (incoming >= .1 && incoming <= 1.5) slider.value = incoming;
  }

  function position(t, damping) {
    const u = 6 * t; // 自然角频率 6 rad/s
    if (damping === 1) return 1 - (1 + u) * Math.exp(-u);
    const k = Math.sqrt(Math.abs(1 - damping * damping));
    const wave = damping < 1
      ? Math.cos(k * u) + damping / k * Math.sin(k * u)
      : Math.cosh(k * u) + damping / k * Math.sinh(k * u);
    return 1 - Math.exp(-damping * u) * wave;
  }

  function plot() {
    const z = slider.valueAsNumber;
    if (transfer) {
      const dest = new URL(transfer.href);
      dest.search = '';
      dest.searchParams.set('zeta', z.toFixed(2));
      transfer.href = dest.href;
      transfer.title = '将阻尼比 ' + z.toFixed(2) + ' 带入实际限力模型';
    }
    const peak = z < 1 ? 100 * Math.exp(-Math.PI * z / Math.sqrt(1 - z * z)) : 0;
    const label = z < 1 ? '欠阻尼' : z === 1 ? '临界阻尼' : '过阻尼';
    if (guide) {
      guide.textContent = z < 1 ? '越过目标后又折返，试着加大阻尼。'
        : z === 1 ? '刚好不越过目标，比过阻尼时更快。' : '它没有越过目标，但靠近目标更慢。';
    }
    const percent = peak > 0 && peak < .1 ? '<0.1' : peak.toFixed(1);
    output.value = z.toFixed(2) + ' · ' + label + ' · 超调 ' + percent + '%';
    slider.setAttribute('aria-valuetext', output.value);
    const progress = (z - slider.min) / (slider.max - slider.min);
    slider.style.setProperty('--step-progress', (progress * 100).toFixed(2) + '%');
    presets.forEach(button => {
      const active = Math.sign(Number(button.dataset.stepPreset) - 1) === Math.sign(z - 1);
      button.setAttribute('aria-pressed', String(active));
    });
    let path = 'M32 113';
    for (let i = 1; i <= 180; i++) {
      path += 'L' + (32 + 2 * i) + ' ' + (113 - 60 * position(i / 60, z)).toFixed(2);
    }
    line.setAttribute('d', path);
    area.setAttribute('d', path + 'L392 113Z');
    // 用解析解定位首个峰值。读数精度下已和 1.00 m 无法区分时，省去标注。
    marker.setAttribute('visibility', peak >= .5 ? 'visible' : 'hidden');
    if (peak >= .5) {
      const time = Math.PI / (6 * Math.sqrt(1 - z * z));
      const height = 1 + peak / 100;
      marker.setAttribute('transform', 'translate(' + (32 + 120 * time) + ' ' + (113 - 60 * height) + ')');
      peakLabel.textContent = '峰值 ' + height.toFixed(2) + ' m';
    }
  }
  slider.addEventListener('input', plot);
  presets.forEach(button => button.addEventListener('click', () => {
    slider.valueAsNumber = Number(button.dataset.stepPreset);
    plot();
  }));
  plot();
  lab.hidden = false;
  if (guide) guide.hidden = false;
})();
