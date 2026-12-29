// الثمار الحية على الأغصان وعند الأقدام: ما يُقطف هو ما يراه اللاعب، وينبت مكانه غيره بهدوء.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FRUIT, THROWERS } from '../config';
import { FRUITS, type FruitKind } from '../core/fruits';
import { lerp, rad, smooth } from '../core/math';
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

/** ورقة منحنية بخامة مرسومة، تتكرر حول كل عنق. */
function leafTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const x = c.getContext('2d')!;
  const shape = new Path2D('M64 6 C 112 60 122 150 66 250 C 6 160 14 62 64 6 Z');
  const g = x.createLinearGradient(10, 0, 118, 0);
  g.addColorStop(0, '#3f5a1c');
  g.addColorStop(0.48, '#5d7a2a');
  g.addColorStop(0.52, '#4d6a22');
  g.addColorStop(1, '#76923a');
  x.fillStyle = g;
  x.fill(shape);
  x.clip(shape);
  x.strokeStyle = 'rgba(196,208,128,0.75)';
  x.lineWidth = 3;
  x.beginPath();
  x.moveTo(64, 6);
  x.quadraticCurveTo(70, 130, 66, 250);
  x.stroke();
  x.lineWidth = 1.4;
  x.strokeStyle = 'rgba(190,204,120,0.4)';
  for (let i = 1; i < 9; i++) {
    const y = 14 + i * 25;
    x.beginPath();
    x.moveTo(66, y + 14);
    x.quadraticCurveTo(96, y - 2, 118, y - 20);
    x.moveTo(66, y + 14);
    x.quadraticCurveTo(38, y - 2, 12, y - 20);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Stock {
  readonly group = new THREE.Group();
  readonly slots: Slot[] = [];
  private readonly leafGeo: THREE.BufferGeometry;
  private readonly leafMat: THREE.MeshStandardMaterial;
  private readonly twigMat = new THREE.MeshStandardMaterial({ color: '#5a4228', roughness: 0.95 });
  private touch = false;

  constructor(private readonly kit: FruitKit) {
    const g = new THREE.PlaneGeometry(0.036, 0.078, 2, 4);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, -((p.getY(i) + 0.039) ** 2) * 4.5 - Math.abs(p.getX(i)) * 0.35);
    g.translate(0, 0.039, 0);
    g.computeVertexNormals();
    this.leafGeo = g;
    this.leafMat = new THREE.MeshStandardMaterial({ map: leafTexture(), side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.62, color: '#dfe6c4' });
    THROWERS.forEach((c, thrower) =>
      c.slots.forEach((s, k) => {
        const mesh = kit.plain('apple');
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.visible = false;
        const pos = new THREE.Vector3(c.x + s.x, s.y, c.z + s.z);
        const twig = s.source === 'tree' ? this.makeTwig(thrower * 7 + k) : null;
        if (twig) this.group.add(twig);
        this.group.add(mesh);
        this.slots.push({ thrower, cfg: { ...s, kind: 'apple' }, mesh, twig, kind: 'apple', r: 0.05, grownAt: -9, taken: true, shake: 0, phase: thrower * 1.7 + k * 2.3, pos });
      }),
    );
  }

  /** عنق رفيع صاعد إلى الأغصان، وعليه أوراق قليلة. أصله أعلى الثمرة. */
  private makeTwig(seed: number): THREE.Object3D {
    const g = new THREE.Group();
    const r = (i: number) => {
      const x = Math.sin(seed * 12.9 + i * 78.2) * 43758.5;
      return x - Math.floor(x);
    };
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.012, 0), new THREE.Vector3(0.008, 0.05, -0.004), new THREE.Vector3(0.03 - 0.06 * r(1), 0.15, -0.03), new THREE.Vector3(0.1 - 0.2 * r(2), 0.34, -0.07)]);
    const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.0042, 5), this.twigMat);
    stem.castShadow = true;
    g.add(stem);
    const leaf = new THREE.Object3D();
    const parts = Array.from({ length: 8 }, (_, i) => {
      leaf.position.copy(curve.getPoint(0.12 + 0.86 * (i / 8)));
      leaf.rotation.set(rad(70 + 60 * r(i + 3)), i * 2.4 + r(i + 11), 0, 'YXZ');
      leaf.scale.setScalar(0.75 + 0.55 * r(i + 20));
      leaf.updateMatrix();
      return this.leafGeo.clone().applyMatrix4(leaf.matrix);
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

  /** يعرض مخزون الجولة كله دفعة واحدة. */
  fill(stock: StockSlot[][]) {
    let i = 0;
    for (const mine of stock) for (const s of mine) this.plant(this.slots[i++], s, -9);
  }

  private plant(s: Slot, cfg: StockSlot, at: number) {
    s.cfg = cfg;
    s.kind = cfg.kind;
    s.r = this.radius(cfg.kind);
    this.kit.dress(s.mesh, cfg.kind);
    s.grownAt = at;
    s.taken = false;
    s.mesh.rotation.set(0, s.phase * 3.1 + at * 0.7, 0);
    if (cfg.source === 'ground') s.mesh.rotation.set(0.25 * Math.sin(s.phase * 5), s.phase * 3.1, 0.3 * Math.sin(s.phase * 3));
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
