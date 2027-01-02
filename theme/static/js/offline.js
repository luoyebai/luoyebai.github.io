(() => {
  if (window.top !== window || !window.isSecureContext || !('serviceWorker' in navigator) ||
      !document.querySelector('link[rel="manifest"]')) return;
  const root = (document.documentElement.dataset.root || '') + '/';
  const initial = !navigator.serviceWorker.controller;
  const boot = async () => {
    try {
      await navigator.serviceWorker.register(root+'sw.js', {scope:root,updateViaCache:'none'});
      if (initial) {
        const reg = await navigator.serviceWorker.ready;
        const files = performance.getEntriesByType('resource').map(r => r.name)
          .filter(url => url.startsWith(location.origin+root+'assets/'));
        reg.active?.postMessage({type:'prime-reader',files});
      }
    } catch { /* Static sites without worker support remain fully navigable. */ }
  };
  if (document.readyState === 'complete') boot();
  else window.addEventListener('load',boot,{once:true});
})();
