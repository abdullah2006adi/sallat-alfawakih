// اختبار الكتابة العربية: ثمار على مسار الرمي الفعلي عند لحظات محددة من الطيران، بمقاسات اللعبة نفسها.
import * as THREE from 'three';
import { LEVELS, THROWERS } from '../src/config';
import { arcAt, growth, makeArc } from '../src/core/ballistics';
import { FRUITS, type FruitKind } from '../src/core/fruits';
import { lerp } from '../src/core/math';
import { releasePoint } from '../src/core/sim';
import { View } from '../src/core/view';
import { Loader } from '../src/render/assets';
import { Backdrop } from '../src/render/backdrop';
import { FruitKit } from '../src/render/fruit';
import { Labels, loadFonts } from '../src/render/label';
import { Stage } from '../src/render/stage';
import '../src/ui/style.css';
import backdropUrl from '../src/assets/scene/backdrop.webp?url';
import mapsUrl from '../src/assets/scene/maps.webp?url';
import cairoUrl from '../src/assets/fonts/cairo.woff2?url';
import amiriUrl from '../src/assets/fonts/amiri.woff2?url';
import { fakeFruits } from './placeholder';

const models = import.meta.glob('../src/assets/models/*', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const stage = new Stage(document.querySelector<HTMLCanvasElement>('#stage')!);
const loader = new Loader(() => {});
const [map, maps, cairo, amiri] = await Promise.all([loader.texture(backdropUrl), loader.texture(mapsUrl), loader.bytes(cairoUrl), loader.bytes(amiriUrl)]);
await loadFonts(cairo, amiri);
const backdrop = new Backdrop(map, maps);
stage.scene.add(backdrop.group);

const real = models['../src/assets/models/fruits.glb'];
const src = real && !location.search.includes('fake') ? { gltf: await loader.gltf(real), shapes: await (await fetch(models['../src/assets/models/fruits.json'])).json() } : fakeFruits();
const labels = new Labels(stage.renderer);
const kit = new FruitKit(src.gltf, src.shapes, labels, 8);

const touch = matchMedia('(pointer: coarse)').matches;
stage.resize(innerWidth, innerHeight, new View({ width: innerWidth, height: innerHeight, touch }));

type Shot = [FruitKind, string, number, number, number]; // النوع، والكلمة، والرامي، ونسبة الطيران، وموضع الوصول
const sets: Record<string, Shot[]> = {
  half: [
    ['apple', 'الصلاة', 0, 0.5, -0.7],
    ['watermelon', 'الوقوف بعرفة', 1, 0.5, -0.25],
    ['orange', 'الزكاة', 1, 0.5, 0.2],
    ['banana', 'صلاة التراويح', 2, 0.5, 0.6],
    ['grapes', 'الحج', 2, 0.35, 0.75],
    ['mango', 'رمي الجمرات', 0, 0.35, -0.2],
  ],
  near: [
    ['pomegranate', 'الاستخارة', 0, 0.8, -0.62],
    ['melon', 'الشهادتان', 1, 0.9, -0.05],
    ['pineapple', 'زكاة الفطر', 2, 0.9, 0.55],
    ['lemon', 'الطواف', 2, 0.25, 0.6],
    ['pear', 'السعي', 0, 0.25, -0.5],
    ['pumpkin', 'الاعتكاف', 1, 0.6, 0.3],
  ],
  wrap: [
    ['greenApple', 'الفجر', 0, 0.9, -0.7],
    ['watermelon', 'سُنَّةٌ مُؤَكَّدَةٌ', 1, 0.9, 0],
    ['apple', 'التجارة', 2, 0.9, 0.65],
  ],
};
const T = LEVELS.medium.flightTime;
const v = stage.view;
for (const [kind, word, thrower, f, tx] of sets[location.hash.slice(1)] ?? sets.half) {
  const r = lerp(v.dMin, v.dMax, FRUITS[kind].size) / 2;
  const arc = makeArc(releasePoint(thrower, 0), { x: tx * v.xMax, y: (v.yTop + v.yBottom) / 2, z: v.catchZ }, T, 0.28);
  const fruit = kit.take(kind);
  fruit.setWord(word);
  fruit.label = 1;
  arcAt(arc, f * T, fruit.group.position as THREE.Vector3);
  fruit.group.scale.setScalar(r * growth(f * T, T));
  fruit.group.lookAt(stage.camera.position.set(0, 1.12, 0));
  fruit.group.rotateZ(0.1 * Math.sin(tx * 9));
  stage.scene.add(fruit.group);
}
console.log(THROWERS.length, 'throwers', real ? 'real fruits' : 'placeholder');
stage.renderer.setAnimationLoop((now) => {
  backdrop.update(now / 1000);
  stage.follow(0, (v.yTop + v.yBottom) / 2, 0.016, 0);
  stage.render();
});
Object.assign(window, { ready: true });
