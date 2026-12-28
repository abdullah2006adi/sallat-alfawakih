// المؤثرات: لمعان ذهبي، وأوراق، وغبار مضيء، وطيور بعيدة، وظلال أرضية ناعمة. كل نوع رسمة واحدة للبطاقة.
import * as THREE from 'three';
import { clamp, lerp, type V3 } from '../core/math';

const GLOW = 0;
const STAR = 1;
const LEAF = 2;
const BIRD = 3;
const RING = 4;

interface Particle {
  kind: number;
  p: THREE.Vector3;
  v: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  grow: number;
  rot: number;
  spin: number;
  flip: number;
  gravity: number;
  drag: number;
  sway: number;
  alpha: number;
  color: [number, number, number];
  follow: THREE.Object3D | null; // ملتصقة بالسلة
}

const GOLD: [number, number, number][] = [
  [1, 0.86, 0.46],
  [1, 0.77, 0.32],
  [1, 0.94, 0.7],
];
const GREEN: [number, number, number][] = [
  [0.42, 0.56, 0.17],
  [0.33, 0.47, 0.13],
  [0.55, 0.64, 0.22],
  [0.24, 0.38, 0.11],
];
const AUTUMN: [number, number, number][] = [
  [0.93, 0.72, 0.24],
  [0.98, 0.82, 0.36],
  [0.83, 0.56, 0.15],
];

const vertex = /* glsl */ `
attribute vec4 aPos;    // الموضع والحجم
attribute vec4 aLook;   // الدوران، والنوع، والشفافية، والانقلاب
attribute vec3 aColor;
varying vec2 vP;
varying vec4 vLook;
varying vec3 vColor;
void main() {
  vP = position.xy;
  vLook = aLook;
  vColor = aColor;
  vec4 mv = viewMatrix * vec4(aPos.xyz, 1.0);
  float c = cos(aLook.x), s = sin(aLook.x);
  vec2 q = position.xy * aPos.w;
  if (aLook.y > 1.5 && aLook.y < 2.5) q.x *= aLook.w;
  mv.xy += mat2(c, s, -s, c) * q;
  gl_Position = projectionMatrix * mv;
}`;

const fragment = /* glsl */ `
varying vec2 vP;
varying vec4 vLook;
varying vec3 vColor;
void main() {
  float k = vLook.y;
  float r = length(vP);
  vec3 c = vColor;
  float a = 0.0, add = 0.0;
  if (k < 0.5) {                      // توهج ناعم
    a = pow(max(0.0, 1.0 - r), 2.2);
    add = 0.8;
  } else if (k < 1.5) {               // بريق رباعي
    vec2 q = abs(vP);
    float core = pow(max(0.0, 1.0 - r * 2.6), 2.0);
    float ray = max(0.0, 1.0 - q.x) * smoothstep(0.075, 0.0, q.y) + max(0.0, 1.0 - q.y) * smoothstep(0.075, 0.0, q.x);
    a = clamp(core * 1.4 + ray * 0.75 * (1.0 - r * 0.7), 0.0, 1.0);
    c = mix(c, vec3(1.0, 0.98, 0.9), core);
    add = 0.9;
  } else if (k < 2.5) {               // ورقة
    float y = vP.y;
    float w = 0.46 * pow(max(0.0, 1.0 - y * y), 0.75) * (1.0 - 0.22 * y);
    float d = abs(vP.x) - w;
    a = smoothstep(0.03, -0.03, d);
    float rib = smoothstep(0.05, 0.0, abs(vP.x)) * 0.25;
    float vein = 0.06 * sin((y + abs(vP.x) * 0.9) * 26.0);
    c *= 0.86 + 0.22 * vP.x * sign(vLook.w) + rib + vein;
  } else if (k < 3.5) {               // طائر بعيد: جناحان يخفقان
    float x = abs(vP.x);
    float y = vP.y - vLook.w * (x * 0.9 - x * x * 0.75) + 0.08;
    a = smoothstep(0.11, 0.02, abs(y) + x * 0.045) * step(x, 0.98);
  } else {                            // حلقة تتسع
    a = smoothstep(0.16, 0.0, abs(r - 0.82)) * 0.8;
    add = 0.85;
  }
  a *= vLook.z;
  if (a < 0.004) discard;
  gl_FragColor = vec4(c * a, a * (1.0 - add));
}`;

const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
const rnd = (a: number, b: number) => a + (b - a) * Math.random();
const v1 = new THREE.Vector3();

export class Fx {
  readonly mesh: THREE.Mesh;
  /** نصيب الجسيمات بحسب الجودة، ويقل مع خيار تقليل الحركة. */
  amount = 1;
  calm = false;
  private readonly list: Particle[] = [];
  private readonly pos: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly color: THREE.InstancedBufferAttribute;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private nextLeaf = 1;
  private nextBirds = 5;
  private motes = 0;

  constructor(private readonly max = 420) {
    const quad = new THREE.PlaneGeometry(2, 2);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    const attr = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage);
    this.pos = attr(4);
    this.look = attr(4);
    this.color = attr(3);
    this.geo.setAttribute('aPos', this.pos);
    this.geo.setAttribute('aLook', this.look);
    this.geo.setAttribute('aColor', this.color);
    this.geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }

  private add(o: Partial<Particle> & { kind: number; p: THREE.Vector3; size: number; life: number }) {
    if (this.list.length >= this.max) return;
    this.list.push({ v: new THREE.Vector3(), age: 0, grow: 0, rot: 0, spin: 0, flip: 0, gravity: 0, drag: 1.5, sway: 0, alpha: 1, color: pick(GOLD), follow: null, ...o });
  }

  private count(n: number) {
    return Math.max(1, Math.round(n * this.amount * (this.calm ? 0.45 : 1)));
  }

  /** الالتقاط الصحيح: لمعان ذهبي يصعد من الفوهة وأوراق خضراء. */
  good(at: V3, basket: THREE.Object3D, a: number, b: number) {
    const c = new THREE.Vector3(at.x, at.y, at.z);
    this.add({ kind: GLOW, p: new THREE.Vector3(0, -0.02, 0), size: a * 1.25, life: 0.55, alpha: 0.55, color: GOLD[0], follow: basket });
    for (let i = 0; i < this.count(26); i++) {
      const t = Math.random() * Math.PI * 2;
      const p = new THREE.Vector3(Math.cos(t) * a * rnd(0.7, 1), rnd(-0.01, 0.03), Math.sin(t) * b * rnd(0.7, 1)).applyMatrix4(basket.matrixWorld);
      this.add({
        kind: Math.random() < 0.45 ? STAR : GLOW, p, v: new THREE.Vector3((p.x - c.x) * rnd(0.6, 1.8), rnd(0.45, 1.25), (p.z - c.z) * rnd(0.4, 1.2)),
        size: rnd(0.008, 0.026), life: rnd(0.5, 1.05), drag: 2.1, gravity: 0.35, spin: rnd(-2, 2), alpha: rnd(0.7, 1),
      });
    }
    for (let i = 0; i < this.count(9); i++) {
      const t = Math.random() * Math.PI * 2;
      const p = new THREE.Vector3(Math.cos(t) * a * 0.6, 0.01, Math.sin(t) * b * 0.6).applyMatrix4(basket.matrixWorld);
      this.leaf(p, new THREE.Vector3(Math.cos(t) * rnd(0.3, 0.9), rnd(0.8, 1.7), Math.sin(t) * rnd(0.2, 0.7)), GREEN, rnd(0.014, 0.024), rnd(0.8, 1.3));
    }
  }

  private leaf(p: THREE.Vector3, v: THREE.Vector3, colors: [number, number, number][], size: number, life: number) {
    this.add({ kind: LEAF, p, v, size, life, color: pick(colors), rot: rnd(0, 6.3), spin: rnd(-3, 3), flip: rnd(4, 9), gravity: 1.5, drag: 1.9, sway: rnd(0.2, 0.5) });
  }

  /** الثمرة الفائتة: بريق خفيف وأوراق قليلة مكانها. */
  miss(at: V3, r: number) {
    const c = new THREE.Vector3(at.x, at.y, at.z);
    for (let i = 0; i < this.count(9); i++)
      this.add({ kind: i % 3 ? GLOW : STAR, p: c.clone().add(v1.randomDirection().multiplyScalar(r * rnd(0.4, 1))), v: new THREE.Vector3(rnd(-0.25, 0.25), rnd(0.05, 0.4), rnd(-0.2, 0.2)), size: rnd(0.012, 0.03), life: rnd(0.35, 0.7), alpha: 0.75 });
    for (let i = 0; i < this.count(3); i++) this.leaf(c.clone(), new THREE.Vector3(rnd(-0.5, 0.5), rnd(0.2, 0.8), rnd(-0.3, 0.3)), GREEN, rnd(0.016, 0.026), rnd(0.8, 1.2));
  }

  /** قطف من الغصن: ورقتان تتساقطان. */
  pluck(at: V3, ground: boolean) {
    const c = new THREE.Vector3(at.x, at.y, at.z);
    for (let i = 0; i < this.count(ground ? 3 : 4); i++)
      this.leaf(c.clone().add(v1.randomDirection().multiplyScalar(0.07)), new THREE.Vector3(rnd(-0.35, 0.35), rnd(-0.1, 0.35), rnd(-0.1, 0.3)), GREEN, rnd(0.02, 0.032), rnd(1.2, 2));
  }

  /** إتقان السؤال: أوراق ذهبية تنهمر لحظات. */
  mastery(at: V3) {
    for (let i = 0; i < this.count(46); i++) {
      const p = new THREE.Vector3(at.x + rnd(-1.5, 1.5), at.y + rnd(0.75, 1.35), at.z + rnd(-0.9, 0.35));
      this.add({ kind: LEAF, p, v: new THREE.Vector3(rnd(-0.2, 0.2), rnd(-0.35, 0.1), rnd(-0.1, 0.1)), size: rnd(0.014, 0.03), life: rnd(1.3, 2.3), color: pick(AUTUMN), rot: rnd(0, 6), spin: rnd(-3, 3), flip: rnd(4, 10), gravity: 0.55, drag: 1.5, sway: rnd(0.2, 0.6), age: -rnd(0, 0.35) });
    }
    for (let i = 0; i < this.count(24); i++)
      this.add({ kind: STAR, p: new THREE.Vector3(at.x + rnd(-1.1, 1.1), at.y + rnd(-0.1, 0.9), at.z + rnd(-0.5, 0.3)), v: new THREE.Vector3(0, rnd(-0.1, 0.15), 0), size: rnd(0.012, 0.035), life: rnd(0.6, 1.3), age: -rnd(0, 0.7), spin: rnd(-1, 1) });
  }

  /** ظهور الكلمة على الثمرة: ومضة صغيرة لا تختلف بين صحيح وخاطئ. */
  reveal(at: V3, r: number) {
    this.add({ kind: RING, p: new THREE.Vector3(at.x, at.y, at.z), size: r * 1.1, grow: 1.1, life: 0.32, alpha: 0.35, color: GOLD[2] });
  }

  /** ما يعيش في المشهد دائماً: غبار مضيء، وورقة تسقط من حين إلى حين، وسرب بعيد. */
  private ambient(dt: number) {
    const want = this.calm ? 8 : Math.round(34 * this.amount);
    while (this.motes < want) {
      this.motes++;
      this.add({ kind: GLOW, p: new THREE.Vector3(rnd(-4.2, 3.4), rnd(0.15, 2.7), rnd(-7.4, -1.6)), v: new THREE.Vector3(rnd(-0.03, 0.05), rnd(-0.015, 0.03), rnd(-0.02, 0.02)), size: rnd(0.006, 0.017), life: rnd(5, 11), age: rnd(0, 4), drag: 0, sway: 0.05, alpha: rnd(0.25, 0.6), color: [1, 0.9, 0.62], rot: 77 });
    }
    if (this.calm) return;
    this.nextLeaf -= dt;
    if (this.nextLeaf <= 0) {
      this.nextLeaf = rnd(1.1, 3) / Math.max(0.4, this.amount);
      this.add({ kind: LEAF, p: new THREE.Vector3(rnd(-3.4, 3.4), rnd(2.3, 3.1), rnd(-7.2, -4.6)), v: new THREE.Vector3(rnd(0, 0.2), -0.2, rnd(0, 0.15)), size: rnd(0.022, 0.036), life: rnd(5, 7), color: pick(Math.random() < 0.3 ? AUTUMN : GREEN), rot: rnd(0, 6), spin: rnd(-1.6, 1.6), flip: rnd(2, 4.5), gravity: 0.5, drag: 1.25, sway: rnd(0.35, 0.8) });
    }
    this.nextBirds -= dt;
    if (this.nextBirds <= 0) {
      this.nextBirds = rnd(16, 32);
      const side = Math.random() < 0.5 ? -1 : 1;
      const y = rnd(9.5, 13);
      const n = 3 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++)
        this.add({ kind: BIRD, p: new THREE.Vector3(side * 34 + rnd(-3, 3), y + rnd(-1.1, 1.1), -42 + rnd(-3, 3)), v: new THREE.Vector3(-side * rnd(3.1, 3.5), rnd(-0.05, 0.08), 0), size: rnd(0.34, 0.5), life: 24, drag: 0, flip: rnd(9, 12), alpha: 0.5, color: [0.32, 0.33, 0.33], age: 0 });
    }
  }

  update(dt: number) {
    this.ambient(dt);
    const { list } = this;
    const pos = this.pos.array as Float32Array;
    const look = this.look.array as Float32Array;
    const color = this.color.array as Float32Array;
    let n = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const q = list[i];
      q.age += dt;
      if (q.age >= q.life || (q.kind === LEAF && q.p.y < 0.01 && q.age > 0.2)) {
        if (q.rot === 77) this.motes--;
        list[i] = list[list.length - 1];
        list.pop();
        continue;
      }
      if (q.age < 0) continue;
      q.v.y -= q.gravity * dt;
      if (q.drag) q.v.multiplyScalar(Math.exp(-q.drag * dt));
      q.p.addScaledVector(q.v, dt);
      if (q.sway) q.p.x += Math.sin(q.age * 2.6 + q.life * 9) * q.sway * dt;
      q.rot += q.spin * dt;
      const t = q.age / q.life;
      const w = q.follow ? v1.copy(q.p).applyMatrix4(q.follow.matrixWorld) : q.p;
      const j = n * 4;
      pos[j] = w.x;
      pos[j + 1] = w.y;
      pos[j + 2] = w.z;
      pos[j + 3] = q.size * (1 + q.grow * t) * (q.kind === STAR ? 0.55 + 0.45 * Math.sin(t * Math.PI) + 0.12 * Math.sin(q.age * 31) : 1);
      look[j] = q.rot;
      look[j + 1] = q.kind;
      look[j + 2] = q.alpha * clamp(t / 0.1, 0, 1) * clamp((1 - t) / 0.35, 0, 1);
      look[j + 3] = q.kind === LEAF ? lerp(0.35, 1, Math.abs(Math.cos(q.age * q.flip))) * Math.sign(Math.cos(q.age * q.flip) || 1) : q.kind === BIRD ? 0.25 + 0.75 * Math.sin(q.age * q.flip) * (Math.sin(q.age * 0.9 + q.flip) > -0.3 ? 1 : 0.15) : 1;
      color.set(q.color, n * 3);
      n++;
    }
    this.geo.instanceCount = n;
    this.pos.needsUpdate = this.look.needsUpdate = this.color.needsUpdate = n > 0;
  }

  clear() {
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].rot !== 77) this.list.splice(i, 1);
  }
}

/** ظلال ناعمة على الأرض تحت الثمار الطائرة والساكنة وأقدام الرجال. */
export class Blobs {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private readonly alpha: THREE.InstancedBufferAttribute;
  private readonly m = new THREE.Matrix4();

  constructor(private readonly max = 40) {
    const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aAlpha', this.alpha);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: 'attribute float aAlpha; varying float vA; varying vec2 vP; void main() { vA = aAlpha; vP = position.xz; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; varying vec2 vP; void main() { float r = 1.0 - min(1.0, length(vP)); gl_FragColor = vec4(0.055, 0.065, 0.015, vA * r * r * (3.0 - 2.0 * r)); }',
      toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -40;
  }

  begin() {
    this.n = 0;
  }

  /** ظل في الموضع x,z. كلما ارتفع الجسم اتسع ظله وخف. */
  put(x: number, z: number, radius: number, height: number, strength = 0.6) {
    if (this.n >= this.max) return;
    const far = clamp(height / 2.4, 0, 1);
    const r = radius * (1.15 + far * 0.7);
    this.m.makeScale(r, 1, r * 0.8).setPosition(x, 0.012, z);
    this.mesh.setMatrixAt(this.n, this.m);
    this.alpha.setX(this.n, strength * (1 - far * 0.72));
    this.n++;
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.alpha.needsUpdate = true;
  }
}
