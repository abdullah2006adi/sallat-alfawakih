// تظليل جوف السلة وما فيه: جدارها يحجب الشمس عن أكثره، وتبقى رقعة مضيئة على الجدار الأيمن كما في الصورة. حساب مباشر بلا خريطة ظل.
import * as THREE from 'three';
import { rad } from '../core/math';

/** ضوء يدخل من فوهة السلة من اليسار، ويرسم على جدارها الأيمن رقعة مضيئة كما في الصورة. */
export const BOWL_SUN = new THREE.Vector3(-Math.cos(rad(16)) * Math.cos(rad(31)), Math.sin(rad(31)), -Math.sin(rad(16)) * Math.cos(rad(31)));

export const bowl = {
  uBowlInv: { value: new THREE.Matrix4() }, // من المشهد إلى فضاء السلة
  uBowlSun: { value: new THREE.Vector3(0, 1, 0) },
  uBowlKey: { value: BOWL_SUN }, // الاتجاه نفسه في المشهد
  uBowlSize: { value: new THREE.Vector4(0.28, 0.22, 0.21, -1) }, // نصفا الفوهة، والعمق، وارتفاع الثمار المتجمعة
};

/** inside تعبير بلغة الرسم من 0 إلى 1: هل السطح داخل السلة. outside تعتيم الوجه الخارجي كلما هبط. */
export function shadeInBowl(s: THREE.WebGLProgramParametersWithUniforms, inside: string, outside = 0) {
  Object.assign(s.uniforms, bowl);
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nuniform mat4 uBowlInv;\nvarying vec3 vBowl;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvBowl = (uBowlInv * modelMatrix * vec4(transformed, 1.0)).xyz;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uBowlSun;\nuniform vec3 uBowlKey;\nuniform vec4 uBowlSize;\nvarying vec3 vBowl;').replace(
    '#include <aomap_fragment>',
    /* glsl */ `#include <aomap_fragment>
{
  float inBowl = ${inside};
  vec2 q = (vBowl.xz + uBowlSun.xz * (max(-vBowl.y, 0.0) / max(uBowlSun.y, 0.05))) / uBowlSize.xy;
  float open = 1.0 - smoothstep(0.96, 1.04, length(q));
  float within = inBowl * smoothstep(0.03, -0.02, vBowl.y);
  float lit = mix(1.0, open, within);
  float deep = clamp(-vBowl.y / uBowlSize.z, 0.0, 1.0);
  float under = smoothstep(uBowlSize.w + 0.02, uBowlSize.w - 0.05, vBowl.y);
  vec3 low = 1.0 - ${outside.toFixed(2)} * smoothstep(0.04, 0.3, deep) * vec3(1.0, 0.86, 0.66);
  // الضوء يتردد بين جدران الخوص فيدفأ
  vec3 ao = mix(low, vec3(0.65, 0.72, 0.84) * (1.0 - 0.12 * deep) * (1.0 - 0.45 * under), inBowl);
  float key = max(0.0, dot(normal, normalize((viewMatrix * vec4(uBowlKey, 0.0)).xyz)));
  // لون الخوص خارج السلة كما قيس في الصورة المرجعية: أقرب إلى القش منه إلى البرتقالي
  vec3 tone = mix(${outside > 0 ? 'vec3(0.88, 1.07, 1.24)' : 'vec3(1.0)'}, vec3(1.0), within);
  reflectedLight.indirectDiffuse *= tone;
  reflectedLight.directDiffuse *= lit * tone;
  reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * vec3(1.0, 0.9, 0.78) * 3.35 * key * open * within;
  reflectedLight.directSpecular *= lit;
  reflectedLight.indirectDiffuse *= ao;
  reflectedLight.indirectSpecular *= ao;
  // ما يرتد داخل السلة يأتي من كل جهة، فلا يُحسب من اتجاه الجدار وحده
  vec3 even = diffuseColor.rgb * vec3(0.226, 0.26, 0.325) * (1.0 - 0.12 * deep) * (1.0 - 0.45 * under);
  reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, even, 0.8 * within);
}`,
  );
}
