// إضاءة العناصر الحية: شمس منخفضة من يسار الخلف وسماء مطابقة للخلفية، وأرض شفافة تستقبل الظلال.
import * as THREE from 'three';
import { THROWERS } from '../config';
import { rad } from '../core/math';

const el = rad(19);
const az = rad(54); // يسار محور النظر
/** متجه من المشهد إلى الشمس. */
export const SUN = new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
export const HAZE = new THREE.Color(0xf3e2bd);

const mix = (a: number[], b: number[], t: number) => a.map((x, i) => x + (b[i] - x) * t);
const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** وهج الأفق الأيسر والعشب المضيء على وجوه الرجال: الشمس خلفهم، فهذا ما يضيء ملامحهم في الصورة. */
const KEY = new THREE.Vector3(-0.66, 0.3, 0.69).normalize();

/** لون السماء والأرض في اتجاه معيّن، بقيم خطية. key مقدار الوهج الأمامي. */
function radiance(x: number, y: number, z: number, key: number): number[] {
  const s = x * SUN.x + y * SUN.y + z * SUN.z;
  const warm = step(-0.35, 0.95, s);
  let c = mix([0.36, 0.52, 0.78], [1.02, 0.8, 0.52], warm); // الأفق
  c = mix(c, mix([0.2, 0.36, 0.68], [0.5, 0.52, 0.56], warm), step(0.05, 0.8, y));
  // الشجرة فوق الرجال تحجب بعض السماء
  if (y > 0.25) c = mix(c, [0.1, 0.13, 0.05], 0.55 * step(0.25, 0.75, y) * step(0.5, -0.4, z));
  let ground = mix([0.13, 0.14, 0.05], [0.27, 0.23, 0.09], step(-0.6, 0.8, s));
  // ما يرتد إلى الرجال من العشب المشمس أمامهم، فلا يسودّ باطن الكم حين تُرفع الذراع
  if (key) ground = mix(ground, [0.46, 0.4, 0.27], 0.75 * step(-0.5, 0.6, z));
  c = mix(c, ground, step(0.03, -0.06, y));
  const glow = Math.pow(Math.max(0, s), 40) * 5 + Math.pow(Math.max(0, s), 6) * 0.9;
  if (y > -0.05) c = [c[0] + glow, c[1] + glow * 0.8, c[2] + glow * 0.5];
  const k = key * Math.pow(Math.max(0, x * KEY.x + y * KEY.y + z * KEY.z), 3.2);
  return [c[0] + k, c[1] + k * 0.8, c[2] + k * 0.56];
}

export function makeEnvironment(renderer: THREE.WebGLRenderer, key = 0): THREE.Texture {
  const w = 128;
  const h = 64;
  const data = new Float32Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    const lat = ((j + 0.5) / h - 0.5) * Math.PI;
    for (let i = 0; i < w; i++) {
      const lon = ((i + 0.5) / w - 0.5) * 2 * Math.PI;
      const c = radiance(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon), key);
      data.set([c[0], c[1], c[2], 1], (j * w + i) * 4);
    }
  }
  const eq = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  eq.mapping = THREE.EquirectangularReflectionMapping;
  eq.magFilter = eq.minFilter = THREE.LinearFilter;
  eq.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(eq).texture;
  pmrem.dispose();
  eq.dispose();
  return env;
}

/** ظل على عشب: يلين ويخف كلما ابتعد عن القدمين، وتتكسر حافته بين الأعشاب، ويذوب عند أطراف الرقعة. */
const GRASS_SHADOW = /* glsl */ `
uniform vec2 uFeet[3];
uniform vec2 uAway;
uniform vec2 uSpan;
float blade(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rand(i), rand(i + vec2(1, 0)), f.x), mix(rand(i + vec2(0, 1)), rand(i + vec2(1, 1)), f.x), f.y) - 0.5;
}
float grassShadow() {
  float mask = 1.0;
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  float far = 5.0;
  for (int i = 0; i < 3; i++) {
    vec2 r = vSpot - uFeet[i];
    float along = dot(r, uAway);
    if (abs(r.x * uAway.y - r.y * uAway.x) < 0.62 && along > -0.35) far = min(far, max(along, 0.0));
  }
  if (far > 4.99) far = 0.8;
  vec3 c = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
  c.z += directionalLightShadows[0].shadowBias;
  float rough = 0.02 + 0.03 * smoothstep(0.0, 2.0, far);
  c.xy += vec2(blade(vSpot * vec2(46.0, 17.0)), blade(vSpot * vec2(38.0, 21.0) + 7.0)) * rough * 2.0 / uSpan;
  vec2 wide = mix(0.012, 0.13, smoothstep(0.1, 3.6, far)) / uSpan;
  float turn = interleavedGradientNoise(gl_FragCoord.xy) * PI2;
  float lit = 0.0;
  for (int i = 0; i < 8; i++) lit += texture(directionalShadowMap[0], vec3(c.xy + vogelDiskSample(i, 8, turn) * wide, c.z));
  float weight = mix(1.0, 0.34, smoothstep(0.2, 3.8, far));
  weight *= 1.0 - smoothstep(3.0, 4.6, abs(vSpot.x - 1.0));
  weight *= 1.0 - smoothstep(1.2, 2.2, abs(vSpot.y + 5.6));
  mask = 1.0 - (1.0 - lit / 8.0) * weight;
#endif
  return mask;
}`;

export class SunLight {
  readonly light = new THREE.DirectionalLight(0xffd9a0, 3.4);
  readonly ground: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    const l = this.light;
    const c = new THREE.Vector3(0.2, 0.9, -6.2);
    l.position.copy(c).addScaledVector(SUN, 9);
    l.target.position.copy(c);
    l.castShadow = true;
    const cam = l.shadow.camera;
    cam.left = -3.4;
    cam.right = 3.4;
    cam.top = 1.7;
    cam.bottom = -1.7;
    cam.near = 2;
    cam.far = 17;
    l.shadow.bias = -0.0006;
    l.shadow.normalBias = 0.012;
    l.shadow.radius = 3.2;
    scene.add(l, l.target);

    const mat = new THREE.ShadowMaterial({ color: 0x161b07, opacity: 0.6, depthWrite: false });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uFeet = { value: THROWERS.map((t) => new THREE.Vector2(t.x, t.z)) };
      s.uniforms.uAway = { value: new THREE.Vector2(-SUN.x, -SUN.z).normalize() };
      s.uniforms.uSpan = { value: new THREE.Vector2(cam.right - cam.left, cam.top - cam.bottom) };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSpot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = (modelMatrix * vec4(position, 1.0)).xz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vSpot;')
        .replace('#include <shadowmask_pars_fragment>', GRASS_SHADOW)
        .replace('getShadowMask()', 'grassShadow()');
    };
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(10, 4.6), mat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.set(1, 0.002, -5.6);
    this.ground.receiveShadow = true;
    this.ground.renderOrder = -50;
    scene.add(this.ground);
  }

  /** دقة الظل، وصفر يطفئه. */
  setShadow(size: number) {
    this.light.castShadow = size > 0;
    this.ground.visible = size > 0;
    if (!size || this.light.shadow.mapSize.x === size) return;
    this.light.shadow.mapSize.set(size, size);
    this.light.shadow.map?.dispose();
    this.light.shadow.map = null;
  }
}
