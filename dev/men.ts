// شريط لقطات لحركة الرمي: صف لكل رمية، وعمود لكل لحظة. #man=0&zoom=1&fake=1&side=1&rows=0.0,1.1 (نوع الرمية.الموضع)
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { THROWERS, THROW } from '../src/config';
import { arcAt, makeArc } from '../src/core/ballistics';
import { FRUITS, type FruitKind } from '../src/core/fruits';
import { releasePoint, type ThrowPlan, type ThrowStyle } from '../src/core/sim';
import { View } from '../src/core/view';
import { Loader } from '../src/render/assets';
import { Backdrop } from '../src/render/backdrop';
import { Man } from '../src/render/character';
import { handRadius } from '../src/render/fruit';
import type { ManData } from '../src/render/rig';
import { Stage } from '../src/render/stage';
import '../src/ui/style.css';
import backdropUrl from '../src/assets/scene/backdrop.webp?url';
import mapsUrl from '../src/assets/scene/maps.webp?url';
import { fakeMan } from './placeholder';

const q = new URLSearchParams(location.hash.slice(1));
const models = import.meta.glob('../src/assets/models/*', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const stage = new Stage(document.querySelector<HTMLCanvasElement>('#stage')!);
const loader = new Loader(() => {});
const [map, maps] = await Promise.all([loader.texture(backdropUrl), loader.texture(mapsUrl)]);
const backdrop = new Backdrop(map, maps);
stage.scene.add(backdrop.group);
const i = Number(q.get('man') ?? 0);
const id = THROWERS[i].id;
const url = models[`../src/assets/models/${id}.glb`];
const fake = !url || q.has('fake');
const src = fake
  ? fakeMan(THROWERS[i].height, ['#7f93a8', '#d8d0c0', '#6d6f45'][i])
  : { model: (await loader.gltf(url)).scene as THREE.Object3D, data: (await (await fetch(models['../src/assets/models/men.json'])).json())[id] as ManData };

const W = 1600;
const H = 900;
const view = new View({ width: W, height: H, touch: false });
stage.resize(W, H, view);
stage.setQuality(2);
const clocks = (q.get('t') ?? '-2.3,-1.8,-1.5,-1.3,-1.1,-0.9,-0.7,-0.45,-0.28,-0.12,0,0.12,0.26,0.6,1').split(',').map(Number);
const rows = (q.get('rows') ?? '0.0,1.1,2.2').split(',').map((x) => x.split('.').map(Number));
const cw = Number(q.get('cw') ?? 150);
const ch = Number(q.get('ch') ?? 250);
const sheet = document.createElement('canvas');
sheet.width = cw * clocks.length;
sheet.height = ch * rows.length;
Object.assign(sheet.style, { position: 'fixed', inset: '0', width: `${sheet.width}px`, height: `${sheet.height}px`, zIndex: '9' });
document.body.append(sheet);
const ctx = sheet.getContext('2d')!;
ctx.font = '12px sans-serif';

const cam = stage.camera;
const report: string[] = [];
rows.forEach(([style, slotIndex], row) => {
  const man = new Man(i, clone(src.model), src.data);
  stage.scene.add(man.group);
  const slot = THROWERS[i].slots[slotIndex];
  const kind: FruitKind = slot.source === 'ground' ? (['watermelon', 'pumpkin', 'melon'] as FruitKind[])[row % 3] : (['apple', 'orange', 'pomegranate'] as FruitKind[])[row % 3];
  const radius = 0.16;
  const start = releasePoint(i, style as ThrowStyle);
  const T0 = 10;
  const plan: ThrowPlan = {
    id: 1, thrower: i, style: style as ThrowStyle, kind, slot: slotIndex, question: 0, radius,
    pickAt: T0, grabAt: T0 + THROW.lead - THROW.grab, revealAt: T0 + THROW.lead - THROW.reveal, releaseAt: T0 + THROW.lead,
    word: '', correct: true, start, arc: null, waits: 0, shouted: false, state: 'planned',
  };
  const r0 = handRadius(kind, radius);
  const c = THROWERS[i];
  const at = { x: c.x + slot.x, y: slot.source === 'ground' ? r0 : slot.y, z: c.z + slot.z };
  man.begin(plan, at);
  const fruit = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), new THREE.MeshStandardMaterial({ color: slot.source === 'ground' ? '#4f8a3f' : '#b8302a', roughness: 0.5 }));
  fruit.castShadow = true;
  stage.scene.add(fruit);
  const dt = 1 / 120;
  let k = 0;
  let worst = 0;
  const gaps: string[] = [];
  const prev = new THREE.Vector3();
  let speed = 0;
  for (let t = T0; k < clocks.length; t += dt) {
    if (t >= plan.grabAt && plan.state === 'planned') plan.state = 'grabbed';
    if (t >= plan.revealAt && plan.state === 'grabbed') {
      plan.state = 'revealed';
      plan.arc = makeArc(start, { x: 0.2, y: view.yTop * 0.5 + view.yBottom * 0.5, z: view.catchZ }, 2, 0.3);
    }
    if (t >= plan.releaseAt && plan.state === 'revealed') plan.state = 'released';
    man.update(t, t, dt, false, null);
    const clock = man.action?.clock ?? t - plan.releaseAt;
    const hand = man.group.localToWorld(man.rig.palm('R', new THREE.Vector3()));
    if (clock < -THROW.grab) {
      fruit.position.set(at.x, at.y, at.z);
      fruit.scale.setScalar(r0);
    } else if (clock < 0) {
      fruit.position.copy(man.held);
      fruit.scale.setScalar(Man.radius(plan, clock));
      worst = Math.max(worst, man.rig.miss.R);
    } else if (plan.arc) {
      const p = arcAt(plan.arc, t - plan.releaseAt);
      fruit.position.set(p.x, p.y, p.z);
    }
    speed = Math.max(speed, hand.distanceTo(prev) / dt * (t > T0 ? 1 : 0));
    prev.copy(hand);
    if (clock >= clocks[k] - 1e-3) {
      gaps.push(`${clocks[k]}: ${(man.rig.miss.R * 100).toFixed(0)}/${(man.rig.miss.L * 100).toFixed(0)}`);
      const near = Number(q.get('zoom') ?? 1);
      const y = 0.95;
      if (q.has('side')) {
        cam.position.set(c.x + 5, 1.3, c.z);
        cam.rotation.set(0, Math.PI / 2, 0);
      } else {
        cam.position.set(0, 1.12, 0);
        cam.rotation.set(0, 0, 0);
        cam.lookAt(c.x + 0.05, y, c.z);
      }
      const h = (H * 2.35) / near / (2 * (q.has('side') ? 5 : 6.6) * view.tanV);
      const w = (h * cw) / ch;
      cam.setViewOffset(W, H, W / 2 - w / 2, H / 2 - h / 2, w, h);
      stage.renderer.setPixelRatio(1);
      stage.renderer.setSize(cw * 2, ch * 2, false);
      stage.render();
      ctx.drawImage(stage.renderer.domElement, k * cw, row * ch, cw, ch);
      ctx.fillStyle = '#fff';
      ctx.fillText(clocks[k].toFixed(2), k * cw + 4, row * ch + 14);
      k++;
    }
  }
  report.push(`${id} رمية ${style} موضع ${slotIndex}: أبعد نقص للذراع ${(worst * 100).toFixed(1)} سم، أقصى سرعة لليد ${speed.toFixed(1)} م/ث\n   ${gaps.join('  ')}`);
  stage.scene.remove(man.group, fruit);
});
console.log(report.join('\n'));
Object.assign(window, { ready: true });
export { FRUITS };
