// يضغط مجسمات Blender الخام إلى ملفات اللعبة: خامات WebP وهندسة meshopt.
// الاستعمال: node tools/pack.mjs <raw.glb> <out.glb> [--color 1024] [--normal 1024] [--q 82] [--nq 80]
import { statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, listTextureSlots, prune, quantize, reorder, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? def : Number(args.splice(i, 2)[1]);
};
const color = opt('color', 1024);
const normal = opt('normal', 1024);
const q = opt('q', 82);
const nq = opt('nq', 80);
const [src, out] = args;
if (!src || !out) throw new Error('الاستعمال: node tools/pack.mjs <raw.glb> <out.glb>');

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(src);

await doc.transform(dedup(), prune({ keepAttributes: true }), weld());

for (const tex of doc.getRoot().listTextures()) {
  const slots = listTextureSlots(tex);
  const isNormal = slots.includes('normalTexture');
  const size = isNormal ? normal : color;
  const img = sharp(Buffer.from(tex.getImage()));
  const meta = await img.metadata();
  const side = Math.min(size, meta.width);
  const buf = await img
    .resize(side, Math.round((side * meta.height) / meta.width), { kernel: 'lanczos3' })
    .webp({ quality: isNormal ? nq : q, effort: 6, smartSubsample: true, alphaQuality: 90 })
    .toBuffer();
  tex.setImage(new Uint8Array(buf)).setMimeType('image/webp').setURI('');
  console.log(`  ${tex.getName() || slots.join()} ${meta.width}→${side} ${(buf.length / 1024).toFixed(0)} KB`);
}
doc.createExtension(EXTTextureWebP).setRequired(true);

await doc.transform(
  reorder({ encoder: MeshoptEncoder, target: 'size' }),
  quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 8 }),
);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(out, doc);

let tris = 0;
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
console.log(`${out}: ${tris} مثلث، ${(statSync(out).size / 1024).toFixed(0)} KB`);
