"""Run the paired G2 benchmark. Only g2_control is inside the per-tick timer.

python src/paired.py g2ctrl.dll --output check/controllers.csv
"""
import argparse
from pathlib import Path
from statistics import median

import mujoco
import numpy as np

from replay import CASES, MODES, DEFAULTS, controller, simulate, write_csv


def experiments():
    for case in CASES:
        for mode in MODES:
            yield case, mode, 12, 1, DEFAULTS
        if case['key'] == 'far':
            # One change at a time for the article. QP uses its fixed next
            # sample and tuning, so only repeat it when the plant changes.
            yield case, 'mobile', 12, 2, DEFAULTS
            yield case, 'mobile', 1, 1, DEFAULTS
            yield case, 'mobile', 0, 1, DEFAULTS
            for mode in ('mobile', 'upper'):
                for weights in ((9., .08, .22, .5), (1., .2, 1., 8.), (3., .08, .22, 10.)):
                    yield case, mode, 12, 1, weights


def benchmark(lib, buf, repeats):
    fields = ('motion_rms_mm', 'ik_motion_rms_mm', 'at_goal_mm', 'settled_mm', 'peak_hand_mm',
              'span_peak_mm', 'base_path_mm', 'angle_rms_deg', 'min_joint_margin_rad',
              'peak_cmd_rate_fraction', 'peak_cmd_accel_fraction', 'slew_rms_pct',
              'limited_axis_samples', 'projected_axis_samples', 'max_qp_kkt')
    for case, mode, look, lag, weights in experiments():
        methods = ('mpc', 'qp') if look == 12 and weights == DEFAULTS else ('mpc',)
        metrics = {}
        times = {name: [] for name in methods}
        for repeat in range(repeats + 1):
            for name in methods[::1 if repeat % 2 else -1]:
                lib.g2_clear()
                result, _, _, _, (_, timing) = simulate(
                    lib, buf, mode, case, look=look, plant_lag=lag, method=name, weights=weights)
                record = {k: result[k] for k in ('case', 'mode', 'method', 'preview', 'lag',
                          'q_pos', 'q_aux', 'q_vel', 'r_slew', *fields)}
                if name in metrics:
                    # Tiny alignment-dependent rounding in native BLAS/SIMD reductions
                    # should not change a reported metric or a constraint count.
                    np.testing.assert_allclose([record[k] for k in fields],
                                               [metrics[name][k] for k in fields],
                                               atol=1e-8, rtol=1e-9, err_msg=f"{case['key']}/{mode}/{name}")

                metrics[name] = record
                if repeat:  # discard a complete warm-up for each method
                    times[name].append(timing)
                if name == 'qp':
                    assert result['max_qp_kkt'] < 1e-8 and not result['projected_axis_samples']
        if 'qp' in metrics:
            np.testing.assert_allclose(metrics['mpc']['ik_motion_rms_mm'],
                                       metrics['qp']['ik_motion_rms_mm'], atol=1e-9, rtol=1e-10)
        for name in methods:
            p50, p99, _ = map(median, zip(*times[name]))
            yield dict(**metrics[name], repeats=repeats, control_p50_us=p50, control_p99_us=p99)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('library', type=Path)
    parser.add_argument('--repeats', type=int, default=10)
    parser.add_argument('--output', type=Path, default=Path('check/controllers.csv'))
    args = parser.parse_args()
    if args.repeats < 1:
        parser.error('--repeats must be at least 1')
    print('MuJoCo', mujoco.__version__, 'NumPy', np.__version__)
    records = list(benchmark(*controller(args.library), args.repeats))
    for r in records:
        print(r['case'], r['mode'], r['method'], r['preview'], r['lag'],
              f"RMS {r['motion_rms_mm']:.4f} mm | median tick {r['control_p50_us']:.2f} us")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    write_csv(args.output, records)
