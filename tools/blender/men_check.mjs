// يقرأ ملفات الرجال المضغوطة كما تقرؤها اللعبة نفسها (GLTFLoader وrig.ts وcharacter.ts)، ويكتب رؤوس الجلد بعد الحركة ليفحصها men_check.py.
// node tools/blender/men_check.mjs poses|frames <work_dir> <youth,farmer,elder>
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createServer } from 'vite';

const [mode, work, names] = process.argv.slice(2);
const MODELS = 'src/assets/models';
const MEN = ['youth', 'farmer', 'elder'];

/** الخامات لا تُفتح خارج المتصفح، فتُنزع من نسخة الذاكرة وتُكتب صورها بجانب النتائج. */
function strip(path, name) {
  const b = readFileSync(path);
  const n = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + n).toString('utf8'));
  const bin = b.subarray(20 + n + 8);
  if (name) {
    const m = j.materials[0];
    for (const [k, ref] of [['albedo', m.pbrMetallicRoughness.baseColorTexture], ['normal', m.normalTexture]]) {
      const t = j.textures[ref.index];
      const v = j.bufferViews[j.images[t.extensions?.EXT_texture_webp?.source ?? t.source].bufferView];
      writeFileSync(`${work}/run-${name}-${k}.webp`, bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
    }
  }
  j.materials = [{ name: 'm' }];
  delete j.textures;
  delete j.images;
  delete j.samplers;
  for (const k of ['extensionsUsed', 'extensionsRequired']) if (j[k]) j[k] = j[k].filter((e) => e !== 'EXT_texture_webp');
  let s = JSON.stringify(j);
  s += ' '.repeat(3 - ((Buffer.byteLength(s) + 3) % 4));
  const js = Buffer.from(s, 'utf8');
  const out = Buffer.alloc(20 + js.length + 8 + bin.length);
  out.write('glTF', 0, 'latin1');
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(js.length, 12);
  out.write('JSON', 16, 'latin1');
  js.copy(out, 20);
  out.writeUInt32LE(bin.length, 20 + js.length);
  out.write('BIN\0', 24 + js.length, 'latin1');
  bin.copy(out, 28 + js.length);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
}

const load = async (path, name) => (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(strip(path, name), '')).scene;

/** مواضع الجلد ونواظمه في فضاء inverse(space)، بالمعادلة التي ينفذها المظلل. */
function skin(mesh, space) {
  const g = mesh.geometry.attributes;
  const n = g.position.count;
  const out = new Float32Array(n * 6);
  mesh.skeleton.update();
  const inv = new THREE.Matrix4().copy(space).invert();
  const M = new THREE.Matrix4();
  const B = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();
  const w = new THREE.Vector4();
  const k = new THREE.Vector4();
  for (let i = 0; i < n; i++) {
    w.fromBufferAttribute(g.skinWeight, i);
    k.fromBufferAttribute(g.skinIndex, i);
    M.elements.fill(0);
    for (let c = 0; c < 4; c++) {
      const q = w.getComponent(c);
      if (!q) continue;
      B.fromArray(mesh.skeleton.boneMatrices, k.getComponent(c) * 16);
      for (let e = 0; e < 16; e++) M.elements[e] += B.elements[e] * q;
    }
    M.premultiply(inv).multiply(mesh.bindMatrix);
    p.fromBufferAttribute(g.position, i);
    const e = M.elements;
    out[i * 6] = e[0] * p.x + e[4] * p.y + e[8] * p.z + e[12];
    out[i * 6 + 1] = e[1] * p.x + e[5] * p.y + e[9] * p.z + e[13];
    out[i * 6 + 2] = e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14];
    v.fromBufferAttribute(g.normal, i).transformDirection(M);
    out.set([v.x, v.y, v.z], i * 6 + 3);
  }
  return out;
}

const write = (path, a) => writeFileSync(path, Buffer.from(a.buffer, a.byteOffset, a.byteLength));

const vite = await createServer({ configFile: false, root: process.cwd(), logLevel: 'error', cacheDir: `${work}/vite-cache`, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
const { Rig, JOINTS, PARENT, Pose } = await vite.ssrLoadModule('/src/render/rig.ts');
const data = JSON.parse(readFileSync(`${MODELS}/men.json`, 'utf8'));

for (const name of names.split(',')) {
  const root = await load(`${MODELS}/${name}.glb`, name);
  root.updateMatrixWorld(true);
  const body = root.getObjectByName('body');
  const lids = root.getObjectByName('lids');
  const uv = body.geometry.attributes.uv;
  const mesh = { index: Array.from(body.geometry.index.array), uv: Array.from({ length: uv.count }, (_, i) => [uv.getX(i), uv.getY(i)]).flat() };

  if (mode === 'poses') {
    const bad = [];
    const v = new THREE.Vector3();
    for (const o of [body, lids]) if (!o?.isSkinnedMesh) bad.push('ليس SkinnedMesh');
    let far = 0;
    for (const j of JOINTS) {
      const b = root.getObjectByName(j);
      if (!b?.isBone) bad.push(`العظمة ${j} غائبة`);
      else {
        if (b.parent.name !== (PARENT[j] ?? 'root')) bad.push(`والد ${j} هو ${b.parent.name}`);
        far = Math.max(far, b.getWorldPosition(v).distanceTo(new THREE.Vector3(...data[name].joints[j])));
        if (Math.abs(b.quaternion.w - 1) > 1e-6) bad.push(`${j} فيها دوران`);
      }
    }
    const w = body.geometry.attributes.skinWeight;
    let sum = 0;
    for (let i = 0; i < w.count; i++) sum = Math.max(sum, Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1));
    const rig = new Rig(data[name], root);
    const poses = JSON.parse(readFileSync(`${work}/poses-${name}.json`, 'utf8'));
    const frames = [skin(body, root.matrixWorld)];
    const lid = [skin(lids, root.matrixWorld)];
    for (const q of poses) {
      const p = new Pose();
      p.shift.set(...q.shift);
      p.hips.set(...q.hips);
      p.torso.set(...q.torso);
      p.look.set(...q.look);
      Object.assign(p, { nod: q.nod, tilt: q.tilt, shrug: q.shrug });
      p.heel.L = q.heelL;
      p.heel.R = q.heelR;
      rig.solveTorso(p);
      for (const s of ['L', 'R']) {
        rig.hang(s, p[s]);
        if (q[s]) {
          for (const k of ['palm', 'normal', 'fingers', 'pole']) p[s][k].set(...q[s][k]);
          p[s].curl = q[s].curl;
        }
      }
      rig.solve(p);
      rig.apply();
      root.updateMatrixWorld(true);
      frames.push(skin(body, root.matrixWorld));
      lid.push(skin(lids, root.matrixWorld));
    }
    writeFileSync(`${work}/check-${name}.json`, JSON.stringify({ bad, far, sum, tris: mesh.index.length / 3, lidTris: lids.geometry.index.count / 3, uv: mesh.uv, count: uv.count, types: Object.fromEntries(Object.entries(body.geometry.attributes).map(([k, a]) => [k, `${a.array.constructor.name}×${a.itemSize}`])) }));
    const all = new Float32Array(frames.length * frames[0].length);
    frames.forEach((f, i) => all.set(f, i * f.length));
    write(`${work}/check-${name}.bin`, all);
    continue;
  }

  // لحظات من الحركة الفعلية: قطف من الغصن ومن الأرض، والرميات الثلاث
  const { Man } = await vite.ssrLoadModule('/src/render/character.ts');
  const { THROWERS, THROW } = await vite.ssrLoadModule('/src/config.ts');
  const { releasePoint } = await vite.ssrLoadModule('/src/core/sim.ts');
  const { makeArc } = await vite.ssrLoadModule('/src/core/ballistics.ts');
  const i = MEN.indexOf(name);
  const man = new Man(i, root, data[name]);
  const scene = new THREE.Scene();
  scene.add(man.group);
  const c = THROWERS[i];
  const list = [];
  const frames = [];
  let time = 3;
  const jobs = [0, 1, 2].map((style) => ({ style, slot: c.slots[style % c.slots.filter((s) => s.source === 'tree').length], kind: 'apple' }));
  c.slots.filter((s) => s.source === 'ground').forEach((slot, k) => jobs.push({ style: k % 3, slot, kind: k % 2 ? 'melon' : 'watermelon' }));
  for (const [q, job] of jobs.entries()) {
    const start = releasePoint(i, job.style);
    const at = time + THROW.lead;
    const plan = { id: q, thrower: i, style: job.style, kind: job.kind, slot: 0, question: 0, radius: 0.16, pickAt: time, grabAt: at - THROW.grab, revealAt: at - THROW.reveal, releaseAt: at, word: '', correct: true, start, arc: makeArc(start, { x: 0.15, y: 0.95, z: -0.68 }, 1.7, 0.3), waits: 0, state: 'planned' };
    const ground = job.slot.source === 'ground';
    const r = ground ? (job.kind === 'melon' ? 0.085 : 0.11) : 0.0425;
    man.begin(plan, { x: c.x + job.slot.x, y: ground ? r : job.slot.y, z: c.z + job.slot.z });
    const want = ground ? [-THROW.grab, -0.98, -0.7, -0.3, 0, 0.24] : [-THROW.grab, -0.7, -0.28, -0.1, 0, 0.24];
    const dt = 1 / 120;
    for (let t = time; t < at + 1.2; t += dt) {
      if (plan.state === 'planned' && t >= plan.grabAt) plan.state = 'grabbed';
      if (plan.state === 'grabbed' && t >= plan.revealAt) plan.state = 'revealed';
      if (plan.state === 'revealed' && t >= at) plan.state = 'released';
      man.update(t, t, dt, false, null);
      const k = want.findIndex((x) => Math.abs(t - at - x) <= dt / 2 + 1e-9);
      if (k >= 0) {
        want[k] = 99;
        man.group.updateMatrixWorld(true);
        frames.push(skin(body, man.group.matrixWorld));
        const h = man.held.clone().applyMatrix4(new THREE.Matrix4().copy(man.group.matrixWorld).invert());
        const label = `${ground ? 'g' : 't'}${job.style}${ground ? q : ''}${(t - at).toFixed(2)}`;
        list.push({ label, held: t - at >= -THROW.grab && t - at <= 0.01 ? h.toArray() : null, r: Man.radius(plan, Math.min(0, t - at)), miss: { ...man.rig.miss } });
      }
    }
    time = at + 1.3;
  }
  writeFileSync(`${work}/run-${name}.json`, JSON.stringify({ frames: list, count: uv.count, ...mesh }));
  const all = new Float32Array(frames.length * frames[0].length);
  frames.forEach((f, k) => all.set(f, k * f.length));
  write(`${work}/run-${name}.bin`, all);
  console.log('FRAMES', name, list.map((f) => f.label).join(' '));
}
await vite.close();
