// أشكال رمادية مؤقتة للتجربة قبل وصول المجسمات النهائية. لا تدخل النسخة النهائية.
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { FRUITS, KINDS, type FruitKind } from '../src/core/fruits';
import type { FruitShape } from '../src/render/fruit';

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
