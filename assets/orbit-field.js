(function () {
  'use strict';
  var canvas = document.getElementById('hero-orbit');
  if (!canvas) return;
  var stage = canvas.closest('.orbit-stage'), visual = canvas.closest('.orbit-visual');
  if (!stage || !visual) return;
  var root = document.documentElement, context;
  try { context = canvas.getContext('2d', {alpha: true}); } catch (ignore) {}
  var status = visual.querySelector('[data-orbit-status]');
  if (!context) {
    if (status) status.textContent = '运动轨道 · 当前浏览器显示静态图';
    return;
  }
  var buttons = visual.querySelectorAll('[data-orbit-mode]');
  var pauseButton = visual.querySelector('[data-orbit-pause]');
  var controls = visual.querySelector('[data-orbit-controls]');
  var scene = visual.querySelector('[data-scene-toggle]');
  var showingOrbit = !scene;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mouseInput = window.matchMedia('(pointer: fine)');
  var modes = ['signal', 'motion', 'policy'], mode = 'motion', weights = [0, 1, 0];
  var descriptions = ['信号沿三层平行轨道传递', '三条环形轨迹在空间交错', '三束光带交织成结'];
  var colors = {}, W = 0, H = 0, DPR = 1;
  var compact = false, segments = 144, paths = [[], [], []];
  var time = 0, last = null, raf = 0, draws = 0, paused = false, visible = true;
  var px = 0, py = 0, tx = 0, ty = 0, pointer = null, pendingPointer = null;
  var viewYaw = 0, viewPitch = 0, drag = null;
  var interaction = {kind: 'idle', strength: 0, held: false, age: 0, tap: false};
  var spin = 0, targetSpin = 0, deformation = 0, bounds = null;
  var heroCamera = {turn: 0, scale: 1, dx: 0, dy: 0};
  var heroLeave = 0;
  var debug = /[?&]motion-debug=1(?:&|$)/.test(window.location.search || '');
  var metrics = null, costs = [], intervals = [], metricAt = 0;
  var TAU = Math.PI * 2;
  var ignored = 'a,button,input,textarea,select,[contenteditable]';
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  var flowCanvas = document.getElementById('flow-field');
  var flowCtx = null;
  try { flowCtx = flowCanvas && flowCanvas.getContext ? flowCanvas.getContext('2d', {alpha: true}) : null; } catch (ignore) {}
  var flowW = 0, flowH = 0, flowDpr = 1;
  var flowVisible = false, flowChapters = [];
  var flowBridge = null;
  var leanX = 0, leanY = 0, leanTX = 0, leanTY = 0;
  function readStep(el, name) {
    var v = parseFloat(el.style.getPropertyValue(name));
    return isFinite(v) ? v : 0;
  }
  function measureFlow() {
    if (!flowCtx) return;
    flowChapters = [].slice.call(document.querySelectorAll('.home-flow [data-scroll-chapter]'))
      .filter(function (el) { return !el.hidden && el.offsetParent !== null; });
    flowBridge = document.querySelector('.page-home .flow-bridge a');
    var pills = [].slice.call(document.querySelectorAll('.home-flow .tag-cloud .tag-pill'));
    pills.forEach(function (pill, index) {
      pill.style.setProperty('--d', (pills.length > 1 ? index / (pills.length - 1) * .38 : 0).toFixed(3));
    });
    var w = Math.max(320, window.innerWidth || 320);
    var h = Math.max(280, window.innerHeight || 280);
    var ratio = Math.min(compact ? 1.25 : 2, window.devicePixelRatio || 1);
    if (w === flowW && h === flowH && ratio === flowDpr) return;
    flowW = w; flowH = h; flowDpr = ratio;
    flowCanvas.width = Math.round(w * ratio);
    flowCanvas.height = Math.round(h * ratio);
  }
  function flowDot(context, x, y, r, color, alpha) {
    context.globalAlpha = alpha; context.fillStyle = color;
    context.beginPath(); context.arc(x, y, r, 0, TAU); context.fill();
  }
  function drawAmbient(alpha) {
    if (alpha <= .012 || !flowCtx) return;
    var radius = Math.max(flowW * .58, flowH * .95) * (1 + deformation);
    var yaw = -.48 + time * .065 + leanX * .132 + spin - (window.pageYOffset || 0) * .00055;
    var pitch = .42 + leanY * .088, roll = -.12;
    var cosY = Math.cos(yaw), sinY = Math.sin(yaw), cosP = Math.cos(pitch), sinP = Math.sin(pitch);
    var cosR = Math.cos(roll), sinR = Math.sin(roll);
    function project(x, y, z, out) {
      var ax = x * cosY + z * sinY;
      var az = -x * sinY + z * cosY;
      var ay = y * cosP - az * sinP;
      var scale = radius * 4.8 / (4.8 + y * sinP + az * cosP);
      out.x = flowW * .68 + (ax * cosR - ay * sinR) * scale;
      out.y = flowH * .30 - (ax * sinR + ay * cosR) * scale;
    }
    var temp = {x: 0, y: 0};
    function point(index, a, out) {
      var c = Math.cos(a), s = Math.sin(a), angle = [.10, 1.10, -.94][index];
      var mx = c * 1.12, my = s * .90 * Math.cos(angle), mz = s * .90 * Math.sin(angle);
      if (index === 2) { var old = mx; mx = mx * .84 - my * .53; my = old * .53 + my * .84; }
      var sx = c * 1.05, sy = (index - 1) * .49, sz = s * .68;
      var knot = a + index * TAU / 3, spread = 1 + (index - 1) * .09;
      var kx = (Math.sin(knot) + 2 * Math.sin(2 * knot)) / 2.65 * spread;
      var ky = (Math.cos(knot) - 2 * Math.cos(2 * knot)) / 2.65 * spread;
      var kz = -Math.sin(3 * knot) / 2.5;
      return project(sx * weights[0] + mx * weights[1] + kx * weights[2],
        sy * weights[0] + my * weights[1] + ky * weights[2],
        sz * weights[0] + mz * weights[1] + kz * weights[2], out);
    }
    var steps = compact ? 64 : 120;
    for (var i = 0; i < 3; i++) {
      var a0 = time * (.055 + i * .012) + i * 2.1;
      flowCtx.beginPath();
      for (var n = 0; n <= steps; n++) {
        point(i, a0 + n / steps * TAU, temp);
        if (n === 0) flowCtx.moveTo(temp.x, temp.y); else flowCtx.lineTo(temp.x, temp.y);
      }
      flowCtx.strokeStyle = pathColor(i);
      flowCtx.globalAlpha = alpha * (i === 2 ? .5 : .85);
      flowCtx.lineWidth = 1;
      flowCtx.stroke();
      for (var k = 0; k < 5; k++) {
        point(i, a0 + (k + .4) * TAU / 5, temp);
        flowDot(flowCtx, temp.x, temp.y, 1.5, pathColor(i), alpha * (i === 2 ? .5 : .95));
      }
    }
    flowCtx.globalAlpha = 1;
  }
  function drawFlow() {
    if (!flowCtx || !flowW || !flowH) return;
    var context2 = flowCtx;
    context2.setTransform(flowDpr, 0, 0, flowDpr, 0, 0);
    context2.clearRect(0, 0, flowW, flowH);
    if (staticMode() || document.hidden) return;
    var vh = flowH;
    context2.lineCap = 'round'; context2.lineJoin = 'round';
    var blend = bounds ? clamp((vh * .60 - bounds.bottom) / (vh * .70), 0, 1) : 0;
    var minimum = showingOrbit ? .38 : .8;
    drawAmbient((minimum + (1 - minimum) * blend) * (colors.light ? .14 : .19));
    if (!flowVisible) return;
    if (flowW <= 700) return;
    var bridgeRect = flowBridge ? flowBridge.getBoundingClientRect() : null;
    var bridgeMid = bridgeRect && bridgeRect.height > 0 ? bridgeRect.top + bridgeRect.height / 2 : null;
    for (var ci = 0; ci < flowChapters.length; ci++) {
      var el = flowChapters[ci];
      var r = el.getBoundingClientRect();
      if (r.bottom < -80 || r.top > vh + 80) continue;
      var enter = readStep(el, '--chapter-enter');
      var progress = readStep(el, '--chapter-progress');
      var railX = Math.round(r.left + 24) + .5;    
      var top = Math.max(r.top, -40);
      var bottom = Math.min(r.bottom, vh + 40);
      var bridgeY = null;
      if (ci === 0 && bridgeMid !== null && bridgeMid > -60 && bridgeMid < vh + 60) {
        bridgeY = bridgeMid;
        if (bridgeY < top) top = Math.max(bridgeY, -40);
      }
      if (bottom - top < 2) continue;
      var headY = r.top + (r.bottom - r.top) * progress;
      var headClamped = clamp(headY, top, bottom);
      if (enter > .2) {
        var bands = el.querySelectorAll('.direction-card, .lab-invitation, .card, .tag-cloud');
        var bandTops = [];
        for (var bi = 0; bi < bands.length; bi++) {
          var bandRect = bands[bi].getBoundingClientRect();
          if (bandRect.width < 60 || bandRect.bottom < -20 || bandRect.top > vh + 20) continue;
          var dupRow = false;
          for (var bj = 0; bj < bandTops.length; bj++) {
            if (Math.abs(bandTops[bj] - bandRect.top) < 6) { dupRow = true; break; }
          }
          if (dupRow) continue;
          bandTops.push(bandRect.top);
          var bandRv = readStep(bands[bi], '--rv');
          if (bandRv < .1) continue;
          context2.globalAlpha = (.09 + .15 * bandRv) * enter;
          context2.strokeStyle = colors.muted; context2.lineWidth = 1;
          context2.beginPath();
          context2.moveTo(railX + .5, bandRect.top + .5);
          context2.lineTo(railX + 6.5, bandRect.top + .5);
          context2.stroke();
        }
      }
      if (progress > .02 && progress < .995 && enter > .02) {
        var tone = ci % 2 ? colors.warm : colors.accent;
        var tail = 18 + 10 * Math.sin(time * .9 + ci * 1.7);
        context2.globalAlpha = .5 * enter;
        context2.strokeStyle = tone; context2.lineWidth = 1.5;
        context2.beginPath();
        context2.moveTo(railX, Math.max(top, headClamped - tail));
        context2.lineTo(railX, headClamped);
        context2.stroke();
        flowDot(context2, railX, headClamped, 7, tone, .13 * enter);
        flowDot(context2, railX, headClamped, 2.6, tone, .85 * enter);
        flowDot(context2, railX, headClamped, .9, colors.bg, .9 * enter);
      }
      if (ci === 0 && bridgeY !== null && bridgeRect) {
        var brEnter = clamp((vh * .55 - bridgeRect.top) / 200, 0, 1);
        context2.globalAlpha = .22 + .5 * brEnter;
        context2.strokeStyle = colors.accent; context2.lineWidth = 1;
        context2.beginPath(); context2.arc(railX, bridgeY, 4.6, 0, TAU); context2.stroke();
        flowDot(context2, railX, bridgeY, 1.6, colors.accent, .3 + .55 * brEnter);
        context2.globalAlpha = .26 + .34 * brEnter;
        context2.beginPath();
        context2.moveTo(railX + 5, bridgeY); context2.lineTo(bridgeRect.left, bridgeY); context2.stroke();
        var railStart = r.top + 35;
        if (railStart > bridgeY + 6) {
          var seamLine = context2.createLinearGradient(0, bridgeY, 0, railStart);
          seamLine.addColorStop(0, colors.accent);
          seamLine.addColorStop(1, colors.muted);
          context2.globalAlpha = .3 + .35 * brEnter;
          context2.strokeStyle = seamLine;
          context2.beginPath(); context2.moveTo(railX, bridgeY + 5.5); context2.lineTo(railX, railStart); context2.stroke();
        }
      }
      var cap = el.querySelector('.flow-caption');
      if (cap) {
        var cr = cap.getBoundingClientRect();
        var capY = cr.top + cr.height / 2;
        if (capY > -20 && capY < vh + 20) {
          if (enter > .04) {
            context2.globalAlpha = .16 + .3 * enter;
            context2.strokeStyle = colors.accent; context2.lineWidth = 1;
            context2.beginPath();
            context2.moveTo(railX + 5, capY); context2.lineTo(cr.left, capY); context2.stroke();
          }
          flowDot(context2, railX, capY, 4.4, colors.accent, .18 + enter * .5);
          flowDot(context2, railX, capY, 1.7, colors.accent, .35 + enter * .6);
          if (progress > .02 && progress < .985) {
            var wave = (time * .55 + ci * .37) % 1;
            context2.globalAlpha = (1 - wave) * .2 * enter;
            context2.strokeStyle = colors.accent; context2.lineWidth = .9;
            context2.beginPath(); context2.arc(railX, capY, 4.4 + wave * 14, 0, TAU); context2.stroke();
          }
        }
      }
    }
    if (bounds && flowChapters.length) {
      var first = flowChapters[0].getBoundingClientRect();
      var firstRailX = Math.round(first.left + 24) + .5;
      var startX = bounds.left + bounds.width * .70;
      var startY = bounds.bottom - 6;              
      var endX = firstRailX;
      var endY = first.top + 6;                    
      if (flowBridge) {                            
        var bn = flowBridge.getBoundingClientRect();
        if (bn.height > 0) endY = bn.top + bn.height / 2;
      }
      if (startY > -40 && startY < vh + 20 && endY > -20 && endY < vh + 80 && startY < endY) {
        var fade = clamp((vh - Math.max(startY, 0)) / 220, 0, 1);
        var midY = startY + (endY - startY) * .55;
        var c1x = startX - 30, c2x = endX + 70;
        var lanes = [[5, 0], [0, 1], [-5, 2]];
        for (var li = 0; li < lanes.length; li++) {
          var off = lanes[li][0];
          context2.strokeStyle = pathColor(lanes[li][1]); context2.lineWidth = 1;
          context2.globalAlpha = (li === 1 ? .13 : .09) + (li === 1 ? .15 : .09) * fade;
          context2.beginPath();
          context2.moveTo(startX, startY + off);
          context2.bezierCurveTo(c1x, midY + off, c2x, midY, endX, endY);
          context2.stroke();
        }
        var cycle = 3.4;
        for (var d = 0; d < lanes.length; d++) {
          var tt = (time / cycle + d / 3) % 1, u = 1 - tt, laneOff = lanes[d][0];
          var bx = u*u*u*startX + 3*u*u*tt*c1x + 3*u*tt*tt*c2x + tt*tt*tt*endX;
          var by = u*u*u*(startY + laneOff) + 3*u*u*tt*(midY + laneOff) + 3*u*tt*tt*midY + tt*tt*tt*endY;
          var life = Math.min(1, tt * 5) * Math.min(1, (1 - tt) * 5) * fade;
          if (life > .02) {
            flowDot(context2, bx, by, 7, pathColor(d), .13 * life);
            flowDot(context2, bx, by, 2.4, pathColor(d), .9 * life);
            flowDot(context2, bx, by, 1, colors.text, .75 * life);
          }
        }
        var pa = (time / cycle * 3) % 1;
        context2.globalAlpha = (1 - pa) * .26 * fade;
        context2.strokeStyle = pathColor(Math.floor(time / cycle * 3) % 3); context2.lineWidth = 1;
        context2.beginPath(); context2.arc(endX, endY, 4.6 + pa * 15, 0, TAU); context2.stroke();
      }
    }
    context2.globalAlpha = 1;
  }
  function ease(v, target, rate, dt) { return dt ? target + (v - target) * Math.exp(-rate * dt) : v; }
  function staticMode() { return (showingOrbit && paused) || reduce.matches || root.getAttribute('data-motion') === 'off'; }
  function unavailable() { return staticMode() || document.hidden || (!flowCtx && !(visible && showingOrbit)); }
  function palette() {
    var style = getComputedStyle(root);
    function color(name, fallback) { return style.getPropertyValue(name).trim() || fallback; }
    var previous = colors;
    colors = {
      accent: color('--accent', '#67d6d1'), warm: color('--accent-2', '#e8b67c'),
      text: color('--text', '#e4edf5'), muted: color('--text-3', '#8291a5'),
      bg: color('--bg', '#101723'), light: root.getAttribute('data-mode') === 'light'
    };
    if (previous.accent !== colors.accent || previous.warm !== colors.warm || previous.light !== colors.light) skins = null;
  }
  function resize() {
    bounds = stage.getBoundingClientRect();
    compact = root.getAttribute('data-performance') === 'compact';
    var width = Math.max(1, Math.round(bounds.width)), height = Math.max(1, Math.round(bounds.height));
    var ratio = clamp(window.devicePixelRatio || 1, compact ? 1 : 1.5, compact ? 1.25 : 2);
    var nextSegments = compact ? 96 : 144;
    if (width === W && height === H && ratio === DPR && segments === nextSegments) return;
    W = width; H = height; DPR = ratio;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    segments = nextSegments;
    preparePaths();
    measureFlow();
    draw();
  }
  function pathColor(index) { return index === 0 ? colors.warm : index === 1 ? colors.accent : colors.text; }
  var skins = null;
  function mix(a, b, t) {
    function channel(i) {
      var u = parseInt(a.slice(i, i + 2), 16), v = parseInt(b.slice(i, i + 2), 16);
      return Math.round(u + (v - u) * t).toString(16).padStart(2, '0');
    }
    return '#' + channel(1) + channel(3) + channel(5);
  }
  function texture(size, paint) {
    var image = document.createElement('canvas');
    image.width = image.height = size;
    var ctx = image.getContext('2d');
    if (ctx) {
      ctx.translate(size / 2, size / 2);
      ctx.scale(size / 2, size / 2);
      paint(ctx);
    }
    return image;
  }
  function disk(ctx, r, fill) {
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fillStyle = fill; ctx.fill();
  }
  function radial(ctx, x, y, stops) {
    var gradient = ctx.createRadialGradient(x, y, 0, 0, 0, 1);
    stops.forEach(function (s) { gradient.addColorStop(s[0], s[1]); });
    return gradient;
  }
  function sprite(image, x, y, size, opacity) {
    context.globalAlpha = opacity;
    context.drawImage(image, x - size, y - size, size * 2, size * 2);
  }
  function materials() {
    var white = '#ffffff', night = '#060921', light = colors.light;
    var cyan = /^#[a-f\d]{6}$/i.test(colors.warm) ? colors.warm : '#55caff';
    var pink = /^#[a-f\d]{6}$/i.test(colors.accent) ? colors.accent : '#589cff';
    var violet = light ? '#7641b4' : '#9969ff';
    var rings = [cyan, pink, violet].map(function (ink) {
      var hot = mix(ink, white, .70);
      var sun = texture(128, function (ctx) {
        disk(ctx, 1, radial(ctx, 0, 0, [
          [0, white], [.09, white], [.145, hot], [.20, ink], [.30, ink+'85'], [.58, ink+'25'], [1, ink+'00']
        ]));
      });
      return {ink:ink, hot:hot, sun:sun};
    });
    var rim = mix(pink, white, .64);
    var eclipse = texture(480, function (ctx) {
      disk(ctx, 1, radial(ctx, 0, 0, light ? [
        [0, '#fff9fa'], [.26, mix(violet, white, .81)], [.38, mix(cyan, white, .56)],
        [.445, mix(violet, white, .37)], [.476, white], [.49, pink],
        [.54, pink+'80'], [.73, violet+'23'], [1, pink+'00']
      ] : [
        [0, night], [.27, mix(night, violet, .11)], [.395, mix(night, pink, .22)],
        [.435, mix(night, violet, .50)], [.463, pink], [.474, rim], [.478, white],
        [.485, rim], [.51, pink+'c4'], [.57, violet+'57'], [.75, pink+'20'], [1, pink+'00']
      ]));
    });
    var corona = texture(480, function (ctx) {
      var line = ctx.createLinearGradient(-.51, -.05, .51, .05);
      line.addColorStop(0, cyan); line.addColorStop(.35, cyan+'00');
      line.addColorStop(.55, violet+'00'); line.addColorStop(1, violet);
      disk(ctx, 1, radial(ctx, 0, 0, [
        [0, '#ffffff00'], [.31, '#ffffff00'], [.45, '#ffffffce'],
        [.478, white], [.52, '#ffffffbd'], [.67, '#ffffff00'], [1, '#ffffff00']
      ]));
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = line; ctx.fillRect(-1, -1, 2, 2);
      ctx.globalCompositeOperation = 'source-over';
      for (var j = 0; j < 12; j++) {
        var a = j * 2.4, r = .475 + .012 * j;
        ctx.globalAlpha = .85 - .06 * j;
        ctx.beginPath();
        ctx.ellipse(0, 0, r, .474 - .005 * j, a, .16, 2.91);
        ctx.lineWidth = j % 3 ? .004 : .009;
        ctx.strokeStyle = j % 2 ? white : rim; ctx.stroke();
      }
    });
    var diskLight = texture(512, function (ctx) {
      var streak = ctx.createLinearGradient(-1, 0, 1, 0);
      streak.addColorStop(0, cyan+'00'); streak.addColorStop(.32, cyan);
      streak.addColorStop(.51, rim); streak.addColorStop(.72, violet);
      streak.addColorStop(1, violet+'00');
      for (var i = 0; i < 22; i++) {
        var d = i / 21;
        ctx.globalAlpha = .06 + .78 * Math.pow(1 - d, 4);
        ctx.strokeStyle = streak;
        ctx.lineWidth = .014 + d * .013;
        ctx.beginPath();
        ctx.ellipse(0, 0, 1 - d * .38, .075 + d * .115, 0, 0, Math.PI);
        ctx.stroke();
      }
    });
    return {rings:rings, eclipse:eclipse, corona:corona, diskLight:diskLight};
  }
  function drawCore(x, y, r) {
    var t = time * .46 + viewYaw + spin, w = weights[2];
    var size = r * (2.04 + w * .13 + .04 * Math.cos(time * 1.5));
    sprite(skins.eclipse, x, y, size, 1);
    context.save(); context.translate(x, y);
    context.rotate(t); sprite(skins.corona, 0, 0, size, .92);
    context.rotate(-2.6 * t); sprite(skins.corona, 0, 0, size * 1.04, .57);
    context.restore();
    if (w > .01) {
      context.save(); context.translate(x, y);
      context.rotate(-.22 + .15 * Math.cos(t) + .28 * viewPitch);
      context.scale(1, .7 + .22 * Math.sin(t + viewPitch));
      sprite(skins.diskLight, 0, 0, size * 1.12, w);
      context.restore();
    }
    var a = t + .09, u = x + Math.cos(a) * size * .48, v = y + Math.sin(a) * size * .48;
    sprite(skins.rings[2].sun, u, v, r * .44, .92);
    sprite(skins.rings[0].sun, 2*x - u, 2*y - v, r * .58, .94);
  }
  function farFirst(a, b) { return b.z - a.z; }
  var stride = 8, pieces = [], centerPiece = {kind:'core', z:0};
  var canvasSize = 1, coreSize = 1, centerX = 0, centerY = 0;
  var speeds = [.47, .61, .38], phases = [2.96, 4.51, .09];
  var rolls = [.51, -.12, -.52], inclines = [.44, .246, .42];
  function preparePaths() {
    pieces.length = 0; pieces.push(centerPiece);
    paths.forEach(function (path, i) {
      path.length = 0;
      for (var j = 0; j <= segments; j++) {
        var angle = j / segments * TAU;
        path.push({x:0, y:0, z:0, u:0, v:0, cos:Math.cos(angle), sin:Math.sin(angle)});
        if (j < segments && j % stride === 0) {
          pieces.push({kind:'arc', ring:i, start:j, end:j+stride, z:0});
        }
      }
      pieces.push({kind:'bead', ring:i, z:0});
    });
  }
  function projectPaths() {
    var cameraYaw = .16 * Math.sin(.29 * time) + .24 * px + Math.sin(spin) * .28 + heroCamera.turn + viewYaw;
    var cameraPitch = (.04 + .102 * weights[2]) * Math.sin(.34 * time) + .12 * py + viewPitch;
    var yawC = Math.cos(cameraYaw), yawS = Math.sin(cameraYaw);
    var pitchC = Math.cos(cameraPitch), pitchS = Math.sin(cameraPitch);
    var maxX = .01, maxY = .01;
    var width = .044 + .055 * weights[1] + .127 * weights[2];
    for (var i = 0; i < paths.length; i++) {
      var path = paths[i], phase = time * speeds[i] + phases[i] + spin;
      var phaseC = Math.cos(phase), phaseS = Math.sin(phase);
      var bank = rolls[i] + .115 * Math.sin(time * .31 + i * 2);
      var bankC = Math.cos(bank), bankS = Math.sin(bank);
      var slope = inclines[i] + .055 * Math.cos(time * .5 + i * 2);
      var depth = Math.sqrt(1 - slope * slope);
      var arc = .51 * time + i * TAU / 3, arcC = Math.cos(arc), arcS = Math.sin(arc);
      for (var j = 0; j <= segments; j++) {
        var p = path[j], c = phaseC * p.cos + phaseS * p.sin, s = phaseS * p.cos - phaseC * p.sin;
        var wave = s * (3 - 4*s*s), turn = c * (4*c*c - 3);
        var knot = .83 + .21 * (turn * arcC - wave * arcS);
        var x = weights[0] * c * (i === 1 ? 1.04 : .88) +
          weights[1] * (c * bankC - slope * s * bankS) + weights[2] * c * knot * 1.16;
        var y = weights[0] * ((i-1) * .417 + .24 * s) +
          weights[1] * (c * bankS + slope * s * bankC) + weights[2] * s * knot * .68;
        var z = weights[0] * s * .87 + weights[1] * s * depth +
          weights[2] * (wave * arcC + turn * arcS) * .56;
        var rz = z * yawC - x * yawS;
        p.z = y * pitchS + rz * pitchC;
        var perspective = 5 / (5 + p.z);
        p.x = (x * yawC + z * yawS) * perspective;
        p.y = (rz * pitchS - y * pitchC) * perspective;
        var twist = (2 * s * c * arcC + (c*c - s*s) * arcS);
        var dx = x * (twist * width - .035), dy = (y * twist - .29) * width;
        var dz = width * (turn * arcC - wave * arcS);
        var edgeZ = dz * yawC - dx * yawS;
        var edgeScale = 5 / (5 + p.z + dy * pitchS + edgeZ * pitchC);
        p.u = (dx * yawC + dz * yawS + p.x / perspective) * edgeScale;
        p.v = (edgeZ * pitchS - dy * pitchC + p.y / perspective) * edgeScale;
        maxX = Math.max(maxX, Math.abs(p.x), Math.abs(p.u));
        maxY = Math.max(maxY, Math.abs(p.y), Math.abs(p.v));
      }
    }
    centerX = W * .5 + heroCamera.dx;
    centerY = H * .5 + heroCamera.dy;
    var nominal = Math.min(W * .39, H * .565) * heroCamera.scale;
    var margin = Math.max(12, nominal * .077);
    canvasSize = Math.max(.1, Math.min(nominal * (1 + deformation),
      (W * .5 - margin - Math.abs(heroCamera.dx)) / maxX, (H * .5 - margin - Math.abs(heroCamera.dy)) / maxY));
    coreSize = nominal * (.305 - deformation * .14 + interaction.strength * .018);
    pieces.forEach(function (piece) {
      if (piece.kind === 'core') return;
      var path = paths[piece.ring];
      piece.z = piece.kind === 'bead' ? Math.min(path[0].z, path[stride/2].z, path[segments - stride/2].z) - .01 :
        path[(piece.start + piece.end) / 2].z;
    });
    pieces.sort(farFirst);
  }
  function drawPiece(piece) {
    if (piece.kind === 'core') { drawCore(centerX, centerY, coreSize); return; }
    var color = skins.rings[piece.ring], path = paths[piece.ring];
    var front = clamp(.5 - piece.z * .52, 0, 1);
    var scale = clamp(canvasSize / 176, .75, 1.25);
    var p = path[0], ctx = context;
    if (piece.kind === 'bead') {
      var x = centerX + p.x * canvasSize, y = centerY + p.y * canvasSize;
      var r = (22 + front * 22) * scale;
      ctx.globalAlpha = .76;
      ctx.drawImage(color.sun, x - r * 1.65, y - r * .068, r * 3.3, r * .136);
      sprite(color.sun, x, y, r, 1);
      return;
    }
    var trail = Math.max(0, 1 - piece.start / segments * 5);
    var intensity = .31 + .58 * front + .1 * trail;
    ctx.beginPath();
    for (var k = piece.start; k <= piece.end; k++) {
      p = path[k];
      ctx.lineTo(centerX + p.u * canvasSize, centerY + p.v * canvasSize);
    }
    ctx.strokeStyle = color.ink; ctx.lineWidth = .9 * scale;
    ctx.globalAlpha = intensity * .78; ctx.stroke();
    for (k = piece.end; k >= piece.start; k--) {
      p = path[k];
      ctx.lineTo(centerX + p.x * canvasSize, centerY + p.y * canvasSize);
    }
    ctx.fillStyle = color.ink;
    ctx.globalAlpha = intensity * (.18 + .08 * weights[2] + .15 * trail); ctx.fill();
    if (weights[2] > .01) {
      for (var layer = 1; layer <= 2; layer++) {
        var f = layer === 1 ? .24 : .53;
        ctx.beginPath();
        for (k = piece.start; k <= piece.end; k++) {
          p = path[k];
          ctx.lineTo(centerX + (p.x + (p.u - p.x) * f) * canvasSize, centerY + (p.y + (p.v - p.y) * f) * canvasSize);
        }
        ctx.lineWidth = scale * (layer === 1 ? 1.3 : .72);
        ctx.globalAlpha = weights[2] * intensity * .53; ctx.stroke();
      }
    }
    ctx.beginPath();
    for (k = piece.start; k <= piece.end; k++) {
      p = path[k];
      ctx.lineTo(centerX + p.x * canvasSize, centerY + p.y * canvasSize);
    }
    ctx.lineWidth = (10 + 7 * trail) * scale;
    ctx.globalAlpha = intensity * .08; ctx.stroke();
    ctx.lineWidth = (3 + 3 * trail) * scale;
    ctx.globalAlpha = intensity * .46; ctx.stroke();
    ctx.lineWidth = (1.15 + front * .8 + 1.4 * trail) * scale;
    ctx.globalAlpha = Math.min(1, intensity + trail * .42); ctx.stroke();
    if (!colors.light || trail > 0) {
      ctx.strokeStyle = color.hot; ctx.lineWidth = (.48 + trail) * scale;
      ctx.globalAlpha = intensity * (colors.light ? .7 * trail : 1); ctx.stroke();
    }
    if (piece.start && piece.start % 16 === 0) {
      p = path[piece.start];
      sprite(color.sun, centerX + p.u * canvasSize, centerY + p.v * canvasSize,
        (5 + 5 * front + 4 * weights[0]) * scale, intensity);
    }
  }
  function updateExit() {
    var vh = Math.max(320, window.innerHeight || 320);
    heroLeave = bounds ? clamp(-bounds.top / (vh * .42), 0, 1) : 0;
    heroCamera.turn = -heroLeave * .5;
    heroCamera.scale = 1 - heroLeave * .07;
    heroCamera.dx = -heroLeave * 14;
    heroCamera.dy = heroLeave * 10;
  }
  function drawStage() {
    if (!W || !H) return;
    if (!skins) skins = materials();
    draws++; updateExit(); projectPaths();
    context.setTransform(DPR, 0, 0, DPR, 0, 0); context.clearRect(0, 0, W, H);
    context.lineCap = 'round'; context.lineJoin = 'round';
    if (interaction.kind === 'pulse' && interaction.strength > .001) {
      var spread = coreSize + canvasSize * interaction.age * .82;
      context.beginPath(); context.ellipse(centerX, centerY, spread, spread * .47, -.11, 0, TAU);
      context.strokeStyle = colors.accent; context.lineWidth = 1.4;
      context.globalAlpha = interaction.strength * .65; context.stroke();
    }
    pieces.forEach(drawPiece);
    context.globalAlpha = 1;
  }
  function draw() {
    if (visible && showingOrbit) drawStage();
    drawFlow();
  }
  function updateControls() {
    var disabled = reduce.matches || root.getAttribute('data-motion') === 'off';
    buttons.forEach(function (button) { button.setAttribute('aria-pressed', String(showingOrbit && button.getAttribute('data-orbit-mode') === mode)); });
    if (pauseButton) {
      var label = paused ? '继续' : '暂停', caption = pauseButton.querySelector('span');
      pauseButton.setAttribute('aria-pressed', String(paused));
      pauseButton.setAttribute('aria-label', label + '演示');
      if (caption) caption.textContent = label;
      pauseButton.disabled = disabled;
    }
    if (status) {
      var description = descriptions[modes.indexOf(mode)];
      var message = disabled ? '静态模式 · ' + description : paused ? '已暂停 · ' + description :
        mouseInput.matches ? '拖动旋转 · 左键聚合 · 右键展开 · 中键脉冲' : '左右滑动旋转 · 轻触产生脉冲';
      if (status.textContent !== message) status.textContent = message;
    }
  }
  function release(allowTap) {
    if (drag && drag.touch && !drag.moved && allowTap) {
      interaction.kind = 'pulse'; interaction.age = 0; targetSpin += .3;
    }
    drag = null;
    if (allowTap && interaction.held && interaction.strength < .06) {
      interaction.tap = true; interaction.age = 0;
    }
    interaction.held = false;
    if (pointer !== null && stage.releasePointerCapture) {
      try { if (!stage.hasPointerCapture || stage.hasPointerCapture(pointer)) stage.releasePointerCapture(pointer); } catch (ignore) {}
    }
    pointer = null;
  }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; last = null; }
  function sync() {
    stage.classList.toggle('is-interactive', showingOrbit && !staticMode());
    if (unavailable()) { release(); pendingPointer = null; stop(); }
    else if (!raf) { last = null; raf = requestAnimationFrame(frame); }
    updateControls();
  }
  function frame(now) {
    raf = 0; if (unavailable()) { stop(); return; }
    if (!flowVisible && !(visible && showingOrbit) && last !== null && now - last < 32) {
      raf = requestAnimationFrame(frame); return;
    }
    var raw = last === null ? 0 : (now - last) / 1000, dt = clamp(raw, 0, .05); last = now;
    if (pendingPointer) {
      var e = pendingPointer; pendingPointer = null;
      tx = clamp((e.clientX - bounds.left) / W * 2 - 1, -1, 1);
      ty = clamp((e.clientY - bounds.top) / H * 2 - 1, -1, 1);
      if (pointer !== null && !e.buttons) release(true);
    }
    px = ease(px, tx, 5, dt); py = ease(py, ty, 5, dt); spin = ease(spin, targetSpin, 4, dt);
    var rotating = drag && drag.moved;
    viewYaw = ease(viewYaw, rotating ? drag.yaw : 0, rotating ? 15 : 2.4, dt);
    viewPitch = ease(viewPitch, rotating ? drag.pitch : 0, rotating ? 15 : 2.4, dt);
    leanX = ease(leanX, leanTX, 3, dt); leanY = ease(leanY, leanTY, 3, dt);
    time += dt;
    weights.forEach(function (w, i) { weights[i] = ease(w, modes[i] === mode ? 1 : 0, 4, dt); });
    interaction.age += dt;
    var target = interaction.held ? 1 : 0;
    if (!interaction.held && interaction.tap) target = Math.pow(Math.sin(Math.PI * clamp(interaction.age / .65, 0, 1)), 2);
    if (interaction.kind === 'pulse') target = Math.pow(Math.sin(Math.PI * clamp(interaction.age / 1.5, 0, 1)), 2);
    interaction.strength = ease(interaction.strength, target, interaction.held ? 6 : 4, dt);
    var shapeTarget = interaction.strength * (interaction.kind === 'attract' ? -.19 : interaction.kind === 'spread' ? .12 : interaction.kind === 'pulse' ? .04 : 0);
    deformation = ease(deformation, shapeTarget, 8, dt);
    if (!interaction.held && interaction.strength < .0001 && interaction.age > 1.5) {
      interaction.kind = 'idle'; interaction.strength = 0; interaction.tap = false;
    }
    var start = debug ? performance.now() : 0; draw();
    if (metrics && raw > 0) {
      costs.push(performance.now() - start); intervals.push(raw);
      if (costs.length > 180) { costs.shift(); intervals.shift(); }
      if (now - metricAt > 700) {
        metricAt = now; var sorted = costs.slice().sort(function(a,b){return a-b;});
        metrics.textContent = '轨道绘制 P95 ' + sorted[Math.floor(sorted.length*.95)].toFixed(2) + ' ms · ' + segments*3 + ' 曲线段';
      }
    }
    raf = requestAnimationFrame(frame);
  }
  var story = document.getElementById('hero-story');
  var stories = new Map();
  var jumps = document.querySelectorAll('[data-orbit-jump]');
  if (story) {
    stories.set('art', story.querySelector('.hero-copy'));
    story.querySelectorAll('template[data-story]').forEach(function (tpl) {
      stories.set(tpl.dataset.story, tpl.content.firstElementChild);
    });
  }
  function selectScene(selected, remember) {
    if (selected !== 'art' && modes.indexOf(selected) < 0) return;
    if (selected === 'art' && !scene) return;
    var wasShowing = showingOrbit;
    showingOrbit = selected !== 'art';
    if (showingOrbit) mode = selected;
    if (scene) scene.hidden = !showingOrbit;
    visual.classList.toggle('is-orbit', showingOrbit);
    if (story && stories.has(selected)) {
      var hero = story.closest('.hero');
      hero.dataset.scene = selected;
      if (story.firstElementChild !== stories.get(selected)) {
        var copy = stories.get(selected);
        copy.classList.add('is-entering');
        story.replaceChildren(copy);
      }
      jumps.forEach(function (jump) {
        jump.closest('.direction-card').classList.toggle('is-linked', jump.dataset.orbitJump === selected);
      });
      if (remember) {
        try {
          var url = new URL(location.href);
          if (showingOrbit) url.searchParams.set('orbit', selected);
          else url.searchParams.delete('orbit');
          url.hash = '';
          history.replaceState(history.state, '', url);
        } catch (_) {}
      }
    }
    if (!wasShowing || unavailable()) weights = modes.map(function (name) { return name === mode ? 1 : 0; });
    if (wasShowing !== showingOrbit) { release(); resize(); }
    sync();
    if (!wasShowing || unavailable()) draw();
  }
  buttons.forEach(function (button) {
    button.addEventListener('click', function () { selectScene(button.getAttribute('data-orbit-mode'), true); });
  });
  jumps.forEach(function (jump) {
    jump.hidden = false;
    jump.addEventListener('click', function () {
      selectScene(jump.dataset.orbitJump, true);
      visual.querySelector('[data-orbit-mode="' + mode + '"]').focus({ preventScroll: true });
      visual.closest('.hero').scrollIntoView({block: 'start', behavior: staticMode() ? 'instant' : 'smooth'});
    });
  });
  if (pauseButton) pauseButton.addEventListener('click', function () { paused = !paused; sync(); });
  function mouse(e) { return !e.pointerType || e.pointerType === 'mouse'; }
  function actionable(e) { return showingOrbit && mouse(e) && !unavailable() && !(e.target && e.target.closest && e.target.closest(ignored)); }
  function startDrag(e) {
    drag = {x:e.clientX, y:e.clientY, initialYaw:viewYaw, initialPitch:viewPitch, touch:e.pointerType === 'touch', moved:false};
  }
  stage.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'touch') {
      if (!showingOrbit || unavailable() || e.isPrimary === false || e.target.closest(ignored)) return;
      release(); pointer = e.pointerId; startDrag(e); return;
    }
    if (!actionable(e) || e.button < 0 || e.button > 2 || (e.button === 2 && e.shiftKey)) return;
    bounds = stage.getBoundingClientRect();
    release(); interaction.kind = ['attract','pulse','spread'][e.button]; interaction.age = 0; interaction.tap = false;
    interaction.held = e.button !== 1; targetSpin += e.button === 1 ? .30 : 0;
    if (e.button === 0) startDrag(e);
    if (interaction.held) { pointer = e.pointerId; if (stage.setPointerCapture) { try { stage.setPointerCapture(pointer); } catch (ignore) {} } }
    e.preventDefault();
  });
  stage.addEventListener('pointermove', function (e) {
    if (drag && e.pointerId === pointer) {
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 7) {
        if (drag.touch && Math.abs(dy) > Math.abs(dx)) { release(false); return; }
        drag.moved = true;
        interaction.held = interaction.tap = false;
      }
      if (drag.moved) {
        drag.yaw = clamp(drag.initialYaw - dx * 5 / W, -Math.PI, Math.PI);
        drag.pitch = clamp(drag.initialPitch - dy * 3 / H, -1.2, 1.2);
      }
    }
    if (actionable(e)) pendingPointer = e;
  }, {passive:true});
  stage.addEventListener('pointerenter', function () { bounds = stage.getBoundingClientRect(); });
  stage.addEventListener('pointerleave', function () { tx = ty = 0; release(); });
  ['pointerup','pointercancel'].forEach(function (name) { window.addEventListener(name, function (e) { if (pointer !== null && e.pointerId === pointer) release(name === 'pointerup'); }); });
  stage.addEventListener('lostpointercapture', function () { drag = null; interaction.held = false; pointer = null; });
  ['mousedown','auxclick'].forEach(function (name) { stage.addEventListener(name, function(e) { if(e.button === 1 && actionable(e)) e.preventDefault(); }); });
  stage.addEventListener('contextmenu', function(e) { if(!e.shiftKey && actionable(e)) e.preventDefault(); });
  window.addEventListener('blur', function() { release(); tx=ty=0; pendingPointer=null; });
  window.addEventListener('resize', resize, {passive:true});
  window.addEventListener('scroll', function () { bounds = stage.getBoundingClientRect(); updateExit(); }, {passive:true});
  window.addEventListener('resize', measureFlow, {passive:true});
  window.addEventListener('pointermove', function (e) {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    if (!flowW || !flowH || (showingOrbit && visible) || staticMode()) { leanTX = leanTY = 0; return; }
    leanTX = clamp(e.clientX / flowW * 2 - 1, -1, 1);
    leanTY = clamp(e.clientY / flowH * 2 - 1, -1, 1);
  }, {passive:true});
  document.addEventListener('visibilitychange', sync);
  if (reduce.addEventListener) reduce.addEventListener('change', sync);
  if (mouseInput.addEventListener) mouseInput.addEventListener('change', updateControls);
  if (window.IntersectionObserver) new IntersectionObserver(function(entries) {
    visible = entries[0].isIntersecting;
    if (visible && showingOrbit && staticMode()) {
      bounds = stage.getBoundingClientRect();
      drawStage();
    }
    sync();
  }).observe(stage);
  var flowHost = document.querySelector('.home-flow');
  if (flowHost && window.IntersectionObserver) {
    new IntersectionObserver(function (entries) { flowVisible = entries[0].isIntersecting; sync(); }).observe(flowHost);
  }
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  if (window.MutationObserver) new MutationObserver(function(records) {
    if (records.some(function(r) {return r.attributeName !== 'data-motion';})) { palette(); resize(); draw(); }
    sync();
  }).observe(root, {attributes:true, attributeFilter:['data-theme','data-mode','data-motion','data-performance','style']});
  if (scene) {
    scene.addEventListener('click', function () {
      selectScene('art', true);
      visual.querySelector('[data-orbit-mode="' + mode + '"]').focus({ preventScroll: true });
    });
  }
  palette();
  if (controls) controls.hidden = false;
  if (story) {
    function restoreScene() {
      var requested = new URLSearchParams(location.search).get('orbit');
      var fallback = scene ? 'art' : 'motion';
      selectScene(modes.includes(requested) ? requested : fallback, false);
    }
    restoreScene();
    window.addEventListener('popstate', restoreScene);
  }
  resize(); measureFlow(); stage.classList.add('is-ready');
  if (debug) {
    metrics = document.createElement('output'); metrics.className = 'orbit-metrics'; metrics.id = 'orbit-motion-metrics';
    visual.appendChild(metrics);
  }
  window.__orbitField = {info:function() {return {
    running:!!raf, mode:mode, time:time, paused:paused, draws:draws, width:W, height:H,
    interaction:{kind:interaction.kind,strength:interaction.strength,held:interaction.held},
    quality:compact?'compact':'full', segments:segments, weights:weights.slice(), pointer:[px,py], deformation:deformation,
    rotation:[viewYaw, viewPitch],
    flow:{visible:flowVisible, chapters:flowChapters.length,
          size:[flowW, flowH], drawn:!!flowCtx, lean:[leanX, leanY]},
    exit:{leave:heroLeave, turn:heroCamera.turn, scale:heroCamera.scale,
          dx:heroCamera.dx, dy:heroCamera.dy}
  };}};
  sync();
})();