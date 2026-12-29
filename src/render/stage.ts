// المسرح: العارض والكاميرا والضوء ومستويات الجودة. حساب الكاميرا هنا مطابق لحساب View في المنطق.
import * as THREE from 'three';
import { CAMERA } from '../config';
import { clamp, rad } from '../core/math';
import { View } from '../core/view';
import { HAZE, makeEnvironment, SunLight } from './light';

export interface QualityLevel {
  pixelRatio: number;
  shadow: number;
  particles: number; // نصيب الجسيمات
}
export const QUALITY: QualityLevel[] = [
  { pixelRatio: 1.3, shadow: 0, particles: 0.35 }, // لا أقل من هذا، حتى تبقى الكلمات واضحة
  { pixelRatio: 1.6, shadow: 1024, particles: 0.7 },
  { pixelRatio: 2, shadow: 2048, particles: 1 },
];

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(CAMERA.fovDeg, CAMERA.refAspect, 0.06, 90);
  readonly sun: SunLight;
  view = new View({ width: 16, height: 9, touch: false });
  yaw = 0;
  pitchAdd = 0;
  quality = 2;
  calm = false; // تقليل الحركة
  private w = 1;
  private h = 1;
  private env: THREE.Texture | null = null;
  private manEnv: THREE.Texture | null = null;
  private readonly figures: THREE.MeshStandardMaterial[] = [];

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.scene.fog = new THREE.FogExp2(HAZE, 0.036);
    this.sun = new SunLight(this.scene);
    this.camera.rotation.order = 'YXZ';
    this.relight();
    this.setQuality(2);
  }

  /** يعيد بناء ما تفقده البطاقة عند انقطاع السياق. */
  relight() {
    this.env?.dispose();
    this.env = makeEnvironment(this.renderer);
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.95;
    this.manEnv?.dispose();
    this.manEnv = makeEnvironment(this.renderer, 1.5);
    for (const m of this.figures) m.envMap = this.manEnv;
  }

  /** يضيء الرجال والسلة واليدين بوهج أمامي دافئ. */
  lightFigure(model: THREE.Object3D, intensity: number) {
    model.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!m || this.figures.includes(m)) return;
      m.envMap = this.manEnv;
      m.envMapIntensity = intensity;
      this.figures.push(m);
    });
  }

  setQuality(level: number) {
    this.quality = clamp(level, 0, QUALITY.length - 1);
    this.sun.setShadow(QUALITY[this.quality].shadow);
    this.applySize();
  }

  resize(w: number, h: number, view: View) {
    this.w = w;
    this.h = h;
    this.view = view;
    this.camera.aspect = w / h;
    this.camera.fov = view.fovDeg;
    this.camera.updateProjectionMatrix();
    // إزاحة العدسة رأسياً على الشاشات العريضة
    this.camera.projectionMatrix.elements[9] = view.shift / view.tanV;
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    this.applySize();
  }

  private applySize() {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY[this.quality].pixelRatio));
    this.renderer.setSize(this.w, this.h, false);
  }

  /** التفات خفيف مع السلة. bx وby موضعها على مستوى الالتقاط. */
  follow(bx: number, by: number, dt: number, time: number) {
    const v = this.view;
    const mid = (v.yTop + v.yBottom) / 2;
    const half = (v.yTop - v.yBottom) / 2;
    const kx = clamp(bx / v.xMax, -1, 1);
    const ky = clamp((by - mid) / half, -1, 1);
    const m = this.calm ? 0.35 : 1;
    const k = 1 - Math.exp(-dt / CAMERA.followTime);
    this.yaw += (kx * v.yawMax * m - this.yaw) * k;
    this.pitchAdd += ((ky > 0 ? ky * v.pitchUp : ky * v.pitchDown) * m - this.pitchAdd) * k;
    const c = this.camera;
    const breath = this.calm ? 0 : 1;
    c.position.set(v.camX(this.yaw), CAMERA.height + Math.sin(time * 1.25) * 0.0022 * breath, 0);
    c.rotation.set(rad(CAMERA.pitchDeg) + this.pitchAdd + Math.sin(time * 0.83 + 1) * 0.0005 * breath, -this.yaw, Math.sin(time * 0.61) * 0.0006 * breath);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  /** يحوّل نقطة من المشهد إلى بكسل على الشاشة. */
  toScreen(p: { x: number; y: number; z: number }): { x: number; y: number } {
    const s = this.view.project(p, this.yaw, this.pitchAdd);
    return { x: s.x * this.w, y: s.y * this.h };
  }

  get size() {
    return { w: this.w, h: this.h };
  }
}
