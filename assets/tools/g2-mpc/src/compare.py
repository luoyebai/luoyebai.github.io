"""Time complete g2_control calls for the transfer, with the same loop and settings.

Run the two independently compiled libraries in alternating order. Failures abort
the current trajectory. Never time a prefix as though it were a full rollout.
"""
import argparse
from pathlib import Path
import statistics as stats
from replay import CASES, MODES, controller, simulate, write_csv


def run():
    parser = argparse.ArgumentParser()
    parser.add_argument("classic", type=Path)
    parser.add_argument("portable", type=Path)
    parser.add_argument("--repeats", type=int, default=10)
    parser.add_argument("--output", type=Path, default=Path("timing.csv"))
    args = parser.parse_args()
    if args.classic.resolve() == args.portable.resolve() or args.repeats < 1:
        parser.error("provide different libraries and at least one repeat")
    libraries = [("classic", *controller(args.classic)), ("portable", *controller(args.portable))]
    case = next(c for c in CASES if c["key"] == "far")
    records = []
    for mode in MODES:
        for repeat in range(args.repeats + 1):
            for name, lib, buf in libraries[::1 if repeat % 2 else -1]:
                lib.g2_clear()
                record = dict(mode=mode, solver=name, repeat=repeat, ok=0, stop_at_k="",
                              max_iterations="", motion_rms_mm="", settled_mm="",
                              setup_plan_ms="", control_p50_us="", control_p99_us="", control_max_us="")
                try:
                    result, _, _, _, (plan_ms, times) = simulate(lib, buf, mode, case)
                except RuntimeError as exc:
                    if "solve failed at k=" not in str(exc):
                        raise
                    record["stop_at_k"] = int(str(exc).split("k=")[1].split(",")[0])
                    record["max_iterations"] = int(buf[113])
                else:
                    record.update(ok=1, max_iterations=result["max_iterations"],
                                  motion_rms_mm=result["motion_rms_mm"], settled_mm=result["settled_mm"],
                                  setup_plan_ms=plan_ms, control_p50_us=times[0],
                                  control_p99_us=times[1], control_max_us=times[2])
                finally:
                    lib.g2_clear()
                if repeat:  # Discard a full warm-up run per library and configuration.
                    records.append(record)
        for name, _, _ in libraries:
            rows = [r for r in records if r["mode"] == mode and r["solver"] == name]
            ok = [r for r in rows if r["ok"]]
            print(mode, name, f"{len(ok)}/{len(rows)}",
                  "stopped at", sorted(set(r["stop_at_k"] for r in rows if not r["ok"])))
            if ok:
                print("  median", {k: round(float(stats.median(r[k] for r in ok)), 5)
                                    for k in ("motion_rms_mm", "settled_mm", "setup_plan_ms",
                                              "control_p50_us", "control_p99_us")})
    args.output.parent.mkdir(exist_ok=True, parents=True)
    write_csv(args.output, records)


if __name__ == "__main__":
    run()
