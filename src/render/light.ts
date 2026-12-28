// إضاءة العناصر الحية: شمس منخفضة من يسار الخلف وسماء مطابقة للخلفية، وأرض شفافة تستقبل الظلال.
import * as THREE from 'three';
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

/** لون السماء والأرض في اتجاه معيّن، بقيم خطية. */
function radiance(x: number, y: number, z: number): number[] {
  const s = x * SUN.x + y * SUN.y + z * SUN.z;
  const warm = step(-0.35, 0.95, s);
  let c = mix([0.36, 0.52, 0.78], [1.02, 0.8, 0.52], warm); // الأفق
  c = mix(c, mix([0.2, 0.36, 0.68], [0.5, 0.52, 0.56], warm), step(0.05, 0.8, y));
  // الشجرة فوق الرجال تحجب بعض السماء
  if (y > 0.25) c = mix(c, [0.1, 0.13, 0.05], 0.55 * step(0.25, 0.75, y) * step(0.5, -0.4, z));
  const ground = mix([0.13, 0.14, 0.05], [0.27, 0.23, 0.09], step(-0.6, 0.8, s));
  c = mix(c, ground, step(0.03, -0.06, y));
  const glow = Math.pow(Math.max(0, s), 40) * 5 + Math.pow(Math.max(0, s), 6) * 0.9;
  return y > -0.05 ? [c[0] + glow, c[1] + glow * 0.8, c[2] + glow * 0.5] : c;
}

export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const w = 128;
  const h = 64;
  const data = new Float32Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    const lat = ((j + 0.5) / h - 0.5) * Math.PI;
    for (let i = 0; i < w; i++) {
      const lon = ((i + 0.5) / w - 0.5) * 2 * Math.PI;
      const c = radiance(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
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

    // الظل يذوب عند أطراف الرقعة فلا يظهر لها حد
    const mat = new THREE.ShadowMaterial({ color: 0x151a06, opacity: 0.62, depthWrite: false });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSpot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position.xy;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vSpot;')
        .replace('#include <tonemapping_fragment>', 'gl_FragColor.a *= (1.0 - smoothstep(0.72, 1.0, abs(vSpot.x) / 5.0)) * (1.0 - smoothstep(0.55, 1.0, abs(vSpot.y) / 2.3));\n#include <tonemapping_fragment>');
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
