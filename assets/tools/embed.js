// Common sizing and visibility messages for trusted, opt-in lab frames.
if (parent!==window && new URLSearchParams(location.search).get('embed')==='1') {
  const lab=document.querySelector('.kine');
  const size=()=>parent.postMessage({type:'lab-height',height:lab.offsetHeight+2},'*');
  new ResizeObserver(size).observe(lab);
  window.addEventListener('message',e=>{
    if(e.source===parent && e.data?.type==='lab-pause')document.dispatchEvent(new Event('lab-pause'));
  });
  size();
}
