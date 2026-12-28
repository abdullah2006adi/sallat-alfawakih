// تظليل جوف السلة وما فيه: الشمس منخفضة، فجدار السلة يحجبها عن القاع. حساب مباشر بلا خريطة ظل.
import * as THREE from 'three';

export const bowl = {
  uBowlInv: { value: new THREE.Matrix4() }, // من المشهد إلى فضاء السلة
  uBowlSun: { value: new THREE.Vector3(0, 1, 0) },
  uBowlSize: { value: new THREE.Vector4(0.28, 0.22, 0.21, -1) }, // نصفا الفوهة، والعمق، وارتفاع الثمار المتجمعة
};

/** inside تعبير بلغة الرسم من 0 إلى 1: هل السطح داخل السلة. */
export function shadeInBowl(s: THREE.WebGLProgramParametersWithUniforms, inside: string) {
  Object.assign(s.uniforms, bowl);
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nuniform mat4 uBowlInv;\nvarying vec3 vBowl;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvBowl = (uBowlInv * modelMatrix * vec4(transformed, 1.0)).xyz;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uBowlSun;\nuniform vec4 uBowlSize;\nvarying vec3 vBowl;').replace(
    '#include <aomap_fragment>',
    /* glsl */ `#include <aomap_fragment>
{
  float inBowl = ${inside};
  vec2 q = (vBowl.xz + uBowlSun.xz * (max(-vBowl.y, 0.0) / max(uBowlSun.y, 0.05))) / uBowlSize.xy;
  float lit = mix(1.0, 1.0 - smoothstep(0.9, 1.12, length(q)), inBowl * smoothstep(0.03, -0.02, vBowl.y));
  float deep = clamp(-vBowl.y / uBowlSize.z, 0.0, 1.0);
  float under = smoothstep(uBowlSize.w + 0.02, uBowlSize.w - 0.05, vBowl.y);
  float ao = mix(1.0, (1.0 - 0.42 * deep) * (1.0 - 0.45 * under), inBowl);
  reflectedLight.directDiffuse *= lit;
  reflectedLight.directSpecular *= lit;
  reflectedLight.indirectDiffuse *= ao;
  reflectedLight.indirectSpecular *= ao;
}`,
  );
}
