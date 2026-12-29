// المشهد كله: يحوّل أحداث الجولة إلى حركة ومؤثرات. لا قرار هنا، فالقواعد كلها في المنطق.
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BASKET, FRUIT, STEP, WEIGHT } from '../config';
import { growth } from '../core/ballistics';
import { Basket } from '../core/basket';
import { FRUITS, KINDS, type FruitKind } from '../core/fruits';
import { lerp, rad, smooth, type V3 } from '../core/math';
import type { Flight, Sim, SimEvent, ThrowPlan } from '../core/sim';
import type { View } from '../core/view';
import { Backdrop } from './backdrop';
import { BasketView, type BasketData } from './basket';
import { Man } from './character';
import { FruitKit, type FruitShape, type LiveFruit } from './fruit';
import { Blobs, Fx } from './fx';
import { Labels } from './label';
import type { ManData } from './rig';
import { QUALITY, type Stage } from './stage';
import { Stock } from './stock';

export interface WorldAssets {
  map: THREE.Texture;
  maps: THREE.Texture;
  men: { model: THREE.Object3D; data: ManData }[];
  basket: { gltf: GLTF; data: BasketData };
  fruits: { gltf: GLTF; shapes: Record<string, FruitShape> };
}

type Mode = 'held' | 'fly' | 'fade' | 'bounce' | 'out' | 'dropped';
interface Live {
  fruit: LiveFruit;
  plan: ThrowPlan;
  flight: Flight | null;
  mode: Mode;
  at: number; // بداية الحالة بزمن المشهد
  shown: number; // لحظة ظهور الكلمة
  from: THREE.Quaternion;
  phase: number;
  p: THREE.Vector3;
  v: THREE.Vector3;
  size: number; // حجمها عند بداية الحالة
}

const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const e1 = new THREE.Euler();
const m1 = new THREE.Matrix4();
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class World {
  readonly backdrop: Backdrop;
  readonly men: Man[];
  readonly stock: Stock;
  readonly basket: BasketView;
  readonly fx = new Fx();
  readonly blobs = new Blobs();
  readonly labels: Labels;
  readonly kit: FruitKit;
  /** زمن المشهد، ويقف مع الإيقاف المؤقت. */
  time = 0;
  /** زمن الريح، ولا يقف. */
  private breeze = 0;
  private idleX = 0;
  private live: Live[] = [];
  private lastBy: (Live | null)[] = [null, null, null];
  /** سلة ما قبل الجولة: ساكنة في شاشة البداية، ويحركها اللاعب في الشرح. */
  readonly restBasket: Basket;
  free: { x: number; y: number; held: boolean } | null = null;
  /** لحظة وقوع الثمرة في السلة: بعد عبور الفوهة بقليل، والخاطئة عند الفوهة نفسها لأنها ترتد منها. */
  onLand: (kind: FruitKind, correct: boolean) => void = () => {};

  constructor(private readonly stage: Stage, assets: WorldAssets) {
    const { scene } = stage;
    this.backdrop = new Backdrop(assets.map, assets.maps);
    this.labels = new Labels(stage.renderer);
    this.kit = new FruitKit(assets.fruits.gltf, assets.fruits.shapes, this.labels, Math.min(8, stage.renderer.capabilities.getMaxAnisotropy()));
    this.men = assets.men.map((m, i) => new Man(i, m.model, m.data));
    for (const m of assets.men) stage.lightFigure(m.model, 0.76);
    this.stock = new Stock(this.kit);
    this.stock.decorate();
    this.basket = new BasketView(assets.basket.gltf, assets.basket.data, this.kit);
    stage.lightFigure(this.basket.model, 0.75);
    this.restBasket = new Basket(stage.view);
    this.basket.pile.onLand = ({ kind, p }) => {
      this.basket.weigh(kind, p);
      this.fx.good(this.basket.pos, this.basket.group, stage.view.mouthA, stage.view.mouthB);
      this.onLand(kind, true);
    };
    scene.add(this.backdrop.group, this.blobs.mesh, this.stock.group, this.basket.group, this.fx.mesh, ...this.men.map((m) => m.group));
  }

  /** يبني برامج الرسم ويرفع الخامات أثناء شاشة التحميل، فلا يتعثر أول رمي. */
  async warm(step: (f: number) => void) {
    const { stage } = this;
    const rest = () => new Promise<void>((r) => setTimeout(r)); // فسحة ترسم فيها شاشة التحميل نسبتها
    const all = new THREE.Group();
    const done = this.kit.warm(all);
    for (const k of KINDS) {
      const hung = this.kit.plain(k);
      hung.receiveShadow = true;
      all.add(hung, this.basket.pile.sample(k));
    }
    // كلها صغيرة أمام الكاميرا في مدى الظل، فتُرسم فعلاً وتُرفع خاماتها
    all.children.forEach((o, i) => {
      o.traverse((m) => (m.castShadow = true));
      o.scale.setScalar(0.03);
      o.position.set(-0.9 + 0.09 * (i % 20), 0.5 + 0.1 * Math.floor(i / 20), -6);
    });
    stage.scene.add(all);
    this.update(null, 1, 0);
    this.fx.good({ x: 0, y: 1, z: -1.5 }, this.basket.group, 0.3, 0.24);
    this.fx.update(0.05);
    for (const cls of [0, 1] as const) this.labels.word('الثمار', cls); // أول كلمة أبطأ من غيرها، لأن الخط يُفتح عندها
    // الخامات واحدة واحدة، فرفعها هو أطول ما في التجهيز
    const textures = new Set<THREE.Texture>();
    stage.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      for (const t of [m?.map, m?.normalMap, m?.roughnessMap, m?.aoMap]) if (t) textures.add(t);
    });
    for (const [i, t] of [this.backdrop.map, this.backdrop.maps, ...textures].entries()) {
      stage.renderer.initTexture(t);
      step((0.6 * (i + 1)) / (textures.size + 2));
      await rest();
    }
    // برامج الظل وبرامج ما دونه مختلفة، فتُبنى المجموعتان حتى لا يتعثر اللعب عند تغير الجودة
    const { quality } = stage;
    for (const [i, level] of (quality === 0 ? [1, 0] : [0, quality]).entries()) {
      stage.setQuality(level);
      await stage.renderer.compileAsync(stage.scene, stage.camera);
      step(0.7 + i * 0.2);
      await rest();
      stage.render();
      step(0.8 + i * 0.2);
      await rest();
    }
    all.removeFromParent();
    done();
    this.fx.clear();
  }

  setView(v: View) {
    this.restBasket.setView(v);
    this.stock.setView(v);
  }

  /** يجهز المشهد لجولة جديدة. */
  begin(sim: Sim) {
    for (const l of this.live) this.kit.give(l.fruit);
    this.live = [];
    this.lastBy = [null, null, null];
    this.men.forEach((m) => m.reset());
    this.basket.reset();
    this.fx.clear();
    this.stock.setView(sim.view);
    this.stock.fill(sim.stock, this.time);
    this.words(sim, 0);
  }

  private words(sim: Sim, index: number) {
    this.labels.prepare([index, index + 1].flatMap((i) => (sim.states[i] ? [...sim.states[i].q.correct, ...sim.states[i].q.wrong] : [])));
  }

  private find(plan: ThrowPlan): Live | undefined {
    return this.live.find((l) => l.plan === plan);
  }

  private set(l: Live, mode: Mode) {
    l.mode = mode;
    l.at = this.time;
    l.size = l.fruit.group.scale.x;
  }

  event(e: SimEvent, sim: Sim) {
    switch (e.type) {
      case 'question':
        this.words(sim, e.index);
        break;
      case 'plan':
        this.men[e.plan.thrower].begin(e.plan, this.stock.center(e.plan.thrower, e.plan.slot, v1));
        break;
      case 'grab': {
        const p = e.plan;
        const at = this.stock.center(p.thrower, p.slot, new THREE.Vector3());
        const from = this.stock.take(p.thrower, p.slot, sim.stock[p.thrower][p.slot], this.time);
        const fruit = this.kit.take(p.kind);
        fruit.group.traverse((o) => (o.castShadow = true));
        this.stage.scene.add(fruit.group);
        this.live.push({ fruit, plan: p, flight: null, mode: 'held', at: this.time, shown: Infinity, from, phase: p.id * 2.4, p: at, v: new THREE.Vector3(), size: 1 });
        this.fx.pluck(at, at.y < 0.5);
        break;
      }
      case 'reveal': {
        const l = this.find(e.plan);
        if (!l) break;
        l.fruit.setWord(e.plan.word);
        l.shown = this.time;
        break;
      }
      case 'release': {
        const l = this.find(e.flight.plan);
        if (!l) break;
        l.flight = e.flight;
        this.lastBy[e.flight.plan.thrower] = l;
        this.set(l, 'fly');
        break;
      }
      case 'catch': {
        const l = this.find(e.flight.plan);
        if (!l) break;
        const f = e.flight;
        const man = this.men[f.plan.thrower];
        if (e.correct) {
          this.toPile(l, f);
          this.basket.shine();
          man.reaction('good', this.time + 0.12);
        } else {
          // ترتد من السلة خارجها، ويختفي نصها ثم تتلاشى بهدوء
          const side = Math.sign(f.pos.x - sim.basket.pos.x) || (f.id % 2 ? 1 : -1);
          l.v.set(side * 0.95, 1.95, -0.5);
          l.p.copy(l.fruit.group.position);
          this.set(l, 'out');
          this.basket.weigh(l.plan.kind, this.basket.toLocal(f.pos, v1), 0.85);
          this.basket.flinch();
          this.onLand(l.plan.kind, false);
          man.reaction('wrong', this.time + 0.12);
        }
        break;
      }
      case 'rim': {
        const l = this.find(e.flight.plan);
        if (l) this.set(l, 'bounce');
        this.basket.weigh(e.flight.plan.kind, this.basket.toLocal(e.flight.pos, v1), 0.45);
        break;
      }
      case 'miss': {
        const l = this.find(e.flight.plan);
        if (l) this.set(l, 'fade');
        this.fx.miss(e.flight.pos, e.flight.radius);
        break;
      }
      case 'cancel': {
        this.men[e.plan.thrower].cancel(e.plan, this.time);
        const l = this.find(e.plan);
        if (l) this.set(l, 'dropped');
        break;
      }
      case 'questionEnd':
        this.clearAir();
        if (e.reason === 'complete') this.fx.mastery(sim.basket.pos);
        break;
      case 'end':
        this.clearAir();
        break;
    }
  }

  /** ثمار الهواء تتلاشى بلا احتساب. */
  private clearAir() {
    for (const l of this.live) {
      if (l.mode !== 'fly' || l.flight?.state !== 'cancelled') continue;
      this.set(l, 'fade');
      this.fx.miss(l.fruit.group.position, l.fruit.group.scale.x);
    }
  }

  private toPile(l: Live, f: Flight) {
    const g = l.fruit.group;
    const p = this.basket.toLocal(g.position, v1).clone();
    const fall = lerp(WEIGHT.drop[0], WEIGHT.drop[1], FRUITS[l.plan.kind].weight);
    const v = this.basket.dirToLocal({ x: f.vel.x * 0.35, y: Math.min(-fall, f.vel.y), z: f.vel.z * 0.2 }, v2).clone();
    // تدخل من الفوهة لا من جدارها
    p.y = Math.max(p.y, 0.02);
    const q = q1.copy(this.basket.group.quaternion).invert().multiply(g.quaternion).clone();
    this.live.splice(this.live.indexOf(l), 1);
    this.basket.pile.add(l.plan.kind, p, v, g.scale.x / this.basket.group.scale.x, q, l.fruit);
  }

  /** اتجاه يجعل الكلمة أمام اللاعب. */
  private face(p: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
    m1.lookAt(this.stage.camera.position, p, UP);
    return out.setFromRotationMatrix(m1);
  }

  private wobble(l: Live, t: number, out: THREE.Quaternion): THREE.Quaternion {
    const a = rad(FRUIT.wobbleDeg) * smooth(t / 0.5) * 0.8;
    e1.set(Math.sin(t * 2.6 + l.phase) * a * 0.55 - Math.sin(l.phase) * a * 0.55, Math.sin(t * 2.1 + l.phase * 1.7) * a * 0.6 - Math.sin(l.phase * 1.7) * a * 0.6, Math.sin(t * 3.1 + l.phase * 0.6) * a * 0.9 - Math.sin(l.phase * 0.6) * a * 0.9);
    return out.setFromEuler(e1);
  }

  private place(l: Live, sim: Sim, alpha: number, simTime: number, dt: number): boolean {
    const g = l.fruit.group;
    const age = this.time - l.at;
    const f = l.flight;
    if (l.mode === 'held') {
      const man = this.men[l.plan.thrower];
      const clock = man.action?.plan === l.plan ? man.action.clock : -1;
      g.position.copy(man.held);
      g.scale.setScalar(Man.radius(l.plan, clock));
      g.quaternion.copy(l.from).slerp(this.face(g.position, q1), smooth((clock + 0.95) / 0.4));
      l.fruit.label = smooth((this.time - l.shown) / 0.2);
      l.p.copy(g.position);
      return true;
    }
    if (l.mode === 'fly' && f) {
      const t = Math.max(0, simTime - f.t0);
      g.position.set(lerp(f.prev.x, f.pos.x, alpha), lerp(f.prev.y, f.pos.y, alpha), lerp(f.prev.z, f.pos.z, alpha));
      g.scale.setScalar(f.radius * growth(t, f.arc.T));
      g.quaternion.copy(this.face(g.position, q1)).multiply(this.wobble(l, t, q2));
      l.fruit.label = 1;
      this.blobs.put(g.position.x, g.position.z, f.radius, g.position.y, 0.5);
      return true;
    }
    if ((l.mode === 'fade' || l.mode === 'bounce') && f) {
      const end = l.mode === 'fade' ? FRUIT.fadeOut : 0.72;
      const start = l.mode === 'fade' ? 0 : 0.28;
      g.position.set(lerp(f.prev.x, f.pos.x, alpha), lerp(f.prev.y, f.pos.y, alpha), lerp(f.prev.z, f.pos.z, alpha));
      if (l.mode === 'bounce') g.rotateZ(-Math.sign(f.vel.x) * 3.2 * dt);
      const gone = smooth((age - start) / (end - start));
      g.scale.setScalar(l.size * lerp(1, 0.86, gone));
      l.fruit.label = 1 - smooth(age / 0.22);
      l.fruit.fade = gone;
      return age < end;
    }
    // خرجت من السلة، أو سقطت من يد الرامي عند انتهاء السؤال
    const out = l.mode === 'out';
    l.v.y -= (out ? 5.4 : 2.2) * dt;
    l.p.addScaledVector(l.v, dt);
    g.position.copy(l.p);
    if (out) {
      g.rotateZ(-Math.sign(l.v.x) * 3.6 * dt).rotateX(1.4 * dt);
      g.scale.setScalar(l.size * lerp(1, 0.5, smooth(age / 0.45)));
    }
    l.fruit.label = out ? 1 - smooth(age / 0.26) : Math.min(1, smooth((this.time - l.shown) / 0.2)) * (1 - smooth(age / 0.2));
    l.fruit.fade = out ? smooth((age - 0.3) / 0.5) : smooth(age / 0.4);
    void sim;
    return age < (out ? 0.82 : 0.42);
  }

  /** alpha: موضع الإطار بين خطوتي المنطق. dt صفر أثناء الإيقاف المؤقت. */
  update(sim: Sim | null, alpha: number, dt: number, real = dt) {
    const { stage } = this;
    const calm = stage.calm;
    this.time += dt;
    this.breeze += real;
    this.fx.calm = calm;
    this.fx.amount = QUALITY[stage.quality].particles;
    this.backdrop.strength = calm ? 0.25 : 1;
    this.backdrop.update(this.breeze);

    let b = sim?.basket;
    if (!b) {
      b = this.restBasket;
      const to = this.free ?? { x: this.idleX, y: stage.view.rayY(BASKET.screenBottom - 0.03, stage.view.catchZ), held: false };
      if (this.free) this.idleX = this.free.x;
      b.step(to.x, this.free ? to.y : lerp(b.sy.x, to.y, 0.2), to.held, Math.max(dt, 1e-4));
      alpha = 1;
    }
    stage.follow(b.sx.x, b.sy.x, dt, this.time);
    const at: V3 = { x: lerp(b.prev.x, b.pos.x, alpha), y: lerp(b.prev.y, b.pos.y, alpha), z: lerp(b.prev.z, b.pos.z, alpha) };
    this.basket.update(at, b.reach, (2 * stage.view.mouthA) / BASKET.mouthWidth, dt, calm);

    const simTime = sim ? sim.time - (1 - alpha) * STEP : 0;
    this.blobs.begin();
    this.stock.update(this.time, dt, this.blobs);
    this.men.forEach((m, i) => {
      const l = this.lastBy[i];
      m.update(this.time, simTime, dt, calm, l && l.mode === 'fly' ? l.fruit.group.position : null);
      m.shade(this.blobs, stage.quality === 0 ? 1.25 : 0.8);
    });
    if (sim) this.live = this.live.filter((l) => this.place(l, sim, alpha, simTime, dt) || (this.kit.give(l.fruit), false));
    this.blobs.end();
    this.fx.update(dt);
    this.labels.pump();
  }
}
