// UR5e task-space demonstration. No hardware controller or I/O.
// Build with tools/compile-ur5e.py and luoyebai/TinyMPC-portable.
#include <tinympc/tiny_api.hpp>
#include <emscripten/emscripten.h>
#include <algorithm>
#include <cmath>

namespace {
using Mat = Eigen::MatrixXd;
constexpr int H = 15;             // 15 future inputs at 20 ms
constexpr int MaxSteps = 500;     // longest route is 10 s
constexpr double h = .2;          // simulation time in 0.1 s units
double path[MaxSteps + 1][3];
double trace[MaxSteps + 1][3];

struct Tracker {
    TinySolver* solver = nullptr;
    Tracker(double limit) {
        // State [position in cm, velocity in cm per 0.1 s].
        // Input is acceleration in cm per (0.1 s)^2.
        Mat A(2,2), B(2,1), Q = Mat::Zero(2,2), R(1,1);
        A << 1,h,0,1;
        B << .5*h*h,h;
        Q.diagonal() << 1.,.08;
        R(0,0) = .18;
        tiny_setup(&solver,A,B,Mat::Zero(2,1),Q,R,.5,2,1,H+1,0);
        solver->settings->max_iter = 1500;
        solver->settings->en_state_bound = 1;
        solver->settings->en_input_bound = 1;
        tiny_set_bound_constraints(solver,Mat::Constant(2,H+1,-1.e5),Mat::Constant(2,H+1,1.e5),
                                    Mat::Constant(1,H,-limit),Mat::Constant(1,H,limit));
    }
    Tracker(const Tracker&) = delete;
    ~Tracker() {
        delete solver->work;
        delete solver->settings;
        delete solver->cache;
        delete solver->solution;
        delete solver;
    }
};
}

extern "C" {
EMSCRIPTEN_KEEPALIVE double* route_buffer() { return &path[0][0]; }
EMSCRIPTEN_KEEPALIVE double* trace_buffer() { return &trace[0][0]; }

// Each axis gets a fresh warm start. Only the first bounded input is applied
// before the next optimization. Never replace a failed solve with an ideal arm.
EMSCRIPTEN_KEEPALIVE int track_route(int steps, int preview, double acceleration) {
    if (steps < 1 || steps > MaxSteps || (preview != 0 && preview != 1) ||
        !(acceleration >= 50 && acceleration <= 600)) return -1;
    for (int j=0; j<=steps; ++j) for (double p : path[j])
        if (!(std::abs(p) <= 200)) return -2;
    const double limit = .01*acceleration;
    int worst = 0;
    for (int axis=0; axis<3; ++axis) {
        Tracker tracker(limit);
        TinySolver* s = tracker.solver;
        tinyVector state(2);
        state << path[0][axis],0;
        trace[0][axis] = state[0];
        for (int k=0; k<steps; ++k) {
            tiny_set_x0(s,state);
            for (int j=0; j<=H; ++j) {
                const int r = preview ? std::min(steps,k+j) : k;
                s->work->Xref.col(j) << path[r][axis],0.;
            }
            if (tiny_solve(s) != 0 || !s->solution->solved) return -3;
            worst = std::max(worst,s->solution->iter);
            const double u = s->solution->u(0,0);
            if (!std::isfinite(u)) return -4;
            const double a = std::clamp(u,-limit,limit);
            state[0] += h*state[1] + .5*h*h*a;
            state[1] += h*a;
            trace[k+1][axis] = state[0];
        }
    }
    return worst;
}
}
