// Positions in metres, yaw in radians. The visual gates and physics use
// the same coordinates. A checkpoint requires the simulated body to enter.
export const TRACKS = {
  walk:   {id:'walk',   title:'穿光环', width:0, edge:0},
  narrow: {id:'narrow', title:'窄沟', width:.12, edge:3.2, cue:1.25, takeover:.4, duration:.9},
  wide:   {id:'wide',   title:'宽沟', width:.30, edge:3.2, cue:.92, takeover:.3, duration:1.05},
};
export const GATES = [[2,0],[4.3,-1.15],[6.3,.7],[4.7,2.7],[1.65,2.25]];
export const RADIUS = .65;
const clamp = (x,min,max) => Math.max(min,Math.min(max,x));
export function heading(pos) {
  const w = pos[3], x = pos[4], y = pos[5], z = pos[6];
  return Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z));
}

export function relative(pos,goal) {
  const dx = goal[0]-pos[0], dy = goal[1]-pos[1];
  const angle = Math.atan2(dy,dx)-heading(pos);
  return { distance:Math.hypot(dx,dy), angle:Math.atan2(Math.sin(angle),Math.cos(angle)) };
}

export class Run {
  constructor(engine,track,auto=false) {
    engine.reset();
    this.engine = engine;
    this.track = track;
    this.auto = auto;
    this.gates = 0;
    this.armed = false;
    this.launch = null;
    this.command = [0,0,0];
    this.result = '';
    this.driving = false;
    this.actor = 'walk';
    this.speed = 0;
  }
  get distance() { return this.track.edge - this.engine.data.qpos[0]; }
  get inZone() {
    return !!this.track.width && this.distance <= this.track.cue && this.distance >= this.track.takeover;
  }
  get slow() { return this.track.width && !this.auto && this.distance < this.track.cue+.25 && this.distance > -.65; }
  input(command) {
    if (this.track.width || !command.every(Number.isFinite)) return;
    this.command = command.map(n=>clamp(n,-1,1));
    if (this.command.some(Boolean)) {
      this.auto = false;
      this.driving = true;
    }
  }
  arm() {
    if (this.inZone) this.armed = true;
    return this.armed;
  }
  async tick() {
    const {track,engine} = this;
    if (this.result) return;
    if (!track.width && !this.driving && !this.auto) return;
    let command;
    const q = engine.data.qpos;
    if (track.width) {
      // Walking actor controls the run-up; the player requests a takeover.
      // The jump network receives measured terrain and the shared action
      // history. It alone decides how to push off, with no impulse or warp.
      if (this.auto) this.arm();
      if (this.armed && this.launch === null && this.distance <= track.takeover) this.launch = engine.time;
      const age = this.launch === null ? -1 : engine.time-this.launch;
      const useJump = age >= 0 && age < track.duration;
      this.actor = useJump ? track.id : 'walk';
      const speed = age < 0 ? .98 : clamp((age-track.duration)/.46,0,1);
      command = useJump ? [1,0,0] : [speed,0,clamp(-2*heading(q),-1.25,1.25)];
    } else if (this.auto) {
      const {angle} = relative(q,GATES[this.gates]);
      command = [1.08*Math.max(.12,Math.cos(angle)),0,clamp(3*angle,-1.35,1.35)];
    } else {
      const [advance,yaw,strafe] = this.command;
      command = [advance*(advance>=0?1.15:.65),strafe*.55,yaw*1.4];
    }
    const next = await engine.advance(command, this.actor !== 'walk');
    const vel = engine.data.qvel;
    this.speed = .82*this.speed+.18*Math.hypot(vel[0],vel[1]);
    const upright = 1-2*(next[4]**2+next[5]**2);
    if (!next.every(Number.isFinite) || next[2] < .095 || upright < .28) this.result = 'fall';
    else if (track.width) {
      if (next[0] > track.edge + track.width + .65 && next[2]>.21 && upright>.82) this.result = 'clear';
      else if (engine.time>8) this.result = 'stuck';
    } else if (Math.abs(next[0]-3)>8.6 || Math.abs(next[1]-1)>7.6) {
      this.result = 'outside';
    } else if (relative(next,GATES[this.gates]).distance<=RADIUS) {
      this.gates++;
      if (this.gates===GATES.length) this.result = 'finish';
    }
  }

  snapshot() {
    const {track,actor,auto,armed,gates,result,speed} = this;
    const pos = this.engine.data.qpos.slice();
    return {id:track.id,pos,actor,auto,armed,gates,result,speed,
      time:this.engine.time,zone:this.inZone,launch:this.launch,slow:!!this.slow};
  }
}
