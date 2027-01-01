"""Independent first-order optimality check for the single-step group QPs.

Uses MuJoCo's site Jacobians, not the solver's screw-axis implementation.
Reconstructs the normalised speed d from the command sent to the plant,
differentiates with respect to d (rather than the solver variable delta d)
and checks box feasibility + KKT stationarity at every sample.
"""
import argparse
from pathlib import Path

import mujoco as mj
import numpy as np

from replay import CASES, DT, META, MODES, ROOT, controller, init

RATE = np.r_[.32, .25, .48, .55, .55, .55, .38, .52, np.full(14, 1.2)]
STEP = DT * RATE
A = np.exp(-DT / .06)
L = .06 * (1 - A) / DT
BASE = np.arange(22) < 3
BP = np.where(BASE, 1 - L, 1 - A)
BS = np.where(BASE, 1 - A, 1.)
LOW, HIGH = np.array(META['limits'], dtype=float).T
LOW += .01
HIGH -= .01
LOW[:8] = [-.12, -.40, -.50, -.86, .26, -1.24, -.19, -.54]
HIGH[:8] = [.90, .40, .50, -.10, 1.59, .22, .19, .54]


def verify(lib, buf, case, mode):
    model = mj.MjModel.from_xml_path(str(ROOT / f'model/{mode}.xml'))
    data = mj.MjData(model)
    mj.mj_resetDataKeyframe(model, data, 0)
    off = META['offset'][mode]
    lib.g2_clear()
    if lib.g2_configure(1, 0, 0, 0, 0):
        raise RuntimeError('cannot configure partitioned QP')
    n = init(lib, buf, mode, case, 1)
    q = np.array(META['home'], dtype=float)
    v = np.zeros(22)
    cmd, previous = q.copy(), v.copy()
    jac = np.empty((12, model.nv))
    worst, active = 0., 0
    for k in range(n + round(1 / DT)):
        mj.mj_forward(model, data)
        q[off:], v[off:] = data.qpos, data.qvel
        for i, name in enumerate(('tcp_l', 'tcp_r')):
            block = jac[6*i:6*i+6]
            mj.mj_jacSite(model, data, block[:3], block[3:], model.site(name).id)
            block[3:] *= .22
        buf[:22], buf[22:44] = q, v
        lib.g2_target(k+1)
        target = buf[66:88].copy()
        if lib.g2_control(k):
            raise RuntimeError((case['key'], mode, k, buf[112:124]))
        ref_speed = (target-buf[66:88]) / STEP
        packet = buf[44:66].copy()
        d = np.where(BASE, packet / RATE, (packet-cmd) / STEP)
        p0 = np.where(BASE, q + L*DT*v, A*q + (1-A)*cmd)
        ep = (p0 + BP*STEP*d - target) / STEP
        es = np.where(BASE, A*v/RATE + BS*d - ref_speed, (packet-target)/STEP)
        grad = 3*BP*ep + .08*BS*es + 3*(d-ref_speed) + .5*(d-previous)
        for start, end in ((0, 3), (3, 8), (8, 15), (15, 22)):
            if start < off:
                continue
            ix = slice(start, end)
            J = jac[:, start-off:end-off]
            local = J @ (ep[ix]*STEP[ix])
            grad[ix] += BP[ix]*STEP[ix]*(J.T @ local)/.010**2
        lo = np.maximum(np.maximum(-1., previous-.1), (LOW-p0)/(STEP*BP))
        hi = np.minimum(np.minimum(1., previous+.1), (HIGH-p0)/(STEP*BP))
        # All prefixes of the fastest admissible brake must fit the command window.
        for m in range(1, 11):
            lo[3:] = np.maximum(lo[3:], ((LOW-cmd)/(STEP*m) - .05*(m-1))[3:])
            hi[3:] = np.minimum(hi[3:], ((HIGH-cmd)/(STEP*m) + .05*(m-1))[3:])
        assert np.all(d[off:] >= lo[off:]-1e-9) and np.all(d[off:] <= hi[off:]+1e-9)
        g, x = grad[off:], d[off:]
        lower, upper = x <= lo[off:]+1e-9, x >= hi[off:]-1e-9
        # Positive gradient allowed at a lower bound, negative at an upper bound.
        violation = np.where((lower & (g >= 0)) | (upper & (g <= 0)), 0., abs(g))
        worst = max(worst, np.max(violation))
        active += np.count_nonzero(lower | upper)
        assert worst < 1e-8, (mode, case['key'], k, worst)
        cmd, previous = packet, d
        data.ctrl[:] = packet[off:]
        mj.mj_step(model, data, nstep=round(DT/model.opt.timestep))
    return worst, active


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('library', type=Path)
    args = parser.parse_args()
    library, buffer = controller(args.library)
    checks = [verify(library, buffer, task, mode) for task in CASES for mode in MODES]
    library.g2_clear()
    maximum = max(v for v, _ in checks)
    hits = sum(count for _, count in checks)
    assert hits > 0
    print(f'{len(checks)} rollouts, {hits} active samples, worst KKT error {maximum:.3g}')
