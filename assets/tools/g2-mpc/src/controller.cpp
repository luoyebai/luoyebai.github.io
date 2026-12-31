// G2 dual-TCP reference generator and sampled-data position controller.
// No robot transport. All coordinates are SI, rotations use world-frame errors.
#include <tinympc/tiny_api.hpp>
#include <Eigen/Geometry>
#include <Eigen/Cholesky>
#include <algorithm>
#include <array>
#include <cmath>
#include <memory>
#include <vector>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define G2API extern "C" EMSCRIPTEN_KEEPALIVE
#elif defined(_WIN32)
#define G2API extern "C" __declspec(dllexport)
#else
#define G2API extern "C"
#endif

namespace {
using namespace Eigen;
using Vec = VectorXd;
using Mat = MatrixXd;
using V3 = Vector3d;
using M3 = Matrix3d;
using RowM3 = Matrix<double, 3, 3, RowMajor>;
constexpr int D = 22, H = 12;             // 12 intervals, 13 state knots
constexpr double dt = .02, tau = .06;
constexpr double rotArm = .22;             // m of position error per radian
constexpr double dlimit = .10;            // normalised change in commanded speed
double io[1024] = {};
double clip(double x, double a, double b) { return std::clamp(x, a, b); }
struct Pose { V3 p; M3 R; };
using Pair = std::array<Pose,2>;
Pair start;
Vec home(D), low(D), high(D), servoLo(D), servoHi(D), rate(D), cost(D), cmd(D), speed(D);
V3 axis[D], center[D];
int offset, nmove, preview;
V3 delta;
double yaw;
std::vector<Vec> path;

Pair desired(int k) {
    const double t = clip(k/double(nmove),0.,1.);
    const double s = t*t*t*(10+t*(-15+6*t));
    M3 rot = AngleAxisd(yaw*s, V3::UnitZ()).toRotationMatrix();
    V3 origin = (start[0].p+start[1].p)*.5;
    Pair target;
    for(int i=0;i<2;++i)
        target[i]={origin+s*delta+rot*(start[i].p-origin), rot*start[i].R};
    return target;
}

// Space screw axes and TCP poses are exported at the initial pose from MuJoCo.
// Each rotation about anchor a is x -> R(x-a)+a. The two arms share the first 8 axes.
Pair fk(const Vec& q, Mat* J = nullptr) {
    Pair out;
    if(J) J->setZero(12,D);
    for(int hand=0; hand<2; ++hand) {
        M3 R=M3::Identity();
        V3 t=V3::Zero(), w[D], p[D];
        auto affects=[&](int j){return j<8 || (j-8)/7==hand;};
        for(int j=0;j<D;++j) {
            if(!affects(j)) continue;
            double a=q[j]-home[j];
            w[j]=R*axis[j]; p[j]=R*center[j]+t;
            if(j<2) t+=a*w[j];
            else {
                const M3 M=AngleAxisd(a,axis[j]).toRotationMatrix();
                t+=R*(center[j]-M*center[j]);
                R=R*M;
            }
        }
        out[hand]={R*start[hand].p+t, R*start[hand].R};
        if(J) for(int j=offset;j<D;++j) {
            if(!affects(j)) continue;
            if(j<2) J->block<3,1>(6*hand,j)=w[j];
            else {
                J->block<3,1>(6*hand,j)=w[j].cross(out[hand].p-p[j]);
                J->block<3,1>(6*hand+3,j)=rotArm*w[j];
            }
        }
    }
    return out;
}
Vec residual(const Pair& from, const Pair& to) {
    Vec e(12);
    for(int i=0;i<2;++i) {
        e.segment<3>(6*i)=to[i].p-from[i].p;
        AngleAxisd a(to[i].R*from[i].R.transpose());
        e.segment<3>(6*i+3)=rotArm*a.angle()*a.axis();
    }
    return e;
}

// Small bounded Gauss-Newton step. When a limit blocks a direction,
// fix that increment and re-solve on the remaining axes.
Vec boxStep(const Mat& A, const Vec& b, const Vec& q, const Vec& prev) {
    std::array<int,D> pinned{};
    Vec step=Vec::Zero(D);
    const Vec budget=.8*dt*rate;
    const Vec l=low.cwiseMax(prev-budget)-q, h=high.cwiseMin(prev+budget)-q;
    for(int pass=0;pass<3*D;++pass) {
        Mat M=A;
        Vec rhs=b-A*step;
        for(int i=offset;i<D;++i) if(pinned[i]) {
            M.row(i).setZero();M.col(i).setZero();M(i,i)=1.;rhs[i]=0.;
        }
        const Vec dir=M.ldlt().solve(rhs);
        int hit=-1; double alpha=1.;
        for(int i=offset;i<D;++i) if(!pinned[i] && std::abs(dir[i])>1.e-12) {
            const double t=((dir[i]>0?h[i]:l[i])-step[i])/dir[i];
            if(t<alpha) {alpha=std::max(0.,t);hit=i;}
        }
        step+=alpha*dir;
        if(hit>=0) {
            pinned[hit]=dir[hit]>0 ? 1 : -1;
            step[hit]=dir[hit]>0 ? h[hit] : l[hit];
            continue;
        }
        // A bound is releasable if its multiplier has the wrong sign.
        Vec g=A*step-b;
        int release=-1; double worst=1.e-10;
        for(int i=offset;i<D;++i) if(pinned[i]*g[i]>worst) {
            worst=pinned[i]*g[i];release=i;
        }
        if(release<0) break;
        pinned[release]=0;
    }
    return step;
}
double pitch(const Vec& q){return q[3]+q[4]+q[5];}
Vec solvePose(const Vec& prev, const Pair& target) {
    Vec q=prev;
    const double pitchCost=.65*.65, smooth=.038*.038, damp=.012*.012;
    auto penalty=[&](const Vec& x){
        return (cost.array()*(x-home).array().square()).sum()
             + smooth*(x-prev).squaredNorm()+pitchCost*pitch(x)*pitch(x);
    };
    for(int pass=0;pass<7;++pass) {
        Mat J;
        Vec e=residual(fk(q,&J),target);
        Mat A=J.transpose()*J;
        A.diagonal().array()+=cost.array()+smooth+damp;
        Vec b=J.transpose()*e - cost.cwiseProduct(q-home) - smooth*(q-prev);
        if(offset<=3) {
            A.block<3,3>(3,3).array()+=pitchCost;
            b.segment<3>(3).array()-=pitchCost*pitch(q);
        }
        Vec step=boxStep(A,b,q,prev);
        if(step.norm()<1.e-7) break;
        double old=e.squaredNorm()+penalty(q);
        bool moved=false;
        for(double l=1.;l>=.03125;l*=.5) {
            Vec x=q+l*step;
            if(residual(fk(x),target).squaredNorm()+penalty(x)<old) {
                q=x; moved=true; break;
            }
        }
        if(!moved)break;
    }
    return q;
}

// Each independent scalar servo gets its own warm start. Task coupling is in solvePose.
// In a controller cycle, only the first acceleration increment is applied.
struct Servo {
    TinySolver* s=nullptr;
    Servo(bool base,double response=tau) {
        double a=std::exp(-dt/response), l=response*(1.-a)/dt;
        Mat A(3,3),B(3,1),Q=Mat::Zero(3,3),R(1,1);
        if(base) {
            // [measured planar pose, measured velocity, last commanded velocity]
            A<<1,l,1-l, 0,a,1-a, 0,0,1;
            B<<1-l,1-a,1;
        } else {
            // [measured position, last commanded position, last command increment]
            A<<a,1-a,1-a, 0,1,1, 0,0,1;
            B<<1-a,1,1;
        }
        Q.diagonal()<<3.,.08,.22;
        R(0,0)=2.;
        tiny_setup(&s,A,B,Mat::Zero(3,1),Q,R,.5,3,1,H+1,0);
        s->settings->max_iter=400;
        s->settings->en_state_bound=1; s->settings->en_input_bound=1;
        tiny_set_bound_constraints(s,Mat::Constant(3,H+1,-1.e4),Mat::Constant(3,H+1,1.e4),
                                   Mat::Constant(1,H,-dlimit),Mat::Constant(1,H,dlimit));
        s->work->x_min.row(2).setConstant(-1.);
        s->work->x_max.row(2).setConstant(1.);
    }
    ~Servo(){
        if(s) {delete s->work; delete s->settings; delete s->cache; delete s->solution; delete s;}
    }
    Servo(const Servo&)=delete;
    Servo& operator=(const Servo&)=delete;
};
std::unique_ptr<Servo> servo[D];

void poseOut(const Pair& hands,int at) {
    for(int side=0;side<2;++side) {
        Map<V3>(io+at+3*side)=hands[side].p;
        Map<RowM3>(io+at+6+9*side)=hands[side].R;
    }
}
} // namespace

// The buffer stores either model data (before g2_init) or one cycle of I/O.
// ABI layout in runner.mjs. One instance per worker, no hardware I/O.
G2API double* g2_buffer() { return io; }
G2API int g2_init(int fixed, double dx,double dy,double dz,double angle,
                  double seconds,double travelCost,int lookahead) {
    if ((fixed!=0 && fixed!=3 && fixed!=8) || !(seconds>=1 && seconds<=15) ||
        !(travelCost>=.25 && travelCost<=8.) || !(std::abs(angle)<=.6) ||
        !(std::abs(dx)<=1. && std::abs(dy)<=.45 && std::abs(dz)<=.45)) return -1;
    delta=V3(dx,dy,dz); yaw=angle; offset=fixed;
    nmove=int(std::round(seconds/dt)); preview=std::clamp(lookahead,0,H);
    const double* p=io;
    home=Map<const Vec>(p,D); p+=D;
    for(auto& a:center){a=Map<const V3>(p);p+=3;}
    for(auto& a:axis){a=Map<const V3>(p);p+=3;}
    for(auto& t:start){t.p=Map<const V3>(p);p+=3;}
    for(auto& t:start){t.R=Map<const RowM3>(p);p+=9;}
    for(int j=0;j<D;++j) {low[j]=*p++ + .05; high[j]=*p++ - .05;}
    // Design limits for this numerical experiment, not firmware limits.
    low.head(8)<<-.12,-.40,-.50, -.82,.30,-1.20,-.15,-.50;
    high.head(8)<<.90,.40,.50, -.14,1.55,.18,.15,.50;
    // A wider inner-loop envelope leaves braking room at a planner limit.
    servoLo=low; servoHi=high;
    servoLo.tail(D-3).array()-=.04;
    servoHi.tail(D-3).array()+=.04;
    cost.setConstant(.004);
    cost.head(8)<<.040*travelCost,.040*travelCost,.034*travelCost,.020,.020,.020,.028,.016;
    cost=cost.array().square().matrix();
    rate.setConstant(1.20);
    rate.head(8)<<.32,.25,.48,.55,.55,.55,.38,.52;
    if((home.array()<low.array()).any() || (home.array()>high.array()).any())return -2;
    cmd=home;speed.setZero();
    path.clear();path.reserve(nmove+51+H);path.push_back(home);
    for(int k=1;k<=nmove+50+H;++k) {
        Vec next=solvePose(path.back(),desired(k));
        if(!next.allFinite())return -3;
        path.push_back(next);
    }
    for(int j=0;j<D;++j) {
        servo[j].reset();
        if(j>=offset)servo[j]=std::make_unique<Servo>(j<3);
    }
    std::fill(io,io+1024,0.);
    Map<Vec>(io,D)=home;
    Map<Vec>(io+44,D)=home;
    return nmove;
}

// The benchmark always uses 400. The interactive lab can explicitly request
// a longer ADMM run for harder ablations. Neither tolerance changes.
G2API int g2_iteration_limit(int iterations) {
    if(path.empty() || (iterations!=400 && iterations!=4000))return -1;
    for(int j=offset;j<D;++j)servo[j]->s->settings->max_iter=iterations;
    return 0;
}

// Optional offline identification experiment: initialise before k=0.
G2API int g2_lags() {
    if(path.empty()) return -1;
    for(int j=offset;j<D;++j) if(!(io[200+j] >= .005 && io[200+j] <= 1.))return -2;
    for(int j=offset;j<D;++j) servo[j]=std::make_unique<Servo>(j<3,io[200+j]);
    return 0;
}
G2API int g2_target(int k) {
    if(path.empty() || k<0) return -1;
    const Vec& ref=path[std::min(int(path.size())-1,k)];
    Map<Vec>(io+66,D)=ref;
    poseOut(desired(k),88);
    poseOut(fk(ref),128);
    return 0;
}
G2API int g2_control(int k) {
    if(g2_target(k)!=0)return -1;
    const Map<const Vec> q(io,D), v(io+D,D);
    if(!q.allFinite() || !v.allFinite())return -2;
    Vec next=cmd, newSpeed=speed;
    int failed=0, maxIter=0, limited=0, interventions=0, single=0;
    io[121]=-1.;  // First failed axis, in the common 22-axis order.
    double maxU=0, maxRate=0, pri=0, dual=0;
    for(int j=offset;j<D;++j) {
        const bool base=j<3;
        TinySolver* s=servo[j]->s;
        const double scale=dt*rate[j];
        auto ref=[&](int i){return path[std::clamp(i,0,int(path.size())-1)][j];};
        // Shift the local origin at each solve. Positions in units of one speed-limited step.
        const double origin=ref(k+preview);
        tinyVector x(3);
        x<<(q[j]-origin)/scale,base?v[j]/rate[j]:(cmd[j]-origin)/scale,speed[j];
        tiny_set_x0(s,x);
        for(int i=0;i<=H;++i) {
            const int l=k+std::min(i,preview);
            double pos=(ref(l)-origin)/scale;
            double d=(preview==0 || i>preview)?0.:(ref(l)-ref(l-1))/scale;
            s->work->Xref.col(i)<<pos,base?d:pos,d;
        }
        // Constrain joint position commands and the predicted position.
        // Make the measured x0 admissible even after a tracking disturbance.
        double lo=(servoLo[j]-origin)/scale, hi=(servoHi[j]-origin)/scale;
        for(int row=0;row<(base?1:2);++row) {
            s->work->x_min.row(row).setConstant(lo);
            s->work->x_max.row(row).setConstant(hi);
        }
        s->work->x_min(0,0)=std::min(lo,x[0]);
        s->work->x_max(0,0)=std::max(hi,x[0]);
        const int status=tiny_solve(s);
        const int it=s->solution->iter;
        maxIter=std::max(maxIter,it);
        if(status==0 && it==1)++single;
        auto w=s->work;
        pri=std::max({pri,w->primal_residual_input,w->primal_residual_state});
        dual=std::max({dual,w->dual_residual_input,w->dual_residual_state});
        double a=s->solution->u(0,0);
        if(status!=0 || !s->solution->solved || !std::isfinite(a)) {
            if(!failed)io[121]=j;
            ++failed;
            a=clip(-speed[j],-dlimit,dlimit);
        }
        double request=speed[j]+a;
        double d=clip(speed[j]+clip(a,-dlimit,dlimit),-1.,1.);
        if(!base) d=clip(d,(servoLo[j]-cmd[j])/scale,(servoHi[j]-cmd[j])/scale);
        if(std::abs(request-d)>1.e-8)++interventions;
        if(std::abs(d)>=.9999 || std::abs(d-speed[j])>=dlimit-1.e-5)++limited;
        maxU=std::max(maxU,std::abs(d-speed[j]));
        maxRate=std::max(maxRate,std::abs(d));
        newSpeed[j]=d;
        next[j]=base ? rate[j]*d : cmd[j]+scale*d;
    }
    // A coupled task must not continue with a missing axis. The simulator
    // discards this candidate vector and aborts the experiment on any failure.
    if(!failed){cmd=next;speed=newSpeed;}
    Map<Vec>(io+44,D)=cmd;
    io[112]=failed;io[113]=maxIter;io[114]=limited;io[115]=interventions;
    io[116]=maxU;io[117]=maxRate;io[118]=pri;io[119]=dual;io[120]=single;
    Map<Vec>(io+160,D)=speed;
    return failed;
}
G2API void g2_clear() {
    for(auto& s:servo)s.reset();
    path.clear();
}
