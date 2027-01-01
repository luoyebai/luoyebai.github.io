/* Child side of an article experiment. Preserve the simulation while the article
   changes its appearance. Never save inherited settings to the user's profile. */
if (parent!==window && new URLSearchParams(location.search).get('embed')==='1') {
  const root=document.querySelector('.lab-ui');
  const type=root.classList.contains('lab-bench')?'lab-height':'mujoco-size';
  let height=0;
  const size=()=>{
    const next=root.offsetHeight+2;
    if (height===next) return;
    height=next;
    parent.postMessage({type,height},'*');
  };
  new ResizeObserver(size).observe(root);
  window.addEventListener('message',e=>{
    if(e.source!==parent) return;
    if(e.data?.type==='lab-pause') document.dispatchEvent(new Event('lab-pause'));
    if(e.data?.type!=='lab-appearance' || !window.Theme || e.origin!==location.origin) return;
    const {theme,mode,motion,glass,font,focus,alpha,accent,scale}=e.data;
    if(!Object.hasOwn(window.__THEMES__,theme) || !['light','dark'].includes(mode)) return;
    const inherited={theme,mode,bg:'off',cursor:'off'};
    if (motion) inherited.motion=motion;
    if (font) inherited.font=font;
    if (glass) inherited.glass=glass;
    if (focus==='on'||focus==='off') inherited.focus=focus;
    if (Number(alpha)>=.4 && Number(alpha)<=1) inherited.glassAlpha=Number(alpha)*100;
    inherited.accent=accent && CSS.supports('color',accent) ? accent : '';
    if (Number(scale)>0) inherited.scale=Number(scale);
    Theme.set(inherited,false);
  });
  size();
}
