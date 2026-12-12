/* Only named lab routes rendered by the editor can be embedded. */
(() => {
  'use strict';
  for (const panel of document.querySelectorAll('[data-lab-tool]')) {
    const find = s => panel.querySelector(s);
    const link = find('[data-lab-link]'), load = find('[data-lab-load]');
    const intro = find('.mujoco-embed-intro'), mount = find('[data-lab-mount]'), unload = find('[data-lab-unload]');
    if (!link || !load || !intro || !mount || !unload) continue;
    const url = new URL(link.href,document.baseURI);
    if (!/^https?:$/.test(url.protocol) || !/\/lab\/(kinematics|workbench)\/$/.test(url.pathname) ||
        url.searchParams.get('scene') !== panel.dataset.labTool) continue;
    if (window.parent === window && url.origin !== location.origin) continue;
    let frame;
    const activity = () => {
      if(!frame)return;
      const rect=frame.getBoundingClientRect();
      if (document.hidden || rect.bottom<0 || rect.top>innerHeight)
        frame.contentWindow?.postMessage({type:'lab-pause'},'*');
    };
    const observer = window.IntersectionObserver && new IntersectionObserver(activity);
    const receive = e => {
      if (!frame || e.source !== frame.contentWindow || !(e.origin === url.origin ||
          (window.parent !== window && e.origin === 'null'))) return;
      if (e.data?.type === 'lab-height' && Number.isFinite(e.data.height))
        frame.style.height=Math.max(320,Math.min(3500,Math.ceil(e.data.height)))+'px';
    };
    load.onclick=()=>{
      if(frame)return;
      frame=document.createElement('iframe');
      frame.title=panel.getAttribute('aria-label')||'交互实验';
      url.searchParams.set('embed','1');
      url.searchParams.set('mode',document.documentElement.dataset.mode==='light'?'light':'dark');
      frame.src=url.href;
      window.addEventListener('message',receive);
      document.addEventListener('visibilitychange',activity);
      mount.hidden=unload.hidden=false;intro.hidden=true;
      mount.append(frame);observer?.observe(frame);
    };
    unload.onclick=()=>{
      observer?.disconnect();
      document.removeEventListener('visibilitychange',activity);
      window.removeEventListener('message',receive);
      frame?.remove();frame=null;
      mount.hidden=unload.hidden=true;intro.hidden=false;
      load.focus({preventScroll:true});
    };
  }
})();
