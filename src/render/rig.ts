// هيكل الرجل: يحسب مواضع المفاصل من وصف بسيط للوقفة (الحوض، والصدر، وراحتا اليدين، والقدمان، والنظر)، ثم يطبقها على العظام.
// كل دوران هنا فرقٌ عن وضع الراحة في فضاء الرجل، فلا يهم اتجاه محاور العظام في الملف.
import * as THREE from 'three';
import { clamp, rad, smooth } from '../core/math';

export const JOINTS = [
  'pelvis', 'spine', 'chest', 'neck', 'head',
  'clavL', 'upperArmL', 'foreArmL', 'handL', 'fingersL', 'thumbL',
  'clavR', 'upperArmR', 'foreArmR', 'handR', 'fingersR', 'thumbR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
] as const;
export type Joint = (typeof JOINTS)[number];
export type Side = 'L' | 'R';

export const PARENT: Record<Joint, Joint | null> = {
  pelvis: null, spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck',
  clavL: 'chest', upperArmL: 'clavL', foreArmL: 'upperArmL', handL: 'foreArmL', fingersL: 'handL', thumbL: 'handL',
  clavR: 'chest', upperArmR: 'clavR', foreArmR: 'upperArmR', handR: 'foreArmR', fingersR: 'handR', thumbR: 'handR',
  thighL: 'pelvis', shinL: 'thighL', footL: 'shinL', thighR: 'pelvis', shinR: 'thighR', footR: 'shinR',
};

/** بيانات الرجل من men.json: مواضع الراحة بالمتر، س الموجب يسار الرجل، وع الموجب أمامه. */
export interface ManData {
  height: number;
  joints: Record<string, number[]>;
  palm: Record<Side, { pos: number[]; normal: number[] }>;
}

export interface HandPose {
  palm: THREE.Vector3; // مركز الراحة
  normal: THREE.Vector3; // اتجاه الراحة إلى الخارج
  fingers: THREE.Vector3; // اتجاه الأصابع
  pole: THREE.Vector3; // الجهة التي يبرز إليها المرفق
  curl: number; // انقباض الأصابع: 0 كوضع الراحة، و1 قبضة
}
export const newHand = (): HandPose => ({ palm: new THREE.Vector3(), normal: new THREE.Vector3(), fingers: new THREE.Vector3(), pole: new THREE.Vector3(), curl: 0 });

export class Pose {
  shift = new THREE.Vector3(); // إزاحة الحوض
  hips = new THREE.Vector3(); // دوران الحوض: ميل أمامي، والتفات، وميل جانبي (راديان)
  torso = new THREE.Vector3(); // دوران الصدر نسبةً إلى الحوض
  look = new THREE.Vector3(0, 1.5, 5);
  nod = 0;
  tilt = 0;
  heel = { L: 0, R: 0 };
  foot = { L: new THREE.Vector3(), R: new THREE.Vector3() }; // نقل القدم عن موضعها
  shrug = 0;
  L = newHand();
  R = newHand();
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const v4 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const q3 = new THREE.Quaternion();
const m1 = new THREE.Matrix4();
const IDENT = new THREE.Quaternion();

/** إطار متعامد: المحور الأول u، والثاني أقرب ما يكون إلى b. */
function basis(u: THREE.Vector3, b: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const y = v3.copy(b).addScaledVector(u, -b.dot(u));
  if (y.lengthSq() < 1e-8) y.set(u.y, u.z, u.x).addScaledVector(u, -(u.y * u.x + u.z * u.y + u.x * u.z));
  y.normalize();
  const z = v4.crossVectors(u, y);
  return out.setFromRotationMatrix(m1.makeBasis(u, y, z));
}

/** دوران بترتيب: التفات، ثم ميل أمامي، ثم ميل جانبي. */
function turn(e: { x: number; y: number; z: number }, out: THREE.Quaternion): THREE.Quaternion {
  return out
    .setFromAxisAngle(Y, e.y)
    .multiply(q3.setFromAxisAngle(X, e.x))
    .multiply(q3.setFromAxisAngle(Z, e.z));
}

export class Rig {
  readonly rest = {} as Record<Joint, THREE.Vector3>;
  readonly pos = {} as Record<Joint, THREE.Vector3>;
  readonly rot = {} as Record<Joint, THREE.Quaternion>;
  readonly palmRest: Record<Side, THREE.Vector3>;
  /** كم ينقص الذراع لتبلغ هدفها. السالب: الهدف في المتناول. */
  readonly miss: Record<Side, number> = { L: 0, R: 0 };
  private readonly normalRest: Record<Side, THREE.Vector3>;
  private readonly poleRest = {} as Record<Side, THREE.Vector3>;
  private readonly bones = new Map<Joint, { bone: THREE.Object3D; restQ: THREE.Quaternion; parentQ: THREE.Quaternion }>();
  private readonly pelvisLocal = new THREE.Vector3();
  private readonly pelvisInv = new THREE.Matrix3();

  constructor(readonly data: ManData, root: THREE.Object3D) {
    const vec = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
    for (const j of JOINTS) {
      this.rest[j] = vec(data.joints[j]);
      this.pos[j] = this.rest[j].clone();
      this.rot[j] = new THREE.Quaternion();
    }
    this.palmRest = { L: vec(data.palm.L.pos), R: vec(data.palm.R.pos) };
    this.normalRest = { L: vec(data.palm.L.normal).normalize(), R: vec(data.palm.R.normal).normalize() };
    for (const s of ['L', 'R'] as Side[]) this.poleRest[s] = this.restPole(s);

    root.updateMatrixWorld(true);
    const toModel = root.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const j of JOINTS) {
      const bone = root.getObjectByName(j);
      if (!bone) continue;
      this.bones.set(j, {
        bone,
        restQ: bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(toModel),
        parentQ: bone.parent!.getWorldQuaternion(new THREE.Quaternion()).premultiply(toModel),
      });
    }
    const pelvis = this.bones.get('pelvis');
    if (pelvis) {
      this.pelvisLocal.copy(pelvis.bone.position);
      this.pelvisInv.setFromMatrix4(new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(pelvis.bone.parent!.matrixWorld)).invert();
    }
  }

  /** اتجاه بروز المرفق في وضع الراحة. إن كانت الذراع شبه مستقيمة فهو إلى الخلف. */
  private restPole(s: Side): THREE.Vector3 {
    const S = this.rest[`upperArm${s}`];
    const E = this.rest[`foreArm${s}`];
    const W = this.rest[`hand${s}`];
    const dir = W.clone().sub(S).normalize();
    const off = E.clone().sub(S);
    off.addScaledVector(dir, -off.dot(dir));
    if (off.length() < 0.012) off.set(s === 'L' ? 0.25 : -0.25, 0, -1).addScaledVector(dir, dir.z);
    return off.normalize();
  }

  /** وضع اليد حين تتدلى الذراع كما في الراحة، تابعةً للصدر. */
  hang(s: Side, out: HandPose) {
    const q = this.rot.chest;
    out.palm.copy(this.palmRest[s]).sub(this.rest.chest).applyQuaternion(q).add(this.pos.chest);
    out.normal.copy(this.normalRest[s]).applyQuaternion(q);
    out.fingers.copy(this.rest[`fingers${s}`]).sub(this.rest[`hand${s}`]).normalize().applyQuaternion(q);
    out.pole.copy(this.poleRest[s]).applyQuaternion(q);
    out.curl = 0;
  }

  /** موضع الكتف التابع للصدر، قبل حركة الترقوة. */
  shoulder(s: Side, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.rest[`upperArm${s}`]).sub(this.rest.chest).applyQuaternion(this.rot.chest).add(this.pos.chest);
  }

  /** الجذع أولاً، لأن وضع اليدين قد يُطلب نسبةً إليه. */
  solveTorso(p: Pose) {
    const { pos, rot, rest } = this;
    pos.pelvis.copy(rest.pelvis).add(p.shift);
    turn(p.hips, rot.pelvis);
    turn(p.torso, q2);
    rot.spine.copy(q1.copy(IDENT).slerp(q2, 0.46)).premultiply(rot.pelvis);
    rot.chest.copy(rot.pelvis).multiply(q2);
    this.fk('spine');
    this.fk('chest');
    this.fk('neck');
  }

  solve(p: Pose) {
    this.solveHead(p);
    this.solveArm('L', p.L, p.shrug);
    this.solveArm('R', p.R, p.shrug);
    this.solveLeg('L', p.heel.L, p.foot.L);
    this.solveLeg('R', p.heel.R, p.foot.R);
  }

  private fk(j: Joint) {
    const parent = PARENT[j]!;
    this.pos[j].copy(this.rest[j]).sub(this.rest[parent]).applyQuaternion(this.rot[parent]).add(this.pos[parent]);
  }

  private solveHead(p: Pose) {
    const { pos, rot } = this;
    const local = v1.copy(p.look).sub(v2.copy(pos.neck).addScaledVector(Y, 0.12)).applyQuaternion(q1.copy(rot.chest).invert());
    const yaw = clamp(Math.atan2(local.x, Math.max(0.05, local.z)), -1.05, 1.05);
    const pitch = clamp(-Math.atan2(local.y, Math.hypot(local.x, local.z)), -0.46, 0.62) + p.nod;
    turn({ x: pitch * 0.4, y: yaw * 0.42, z: p.tilt * 0.4 }, q2);
    rot.neck.copy(rot.chest).multiply(q2);
    this.fk('head');
    turn({ x: pitch, y: yaw, z: p.tilt }, q2);
    rot.head.copy(rot.chest).multiply(q2);
  }

  solveArm(s: Side, h: HandPose, shrug: number) {
    const { pos, rot, rest } = this;
    const clav = `clav${s}` as const;
    const upper = `upperArm${s}` as const;
    const fore = `foreArm${s}` as const;
    const wrist = `hand${s}` as const;
    const sign = s === 'L' ? 1 : -1;
    this.fk(clav);
    // الترقوة ترتفع مع رفع الذراع وتتقدم مع مدها، كما في الكتف الحقيقي
    rot[clav].copy(rot.chest);
    this.fk(upper);
    const want = v1.copy(h.palm).sub(pos[upper]).applyQuaternion(q1.copy(rot.chest).invert());
    const lift = smooth((want.y + 0.25) / 0.85) * rad(27) + shrug * rad(9);
    const swing = clamp(want.z / 0.6, -0.8, 1) * rad(15);
    rot[clav].multiply(q2.setFromAxisAngle(Z, sign * lift)).multiply(q2.setFromAxisAngle(Y, -sign * swing));
    this.fk(upper);

    // دوران الكف من اتجاهيه، ثم موضع الرسغ منه
    const fingersRest = v1.copy(rest[`fingers${s}`]).sub(rest[wrist]).normalize();
    basis(fingersRest, this.normalRest[s], q1);
    basis(v2.copy(h.fingers).normalize(), h.normal, rot[wrist]).multiply(q1.invert());
    const target = v1.copy(this.palmRest[s]).sub(rest[wrist]).applyQuaternion(rot[wrist]).negate().add(h.palm).clone();
    this.miss[s] = target.distanceTo(pos[upper]) - 0.998 * (rest[fore].distanceTo(rest[upper]) + rest[wrist].distanceTo(rest[fore]));
    this.limb(upper, fore, wrist, target, h.pole, this.poleRest[s]);

    // نصف التواء الكف يُوزَّع على الساعد، فلا يلتوي الرسغ وحده
    const axis = v1.copy(rest[wrist]).sub(rest[fore]).normalize();
    const rel = q1.copy(rot[fore]).invert().multiply(rot[wrist]);
    const d = rel.x * axis.x + rel.y * axis.y + rel.z * axis.z;
    const tw = q2.set(axis.x * d, axis.y * d, axis.z * d, rel.w).normalize();
    if (tw.w < 0) tw.set(-tw.x, -tw.y, -tw.z, -tw.w);
    rot[fore].multiply(q3.copy(IDENT).slerp(tw, 0.55));

    // الأصابع تنقبض حول محور عمودي على اتجاهها وعلى الراحة
    const hinge = v2.crossVectors(v1.copy(rest[`fingers${s}`]).sub(rest[wrist]).normalize(), this.normalRest[s]).normalize();
    for (const f of [`fingers${s}`, `thumb${s}`] as const) {
      this.fk(f);
      rot[f].copy(rot[wrist]).multiply(q2.setFromAxisAngle(hinge, h.curl * (f.startsWith('thumb') ? 0.35 : 0.95)));
    }
  }

  private solveLeg(s: Side, heel: number, off: THREE.Vector3) {
    const { rot, rest } = this;
    const thigh = `thigh${s}` as const;
    const shin = `shin${s}` as const;
    const foot = `foot${s}` as const;
    this.fk(thigh);
    // رفع الكعب دوران حول مقدمة القدم الثابتة على الأرض
    const toe = v1.set(rest[foot].x, 0.02, rest[foot].z + 0.13);
    rot[foot].setFromAxisAngle(X, heel);
    const ankle = v2.copy(rest[foot]).sub(toe).applyQuaternion(rot[foot]).add(toe).add(off).clone();
    const pole = new THREE.Vector3((s === 'L' ? 1 : -1) * 0.22, 0, 1);
    this.limb(thigh, shin, foot, ankle, pole, pole, true);
  }

  /** حل طرف من عظمتين: المفصل الأوسط يبرز إلى جهة pole. لا يغيّر دوران نهايته. */
  private limb(a: Joint, b: Joint, c: Joint, target: THREE.Vector3, pole: THREE.Vector3, poleRest: THREE.Vector3, leg = false) {
    const { pos, rot, rest } = this;
    const l1 = rest[b].distanceTo(rest[a]);
    const l2 = rest[c].distanceTo(rest[b]);
    const dir = target.clone().sub(pos[a]);
    const far = dir.length();
    const max = (l1 + l2) * (leg ? 0.9995 : 0.998);
    const d = clamp(far, Math.abs(l1 - l2) + 0.02, max);
    dir.multiplyScalar(1 / Math.max(far, 1e-6));
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const side = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
    pos[b].copy(pos[a]).addScaledVector(dir, along).addScaledVector(side, out);
    pos[c].copy(pos[a]).addScaledVector(dir, d);
    const segment = (j: Joint, from: Joint, to: Joint) => {
      const now = pos[to].clone().sub(pos[from]).normalize();
      const was = rest[to].clone().sub(rest[from]).normalize();
      basis(now, side, rot[j]).multiply(basis(was, poleRest, q1).invert());
    };
    segment(a, a, b);
    segment(b, b, c);
  }

  /** موضع الراحة بعد الحل. */
  palm(s: Side, out: THREE.Vector3): THREE.Vector3 {
    const wrist = `hand${s}` as const;
    return out.copy(this.palmRest[s]).sub(this.rest[wrist]).applyQuaternion(this.rot[wrist]).add(this.pos[wrist]);
  }

  apply() {
    for (const [j, b] of this.bones) {
      const parent = PARENT[j];
      const parentQ = q1.copy(parent ? this.rot[parent] : IDENT).multiply(b.parentQ);
      b.bone.quaternion.copy(parentQ.invert().multiply(q2.copy(this.rot[j]).multiply(b.restQ)));
    }
    const pelvis = this.bones.get('pelvis');
    if (pelvis) pelvis.bone.position.copy(v1.copy(this.pos.pelvis).sub(this.rest.pelvis).applyMatrix3(this.pelvisInv)).add(this.pelvisLocal);
  }
}

/** مسار متعدد القيم يمر بكل نقاطه بلا تجاوز لها، ويبطئ عند القمم كحركة الجسم. */
export class Track {
  private readonly m: number[][];
  /** lag تأخير كل قيمة عن غيرها: يسبق الحوض، ثم الصدر، ثم الذراع. */
  constructor(readonly t: number[], readonly v: number[][], private readonly lag: number[] = []) {
    const n = t.length;
    const dims = v[0].length;
    this.m = v.map(() => new Array(dims).fill(0));
    for (let k = 1; k < n - 1; k++) {
      const ha = t[k] - t[k - 1];
      const hb = t[k + 1] - t[k];
      for (let d = 0; d < dims; d++) {
        const a = (v[k][d] - v[k - 1][d]) / ha;
        const b = (v[k + 1][d] - v[k][d]) / hb;
        if (a * b > 0) this.m[k][d] = (3 * (ha + hb)) / ((2 * hb + ha) / a + (hb + 2 * ha) / b);
      }
    }
  }

  at(time: number, out: number[]): number[] {
    const { t, v, m } = this;
    const last = t.length - 1;
    for (let d = 0; d < v[0].length; d++) {
      const x = time - (this.lag[d] ?? 0);
      if (x <= t[0]) out[d] = v[0][d];
      else if (x >= t[last]) out[d] = v[last][d];
      else {
        let i = 0;
        while (x > t[i + 1]) i++;
        out[d] = hermite(v[i][d], v[i + 1][d], m[i][d], m[i + 1][d], t[i + 1] - t[i], (x - t[i]) / (t[i + 1] - t[i]));
      }
    }
    return out;
  }
}

/** منحنى بين قيمتين بسرعتين معلومتين. h المدة، وu من 0 إلى 1. */
export function hermite(a: number, b: number, va: number, vb: number, h: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * h * va + (-2 * u3 + 3 * u2) * b + (u3 - u2) * h * vb;
}
