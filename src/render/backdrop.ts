// الخلفية: صورة مسقطة من الكاميرا المرجعية على شبكة لها عمق، فيتحرك القريب أكثر من البعيد عند ميل الكاميرا.
// الطبقة الأمامية هي الشبكة نفسها مرسومة بعد الرجال بقناع، فتمر الأغصان والأعشاب أمامهم وتنطبق على ما تحتها تماماً.
import * as THREE from 'three';
import { CAMERA } from '../config';
import { rad } from '../core/math';
import { TAN_H_REF } from '../core/view';
import meta from '../assets/scene/backdrop.json';

const TAN_V = Math.tan(rad(CAMERA.fovDeg / 2));
const PITCH = rad(CAMERA.pitchDeg);
const FRONT_DEPTH = 6.22;
const GRID_X = 128;
const GRID_Y = 72;

/** إزاحة الريح بنسبة من عرض الصورة. تُستعمل هنا وفي الظلال معاً، فتتمايل الثمار الحية مع أغصانها. */
export function wind(s: number, t: number, time: number): { x: number; y: number } {
  const gust = 0.6 + 0.4 * Math.sin(time * 0.41 + s * 2.3) * Math.sin(time * 0.27 + 1.3);
  const a = Math.sin(time * 1.15 + s * 7 + t * 5);
  const b = Math.sin(time * 1.9 + s * 15 - t * 11 + 1.7);
  return { x: (a * 0.7 + b * 0.3) * gust, y: (b * 0.4 + a * 0.12) * gust };
}

const windGlsl = /* glsl */ `
vec2 wind(vec2 p, float time) {
  float gust = 0.6 + 0.4 * sin(time * 0.41 + p.x * 2.3) * sin(time * 0.27 + 1.3);
  float a = sin(time * 1.15 + p.x * 7.0 + p.y * 5.0);
  float b = sin(time * 1.9 + p.x * 15.0 - p.y * 11.0 + 1.7);
  float c = sin(time * 4.1 + p.x * 61.0 + p.y * 47.0) + sin(time * 5.3 - p.x * 83.0 + p.y * 71.0);
  return vec2(a * 0.7 + b * 0.3 + c * 0.1, b * 0.4 + a * 0.12 + c * 0.08) * gust;
}`;

const vertex = /* glsl */ `
uniform sampler2D maps;
uniform vec4 frame;   // حدود الإطار الأصلي داخل الخامة: يسار، يمين، أعلى، أسفل
uniform vec2 range;   // أقرب عمق وأبعده
uniform vec3 eye;
uniform float frontDepth;
varying vec2 vUv;
varying vec2 vFrame;
void main() {
  vUv = uv;
  vFrame = vec2((uv.x - frame.x) / (frame.y - frame.x), (uv.y - frame.z) / (frame.w - frame.z));
  float inv = texture2D(maps, uv).b * (1.0 / range.x - 1.0 / range.y) + 1.0 / range.y;
  float h = (2.0 * vFrame.x - 1.0) * ${TAN_H_REF.toFixed(6)};
  float v = (1.0 - 2.0 * vFrame.y) * ${TAN_V.toFixed(6)};
  vec3 dir = vec3(h, ${Math.cos(PITCH).toFixed(6)} * v + ${Math.sin(PITCH).toFixed(6)}, ${Math.sin(PITCH).toFixed(6)} * v - ${Math.cos(PITCH).toFixed(6)});
  vec4 view = viewMatrix * vec4(eye + dir / (-dir.z * inv), 1.0);
  gl_Position = projectionMatrix * view;
  if (frontDepth > 0.0) {
    vec4 q = projectionMatrix * vec4(0.0, 0.0, -frontDepth, 1.0);
    gl_Position.z = q.z / q.w * gl_Position.w;
  }
}`;

const fragment = /* glsl */ `
uniform sampler2D map;
uniform sampler2D maps;
uniform float time;
uniform float amp;
uniform float frontDepth;
uniform float vignette;
varying vec2 vUv;
varying vec2 vFrame;
${windGlsl}
void main() {
  vec4 m = texture2D(maps, vUv);
  vec2 off = wind(vFrame, time) * m.r * amp;
  vec2 p = vUv + off;
  float a = 1.0;
  if (frontDepth > 0.0) {
    a = texture2D(maps, p).g;
    if (a < 0.004) discard;
  }
  vec3 c = texture2D(map, p).rgb;
  if (frontDepth > 0.0) {
    // حافة الورقة في الصورة ممزوجة بلون السماء. يُنزع منها، وإلا ظهرت هالة فاتحة فوق الثمار والأيدي
    float solid = clamp((0.70 - c.b) / 0.52, 0.0, 1.0);
    a *= smoothstep(0.12, 0.85, solid);
    if (a < 0.01) discard;
    c = clamp((c - (1.0 - solid) * vec3(0.96, 0.9, 0.72)) / max(solid, 0.3), 0.0, 1.0);
  }
  vec2 d = vFrame - vec2(0.5, 0.46);
  c *= 1.0 - vignette * smoothstep(0.28, 0.78, length(d * vec2(1.0, 0.92)));
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}`;

/** فهرس مثلثات الخلايا التي فيها أغصان أو عشب أمامي، مع خلية زيادة حولها لتمايلها. بقية الشاشة لا تُرسم مرتين. */
function filledCells(maps: THREE.Texture, nx: number, ny: number): number[] {
  const c = document.createElement('canvas');
  c.width = nx * 2;
  c.height = ny * 2;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(maps.image as CanvasImageSource, 0, 0, c.width, c.height);
  const px = x.getImageData(0, 0, c.width, c.height).data;
  const full = (i: number, j: number) => {
    for (let b = Math.max(0, j * 2 - 1); b < Math.min(c.height, j * 2 + 3); b++) for (let a = Math.max(0, i * 2 - 1); a < Math.min(c.width, i * 2 + 3); a++) if (px[(b * c.width + a) * 4 + 1] > 0) return true;
    return false;
  };
  const index: number[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!full(i, j)) continue;
      const a = j * (nx + 1) + i;
      const b = a + nx + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return index;
}

export class Backdrop {
  readonly group = new THREE.Group();
  private readonly shared: Record<string, THREE.IUniform>;
  /** شدة الريح: صفر عند طلب تقليل الحركة. */
  strength = 1;

  constructor(readonly map: THREE.Texture, readonly maps: THREE.Texture) {
    map.colorSpace = THREE.SRGBColorSpace;
    for (const t of [map, maps]) {
      t.flipY = false;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.needsUpdate = true;
    }
    const geo = new THREE.PlaneGeometry(2, 2, GRID_X, GRID_Y);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); // الصف الأول من الصورة أعلاها
    this.shared = {
      map: { value: map },
      maps: { value: maps },
      time: { value: 0 },
      amp: { value: 0.0011 },
      vignette: { value: 0.3 },
      frame: { value: new THREE.Vector4(meta.l, meta.r, meta.t, meta.b) },
      range: { value: new THREE.Vector2(meta.near, meta.far) },
      eye: { value: new THREE.Vector3(0, CAMERA.height, 0) },
    };
    const near = geo.clone();
    near.setIndex(filledCells(maps, GRID_X, GRID_Y));
    const layer = (front: boolean) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: { ...this.shared, frontDepth: { value: front ? FRONT_DEPTH : 0 } },
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: front,
        depthTest: front,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(front ? near : geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = front ? 5 : -100;
      this.group.add(mesh);
      return mesh;
    };
    layer(false);
    layer(true);
  }

  update(time: number) {
    this.shared.time.value = time;
    this.shared.amp.value = 0.0011 * this.strength;
  }
}
