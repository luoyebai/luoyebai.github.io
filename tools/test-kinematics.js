// node --test tools/test-kinematics.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ARM, QUAD, RAD, arm, footPath, gait, frames, transform } = require('../assets/tools/kinematics/model.js');
const { readState, sceneUrl, SCENES } = require('../assets/tools/kinematics/state.js');

const norm = (a,b) => Math.hypot(...a.map((x,i) => x-b[i]));
function near(a,b,e = 1e-8) { assert.ok(Math.abs(a-b) < e, a + ' != ' + b); }

test('both arm branches maintain link lengths, reach the target or minimize geometric error', () => {
  for (const elbow of [1,-1]) for (const x of [-60,-20,0,4,6,58,60]) {
    for (const y of [-20,0,17]) for (const z of [6,38,55,90]) {
      const s = arm({x,y,z,elbow});
      near(norm(s.base,s.middle),ARM.upper);
      near(norm(s.middle,s.tip),ARM.lower);
      const d = Math.hypot(x,y,z-38);
      near(s.residual, Math.max(6-d,d-58,0));
      assert.equal(s.reachable, d >= 6 && d <= 58);
      assert.ok(s.angles.every(Number.isFinite));
      const [q0,q1,q2] = s.angles;
      const r = 32*Math.cos(q1)+26*Math.cos(q1+q2);
      near(s.tip[0],r*Math.cos(q0));
      near(s.tip[1],r*Math.sin(q0));
      near(s.tip[2],38+32*Math.sin(q1)+26*Math.sin(q1+q2));
    }
  }
  const p = { x:32, y:0, z:38 };
  assert.ok(arm({...p,elbow:-1}).middle[2] > arm({...p,elbow:1}).middle[2]);
  assert.equal(arm({...p,x:0,elbow:1}).azimuthFree,true);
});

test('planned diagonal contacts occupy the documented fractions and legs stay reachable', () => {
  for (let duty = 35; duty <= 70; duty++) {
    let four = 0, zero = 0;
    for (let phase = 0; phase < 100; phase++) {
      const { contacts, legs } = gait({phase, duty, period:1, stride:28, height:14});
      assert.equal(legs[0].contact,legs[3].contact);
      assert.equal(legs[1].contact,legs[2].contact);
      if (contacts === 4) four++;
      if (contacts === 0) zero++;
      for (const l of legs) {
        assert.equal(l.reachable,true);
        near(norm(l.hip,l.knee),QUAD.upper);
        near(norm(l.knee,l.foot),QUAD.lower);
        const h = l.foot[2] - QUAD.sole;
        if (l.contact) near(h,0);
        assert.ok(h >= -1e-8 && h <= 14 + 1e-8);
      }
    }
    assert.equal(four, Math.max(0,2*duty-100));
    assert.equal(zero, Math.max(0,100-2*duty));
  }
});

test('feet have zero ground speed during stance and the swing velocity joins continuously', () => {
  const h = .000001, stride = 18;
  for (const ratio of [.35,.5,.55,.7]) {
    const world = t => {
      const p = footPath(t,ratio,stride,9);
      return [p.dx + t*stride/ratio, p.dz];
    };
    near(norm(world(.14),world(.30)),0);
    near(footPath((1+ratio)/2,ratio,stride,9).dz,9);
    for (const t of [ratio,1]) {
      near(norm(world(t-h),world(t))/h,0,.003);
      near(norm(world(t+h),world(t))/h,0,.003);
    }
  }
});

test('frame transforms match successive X/Y/Z rotations and reverse at pitch ±90°', () => {
  for (const yaw of [-180,0,17,90]) for (const pitch of [-90,-42,90]) for (const roll of [0,15,180]) {
    const {R, t, local, world, back} = frames({yaw,pitch,roll,x:5,y:-3,z:24,px:14,py:8,pz:-3});
    const rotate = (a,b,degrees) => [a*Math.cos(degrees*RAD)-b*Math.sin(degrees*RAD),
                                     a*Math.sin(degrees*RAD)+b*Math.cos(degrees*RAD)];
    let [x,y,z] = local;
    [y,z] = rotate(y,z,roll);
    [z,x] = rotate(z,x,pitch);
    [x,y] = rotate(x,y,yaw);
    near(norm(world,[x+5,y-3,z+24]),0);
    near(norm(local,back),0);
    near(norm(t,transform(R,t,[0,0,0])),0);
  }
});

test('shared scene parameters round-trip under a base path and reject invalid choices', () => {
  const base = 'https://example.com/blog/lab/kinematics/?scene=arm&mode=light&embed=1&elbow=1#old';
  for (const [scene,def] of Object.entries(SCENES)) {
    const values = Object.fromEntries(Object.entries(def.controls).map(([k,v]) =>
      [k, v.choices ? v.choices[1][0] : v.max]));
    const url = new URL(sceneUrl(base,scene,values,true));
    assert.equal(url.pathname,'/blog/lab/kinematics/');
    assert.equal(url.searchParams.get('mode'),'light');
    assert.equal(url.searchParams.has('embed'),false);
    assert.equal(url.searchParams.has('elbow'),scene === 'arm');
    assert.equal(url.hash,'');
    assert.deepEqual(readState(url.searchParams),{scene,values});
  }
  const bad = readState(new URLSearchParams('scene=__proto__&x=-2345&y=NaN&z=Infinity&elbow=4'));
  assert.deepEqual(bad,{scene:'arm',values:{x:-60,y:16,z:43,elbow:-1}});
});
