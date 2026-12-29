// الثمار: أشكالها وخاماتها، والكلمة المدمجة في سطحها، وذوبانها عند الفوات.
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { FRUIT } from '../config';
import { FRUITS, KINDS, type FruitKind } from '../core/fruits';
import { shadeInBowl } from './bowl';
import { ASPECT, edgeColor, tagTexture, type LabelClass, type Labels } from './label';

/** وصف الشكل بوحدة نصف قطر الطيران، من fruits.json. */
export interface FruitShape {
  half: number[];
  label: { x: number; y: number; w: number; h: number };
  color: string;
  stem: number[];
  tagZ?: number;
}

interface Kind {
  geometry: THREE.BufferGeometry;
  plain: THREE.MeshStandardMaterial;
  shape: FruitShape;
  edge: THREE.Color;
}

const CREAM = new THREE.Color('#ffefcb');
const INK = new THREE.Color('#3a1c08');

/** نصف قطر الثمرة في اليد وعلى الغصن: قريب من الطبيعي، وأكبر منه قليلاً حتى تُرى من بعيد. */
export const handRadius = (kind: FruitKind, radius: number) => Math.max(FRUITS[kind].natural / 2, radius * FRUIT.handScale);

const HEAD = /* glsl */ `
varying vec3 vLocal;
uniform sampler2D uWord;
uniform vec4 uBox;     // مركز منطقة الكتابة ونصفا بعديها
uniform vec3 uFill;
uniform vec3 uEdge;
uniform float uCard;   // 1 للبطاقة المستوية، و0 لسطح الثمرة
uniform float uLabel;
uniform float uFade;
uniform float uInBowl;
float cell(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float grain(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(cell(i), cell(i + vec3(1, 0, 0)), f.x), mix(cell(i + vec3(0, 1, 0)), cell(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(cell(i + vec3(0, 0, 1)), cell(i + vec3(1, 0, 1)), f.x), mix(cell(i + vec3(0, 1, 1)), cell(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`;

const PAINT = /* glsl */ `
float burn = 0.0;
if (uFade > 0.0) {
  float n = grain(vLocal * 5.0 + 9.0) * 0.75 + grain(vLocal * 14.0) * 0.25;
  float rest = n - uFade * 1.1 + 0.05;
  if (rest < 0.0) discard;
  burn = 1.0 - smoothstep(0.0, 0.14, rest);
}
// الكلمة تلتف مع سطح الثمرة: بين الإسقاط المستوي والزاوية
float bend = mix(vLocal.x, atan(vLocal.x, max(vLocal.z, 0.02)), 0.4 * (1.0 - uCard));
vec2 at = vec2(bend - uBox.x, vLocal.y - uBox.y) / uBox.zw * 0.5 + 0.5;
vec2 on = vec2(at.x, 1.0 - at.y); // الصف الأول من الخامة أعلى الكلمة
vec2 ink = texture2D(uWord, on).rg;
ink.g = max(ink.g, 0.6 * smoothstep(0.0, 0.5, textureLod(uWord, on, 2.6).g)); // هالة تفصل الكلمة عن نقوش الثمرة
vec4 word = vec4(mix(uEdge, uFill, clamp(ink.r / max(ink.g, 0.004), 0.0, 1.0)), mix(ink.g, ink.r, uCard));
word.a *= uLabel * step(0.02, vLocal.z) * step(0.0, at.x) * step(at.x, 1.0) * step(0.0, at.y) * step(at.y, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, word.rgb * 0.6, word.a);`;

// جزء من ضوء الكلمة ثابت، فلا تعتم حين تكون الثمرة في الظل
const GLOW = /* glsl */ `
totalEmissiveRadiance = totalEmissiveRadiance * (1.0 - word.a) + word.rgb * word.a * 0.42 + vec3(1.0, 0.68, 0.24) * burn * 1.6;`;

type Uniforms = Record<'uWord' | 'uBox' | 'uFill' | 'uEdge' | 'uCard' | 'uLabel' | 'uFade' | 'uInBowl', THREE.IUniform>;

function live(base: THREE.MeshStandardMaterial, u: Uniforms): THREE.MeshStandardMaterial {
  const m = base.clone();
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    shadeInBowl(s, 'uInBowl');
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocal;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${PAINT}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${GLOW}`);
  };
  m.customProgramCacheKey = () => 'live-fruit';
  return m;
}

const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
blank.needsUpdate = true;

/** ثمرة حية تحمل كلمة. تُستعار من المخزون وتُعاد إليه. */
export class LiveFruit {
  readonly group = new THREE.Group();
  private readonly tag: THREE.Mesh | null = null;
  private readonly u: Uniforms;
  private readonly cls: LabelClass;
  private readonly box: { w: number; h: number };

  constructor(
    readonly kind: FruitKind,
    data: Kind,
    private readonly labels: Labels,
    card: { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial },
  ) {
    const { x, y, w, h } = data.shape.label;
    this.cls = FRUITS[kind].wide ? 1 : 0;
    // تُوضع الكلمة في أكبر مستطيل بنسبتها داخل المنطقة المتاحة، فلا تتمدد
    const a = ASPECT[this.cls];
    this.box = w / h > a ? { w: h * a, h } : { w, h: w / a };
    const isCard = FRUITS[kind].card;
    this.u = {
      uWord: { value: blank },
      uBox: { value: new THREE.Vector4(x, y, this.box.w, this.box.h) },
      uFill: { value: CREAM },
      uEdge: { value: data.edge },
      uCard: { value: 0 },
      uLabel: { value: 0 },
      uFade: { value: 0 },
      uInBowl: { value: 0 },
    };
    this.group.add(new THREE.Mesh(data.geometry, live(data.plain, this.u)));
    if (!isCard) return;
    const u: Uniforms = { ...this.u, uBox: { value: new THREE.Vector4(0, 0, 0.86, 0.8) }, uFill: { value: INK }, uEdge: { value: INK }, uCard: { value: 1 }, uLabel: { value: 1 } };
    this.u.uLabel = { value: 0 };
    this.tag = new THREE.Mesh(card.geometry, live(card.material, u));
    this.tag.position.set(x, y, data.shape.tagZ ?? 1);
    this.group.add(this.tag);
  }

  setWord(word: string) {
    this.u.uWord.value = this.labels.word(word, this.cls);
  }

  /** ظهور الكلمة من 0 إلى 1. */
  set label(v: number) {
    if (!this.tag) {
      this.u.uLabel.value = v;
      return;
    }
    this.tag.visible = v > 0.02;
    const s = 0.4 + 0.6 * v;
    this.tag.scale.set(this.box.w * 1.12 * s, this.box.h * 1.18 * s, this.box.w);
  }

  /** دخولها السلة من 0 إلى 1، فتدخل في ظلها. */
  set inBowl(v: number) {
    this.u.uInBowl.value = v;
  }

  /** ذوبان الثمرة من 0 إلى 1. */
  set fade(v: number) {
    this.u.uFade.value = v;
  }
}

export class FruitKit {
  private readonly kinds = {} as Record<FruitKind, Kind>;
  private readonly idle = new Map<FruitKind, LiveFruit[]>();
  private readonly card = {
    geometry: makeCard(),
    material: new THREE.MeshStandardMaterial({ map: tagTexture(), roughness: 0.8, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, emissive: 0x2a2115 }),
  };

  constructor(gltf: GLTF, shapes: Record<string, FruitShape>, private readonly labels: Labels, anisotropy: number) {
    gltf.scene.updateMatrixWorld(true);
    for (const kind of KINDS) {
      const mesh = gltf.scene.getObjectByName(kind) as THREE.Mesh | undefined;
      if (!mesh?.isMesh) throw new Error(`مجسم الثمرة مفقود: ${kind}`);
      const plain = mesh.material as THREE.MeshStandardMaterial;
      for (const t of [plain.map, plain.normalMap]) if (t) t.anisotropy = anisotropy;
      this.kinds[kind] = { geometry: unpack(mesh), plain, shape: shapes[kind], edge: edgeColor(shapes[kind].color) };
      this.idle.set(kind, []);
    }
  }

  shape(kind: FruitKind): FruitShape {
    return this.kinds[kind].shape;
  }

  /** ثمرة بلا كلمة: للأغصان والأرض وما تجمع في السلة. الشكل والخامة مشتركان. */
  plain(kind: FruitKind): THREE.Mesh {
    const k = this.kinds[kind];
    return new THREE.Mesh(k.geometry, k.plain);
  }

  dress(mesh: THREE.Mesh, kind: FruitKind) {
    mesh.geometry = this.kinds[kind].geometry;
    mesh.material = this.kinds[kind].plain;
  }

  take(kind: FruitKind): LiveFruit {
    const f = this.idle.get(kind)!.pop() ?? new LiveFruit(kind, this.kinds[kind], this.labels, this.card);
    f.label = 0;
    f.fade = 0;
    f.inBowl = 0;
    return f;
  }

  give(f: LiveFruit) {
    f.group.removeFromParent();
    this.idle.get(f.kind)!.push(f);
  }

  /** ثمرة حية من كل نوع قبل اللعب، حتى تُبنى برامج الرسم وتُرفع الخامات أثناء التحميل. */
  warm(scene: THREE.Object3D): () => void {
    const all = KINDS.map((k) => {
      const f = this.take(k);
      f.label = 1;
      scene.add(f.group);
      return f;
    });
    return () => all.forEach((f) => this.give(f));
  }
}

/** يفك ضغط المواضع ويطبق تحويل العقدة، فتصير الإحداثيات بوحدة الثمرة كما يحتاجها رسم الكلمة. */
export function unpack(mesh: THREE.Mesh): THREE.BufferGeometry {
  const g = mesh.geometry.clone();
  for (const name of ['position', 'normal']) {
    const a = g.getAttribute(name);
    if (!a) continue;
    const out = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) out.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
    g.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  g.applyMatrix4(mesh.matrixWorld);
  g.computeBoundingSphere();
  return g;
}

/** لوح منحنٍ قليلاً حول الثمرة، نصف عرضه ونصف ارتفاعه 1. */
function makeCard(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2, 2, 14, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.32 - 0.22 * p.getX(i) ** 2);
  g.computeVertexNormals();
  return g;
}
