// A is the fixed root. Each node stores its transform in its parent's frame.
// The six top-level slider values always belong to the selected edge.
import { RAD, rotation, transform, inverseTransform } from './model.js';

export const IDS='BCDEFGHIJKLM';
export const AXES_KEYS=['x','y','z','yaw','pitch','roll'];
const root = {id:'A',name:'世界',parent:null};
const pose = v=>Object.fromEntries(AXES_KEYS.map(k=>[k,v[k]]));
export const cleanName = s=>String(s||'').trim().replace(/[^\p{L}\p{N}._ /-]/gu,'').slice(0,16);
export const frameName = node=>node.name ? node.id+' · '+node.name : node.id;
export const allNodes = tree=>[root,...tree.nodes];
const find = (tree,id)=>id==='A' ? root : tree.nodes.find(n=>n.id===id);
export function prepareTree(values) {
  return values.tree ??= {
    edit:'B',source:'B',target:values.reference ? 'B':'A',
    nodes:[{id:'B',name:'',parent:'A',...pose(values)}],
  };
}
export function syncTree(values) {
  const tree=prepareTree(values);
  Object.assign(find(tree,tree.edit),pose(values));
  values.reference=tree.target==='B' ? 1:0;
}
export function editFrame(values,id) {
  const tree=values.tree;
  const node=find(tree,id);
  if (!node || id==='A') return;
  tree.edit=id;
  Object.assign(values,pose(node));
}
export function addFrame(values) {
  const tree=prepareTree(values);
  const id=[...IDS].find(key=>!find(tree,key));
  if (!id) return false;
  const next={id,name:'',parent:tree.edit,x:20,y:0,z:14,yaw:0,pitch:0,roll:0};
  tree.nodes.push(next);
  tree.source=id;
  if (id===tree.target) tree.target='A';
  editFrame(values,id);
  syncTree(values);
  return true;
}
export function removable(tree) {
  return tree.edit!=='B' && !tree.nodes.some(n=>n.parent===tree.edit);
}
export function removeFrame(values) {
  const tree=values.tree;
  if (!removable(tree)) return false;
  const parent=find(tree,tree.edit).parent;
  tree.nodes=tree.nodes.filter(n=>n.id!==tree.edit);
  if (tree.target===tree.edit) tree.target='A';
  if (tree.source===tree.edit) tree.source=parent==='A' ? 'B' : parent;
  editFrame(values,parent==='A' ? 'B' : parent);
  syncTree(values);
  return true;
}
function ancestors(tree,id) {
  const path=[];
  while (id!=='A') {
    const node=find(tree,id);
    if (!node || path.includes(id)) return null;
    path.push(id);
    id=node.parent;
  }
  return [...path,'A'];
}
export function parents(tree) {
  return allNodes(tree).filter(node=>!ancestors(tree,node.id).includes(tree.edit));
}
export function packTree(tree) {
  const b=find(tree,'B');
  // Keep the familiar short URLs for the original two-frame view.
  if (tree.nodes.length===1 && !b.name && tree.source==='B') return '';
  return JSON.stringify([tree.edit,tree.source,tree.target,
    ...tree.nodes.map(n=>[n.id,n.parent,n.name,...AXES_KEYS.map(k=>n[k])])]);
}
export function unpackTree(raw,normalize) {
  if (!raw || raw.length>4096) return null;
  try {
    const [edit,source,target,...rows]=JSON.parse(raw);
    if (!rows.length || rows.length>IDS.length) return null;
    const nodes=rows.map(row=>{
      if (!Array.isArray(row) || row.length!==9) throw new TypeError('TF');
      const [id,parent,name,...numbers]=row;
      if (typeof id!=='string' || id.length!==1 || !IDS.includes(id) ||
          typeof name!=='string' || !numbers.every(Number.isFinite)) throw new TypeError('TF');
      return {id,parent,name:cleanName(name),
        ...Object.fromEntries(AXES_KEYS.map((key,i)=>[key,normalize(key,numbers[i])]))};
    });
    const tree={edit,source,target,nodes};
    if (new Set(nodes.map(n=>n.id)).size!==nodes.length || edit==='A' ||
        ![edit,source,target,'B'].every(id=>find(tree,id)) ||
        !nodes.every(n=>ancestors(tree,n.id))) return null;
    return tree;
  } catch { return null; }
}
function multiply(a,b) {
  return a.map(row=>b[0].map((_,i)=>row[0]*b[0][i]+row[1]*b[1][i]+row[2]*b[2][i]));
}
const transpose = m=>m[0].map((_,i)=>m.map(row=>row[i]));

// Arrow directions are local to the child. Its x, y and z sliders, however,
// are expressed in the parent. Stop the whole motion at the first limit.
export function translateAxis(start, axis, distance, limits) {
  const direction=rotation(start).map(row=>row[axis]);
  const keys=['x','y','z'];
  let delta=distance;
  keys.forEach((key,i)=>{
    const step=direction[i];
    if (Math.abs(step)<1e-10) return;
    const bound=step*distance>0 ? limits[key].max : limits[key].min;
    const travel=(bound-start[key])/step;
    if (Math.abs(travel)<Math.abs(delta)) delta=travel;
  });
  const patch=Object.fromEntries(keys.map((key,i)=>[key,start[key]+direction[i]*delta]));
  return {patch,delta,limited:delta!==distance};
}

// Apply a rotation about a moving frame's own axis, then recover its ZYX
// angles in the parent. At pitch ±90° only a combination of yaw and roll
// is observable; keep the old roll and solve the remaining yaw.
export function rotateAxis(start, axis, degrees) {
  const offset={roll:0,pitch:0,yaw:0};
  offset[['roll','pitch','yaw'][axis]]=degrees;
  const r=multiply(rotation(start),rotation(offset));
  const horizontal=Math.hypot(r[0][0],r[1][0]);
  const pitch=Math.atan2(-r[2][0],horizontal)/RAD;
  const roll=horizontal>1e-9 ? Math.atan2(r[2][1],r[2][2])/RAD : start.roll;
  const yaw=horizontal>1e-9 ? Math.atan2(r[1][0],r[0][0])/RAD :
    Math.atan2(-r[0][1],r[1][1])/RAD+Math.sign(pitch)*roll;
  return {yaw:yaw>180 ? yaw-360 : yaw< -180 ? yaw+360 : yaw,pitch,roll};
}

export function frameTree(values) {
  const tree=prepareTree(values);
  syncTree(values);
  const lookup=new Map([['A',{...root,t:[0,0,0],R:[[1,0,0],[0,1,0],[0,0,1]]}]]);
  function resolve(id) {
    if (!lookup.has(id)) {
      const node=find(tree,id), parent=resolve(node.parent);
      const R=rotation(node), t=[node.x,node.y,node.z];
      lookup.set(id,{...node,R:multiply(parent.R,R),t:transform(parent.R,parent.t,t)});
    }
    return lookup.get(id);
  }
  const nodes=allNodes(tree).map(n=>resolve(n.id));
  const source=resolve(tree.source), target=resolve(tree.target), edit=resolve(tree.edit);
  const local=[values.px,values.py,values.pz], world=transform(source.R,source.t,local);
  // Route P through the common world frame. Branches need no special case.
  const R=multiply(transpose(target.R),source.R);
  const t=inverseTransform(target.R,target.t,source.t);
  const reading=transform(R,t,local);
  const from=ancestors(tree,source.id), to=ancestors(tree,target.id);
  const meet=from.find(id=>to.includes(id));
  const route=[...from.slice(0,from.indexOf(meet)+1), ...to.slice(0,to.indexOf(meet)).reverse()];
  return {R,t,world,local,reading,source,target,edit,nodes,route};
}
