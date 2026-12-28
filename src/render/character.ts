// الرجل: يختار ثمرة، ويمد يده إليها، ويقطفها، ثم يلوّح ويرمي ويتابع بجسمه.
// مسار الثمرة هو الأصل، واليد تتبعه بالضبط، فلا تنفصل عنها ثمرة ولا تقفز إليها. والجسم يُحسب ليبلغ بها هدفها.
import * as THREE from 'three';
import { CAMERA, THROW, THROWERS } from '../config';
import { FRUITS } from '../core/fruits';
import { clamp, lerp, rad, smooth, type V3 } from '../core/math';
import type { ThrowPlan } from '../core/sim';
import { handRadius } from './fruit';
import type { Blobs } from './fx';
import { BODY, body, BODY_LAG, HOLD, mirror, STILL, STYLES, type Grip, type Hands } from './motion';
import { hermite, newHand, Pose, Rig, Track, type HandPose, type ManData, type Side } from './rig';

const GRAB = -THROW.grab;
const REVEAL = -THROW.reveal;
const WIND = -0.28; // أقصى التلويح، ثم التسارع إلى الانطلاق
const FOLLOW = 0.26;
const END = 1.0; // اكتمال العودة إلى الوقوف
const START = -THROW.lead;
/** نصيب نصف القطر من حجم الطيران لحظة الانطلاق، كما في growth. */
const LAUNCH = 0.62;
/** ابتعاد اليسرى عن الثمرة الكبيرة حتى لحظة الانطلاق. */
const LEAVE = new THREE.Vector3(0.3, -0.26, -0.04);

type Vec = THREE.Vector3;
const vec = (a: readonly number[], k = 1) => new THREE.Vector3(a[0] * k, a[1] * k, a[2] * k);
const minJerk = (u: number) => {
  u = clamp(u, 0, 1);
  return u * u * u * (10 - 15 * u + 6 * u * u);
};

/** ثلاثة اتجاهات متتالية في مصفوفة واحدة: الراحة، والأصابع، والمرفق. */
const flat = (g: Grip) => [...g.n, ...g.f, ...g.e];

interface Action {
  plan: ThrowPlan;
  clock: number; // زمن الحركة نسبةً إلى الانطلاق. يتباطأ إن تأخر الرمي، ولا يرجع
  two: boolean;
  low: boolean;
  slot: Vec;
  r0: number; // نصف القطر على الغصن
  body: Track;
  path: Track;
  wind: Vec;
  release: Vec;
  v0: Vec;
  grips: Record<Side, Track>;
  follow: Record<Side, Vec>;
  free: Track; // الذراع اليسرى حين لا تمسك
  stride: number;
  dropped: boolean; // أُلغيت الرمية وفي يده ثمرة
  over: number; // لحظة الإلغاء
}

const tmp = Array.from({ length: 8 }, () => new THREE.Vector3());
const num: number[] = [];

export class Man {
  readonly group = new THREE.Group();
  readonly rig: Rig;
  /** مركز الثمرة الممسوكة في المشهد. */
  readonly held = new THREE.Vector3();
  private readonly pose = new Pose();
  private readonly lids: THREE.Object3D | null;
  private readonly scale: number;
  private readonly inv = new THREE.Matrix4();
  private readonly look = new THREE.Vector3(0, 1.2, 0);
  private readonly lookTarget = new THREE.Vector3(0, 1.2, 0);
  private readonly seed: number;
  private act: Action | null = null;
  private last: Action | null = null;
  private lookUntil = 0;
  private lookAt = new THREE.Vector3(0, 1.1, 0);
  private blinkAt = 1;
  private readonly armLength: number;
  private react = { kind: '' as '' | 'good' | 'wrong', at: -9 };

  constructor(readonly index: number, model: THREE.Object3D, data: ManData) {
    const c = THROWERS[index];
    this.scale = data.height / 1.75;
    this.seed = index * 2.17 + 0.4;
    this.group.add(model);
    this.group.position.set(c.x, 0, c.z);
    // يواجه اللاعب، مع بقاء شيء من الانفتاح كما في الصورة
    this.group.rotation.y = Math.atan2(-c.x, -c.z) * 0.8;
    this.group.updateMatrixWorld(true);
    this.inv.copy(this.group.matrixWorld).invert();
    this.rig = new Rig(data, model);
    const { upperArmR, foreArmR, handR } = this.rig.rest;
    this.armLength = upperArmR.distanceTo(foreArmR) + foreArmR.distanceTo(handR) + 0.025;
    this.lids = model.getObjectByName('lids') ?? null;
    if (this.lids) this.lids.visible = false;
    this.blinkAt = 1 + index * 1.3;
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
    });
  }

  private local(p: V3, out = new THREE.Vector3()): Vec {
    return out.set(p.x, p.y, p.z).applyMatrix4(this.inv);
  }

  /** يبدأ دورة رمي جديدة. slot مركز الثمرة الحية في المشهد. */
  begin(plan: ThrowPlan, slot: V3) {
    const s = STYLES[plan.style];
    const two = FRUITS[plan.kind].source === 'ground';
    const h: Hands = two ? s.two : s.one;
    const hold = two ? HOLD.two : HOLD.one;
    const k = this.scale;
    const at = this.local(slot);
    const low = at.y < 0.7;
    const r0 = handRadius(plan.kind, plan.radius);
    const release = this.local(plan.start);
    const wind = vec(h.wind, k);
    const holdAt = vec(hold.at, k);
    const grab = this.grabGrip(at, low, two);

    // الثمرة: شدّة خفيفة ثم قطف، ثم إلى الصدر، ثم إلى أقصى التلويح
    const tug = low ? at.clone().add(tmp[0].set(0, 0.03, 0.01)) : at.clone().add(tmp[0].set(0.01, -0.05, 0.035));
    const lift = at.clone().lerp(holdAt, 0.55);
    if (low) lift.set(lerp(at.x, holdAt.x, 0.4), lerp(at.y, holdAt.y, 0.45), Math.max(at.z, holdAt.z) + 0.1);
    else lift.z = Math.max(lift.z, 0.3);
    const p = (v: Vec) => [v.x, v.y, v.z];
    const path = new Track([GRAB, GRAB + 0.16, -0.93, -0.7, -0.48, WIND], [p(at), p(tug), p(lift), p(holdAt), p(vec(h.mid, k)), p(wind)]);

    const reach = this.reach(at, r0, low, two, grab);
    const track = new Track(
      [START + 0.03, GRAB - 0.1, GRAB + 0.15, -0.72, WIND - 0.02, 0, 0.22, END - 0.04],
      [STILL, reach, low ? reach : reach.map((x, i) => (BODY[i].startsWith('heel') ? x * 0.7 : x)), HOLD.body, s.wind, s.release, s.follow, STILL],
      BODY_LAG,
    );
    const steps = [GRAB, GRAB + 0.18, -0.7, WIND, 0, 0.2];
    const gripTrack = (g: Grip, f: (x: Grip) => Grip) => new Track(steps, [g, g, f(hold.grip), f(h.grips.wind), f(h.grips.release), f(h.grips.follow)].map(flat));
    const same = (x: Grip) => x;
    const follow = vec(h.follow, k);
    this.last = this.act && this.act.clock > -0.2 ? this.act : null;
    this.act = {
      plan,
      clock: START,
      two,
      low,
      slot: at,
      r0,
      body: track,
      path,
      wind,
      release,
      v0: new THREE.Vector3(0, 0.6, 2.4),
      grips: { R: gripTrack(grab.R, same), L: gripTrack(grab.L, mirror) },
      follow: { R: follow, L: follow.clone().add(tmp[0].set(0.26, 0, 0)) },
      free: new Track(
        [START + 0.1, GRAB, -0.7, WIND - 0.06, -0.04, 0.24, END - 0.1],
        [
          [0.1, -0.64, 0.04, 0],
          low ? [0.02, -0.42, 0.16, 1] : [0.17, -0.54, 0.1, 0.8],
          [0.02, -0.46, 0.27, 0.7],
          [...s.free.wind, 1],
          [...s.free.release, 1],
          [...s.free.follow, 0.8],
          [0.1, -0.64, 0.04, 0],
        ],
      ),
      stride: s.stride * (two ? 0.6 : 1) * (this.index === 2 ? 0.7 : 1),
      dropped: false,
      over: 0,
    };
  }

  /** وقفة الكفين عند الثمرة: من تحتها على الغصن، ومن جانبيها على الأرض. */
  private grabGrip(at: Vec, low: boolean, two: boolean): Record<Side, Grip> {
    if (low) {
      const g: Grip = { n: [0.95, 0.12, 0.2], f: [0.1, -0.72, 0.68], e: [-0.85, 0.35, -0.4] };
      return { R: g, L: mirror(g) };
    }
    const from = this.rig.rest.upperArmR;
    const d = tmp[1].copy(at).sub(from).normalize();
    // الكف تحت الثمرة وخلفها قليلاً، والأصابع صاعدة حولها
    const n = tmp[2].set(d.x * 0.25, 0.8, d.z * 0.4 - 0.18).normalize();
    const f = tmp[3].copy(d).multiplyScalar(0.6).add(tmp[4].set(-0.1, 0.35, 0.5));
    const g: Grip = { n: [n.x, n.y, n.z], f: [f.x, f.y, f.z], e: [-0.75, -0.6, 0.15] };
    return { R: g, L: two ? mirror(g) : g };
  }

  /** أقل انحناء أو شدّ يبلغ به الكف الثمرة. */
  private reach(at: Vec, r: number, low: boolean, two: boolean, grab: Record<Side, Grip>): number[] {
    const old = this.index === 2;
    const angle = Math.atan2(at.x + (low ? 0 : 0.1), at.z + (low ? 0.2 : 0.35));
    const make = (k: number): number[] => {
      if (low) {
        const yaw = clamp(angle, -1.1, 0.8) * 57.3 * Math.min(1, 0.5 + k * 0.5);
        return body({
          sx: clamp(at.x * 0.3, -0.17, 0.12) * k,
          sy: -(old ? 0.33 : 0.42) * k,
          sz: -0.13 * k,
          hx: (old ? 44 : 33) * k,
          hy: yaw * 0.3,
          tx: (old ? 40 : 38) * k,
          ty: yaw * 0.42,
          tz: clamp(-at.x * 14, -9, 11) * k,
          heelR: 24 * k,
          heelL: 9 * k,
        });
      }
      const yaw = clamp(angle, -1, 0.5) * 57.3;
      return body({
        sx: at.x * 0.13 + 0.03 * k,
        sy: 0.05 * k,
        sz: 0.03,
        hy: yaw * 0.24,
        tx: -5 * k + 2,
        ty: yaw * 0.26,
        tz: -10 * k,
        heelL: 24 * k,
        heelR: 28 * k,
        shrug: 0.7 * k,
      });
    };
    const p = this.pose;
    const try1 = (k: number) => {
      const b = make(k);
      this.setBody(p, b);
      this.rig.solveTorso(p);
      let worst = -9;
      for (const s of (two ? ['L', 'R'] : ['R']) as Side[]) {
        const h = p[s];
        this.toGrip(h, flat(grab[s]));
        h.palm.copy(at).addScaledVector(h.normal, -r);
        this.rig.solveArm(s, h, p.shrug);
        worst = Math.max(worst, this.rig.miss[s]);
      }
      return { b, worst };
    };
    let best = try1(low ? 0.45 : 0);
    for (let k = low ? 0.5 : 0.08; best.worst > -0.025 && k <= 1.2; k += 0.07) best = try1(k);
    return best.b;
  }

  private setBody(p: Pose, b: number[]) {
    p.shift.set(b[0], b[1], b[2]);
    p.hips.set(b[3], b[4], b[5]);
    p.torso.set(b[6], b[7], b[8]);
    p.heel.L = b[9];
    p.heel.R = b[10];
    p.shrug = b[11];
  }

  private toGrip(h: HandPose, g: number[]) {
    h.normal.set(g[0], g[1], g[2]).normalize();
    h.fingers.set(g[3], g[4], g[5]);
    h.fingers.addScaledVector(h.normal, -h.fingers.dot(h.normal)).normalize();
    h.pole.set(g[6], g[7], g[8]).normalize();
  }

  /** نصف قطر الثمرة في اليد: يكبر قليلاً أثناء التلويح، فيتصل بحجمها عند الانطلاق. */
  static radius(plan: ThrowPlan, clock: number): number {
    return lerp(handRadius(plan.kind, plan.radius), plan.radius * LAUNCH, smooth((clock - REVEAL + 0.1) / (-REVEAL + 0.1)));
  }

  get action(): Readonly<Action> | null {
    return this.act;
  }

  /** ألغيت الرمية: يرخي ذراعيه. ما في يده يذوب، ويتولى ذلك صاحب المشهد. */
  cancel(plan: ThrowPlan, time: number) {
    if (this.act?.plan !== plan) return;
    this.act.dropped = true;
    this.act.over = time;
  }

  /** جولة جديدة: يترك ما كان فيه. */
  reset() {
    this.act = this.last = null;
  }

  reaction(kind: 'good' | 'wrong', time: number) {
    this.react = { kind, at: time };
  }

  private advance(a: Action, time: number, dt: number) {
    const p = a.plan;
    if (a.dropped) {
      a.clock += dt * 0.4;
      return;
    }
    if (p.state === 'released' || a.clock >= 0) {
      a.clock += dt;
      return;
    }
    // يصل إلى القطف والرمي في موعديهما ولو تأخرا، بتغيير السرعة لا بالقفز
    const [goal, at] = p.state === 'planned' ? [GRAB, p.grabAt] : [0, p.releaseAt];
    const left = at - (time - dt);
    a.clock = left <= dt ? goal : Math.min(goal, a.clock + (dt * (goal - a.clock)) / left);
  }

  /** time زمن المشهد، وsimTime زمن الجولة الذي تُقاس به مواعيد الرمي. */
  update(time: number, simTime: number, dt: number, calm: boolean, fruitAt: V3 | null) {
    const { rig, pose, act, last } = this;
    if (last) this.advance(last, simTime, dt);
    if (act) this.advance(act, simTime, dt);
    if (last && last.clock > END) this.last = null;
    if (act && (act.clock > END || (act.dropped && time - act.over > 0.75))) this.act = null;

    // الجسم: وقوف حي تضاف إليه الحركة
    const b = this.idle(time, calm);
    const wAct = act ? (last ? smooth((act.clock - START) / 0.6) : 1) * (act.dropped ? 1 - smooth((time - act.over) / 0.7) : 1) : 0;
    const wLast = last ? 1 - (act ? smooth((act.clock - START) / 0.6) : 0) : 0;
    if (last && wLast > 0) last.body.at(last.clock, num).forEach((x, i) => (b[i] += x * wLast));
    if (act && wAct > 0) act.body.at(act.clock, num).forEach((x, i) => (b[i] += x * wAct));
    this.setBody(pose, b);
    pose.foot.L.set(0, 0, 0);
    for (const [a, w] of [[last, wLast], [act, wAct]] as const) if (a && w > 0) this.step(a, w);
    rig.solveTorso(pose);

    for (const s of ['L', 'R'] as Side[]) {
      rig.hang(s, pose[s]);
      this.idleHand(pose[s], s, time, calm);
      if (last && wLast > 0) this.blend(pose[s], this.hand(last, s), wLast);
      if (act && wAct > 0) this.blend(pose[s], this.hand(act, s), wAct);
    }
    this.face(time, dt, act, fruitAt);
    this.gesture(time);
    rig.solve(pose);
    rig.apply();

    if (act && act.clock >= GRAB) {
      // الثمرة ملتصقة بالراحة كما حُلّت فعلاً، لا كما طُلبت
      const want = pose.R.palm;
      const got = rig.palm('R', tmp[0]);
      this.fruit(act, tmp[1]).add(got).sub(want);
      this.held.copy(tmp[1]).applyMatrix4(this.group.matrixWorld);
    }
    if (this.lids) {
      if (time > this.blinkAt + 0.13) this.blinkAt = time + 2.2 + 3 * Math.abs(Math.sin(time * 7.3 + this.seed));
      this.lids.visible = time > this.blinkAt;
    }
  }

  /** مركز الثمرة من القطف إلى الانطلاق، في فضاء الرجل. */
  private fruit(a: Action, out: Vec): Vec {
    const t = Math.min(0, a.clock);
    if (a.plan.arc) {
      // سرعة اليد عند الانطلاق هي سرعة الثمرة نفسها، فلا انقطاع في الحركة
      const v = a.plan.arc.v0;
      a.v0.set(v.x, v.y, v.z).transformDirection(this.inv).multiplyScalar(Math.hypot(v.x, v.y, v.z));
    }
    if (t <= WIND) {
      a.path.at(t, num);
      return this.within(a, out.set(num[0], num[1], num[2]), smooth((t - GRAB) / 0.3));
    }
    const u = (t - WIND) / -WIND;
    const h = -WIND;
    const { wind: w, release: r, v0: v } = a;
    out.set(hermite(w.x, r.x, 0, v.x, h, u), hermite(w.y, r.y, 0, v.y, h, u), hermite(w.z, r.z, 0, v.z, h, u));
    // قوس حول الكتف: يعلو في الرمية العالية، ويهبط في السفلية
    const bow = 16 * u * u * (1 - u) * (1 - u);
    if (a.plan.style === 0) out.y += 0.07 * bow;
    else if (a.plan.style === 1) out.x -= 0.09 * bow;
    else out.y -= 0.08 * bow;
    return this.within(a, out, 1 - smooth(u * 1.6));
  }

  /** يُبقي الثمرة في متناول الذراعين أثناء نهوض الجسم، فلا تنفصل عنها يد. */
  private within(a: Action, p: Vec, w: number): Vec {
    const r = Man.radius(a.plan, a.clock);
    let over = 0;
    for (const s of (a.two ? ['L', 'R'] : ['R']) as Side[]) {
      const S = this.rig.shoulder(s, tmp[2]);
      const side = a.two ? (s === 'L' ? r * 0.8 : -r * 0.8) : 0;
      over = Math.max(over, Math.hypot(p.x + side - S.x, p.y - r * 0.4 - S.y, p.z - S.z) - this.armLength);
    }
    if (over > 0 && w > 0) p.addScaledVector(tmp[3].copy(this.rig.pos.chest).add(tmp[2].set(0, 0.05, 0.1)).sub(p).normalize(), over * 1.12 * w);
    return p;
  }

  /** ظلان ناعمان تحت القدمين، يثبتان الرجل على الأرض ولو أُطفئت الظلال. */
  shade(blobs: Blobs, strength: number) {
    for (const s of ['L', 'R'] as Side[]) {
      const f = tmp[0].copy(this.rig.pos[`foot${s}`]).applyMatrix4(this.group.matrixWorld);
      blobs.put(f.x + 0.03, f.z + 0.09, 0.17, Math.max(0, f.y - 0.1) * 2, strength);
    }
    const p = tmp[0].copy(this.rig.pos.pelvis).applyMatrix4(this.group.matrixWorld);
    blobs.put(p.x + 0.05, p.z + 0.08, 0.42, 0.4, strength * 0.7);
  }

  private readonly h1 = newHand();

  /** وقفة إحدى اليدين من بداية الحركة إلى نهايتها. */
  private hand(a: Action, s: Side): HandPose {
    const out = this.h1;
    const t = a.clock;
    const { rig } = this;
    rig.hang(s, out);
    if (s === 'L' && !a.two) {
      a.free.at(t, num);
      const w = num[3];
      const p = rig.shoulder('L', tmp[5]).add(tmp[6].set(num[0], num[1], num[2]).multiplyScalar(this.scale));
      out.palm.lerp(p, w);
      const fwd = clamp(num[2] / 0.5, 0, 1);
      out.fingers.lerp(tmp[6].set(-0.05, -0.75 + 0.9 * fwd, 0.35 + 0.65 * fwd), w).normalize();
      out.normal.lerp(tmp[6].set(-0.7 + 0.45 * fwd, -0.25 - 0.7 * fwd, 0.1), w).normalize();
      out.pole.lerp(tmp[6].set(0.75, -0.55, -0.35), w).normalize();
      out.curl = 0.12;
      return out;
    }
    const track = a.grips[s];
    if (t < GRAB) {
      // اليد إلى الثمرة: قوس من الجنب إلى الأمام، وتصل قبيل القطف
      const t0 = START + 0.22;
      const u = minJerk((t - t0) / (GRAB - 0.03 - t0));
      track.at(GRAB, num);
      const g = newHand();
      this.toGrip(g, num);
      const goal = tmp[5].copy(a.slot).addScaledVector(g.normal, -a.r0);
      const side = s === 'L' ? 1 : -1;
      const c1 = tmp[6].copy(out.palm).add(tmp[7].set(side * 0.1, 0.12, 0.2));
      const c2 = tmp[4].copy(goal).addScaledVector(g.normal, -0.1).add(a.low ? tmp[7].set(side * 0.08, 0.14, 0.02) : tmp[7].set(0, -0.05, 0.05));
      const m = 1 - u;
      out.palm
        .multiplyScalar(m * m * m)
        .addScaledVector(c1, 3 * m * m * u)
        .addScaledVector(c2, 3 * m * u * u)
        .addScaledVector(goal, u * u * u);
      const w = smooth(u * 1.25);
      out.normal.lerp(g.normal, w).normalize();
      out.fingers.lerp(g.fingers, w).normalize();
      out.pole.lerp(g.pole, w).normalize();
      out.curl = -0.12 * Math.sin(Math.PI * clamp(u, 0, 1)) + this.curl(a, t) * smooth((t - GRAB + 0.14) / 0.14);
      return out;
    }
    if (t <= 0) {
      track.at(t, num);
      this.toGrip(out, num);
      out.palm.copy(this.fruit(a, tmp[5])).addScaledVector(out.normal, -Man.radius(a.plan, t));
      out.curl = lerp(this.curl(a, t), -0.05, smooth((t + 0.05) / 0.05));
      if (s === 'L') out.palm.addScaledVector(LEAVE, smooth((t + 0.2) / 0.2));
      return out;
    }
    // المتابعة بعد الانطلاق ثم العودة
    track.at(0, num);
    const g = newHand();
    this.toGrip(g, num);
    const from = tmp[5].copy(a.release).addScaledVector(g.normal, -a.plan.radius * LAUNCH);
    if (s === 'L') from.add(LEAVE);
    const to = a.follow[s];
    const back = minJerk((t - FOLLOW * 0.8) / (END - FOLLOW * 0.8));
    const u = clamp(t / FOLLOW, 0, 1);
    const hv = a.v0;
    const p = tmp[6].set(hermite(from.x, to.x, hv.x, 0, FOLLOW, u), hermite(from.y, to.y, hv.y, 0, FOLLOW, u), hermite(from.z, to.z, hv.z, 0, FOLLOW, u));
    track.at(t, num);
    this.toGrip(g, num);
    const side = s === 'L' ? 1 : -1;
    const bulge = 4 * back * (1 - back);
    p.add(tmp[7].set(side * 0.09 * bulge, 0, 0.05 * bulge));
    out.palm.lerp(p, 1 - back);
    const w = 1 - smooth(back * 1.1);
    out.normal.lerp(g.normal, w).normalize();
    out.fingers.lerp(g.fingers, w).normalize();
    out.pole.lerp(g.pole, w).normalize();
    out.curl = -0.05 * (1 - back);
    return out;
  }

  private curl(a: Action, t: number): number {
    return clamp(0.75 - Man.radius(a.plan, t) * 5, 0.05, 0.6);
  }

  private blend(h: HandPose, g: HandPose, w: number) {
    h.palm.lerp(g.palm, w);
    h.normal.lerp(g.normal, w).normalize();
    h.fingers.lerp(g.fingers, w).normalize();
    h.pole.lerp(g.pole, w).normalize();
    h.curl = lerp(h.curl, g.curl, w);
  }

  /** خطوة قصيرة باليسرى مع الرمية، ثم تعود القدم مرفوعة لا منزلقة. */
  private step(a: Action, w: number) {
    const t = a.clock;
    const out = smooth((t + 0.5) / 0.28);
    const back = smooth((t - 0.5) / 0.34);
    const air = Math.sin(Math.PI * clamp((t + 0.5) / 0.28, 0, 1)) + Math.sin(Math.PI * clamp((t - 0.5) / 0.34, 0, 1));
    this.pose.foot.L.z += a.stride * (out - back) * w;
    this.pose.foot.L.y += 0.055 * air * w;
    // الحوض يتقدم مع الخطوة حتى لا تشتد الساق
    this.pose.shift.z += a.stride * 0.3 * (out - back) * w;
  }

  /** وقوف حي: تنفس، ونقل للوزن، وميل خفيف. */
  private idle(time: number, calm: boolean): number[] {
    const m = calm ? 0.35 : 1;
    const t = time + this.seed * 5;
    const sway = Math.sin(t * 0.47) * 0.7 + Math.sin(t * 0.29 + 1) * 0.3;
    const breath = Math.sin(t * 1.55);
    return body({
      sx: 0.022 * sway * m,
      sy: -0.006 - 0.004 * Math.abs(sway) * m,
      hz: -1.5 * sway * m,
      hy: 2.5 * Math.sin(t * 0.21) * m,
      tx: 1.2 + 0.55 * breath,
      ty: 3 * Math.sin(t * 0.26 + 2) * m,
      tz: 1.7 * sway * m,
      shrug: 0.1 + 0.13 * breath,
    });
  }

  private idleHand(h: HandPose, s: Side, time: number, calm: boolean) {
    const t = time * 0.9 + this.seed + (s === 'L' ? 0 : 1.9);
    const m = calm ? 0.3 : 1;
    // ساعد مثني قليلاً كما يقف الناس، لا ذراع مشدودة
    h.palm.y += 0.02 + 0.004 * Math.sin(t) * m;
    h.palm.z += 0.035 + 0.008 * Math.sin(t * 0.8 + 1) * m;
    h.curl = 0.1;
  }

  /** النظر: إلى الثمرة قبل القطف، ثم إلى اللاعب، ثم إلى الثمرة الطائرة، وبينها لفتات. */
  private face(time: number, dt: number, act: Action | null, fruitAt: V3 | null) {
    const goal = this.lookTarget;
    const t = act && !act.dropped ? act.clock : 9;
    if (act && t < GRAB + 0.25) goal.copy(act.slot).applyMatrix4(this.group.matrixWorld);
    else if (act && t < -0.85) goal.copy(this.held);
    else if (act && t < 0.12) goal.set(0, CAMERA.height + 0.05, 0);
    else if (act && t < 0.9 && fruitAt) goal.set(fruitAt.x, fruitAt.y, fruitAt.z);
    else {
      if (time > this.lookUntil) {
        const k = Math.sin(time * 91.7 + this.seed * 37);
        this.lookUntil = time + 1.4 + Math.abs(k) * 2;
        const other = THROWERS[(this.index + (k > 0 ? 1 : 2)) % 3];
        if (k > 0.62) this.lookAt.set(other.x, 1.5, other.z + 0.2);
        else if (k < -0.75) this.lookAt.set(this.group.position.x - 0.5, 2.3, this.group.position.z + 0.4);
        else this.lookAt.set(k * 0.5, 0.95 + 0.2 * k, -1);
      }
      goal.copy(this.lookAt);
    }
    this.look.lerp(goal, 1 - Math.exp(-dt / (act ? 0.09 : 0.16)));
    this.pose.look.copy(this.look).applyMatrix4(this.inv);
  }

  /** رد الفعل: إيماءة رضا عند الصحيح، ودهشة خفيفة عند الخاطئ. */
  private gesture(time: number) {
    const p = this.pose;
    p.nod = p.tilt = 0;
    const t = time - this.react.at;
    if (!this.react.kind || t > 1.1) return;
    const on = smooth(t / 0.16) * (1 - smooth((t - 0.62) / 0.45));
    if (this.react.kind === 'good') p.nod = rad(11) * on * Math.sin(t * 11.5);
    else {
      p.tilt = rad(9) * on * (this.index === 0 ? -1 : 1);
      p.nod = -rad(4) * on;
      p.shrug += 0.8 * on;
    }
  }
}
