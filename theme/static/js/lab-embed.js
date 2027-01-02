/* Article-side controller shared by simulation and kinematics embeds.
   No iframe or simulator downloads before an explicit click. */
(() => {
  'use strict';
  const root = document.documentElement;
  const preview = window.parent !== window && !!window.PREVIEW_CONFIG;
  const allowed = {ankle:'ankle',g2:'g2-mpc'};
  const sections = document.querySelectorAll('[data-lab-tool],[data-mujoco-tool]');
  for (const panel of sections) {
    const sim = panel.dataset.mujocoTool;
    const key = sim ? 'mujoco' : 'lab';
    const find = name => panel.querySelector('[data-'+key+'-'+name+']');
    const link = find('link'), load = find('load'), unload = find('unload'), mount = find('mount');
    const intro = panel.querySelector('.mujoco-embed-intro');
    if (!link || !load || !unload || !mount || !intro) continue;
    const url = new URL(link.href,document.baseURI);
    if (!/^https?:$/.test(url.protocol) || !preview && url.origin !== location.origin) continue;
    if (sim) {
      // G2's downloadable bundle serves its own sibling index.html over loopback.
      const offline = sim === 'g2' && !window.Theme &&
        url.href === new URL('./index.html',location.href).href;
      if (!offline && (!Object.hasOwn(allowed,sim) || !url.pathname.endsWith('/lab/'+allowed[sim]+'/'))) continue;
      url.searchParams.set('autoload','1');
    } else if (!/\/lab\/(kinematics|workbench|arm-planner)\/$/.test(url.pathname) ||
      url.searchParams.get('scene') !== panel.dataset.labTool) continue;
    url.searchParams.set('embed','1');

    let frame, palette, observer, previous, feedback, timer;
    function pending() {
      // Size the loading state to the card being replaced, not to a guessed lab height.
      frame.style.height=Math.max(240,Math.ceil(intro.getBoundingClientRect().height))+'px';
      mount.setAttribute('aria-busy','true');
      feedback=document.createElement('div');
      feedback.className='lab-opening';
      feedback.setAttribute('role','status');
      feedback.textContent='正在打开实验…';
      mount.appendChild(feedback);
      timer=setTimeout(()=>{
        if (!feedback) return;
        const open=document.createElement('a');
        open.href=link.href;
        open.textContent='独立打开 ↗';
        open.target='_blank';
        open.rel='noopener';
        feedback.replaceChildren('加载时间较长，可以继续等待或',open);
      },8000);
    }
    function ready() {
      if (!feedback) return;
      clearTimeout(timer);
      feedback.remove();
      feedback=null;
      mount.removeAttribute('aria-busy');
    }
    const send = data => frame?.contentWindow?.postMessage(data, preview?'*':url.origin);
    function activity() {
      if (!frame) return;
      const r=frame.getBoundingClientRect();
      const active=!document.hidden && r.bottom>0 && r.top<innerHeight;
      if (sim) send({type:'mujoco-activity',active});
      else if (!active) send({type:'lab-pause'});
    }
    function appearance() {
      const {theme,mode,motion,glass,font,focus} = root.dataset;
      const settings={type:'lab-appearance',theme,mode,motion,glass,font,focus,
        alpha:root.style.getPropertyValue('--glass-alpha'),
        accent:root.style.getPropertyValue('--accent'),scale:root.style.getPropertyValue('--font-scale')};
      const signature = JSON.stringify(settings);
      if (signature === previous) return;
      previous=signature;
      send(settings);
    }
    function receive(event) {
      if (!frame || event.source !== frame.contentWindow ||
          event.origin !== url.origin && !(preview && event.origin === 'null')) return;
      const data = event.data;
      if (data?.type !== (sim?'mujoco-size':'lab-height') || !Number.isFinite(data.height)) return;
      ready();
      const height = Math.max(320,Math.min(6000,Math.ceil(data.height)))+'px';
      if (frame.style.height !== height) frame.style.height=height;
    }
    load.addEventListener('click', () => {
      if (frame) return;
      const {theme,mode}=root.dataset;
      if (theme) url.searchParams.set('theme',theme);
      url.searchParams.set('mode',mode==='light'?'light':'dark');
      frame=document.createElement('iframe');
      frame.title=panel.getAttribute('aria-label')||'交互实验';
      frame.allow='fullscreen';
      frame.src=url.href;
      frame.addEventListener('load',()=>{ previous=null; appearance(); activity(); });
      window.addEventListener('message',receive);
      document.addEventListener('visibilitychange',activity);
      pending();
      mount.hidden=unload.hidden=false;
      intro.hidden=true;
      mount.appendChild(frame);
      if (window.IntersectionObserver) {
        observer=new IntersectionObserver(activity);
        observer.observe(frame);
      }
      palette=new MutationObserver(appearance);
      palette.observe(root,{attributes:true,attributeFilter:['data-theme','data-mode','data-motion','data-glass','data-font','data-focus','style']});
    });
    unload.addEventListener('click', () => {
      ready();
      observer?.disconnect();
      palette?.disconnect();
      window.removeEventListener('message',receive);
      document.removeEventListener('visibilitychange',activity);
      frame?.remove(); frame=null;
      mount.hidden=unload.hidden=true;
      intro.hidden=false;
      load.focus({preventScroll:true});
      if (panel.getBoundingClientRect().bottom < 0) load.scrollIntoView({block:'center'});
    });
  }
})();
