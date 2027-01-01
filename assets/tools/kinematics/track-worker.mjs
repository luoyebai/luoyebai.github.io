let controller;
async function init() {
  const url = file => {
    const asset = new URL(file,import.meta.url);
    asset.search = new URL(import.meta.url).search;
    return asset.href;
  };
  const [{default:load},{compareTracks}] = await Promise.all([
    import(url('tracker.mjs')),import(url('tracking.mjs')),
  ]);
  const mod = await load({locateFile:url});
  return values => compareTracks(mod,values);
}

self.onmessage = async ({data:{key,values}}) => {
  try {
    controller ??= init();
    const tracks = (await controller)(values);
    self.postMessage({key,tracks},tracks.map(t=>t.positions.buffer));
  } catch (err) {
    controller = null;
    self.postMessage({key,error:String(err)});
  }
};
