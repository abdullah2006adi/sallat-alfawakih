// السلة واليدان، والثمار المتجمعة فيها. الموضع من المنطق مباشرة، وما هنا ميلٌ واهتزاز وتظليل فقط.
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BASKET, CAMERA, WEIGHT } from '../config';
import { FRUITS, type FruitKind } from '../core/fruits';
import { Bounce, clamp, lerp, rad, smooth, type V3 } from '../core/math';
import { bowl, BOWL_SUN, shadeInBowl } from './bowl';
import type { FruitKit, LiveFruit } from './fruit';

export interface BasketData {
  restTiltDeg: number;
  inner: { y: number; a: number; b: number }[]; // تجويف السلة من الفوهة إلى القاع
  rim: { a: number; b: number; r: number };
  wrist: Record<'L' | 'R', number[]>;
  arm: Record<'L' | 'R', number[]>; // من الرسغ إلى المرفق
}

interface Item {
  kind: FruitKind;
  mesh: THREE.Mesh;
  p: THREE.Vector3;
  v: THREE.Vector3;
  spin: THREE.Vector3;
  r: number;
  rEnd: number;
  bulk: number; // نصف قطر كرة تساويها حجماً، نسبة إلى r
  age: number;
  live: LiveFruit | null; // الثمرة بكلمتها حتى تتلاشى الكلمة
  falling: boolean; // لم تلامس القاع ولا ثمرة بعد
}

const a1 = new THREE.Vector3();
const a2 = new THREE.Vector3();
const a3 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const between = (pair: readonly number[], t: number) => lerp(pair[0], pair[1], t);

/** كومة الثمار: كرات خفيفة تتدافع داخل التجويف، وتتأثر بتسارع السلة وميلها. */
export class Pile {
  readonly items: Item[] = [];
  private readonly materials = new Map<FruitKind, THREE.Material>();
  private readonly landed: Item[] = [];
  /** تُستدعى مرة لكل ثمرة، لحظة وقوعها على القاع أو على ما قبلها. */
  onLand: (i: { kind: FruitKind; p: THREE.Vector3 }) => void = () => {};
  constructor(private readonly group: THREE.Object3D, private readonly inner: BasketData['inner'], private readonly kit: FruitKit) {}

  private at(y: number): { a: number; b: number } {
    const s = this.inner;
    if (y >= s[0].y) return s[0];
    for (let i = 1; i < s.length; i++) {
      if (y < s[i].y) continue;
      const t = (y - s[i].y) / (s[i - 1].y - s[i].y);
      return { a: lerp(s[i].a, s[i - 1].a, t), b: lerp(s[i].b, s[i - 1].b, t) };
    }
    return s[s.length - 1];
  }

  /** ثمرة متجمعة من كل نوع، لتُبنى برامج رسمها أثناء التحميل. */
  sample(kind: FruitKind): THREE.Mesh {
    const mesh = this.kit.plain(kind);
    mesh.material = this.material(kind);
    return mesh;
  }

  private material(kind: FruitKind): THREE.Material {
    let m = this.materials.get(kind);
    if (!m) {
      m = (this.kit.plain(kind).material as THREE.Material).clone();
      m.onBeforeCompile = (s) => shadeInBowl(s, '1.0');
      m.customProgramCacheKey = () => 'pile-fruit';
      this.materials.set(kind, m);
    }
    return m;
  }

  /** p وv في فضاء السلة. الثمرة تصل بحجم الطيران ثم تعود إلى حجمها الطبيعي. */
  add(kind: FruitKind, p: THREE.Vector3, v: THREE.Vector3, r: number, q: THREE.Quaternion, live: LiveFruit | null = null) {
    if (this.items.length >= BASKET.pileMax) this.drop(this.items.shift()!);
    const mesh = this.sample(kind);
    mesh.quaternion.copy(q);
    mesh.visible = !live;
    this.group.add(mesh);
    if (live) this.group.add(live.group);
    const rEnd = Math.min(FRUITS[kind].natural / 2, 0.078);
    const bulk = Math.cbrt(this.kit.shape(kind).half.reduce((n, h) => n * h, 1));
    this.items.push({ kind, mesh, p: p.clone(), v: v.clone(), spin: new THREE.Vector3(3 - 6 * Math.random(), 4 * Math.random() - 2, 3 - 6 * Math.random()), r, rEnd, bulk, age: 0, live, falling: true });
  }

  private drop(i: Item) {
    this.group.remove(i.mesh);
    if (i.live) this.kit.give(i.live);
    i.live = null;
  }

  clear() {
    for (const i of this.items) this.drop(i);
    this.items.length = this.landed.length = 0;
    bowl.uBowlCount.value = 0;
    bowl.uBowlSize.value.w = this.inner[this.inner.length - 1].y - 0.1; // وإلا بقي قاع السلة معتماً في الجولة التالية
  }

  private touched(i: Item) {
    if (!i.falling) return;
    i.falling = false;
    this.landed.push(i);
  }

  /** تتقافز الثمار المستقرة حين تقع بينها ثمرة. */
  hop(v: number) {
    for (const i of this.items) {
      if (i.falling || i.age < 0.3) continue;
      i.v.x += v * 0.35 * (Math.random() - 0.5);
      i.v.y += v * (0.7 + 0.6 * Math.random());
      i.v.z += v * 0.35 * (Math.random() - 0.5);
    }
  }

  /** g: الجاذبية مضافاً إليها عكس تسارع السلة، في فضاء السلة. */
  step(dt: number, g: THREE.Vector3) {
    const { items } = this;
    if (!items.length) return;
    const floor = this.inner[this.inner.length - 1].y;
    const h = dt / 2;
    for (let sub = 0; sub < 2; sub++) {
      for (const i of items) {
        i.age += h;
        i.r = lerp(i.r, i.rEnd, 1 - Math.exp(-h / 0.055));
        i.v.addScaledVector(g, h).multiplyScalar(Math.exp(-h * 1.6));
        i.p.addScaledVector(i.v, h);
      }
      for (let it = 0; it < 4; it++) {
        for (let m = 0; m < items.length; m++) {
          const A = items[m];
          for (let n = m + 1; n < items.length; n++) {
            const B = items[n];
            const d = a1.copy(B.p).sub(A.p);
            const min = (A.r + B.r) * 0.94;
            const l2 = d.lengthSq();
            if (l2 >= min * min || l2 < 1e-9) continue;
            this.touched(A);
            this.touched(B);
            const l = Math.sqrt(l2);
            d.multiplyScalar(1 / l);
            const push = (min - l) * 0.5;
            const heavyA = A.r ** 3 / (A.r ** 3 + B.r ** 3);
            A.p.addScaledVector(d, -push * 2 * (1 - heavyA));
            B.p.addScaledVector(d, push * 2 * heavyA);
            const rel = a2.copy(B.v).sub(A.v).dot(d);
            if (rel < 0) {
              A.v.addScaledVector(d, rel * 0.62 * 2 * (1 - heavyA));
              B.v.addScaledVector(d, -rel * 0.62 * 2 * heavyA);
            }
          }
          const { a, b } = this.at(A.p.y - A.r * 0.35);
          const ra = Math.max(0.02, a - A.r * 0.96);
          const rb = Math.max(0.02, b - A.r * 0.96);
          const e = Math.hypot(A.p.x / ra, A.p.z / rb);
          if (e > 1) {
            const nx = A.p.x / (ra * ra);
            const nz = A.p.z / (rb * rb);
            const nl = Math.hypot(nx, nz) || 1;
            A.p.x /= e;
            A.p.z /= e;
            const out = (A.v.x * nx + A.v.z * nz) / nl;
            if (out > 0) {
              A.v.x -= (1.25 * out * nx) / nl;
              A.v.z -= (1.25 * out * nz) / nl;
            }
          }
          if (A.p.y < floor + A.r) {
            this.touched(A);
            A.p.y = floor + A.r;
            if (A.v.y < 0) A.v.y *= -0.18;
            A.v.x *= 0.9;
            A.v.z *= 0.9;
          }
        }
      }
    }
    for (const i of items) if (i.age > 0.4) this.touched(i); // ما علق على الجدار يُعد واقعاً
    // بعد الحلقة لا داخلها، لأن وقوعها يدفع بقية الثمار
    for (const i of this.landed.splice(0)) this.onLand(i);
    let top = floor;
    bowl.uBowlCount.value = items.length;
    for (const [n, i] of items.entries()) {
      bowl.uBowlFruit.value[n].set(i.p.x, i.p.y, i.p.z, i.r * i.bulk);
      // تتدحرج بقدر حركتها، وتسكن حين تسكن
      const speed = i.v.length();
      i.spin.lerp(a1.set(i.v.z / i.r, 0, -i.v.x / i.r), 1 - Math.exp(-dt / 0.12));
      if (speed < 0.02 && i.age > 0.6) i.spin.multiplyScalar(0.8);
      const w = i.spin.length();
      if (w > 0.05) i.mesh.quaternion.premultiply(q1.setFromAxisAngle(a2.copy(i.spin).multiplyScalar(1 / w), Math.min(0.5, w * dt)));
      i.mesh.position.copy(i.p);
      i.mesh.scale.setScalar(i.r);
      if (i.live) {
        const l = i.live;
        l.group.position.copy(i.p);
        l.group.quaternion.copy(i.mesh.quaternion);
        l.group.scale.setScalar(i.r);
        l.label = 1 - smooth(i.age / 0.16);
        l.inBowl = smooth(i.age / 0.14);
        if (i.age > 0.2) {
          this.kit.give(l);
          i.live = null;
          i.mesh.visible = true;
        }
      }
      top = Math.max(top, i.p.y);
    }
    bowl.uBowlSize.value.w = lerp(bowl.uBowlSize.value.w, items.length > 2 ? top - 0.03 : floor - 0.1, 1 - Math.exp(-dt / 0.3));
  }
}

export class BasketView {
  /** أصلها مركز الفوهة. */
  readonly group = new THREE.Group();
  readonly pile: Pile;
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  readonly model: THREE.Object3D;
  private readonly arms: { bone: THREE.Object3D; rest: THREE.Quaternion; dir: THREE.Vector3; wrist: THREE.Vector3; side: number }[] = [];
  private readonly acc = new THREE.Vector3();
  private readonly tilt = new THREE.Vector2();
  private readonly tiltV = new THREE.Vector2();
  // ثقل الثمرة: هبوط السلة، وميلها إلى جهتها، وانضغاط خوصها
  private readonly sink = new Bounce(WEIGHT.omega[0], WEIGHT.damp);
  private readonly roll = new Bounce(WEIGHT.omega[0], WEIGHT.damp);
  private readonly pitch = new Bounce(WEIGHT.omega[0], WEIGHT.damp);
  private readonly flex = new Bounce(38, 0.3);
  private calm = false;
  private shrink = 0;
  private glow = 1; // عمر وهج الالتقاط الصحيح بالثانية
  private started = false;

  constructor(gltf: GLTF, private readonly data: BasketData, kit: FruitKit) {
    this.model = gltf.scene;
    this.group.add(this.model);
    const floor = data.inner[data.inner.length - 1].y;
    bowl.uBowlSize.value.set(data.inner[0].a, data.inner[0].b, -floor, floor - 0.1);
    this.pile = new Pile(this.group, data.inner, kit);
    this.model.updateMatrixWorld(true);
    const skin = new Set<THREE.MeshStandardMaterial>();
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.frustumCulled = false;
      if (o.name.startsWith('wicker') || o.parent?.name === 'wicker') this.lineBowl(m);
      else skin.add(m.material as THREE.MeshStandardMaterial);
    });
    // لون البشرة كما قيس في الصورة المرجعية: أبرد قليلاً من خامتها
    for (const m of skin) m.color.multiply(new THREE.Color(0.93, 1.06, 1.27));
    for (const s of ['L', 'R'] as const) {
      const bone = this.model.getObjectByName(`foreArm${s}`);
      if (!bone) continue;
      this.arms.push({
        bone,
        rest: bone.quaternion.clone(),
        dir: new THREE.Vector3().fromArray(data.arm[s]).normalize(),
        wrist: new THREE.Vector3().fromArray(data.wrist[s]),
        side: s === 'L' ? -1 : 1,
      });
    }
  }

  /** يعلّم رؤوس الجدار الداخلي، فيُظلَّل الجوف وحده دون الوجه الخارجي. */
  private lineBowl(m: THREE.Mesh) {
    const p = m.geometry.getAttribute('position');
    const n = m.geometry.getAttribute('normal');
    const flag = new Float32Array(p.count);
    const { a, b } = this.data.inner[0];
    for (let i = 0; i < p.count; i++) {
      a1.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      a2.fromBufferAttribute(n, i).transformDirection(m.matrixWorld);
      const radial = (a2.x * a1.x) / (a * a) + (a2.z * a1.z) / (b * b);
      const deep = a1.y < this.data.inner[0].y - 0.01;
      const inside = Math.hypot(a1.x / a, a1.z / b) < 1.03;
      flag[i] = deep && inside && (radial < 0 || a2.y > 0.5) ? 1 : 0;
    }
    m.geometry.setAttribute('aInner', new THREE.BufferAttribute(flag, 1));
    const mat = m.material as THREE.MeshStandardMaterial;
    for (const t of [mat.map, mat.normalMap]) if (t) t.anisotropy = 8;
    mat.onBeforeCompile = (s) => {
      shadeInBowl(s, 'vInner', 0.55);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aInner;\nvarying float vInner;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvInner = aInner;');
      // يقرّب بين درجات العيدان، فلا يبقى عود أبيض بجانب عود داكن
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vInner;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= pow(0.2 / max(0.02, dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), 0.32);');
    };
    mat.customProgramCacheKey = () => 'wicker';
    mat.needsUpdate = true;
  }

  /** وقعت ثمرة: تهبط السلة بقدر ثقلها وتميل إلى جهتها، ثم ترفعها اليدان بلين. p موضعها في فضاء السلة. */
  weigh(kind: FruitKind, p: { x: number; z: number }, force = 1) {
    const h = FRUITS[kind].weight;
    const f = force * (this.calm ? WEIGHT.calm : 1);
    const { a, b } = this.data.inner[0];
    const lean = f * rad(between(WEIGHT.leanDeg, h));
    this.sink.omega = this.roll.omega = this.pitch.omega = between(WEIGHT.omega, h);
    this.sink.push(-f * between(WEIGHT.sink, h));
    this.roll.push(-lean * clamp(p.x / a, -1, 1));
    this.pitch.push(lean * clamp(p.z / b, -1, 1));
    this.flex.push(f * between(WEIGHT.flex, h));
    this.pile.hop(f * between(WEIGHT.hop, h));
  }

  /** وهج ذهبي من داخل السلة عند الالتقاط الصحيح. */
  shine() {
    this.glow = 0;
  }

  /** انكماش سريع عند الالتقاط الخاطئ. */
  flinch() {
    this.shrink = 1;
  }

  reset() {
    this.pile.clear();
    for (const s of [this.sink, this.roll, this.pitch, this.flex]) s.reset();
    this.glow = 1;
    this.started = false;
  }

  /** pos: مركز الفوهة بعد الاستيفاء، وreach: نسبة المد. */
  update(pos: V3, reach: number, scale: number, dt: number, calm: boolean) {
    const g = this.group;
    this.calm = calm;
    if (!this.started) {
      this.pos.set(pos.x, pos.y, pos.z);
      this.vel.set(0, 0, 0);
      this.started = true;
    }
    if (dt > 0) {
      const v = a1.set(pos.x, pos.y, pos.z).sub(this.pos).divideScalar(dt);
      const k = 1 - Math.exp(-dt / 0.03);
      const old = a2.copy(this.vel);
      this.vel.lerp(v, k);
      this.acc.lerp(a3.copy(this.vel).sub(old).divideScalar(dt).clampLength(0, 14), 1 - Math.exp(-dt / 0.05));
    }
    this.pos.set(pos.x, pos.y, pos.z);

    // ميل مع السرعة بنابض خفيف، لا يؤخر موضع السلة نفسه
    const max = rad(BASKET.maxTiltDeg) * (calm ? 0.4 : 1);
    const want = [clamp(-this.vel.x * 0.085, -max, max), clamp(this.vel.y * 0.07 - Math.min(0, this.vel.z) * 0.02, -max, max)];
    const w = 17;
    this.tiltV.x += ((want[0] - this.tilt.x) * w * w - this.tiltV.x * 2 * 0.62 * w) * dt;
    this.tiltV.y += ((want[1] - this.tilt.y) * w * w - this.tiltV.y * 2 * 0.62 * w) * dt;
    this.tilt.addScaledVector(this.tiltV, dt);
    this.tilt.x = clamp(this.tilt.x, -max * 1.25, max * 1.25);
    this.tilt.y = clamp(this.tilt.y, -max * 1.25, max * 1.25);

    for (const s of [this.sink, this.roll, this.pitch, this.flex]) s.step(dt);
    this.shrink = Math.max(0, this.shrink - dt / 0.3);
    this.glow += dt;
    bowl.uBowlGlow.value = smooth(this.glow / 0.07) * (1 - smooth((this.glow - 0.12) / 0.5));

    // الفوهة مائلة نحو اللاعب، ويتغير ميلها مع ارتفاع السلة حتى يبقى جوفها ظاهراً
    const below = Math.atan2(CAMERA.height - pos.y, -pos.z);
    const open = lerp(rad(22.2 + this.data.restTiltDeg), rad(25), smooth(reach));
    const back = clamp(open - below, rad(-5), rad(17));
    const sink = this.sink.x;
    const wide = 1 + this.flex.x * 0.45;
    g.position.set(pos.x, pos.y + sink, pos.z - sink * WEIGHT.back);
    g.rotation.set(back + this.tilt.y + this.pitch.x + sink * WEIGHT.wrist, -pos.x * 0.1, this.tilt.x + this.roll.x, 'YXZ');
    g.scale.set(wide, 1 - this.flex.x, wide).multiplyScalar(scale * (1 - 0.075 * Math.sin(Math.PI * smooth(this.shrink))));
    g.updateMatrixWorld(true);

    bowl.uBowlInv.value.copy(g.matrixWorld).invert();
    bowl.uBowlSun.value.copy(BOWL_SUN).transformDirection(bowl.uBowlInv.value);

    // الساعدان يتجهان إلى مرفقين خارج الصورة، فلا تنفصل اليد عن جسم اللاعب
    for (const arm of this.arms) {
      const elbow = a1.set(arm.side * 0.37 + pos.x * 0.45, CAMERA.height - 0.47, -0.42).applyMatrix4(bowl.uBowlInv.value);
      const dir = a2.copy(elbow).sub(arm.wrist).normalize();
      q1.setFromUnitVectors(arm.dir, dir);
      const angle = 2 * Math.acos(clamp(Math.abs(q1.w), 0, 1));
      q2.identity().slerp(q1, Math.min(1, rad(34) / Math.max(angle, 1e-4)) * 0.9);
      arm.bone.quaternion.copy(q2).multiply(arm.rest);
    }

    const down = a3.set(0, -5.2, 0).addScaledVector(this.acc, calm ? -0.2 : -0.55).applyQuaternion(q1.copy(g.quaternion).invert());
    // الفوهة مائلة نحو اللاعب، فلو تُركت الثمار لميلها لاختبأت خلف الحافة القريبة. تُدفع برفق إلى الجهة التي يراها
    down.z -= 5.2 * (Math.sin(back) + BASKET.pileLean);
    this.pile.step(Math.min(dt, 1 / 30), down);
  }

  /** نقطة أو سرعة من المشهد إلى فضاء السلة. */
  toLocal(p: V3, out: THREE.Vector3): THREE.Vector3 {
    return out.set(p.x, p.y, p.z).applyMatrix4(bowl.uBowlInv.value);
  }
  dirToLocal(v: V3, out: THREE.Vector3): THREE.Vector3 {
    return out.set(v.x, v.y, v.z).applyQuaternion(q1.copy(this.group.quaternion).invert());
  }
}
