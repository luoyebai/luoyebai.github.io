/* 归一化二阶系统的单位阶跃。曲线只在调参时计算，播放时单独更新取样点。 */
(function () {
  'use strict';
  const lab = document.querySelector('[data-step-lab]');
  if (!lab) return;
  const controls = document.querySelector('[data-step-controls]') || lab;
  const slider = controls.querySelector('input');
  const output = controls.querySelector('output');
  const line = lab.querySelector('.response-line');
  const area = lab.querySelector('.response-area');
  const marker = lab.querySelector('.response-peak');
  const peakLabel = marker.querySelector('text');
  const presets = document.querySelectorAll('[data-step-preset]');
  const guide = document.querySelector('[data-step-guide]');
  const transfer = document.querySelector('[data-step-transfer]');
  const playhead = lab.querySelector('[data-step-time]');
  const overshoot = lab.querySelector('[data-step-overshoot]');
  const refreshSample = playhead ? bindPlayback(playhead) : null;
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

  function bindPlayback(time) {
    const play = lab.querySelector('[data-step-play]');
    const label = play.querySelector('span');
    const clock = lab.querySelector('[data-step-clock]');
    const distance = lab.querySelector('[data-step-position]');
    const probe = lab.querySelector('.step-probe');
    const dots = probe.querySelectorAll('circle');
    const end = Number(time.max);
    let frame = 0, start = 0;

    function sample() {
      const t = time.valueAsNumber;
      const meters = position(t, slider.valueAsNumber);
      clock.textContent = t.toFixed(2) + ' s';
      distance.textContent = meters.toFixed(2) + ' m';
      time.setAttribute('aria-valuetext', t.toFixed(2) + ' 秒，位移 ' + meters.toFixed(2) + ' 米');
      probe.setAttribute('transform', 'translate(' + (32 + 120 * t) + ' 0)');
      dots.forEach(dot => dot.setAttribute('cy', (113 - 60 * meters).toFixed(2)));
      if (!frame) label.textContent = t === end ? '重播' : t === 0 ? '播放' : '继续';
    }

    function stop() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      play.classList.remove('is-playing');
      sample();
    }

    function advance(now) {
      time.valueAsNumber = Math.min(end, Math.max(0, (now - start) / 1000));
      if (time.valueAsNumber >= end) { stop(); return; }
      sample();
      frame = requestAnimationFrame(advance);
    }
    play.addEventListener('click', () => {
      if (frame) { stop(); return; }
      if (time.valueAsNumber >= end) time.valueAsNumber = 0;
      start = performance.now() - time.valueAsNumber * 1000;
      play.classList.add('is-playing');
      label.textContent = '暂停';
      frame = requestAnimationFrame(advance);
      sample();
    });
    time.addEventListener('pointerdown', stop);
    time.addEventListener('input', stop);
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    if (window.IntersectionObserver) {
      new IntersectionObserver(([entry]) => { if (!entry.isIntersecting && frame) stop(); }).observe(lab);
    }
    return sample;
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
      guide.textContent = z < 1 ? (peak < .1 ? '接近临界阻尼，超调很小。' : '越过目标后折返，可加大阻尼。')
        : z === 1 ? '刚好不越过目标，收敛较快。' : '没有超调，靠近目标更慢。';
    }
    const percent = peak > 0 && peak < .1 ? '<0.1' : peak.toFixed(1);
    const description = z.toFixed(2) + ' · ' + label + ' · 超调 ' + percent + '%';
    output.value = overshoot ? z.toFixed(2) : description;
    if (overshoot) overshoot.textContent = percent + '%';
    slider.setAttribute('aria-valuetext', description);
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
    if (refreshSample) refreshSample();
  }
  // 一次浏览历史保存一组参数。浏览器可能在脚本初始化后才恢复 range，
  // 且不会触发 input。等恢复结束后再统一刷新曲线、预设、取样点和跳转链接。
  function remember() {
    if (!playhead) return;
    const response = { damping: slider.valueAsNumber, time: playhead.valueAsNumber };
    try { history.replaceState({ ...history.state, response }, ''); } catch (_) {}
  }
  function restore() {
    requestAnimationFrame(() => {
      const saved = history.state?.response;
      if (playhead && saved) {
        if (Number.isFinite(saved.damping)) slider.valueAsNumber = saved.damping;
        if (Number.isFinite(saved.time)) playhead.valueAsNumber = saved.time;
      }
      plot();
    });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pageshow', restore);
    window.addEventListener('popstate', restore);
    if (playhead) {
      slider.addEventListener('change', remember);
      playhead.addEventListener('change', remember);
      if (transfer) transfer.addEventListener('click', remember);
      window.addEventListener('pagehide', remember);
    }
  }
  slider.addEventListener('input', plot);
  presets.forEach(button => button.addEventListener('click', () => {
    slider.valueAsNumber = Number(button.dataset.stepPreset);
    plot();
    remember();
  }));
  plot();
  lab.hidden = false;
  if (guide) guide.hidden = false;
})();
