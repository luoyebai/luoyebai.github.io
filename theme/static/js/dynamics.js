/* One MuJoCo model per trace. Copy primitive values before disposing WASM handles. */
(function () {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = { simulate };
    return;
  }
  const runtime = new URL('tools/ankle/mujoco-engine.js', document.currentScript.src);
  runtime.search = new URL(document.currentScript.src).search;

  async function simulate(loadXML, params) {
    const [force, damping] = params;
    const engine = await loadXML(
      '<mujoco><option timestep="0.005" integrator="RK4" gravity="0 0 0"/>' +
      '<worldbody><body><joint type="slide" name="x" axis="1 0 0" stiffness="8" damping="'+damping+'"/>' +
      '<geom type="box" size=".1 .1 .1" mass="2"/></body></worldbody>' +
      '<actuator><motor name="push" joint="x" gear="1"/></actuator></mujoco>');
    const {model, data, module: mj} = engine;
    const rows = [];
    let maxX = 0, maxV = 0;
    try {
      engine.setControls({push:force});
      for (let i=0; i<=500; i++) {
        if (i) {
          mj.mj_step(model, data);
          mj.mj_step(model, data);
        }
        // qacc and passive forces must correspond to the integrated position.
        mj.mj_forward(model, data);
        const x = data.qpos[0], v = data.qvel[0], a = data.qacc[0];
        rows.push([i/100, x, v, a, -8*x, -damping*v]);
        maxX = Math.max(maxX,x);
        maxV = Math.max(maxV,Math.abs(v));
      }
      return {rows, params, metrics:[maxX, maxV, rows[500][1]]};
    } finally {
      engine.dispose();
    }
  }

  function mount(panel) {
    const run = panel.querySelector('[data-demo-run]');
    const stage = panel.querySelector('[data-demo-stage]');
    if (!run || !stage) return;
    const status = panel.querySelector('[role=status]');
    const book = window.BlogNotebook?.create(panel,'slide');
    const ui = document.createElement('div');
    ui.className = 'slide-console';
    ui.innerHTML = `
      <div class="slide-knobs">
        <label>推力 <output></output><input type="range" min="1" max="6" step=".5" value="4"></label>
        <label>阻尼 <output></output><input type="range" min="0" max="10" step=".5" value="2"></label>
      </div>
      <svg viewBox="0 0 480 160" role="img" aria-label="水平滑块、弹簧、平衡位置和已走过的轨迹">
        <g fill="none" stroke="currentColor" opacity=".28">
          <path d="M16 24V88H463M16 140H464"/>
          <path data-target stroke-dasharray="5 5"/>
        </g>
        <g fill="none" stroke="currentColor" stroke-linejoin="round"><path data-coil stroke-width="2"/></g>
        <g data-mass><rect x="-22" y="44" width="44" height="42" rx="6" fill="var(--accent)"/>
          <text y="70" text-anchor="middle" fill="var(--accent-contrast)">2 kg</text></g>
        <g fill="currentColor"><text data-eq y="19" text-anchor="middle">平衡点</text>
          <text x="16" y="156">0 s</text><text x="464" y="156" text-anchor="end">5 s</text></g>
        <path data-orbit stroke="var(--accent)" opacity=".6" stroke-width="2" fill="none"/>
        <circle data-point r="4.5" fill="currentColor"/>
      </svg>
      <div class="slide-seek"><button type="button" class="btn ghost">播放</button>
        <input type="range" min="0" max="500" value="0" aria-label="仿真时间"><output></output></div>
      <div class="slide-values"></div><div class="slide-check"></div>`;
    stage.prepend(ui);
    const q = selector => ui.querySelector(selector);
    const [force,damping,time] = ui.querySelectorAll('input');
    const [forceLabel,dampingLabel,stamp] = ui.querySelectorAll('output');
    const play = q('button');
    const values = ['位移 · m','速度 · m/s','加速度 · m/s²','弹簧力 · N','阻尼力 · N','合力 · N'].map(name=>{
      const cell = document.createElement('span'), value = document.createElement('b');
      cell.append(name,value);q('.slide-values').append(cell);
      return value;
    });
    let loader, sample, start, frame, generation = 0, queued;
    const px = x => 86 + x*230;
    function render() {
      const [t,x,v,a,s,d] = sample.rows[time.valueAsNumber];
      const net = sample.params[0]+s+d;
      const right = px(x)-22;
      const points = Array.from({length:20},(_,i)=>
        'L'+(20+(right-23)*(i+1)/21)+' '+(i%2?74:56));
      q('[data-coil]').setAttribute('d','M16 65'+points.join('')+'L'+right+' 65');
      q('[data-mass]').setAttribute('transform','translate('+px(x)+' 0)');
      q('[data-point]').setAttribute('cx',16+89.6*t);
      q('[data-point]').setAttribute('cy',140-x*28);
      stamp.value = t.toFixed(2)+' s';
      time.setAttribute('aria-valuetext',stamp.value);
      [x,v,a,s,d,net].forEach((value,i)=>{values[i].textContent=(Math.abs(value)<.0005?0:value).toFixed(3);});
      q('.slide-check').textContent='合力与 2a 的差值　'+ Math.abs(net-2*a).toExponential(1)+' N';
    }
    function stop() {
      cancelAnimationFrame(frame);frame=null;
      play.textContent='播放';
    }
    function tick(now) {
      time.value = Math.min(500,Math.round((now-start)/10));
      render();
      if (+time.value===500) stop();
      else frame=requestAnimationFrame(tick);
    }
    play.onclick = () => {
      if (frame) return stop();
      if (+time.value===500) time.value=0;
      play.textContent='暂停';
      start=performance.now()-time.value*10;
      frame=requestAnimationFrame(tick);
    };
    time.oninput = () => {stop();render();};
    document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
    if ('IntersectionObserver' in window) new IntersectionObserver(([entry])=>{
      if(!entry.isIntersecting)stop();
    }).observe(ui);

    function failure(error) {
      stop();stage.hidden=true;
      status.textContent='仿真载入失败，请重试或参考下方 Python 示例。';
      console.error(error);
    }
    async function update() {
      const n = ++generation;
      const params = [force.valueAsNumber,damping.valueAsNumber];
      const next = await simulate(loader,params);
      if(n!==generation)return;
      sample=next;
      forceLabel.value=params[0]+' N';
      dampingLabel.value=params[1]+' N·s/m';
      const target=px(params[0]/8);
      q('[data-target]').setAttribute('d','M'+target+' 24V88');
      q('[data-eq]').setAttribute('x',target);
      q('[data-orbit]').setAttribute('d',sample.rows.map(([t,x],i)=>
        (i?'L':'M')+(16+89.6*t)+' '+(140-28*x)).join(''));
      stage.hidden=false;
      render();
      book?.accept(sample);
    }
    force.oninput=damping.oninput=()=>{
      stop();cancelAnimationFrame(queued);
      queued=requestAnimationFrame(()=>update().catch(failure));
    };
    run.onclick=async()=>{
      stop();run.disabled=true;status.textContent='加载 MuJoCo…';
      try {
        const {loadXML,loadMujocoRuntime} = await import(runtime.href);
        await loadMujocoRuntime();
        loader=loadXML;
        const incoming=book?.initial();
        const [u,d]=incoming?.params || [4,2];
        force.value=u;damping.value=d;time.value=0;
        await update();
        if(incoming?.reference)book.accept({...await simulate(loader,incoming.reference),reference:true});
        run.textContent='重新运行';
        status.textContent='MuJoCo · RK4 · 步长 5 ms';
      }catch(error){failure(error);}
      finally{run.disabled=false;}
    };
  }
  document.querySelectorAll('[data-dynamics="slide"]').forEach(mount);
})();
