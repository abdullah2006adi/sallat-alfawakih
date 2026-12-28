// أشكال رمادية مؤقتة للتجربة قبل وصول المجسمات النهائية. لا تدخل النسخة النهائية.
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BASKET } from '../src/config';
import { FRUITS, KINDS, type FruitKind } from '../src/core/fruits';
import type { BasketData } from '../src/render/basket';
import type { FruitShape } from '../src/render/fruit';
import { JOINTS, PARENT, type Joint, type ManData } from '../src/render/rig';

const COLOR: Record<FruitKind, string> = {
  apple: '#a3231f', greenApple: '#8fae2f', orange: '#e0801c', pomegranate: '#a2302f', mango: '#e39a2c', pear: '#b9b83a', lemon: '#e8cf3a',
  banana: '#e6c23c', grapes: '#4a2350', watermelon: '#3f7a35', melon: '#c9a268', pumpkin: '#d9711c', pineapple: '#c08a2d',
};

export function fakeFruits(): { gltf: GLTF; shapes: Record<string, FruitShape> } {
  const scene = new THREE.Group();
  const shapes: Record<string, FruitShape> = {};
  for (const k of KINDS) {
    const wide = FRUITS[k].wide && !FRUITS[k].card;
    const half = wide ? [1.1, 0.84, 0.9] : [1, 0.95, 1];
    const g = new THREE.SphereGeometry(1, 32, 24);
    g.scale(half[0], half[1], half[2]);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: COLOR[k], roughness: 0.55 }));
    m.name = k;
    scene.add(m);
    shapes[k] = { half, label: wide ? { x: 0, y: 0, w: 0.88, h: 0.42 } : { x: 0, y: -0.02, w: 0.76, h: 0.44 }, color: COLOR[k], stem: [0, half[1], 0], tagZ: 0.98 };
  }
  return { gltf: { scene } as unknown as GLTF, shapes };
}

/** دمية رمادية بالمفاصل نفسها، لاختبار الحركة. */
export function fakeMan(height: number, color: string): { model: THREE.Object3D; data: ManData } {
  const k = height / 1.75;
  const left: Record<string, [number, number, number]> = {
    pelvis: [0, 0.95, 0], spine: [0, 1.08, 0], chest: [0, 1.25, 0], neck: [0, 1.47, -0.01], head: [0, 1.56, 0.01],
    clavL: [0.03, 1.42, 0], upperArmL: [0.19, 1.42, 0], foreArmL: [0.24, 1.14, -0.02], handL: [0.27, 0.88, 0.03], fingersL: [0.275, 0.8, 0.05], thumbL: [0.25, 0.84, 0.07],
    thighL: [0.1, 0.92, 0], shinL: [0.11, 0.5, 0.01], footL: [0.12, 0.09, -0.03],
  };
  const joints: Record<string, number[]> = {};
  for (const j of JOINTS) {
    const own = left[j];
    const l = own ?? left[j.replace(/R$/, 'L')];
    joints[j] = [l[0] * (own ? 1 : -1) * k, l[1] * k, l[2] * k];
  }
  const palm = (sign: number) => ({ pos: [sign * 0.255 * k, 0.815 * k, 0.04 * k], normal: [-sign, 0, 0] });
  const data: ManData = { height, joints, palm: { L: palm(1), R: palm(-1) } };
  const root = new THREE.Group();
  const bones = {} as Record<Joint, THREE.Object3D>;
  const at = (j: Joint) => new THREE.Vector3().fromArray(joints[j]);
  const mat = (c: string, roughness: number) => new THREE.MeshStandardMaterial({ color: c, roughness });
  const cloth = mat(color, 0.9);
  const skin = mat('#a8765a', 0.7);
  const pants = mat('#4a3f35', 0.95);
  for (const j of JOINTS) {
    const o = new THREE.Object3D();
    o.name = j;
    const p = PARENT[j];
    o.position.copy(at(j));
    if (p) o.position.sub(at(p));
    (p ? bones[p] : root).add(o);
    bones[j] = o;
  }
  const ball = (r: number, m: THREE.Material, p = new THREE.Vector3(), s = [1, 1, 1]) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r * k, 16, 12), m);
    b.position.copy(p);
    b.scale.fromArray(s);
    return b;
  };
  const limb = (from: Joint, to: Joint, r0: number, r1: number, m: THREE.Material) => {
    const d = at(to).sub(at(from));
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r1 * k, r0 * k, d.length(), 14), m);
    mesh.position.copy(d).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    bones[from].add(mesh, ball(r0, m), ball(r1, m, d));
  };
  const p = (x: number, y: number, z: number) => new THREE.Vector3(x * k, y * k, z * k);
  bones.pelvis.add(ball(0.15, pants, p(0, 0.02, 0), [1.1, 0.8, 0.75]));
  bones.spine.add(ball(0.15, cloth, p(0, 0.04, 0), [1.05, 1, 0.75]));
  bones.chest.add(ball(0.17, cloth, p(0, 0.08, 0), [1.1, 1, 0.7]));
  bones.neck.add(ball(0.055, skin, p(0, 0.03, 0)));
  bones.head.add(ball(0.1, skin, p(0, 0.07, 0.01), [0.85, 1.15, 0.95]), ball(0.02, skin, p(0, 0.06, 0.11)));
  for (const s of ['L', 'R'] as const) {
    limb(`upperArm${s}`, `foreArm${s}`, 0.055, 0.045, cloth);
    limb(`foreArm${s}`, `hand${s}`, 0.042, 0.03, skin);
    bones[`hand${s}`].add(ball(0.045, skin, at(`fingers${s}`).sub(at(`hand${s}`)).multiplyScalar(0.6), [0.45, 1, 0.9]));
    bones[`fingers${s}`].add(ball(0.05, skin, p(0, -0.045, 0.01), [0.32, 1, 0.75]));
    bones[`thumb${s}`].add(ball(0.03, skin, p(0, -0.02, 0.01), [0.45, 1, 0.45]));
    limb(`thigh${s}`, `shin${s}`, 0.085, 0.06, pants);
    limb(`shin${s}`, `foot${s}`, 0.058, 0.04, pants);
    bones[`foot${s}`].add(ball(0.05, skin, p(0, -0.05, 0.07), [0.85, 0.7, 2.4]));
  }
  return { model: root, data };
}

/** سلة رمادية بيضاوية ويدان مبسطتان. الأصل مركز الفوهة. */
export function fakeBasket(): { gltf: GLTF; data: BasketData } {
  const a = BASKET.mouthWidth / 2;
  const b = BASKET.mouthDepth / 2;
  const inner = [0, -0.05, -0.1, -0.15, -0.2, -0.215].map((y) => {
    const f = 1 - 0.38 * (-y / 0.215) ** 2.2;
    return { y, a: (a - 0.025) * f, b: (b - 0.025) * f };
  });
  const scene = new THREE.Group();
  const root = new THREE.Object3D();
  root.name = 'basketRoot';
  scene.add(root);
  const straw = new THREE.MeshStandardMaterial({ color: '#b98a4a', roughness: 0.85, side: THREE.DoubleSide });
  const pts = [...inner].reverse().map((s) => new THREE.Vector2(s.a / inner[0].a, s.y));
  const wicker = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0.001, inner[5].y), ...pts], 48), straw);
  wicker.scale.set(inner[0].a, 1, inner[0].b);
  wicker.name = 'wicker';
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 10, 60), straw);
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(a - 0.012, b - 0.012, 0.5);
  root.add(wicker, rim);
  const skin = new THREE.MeshStandardMaterial({ color: '#b98262', roughness: 0.7 });
  const wrist: Record<'L' | 'R', number[]> = { L: [-a - 0.06, -0.09, 0.1], R: [a + 0.06, -0.09, 0.1] };
  for (const s of ['L', 'R'] as const) {
    const k = s === 'L' ? -1 : 1;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 18, 14), skin);
    hand.position.set(k * (a + 0.02), -0.05, 0.05);
    hand.scale.set(0.6, 1, 1.1);
    root.add(hand);
    const bone = new THREE.Object3D();
    bone.name = `foreArm${s}`;
    bone.position.fromArray(wrist[s]);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.05, 0.42, 16), skin);
    arm.position.y = -0.2;
    const swing = new THREE.Group();
    swing.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(k * 0.18, -0.55, 0.8).normalize());
    swing.add(arm);
    bone.add(swing);
    root.add(bone);
  }
  const dir = (k: number) => new THREE.Vector3(k * 0.18, -0.55, 0.8).normalize().toArray();
  const data: BasketData = { restTiltDeg: 9, inner, rim: { a, b, r: 0.022 }, wrist, arm: { L: dir(-1), R: dir(1) } };
  return { gltf: { scene } as unknown as GLTF, data };
}
