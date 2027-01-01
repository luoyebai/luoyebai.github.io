// Drawing and hit testing use the same margins in CSS pixels, independent of DPR.
export const plotBounds = width => ({left:43, right:width-16});

// The range input remains the keyboard and screen reader equivalent of the plot.
// A vertical swipe should scroll the article without moving the playhead.
export function bindScrubber(canvas, enabled, seek) {
  let drag;
  function locate(event) {
    const rect = canvas.getBoundingClientRect();
    const {left,right} = plotBounds(rect.width);
    if (right <= left || !enabled()) return;
    seek(Math.min(1,Math.max(0,(event.clientX-rect.left-left)/(right-left))));
  }
  canvas.addEventListener('pointerdown', event => {
    if (!enabled() || !event.isPrimary || event.button !== 0) return;
    drag = {id:event.pointerId,x:event.clientX,y:event.clientY,active:event.pointerType==='mouse'};
    canvas.setPointerCapture(drag.id);
    if (drag.active) locate(event);
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    if (!drag.active) {
      const dx = Math.abs(event.clientX-drag.x), dy = Math.abs(event.clientY-drag.y);
      if (dy > 6 && dy > dx) { drag=null; return; }
      if (dx < 5) return;
      drag.active=true;
    }
    locate(event);
  });
  function finish(event) {
    if (drag?.id !== event.pointerId) return;
    if (event.type === 'pointerup') locate(event);
    drag=null;
  }
  for (const event of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(event,finish);
}

// Retain at most one static layer per visible canvas. The caller supplies immutable
// samples and all visual inputs (CSS size, scale and colours). During playback only
// the cursor, highlighted trace and changing readings need repainting.
const layers = new WeakMap();
export function plotLayer(context, samples, inputs, draw) {
  const canvas = context.canvas;
  let layer = layers.get(canvas);
  if (!layer || layer.samples !== samples || inputs.length !== layer.inputs.length ||
      inputs.some((v,i)=>v!==layer.inputs[i])) {
    const image = layer?.image || document.createElement('canvas');
    image.width = canvas.width;
    image.height = canvas.height;
    const pen = image.getContext('2d');
    pen.setTransform(context.getTransform());
    pen.lineJoin=context.lineJoin;
    pen.lineCap=context.lineCap;
    layer = {samples, inputs, image, result:draw(pen)};
    layers.set(canvas,layer);
  }
  context.save();
  context.resetTransform();
  context.drawImage(layer.image,0,0);
  context.restore();
  return layer.result;
}
