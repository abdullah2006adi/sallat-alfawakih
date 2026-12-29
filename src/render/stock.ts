// الثمار الحية على الأغصان وعند الأقدام: ما يُقطف هو ما يراه اللاعب، وينبت مكانه غيره بهدوء.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FRUIT, THROWERS } from '../config';
import { FRUITS, type FruitKind } from '../core/fruits';
import { clamp, lerp, rad, smooth } from '../core/math';
import type { StockSlot } from '../core/sim';
import type { View } from '../core/view';
import { TAN_H_REF } from '../core/view';
import { wind } from './backdrop';
import { handRadius, type FruitKit } from './fruit';
import type { Blobs } from './fx';

interface Slot {
  thrower: number;
  cfg: StockSlot;
  mesh: THREE.Mesh;
  twig: THREE.Object3D | null;
  kind: FruitKind;
  r: number;
  grownAt: number; // لحظة بدء النمو
  taken: boolean;
  shake: number;
  phase: number;
  pos: THREE.Vector3;
}

/** طول الغصين الظاهر فوق كل ثمرة معلقة حتى يبلغ غصناً مرسوماً في الخلفية. */
const TWIG = [[0.24, 0.1, 0.12], [0.27, 0.3], [0.18]];

/** ألوان أوراق الشجرة قرب كل رجل، مقيسة من الصورة: من المظلل إلى الذي تنفذ منه الشمس. */
const LEAF = [
  ['#4d5a1e', '#adb15c'],
  ['#3f4b1c', '#858c42'],
  ['#364219', '#6a7336'],
];

/** نقش الورقة: نصف أفتح من نصف، وعرق أوسط، وعروق رفيعة. لونها يأتي من رؤوسها. */
function leafTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, '#b9b9a6');
  g.addColorStop(0.49, '#d9d9c8');
  g.addColorStop(0.51, '#e6e6d6');
  g.addColorStop(1, '#ffffff');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 128);
  x.strokeStyle = 'rgba(70,72,30,0.14)';
  x.lineWidth = 1.5;
  for (let y = 4; y < 128; y += 14) {
    x.beginPath();
    x.moveTo(0, y - 12);
    x.quadraticCurveTo(22, y - 4, 32, y + 6);
    x.quadraticCurveTo(42, y - 4, 64, y - 12);
    x.stroke();
  }
  x.strokeStyle = '#fffff0';
  x.lineWidth = 2.6;
  x.beginPath();
  x.moveTo(32, 0);
  x.lineTo(32, 128);
  x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** ورقة مقصوصة بشكلها لا بشفافية، فحافتها نظيفة: ضيقة عند العنق، واسعة عند ثلثها، ومدببة الطرف. */
function leafShape(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 0.105, 2, 7);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) + 0.0525;
    const half = 0.0265 * Math.sin(Math.PI * Math.pow(y / 0.105, 0.78)) ** 0.85;
    const x = p.getX(i) * 2 * half;
    p.setXYZ(i, x, y, -(y ** 2) * 3.6 - Math.abs(x) * 0.35);
  }
  return g;
}

export class Stock {
  readonly group = new THREE.Group();
  readonly slots: Slot[] = [];
  private readonly leafGeo = leafShape();
  /** بلا إضاءة كالأوراق المرسومة حولها، فلا تسودّ والشمس خلفها. */
  private readonly leafMat = new THREE.MeshBasicMaterial({ map: leafTexture(), side: THREE.DoubleSide, vertexColors: true, toneMapped: false });
  private readonly twigMat = new THREE.MeshBasicMaterial({ color: '#51432f', toneMapped: false });
  private touch = false;

  constructor(private readonly kit: FruitKit) {
    THROWERS.forEach((c, thrower) =>
      c.slots.forEach((s, k) => {
        const mesh = kit.plain('apple');
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.visible = false;
        const pos = new THREE.Vector3(c.x + s.x, s.y, c.z + s.z);
        const twig = s.source === 'tree' ? this.makeTwig(thrower * 7 + k, TWIG[thrower][k], LEAF[thrower]) : null;
        if (twig) this.group.add(twig);
        this.group.add(mesh);
        this.slots.push({ thrower, cfg: { ...s, kind: 'apple' }, mesh, twig, kind: 'apple', r: 0.05, grownAt: -9, taken: true, shake: 0, phase: thrower * 1.7 + k * 2.3, pos });
      }),
    );
  }

  /** غصين يتدلى من الشجرة بأوراقه، وتتعلق به الثمرة. أصله أعلاها. */
  private makeTwig(seed: number, long: number, [dark, light]: string[]): THREE.Object3D {
    const g = new THREE.Group();
    const r = (i: number) => {
      const x = Math.sin(seed * 12.9 + i * 78.2) * 43758.5;
      return x - Math.floor(x);
    };
    const lean = r(1) > 0.5 ? 1 : -1;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.012, 0),
      new THREE.Vector3(0.006 * lean, long * 0.18, -0.004),
      new THREE.Vector3(0.05 * lean, long * 0.5, -0.03),
      new THREE.Vector3((0.1 + 0.08 * r(2)) * lean, long, -0.09),
    ]);
    // يغلظ كلما صعد، ثم يدق طرفه بين الأوراق
    const tube = new THREE.TubeGeometry(curve, 12, 1, 6);
    const rings = tube.attributes.position;
    const c0 = new THREE.Vector3();
    const v0 = new THREE.Vector3();
    for (let i = 0; i < rings.count; i++) {
      const t = Math.floor(i / 7) / 12;
      curve.getPointAt(t, c0);
      v0.fromBufferAttribute(rings, i).sub(c0).multiplyScalar((0.0032 + 0.0048 * t) * (1 - smooth((t - 0.72) / 0.28))).add(c0);
      rings.setXYZ(i, v0.x, v0.y, v0.z);
    }
    const stem = new THREE.Mesh(tube, this.twigMat);
    stem.castShadow = true;
    g.add(stem);
    const leaf = new THREE.Object3D();
    const count = Math.round(6 + long * 22);
    const tint = new THREE.Color();
    const lit = new THREE.Color(light);
    const parts = Array.from({ length: count }, (_, i) => {
      // بعضها حول عنق الثمرة، وبقيتها على طول الغصين، وكلها مائلة إلى أسفل
      const t = i < 3 ? 0.1 + 0.07 * i : 0.25 + 0.75 * ((i - 3) / (count - 3));
      leaf.position.copy(curve.getPoint(t));
      // تتدلى متفرقة يميناً ويساراً، ووجهها إلى اللاعب مع التفات متفاوت
      const side = i % 2 ? 1 : -1;
      leaf.rotation.set(rad(-18 + 50 * r(i + 3)), rad(-38 + 76 * r(i + 11)), side * rad(62 + 78 * r(i + 31)), 'ZYX');
      leaf.scale.setScalar(0.72 + 0.5 * r(i + 20));
      leaf.updateMatrix();
      const one = this.leafGeo.clone().applyMatrix4(leaf.matrix);
      const sun = r(i + 40) ** 1.3;
      const n = one.attributes.position.count;
      const col = new Float32Array(n * 3);
      // طرف الورقة أفتح من عنقها
      for (let j = 0; j < n; j++) tint.set(dark).lerp(lit, clamp(sun + 0.3 * (1 - Math.floor(j / 3) / 7) - 0.12, 0, 1)).toArray(col, j * 3);
      one.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return one;
    });
    const leaves = new THREE.Mesh(mergeGeometries(parts), this.leafMat);
    leaves.castShadow = true;
    g.add(leaves);
    return g;
  }

  setView(view: View) {
    this.touch = view.touch;
  }

  private radius(kind: FruitKind): number {
    const [a, b] = this.touch ? [FRUIT.touchDiameterMin, FRUIT.touchDiameterMax] : [FRUIT.diameterMin, FRUIT.diameterMax];
    return handRadius(kind, lerp(a, b, FRUITS[kind].size) / 2);
  }

  /** ثمار شاشة البداية، قبل أن تكون هناك جولة. */
  decorate() {
    const tree: FruitKind[] = ['apple', 'pear', 'orange', 'mango', 'banana', 'pomegranate'];
    const ground: FruitKind[] = ['pumpkin', 'watermelon', 'melon', 'pineapple', 'watermelon'];
    this.fill(THROWERS.map((c) => c.slots.map((s) => ({ ...s, kind: (s.source === 'tree' ? tree : ground).shift()! }))), -9);
  }

  /** يعرض مخزون الجولة كله: ما تغير نوعه ينمو في مكانه أثناء العد التنازلي. */
  fill(stock: StockSlot[][], time: number) {
    let i = 0;
    for (const mine of stock) {
      for (const cfg of mine) {
        const s = this.slots[i];
        if (s.taken || s.kind !== cfg.kind) this.plant(s, cfg, time + 0.08 * i);
        else s.cfg = cfg;
        i++;
      }
    }
  }

  private plant(s: Slot, cfg: StockSlot, at: number) {
    s.cfg = cfg;
    s.kind = cfg.kind;
    s.r = this.radius(cfg.kind);
    this.kit.dress(s.mesh, cfg.kind);
    s.grownAt = at;
    s.taken = false;
    // وجهها إلى اللاعب مع التفات يسير، فلا يظهر ظهرها ولا موضع التقاء نقوشها
    const turn = Math.sin(s.phase * 31 + at * 7);
    s.mesh.rotation.set(0, turn * 0.6, 0);
    if (cfg.source === 'ground') s.mesh.rotation.set(0.12 * Math.sin(s.phase * 5), turn * 0.45, 0.2 * Math.sin(s.phase * 3));
  }

  private find(thrower: number, slot: number): Slot {
    return this.slots.filter((s) => s.thrower === thrower)[slot];
  }

  /** مركز الثمرة الآن في المشهد. */
  center(thrower: number, slot: number, out = new THREE.Vector3()): THREE.Vector3 {
    const s = this.find(thrower, slot);
    return out.set(s.pos.x, s.cfg.source === 'ground' ? s.r * this.kit.shape(s.kind).half[1] * 0.97 : s.pos.y, s.pos.z);
  }

  /** قُطفت: تختفي من مكانها، ويهتز غصنها، وينبت غيرها بعد حين. */
  take(thrower: number, slot: number, next: StockSlot, time: number): THREE.Quaternion {
    const s = this.find(thrower, slot);
    const q = s.mesh.quaternion.clone();
    s.taken = true;
    s.mesh.visible = false;
    s.shake = 1;
    const cfg = { ...next };
    s.grownAt = time + 1.3 + (s.phase % 0.6);
    s.cfg = cfg;
    return q;
  }

  update(time: number, dt: number, blobs: Blobs) {
    for (const s of this.slots) {
      if (s.taken && s.grownAt > 0 && time >= s.grownAt) this.plant(s, s.cfg, time);
      const grow = s.taken ? 0 : smooth((time - s.grownAt) / 0.9);
      s.shake *= Math.exp(-dt / 0.35);
      const c = this.center(s.thrower, this.slots.filter((x) => x.thrower === s.thrower).indexOf(s), s.mesh.position);
      const tree = s.cfg.source === 'tree';
      let sway = { x: 0, y: 0 };
      if (tree) {
        // إحداثيا الموضع في الصورة الأصلية، فيتمايل مع أوراقها
        const w = wind(0.5 + c.x / (-c.z * TAN_H_REF) / 2, 0.3, time);
        const k = 0.0115;
        sway = { x: w.x * k + Math.sin(time * 19 + s.phase) * 0.016 * s.shake, y: w.y * k * 0.6 + Math.abs(Math.sin(time * 14)) * 0.02 * s.shake };
      }
      c.x += sway.x;
      c.y += sway.y;
      s.mesh.visible = !s.taken && grow > 0.02;
      s.mesh.scale.setScalar(Math.max(0.001, s.r * grow));
      if (s.twig) {
        const top = this.kit.shape(s.taken ? s.cfg.kind : s.kind).stem;
        s.twig.position.set(c.x, c.y + s.r * top[1] * 0.92, c.z);
        s.twig.rotation.z = sway.x * 2.2;
      }
      if (!tree && !s.taken) blobs.put(c.x + 0.02, c.z + 0.01, s.r * 1.25 * grow, 0, 0.85);
    }
  }
}
