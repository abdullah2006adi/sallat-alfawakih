// تحميل الأصول بنسبة حقيقية. الرابط ملف عادي في نسخة الويب، أو data: في النسخة ذات الملف الواحد.
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

export class Loader {
  private readonly items: { got: number; size: number }[] = [];
  private readonly gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

  /** onProgress يأخذ نسبة من 0 إلى 1 من البايتات الواصلة فعلاً. */
  constructor(private readonly onProgress: (f: number) => void) {}

  /** guess تقدير الحجم بالكيلوبايت، يُستعمل إلى أن يصل الحجم الفعلي من الخادم. */
  bytes = async (url: string, guess = 200): Promise<ArrayBuffer> => {
    const item = { got: 0, size: guess * 1024 };
    this.items.push(item);
    if (url.startsWith('data:')) {
      const buf = fromDataUrl(url);
      item.size = item.got = buf.byteLength;
      this.report();
      return buf;
    }
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`تعذر تحميل ${url.split('/').pop()}`);
    const length = Number(res.headers.get('content-length'));
    if (length > 0 && !res.headers.get('content-encoding')) item.size = length;
    const chunks: Uint8Array[] = [];
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      item.got += value.length;
      this.report();
    }
    const out = new Uint8Array(item.got);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    item.size = item.got;
    this.report();
    return out.buffer;
  };

  async texture(url: string, guess?: number): Promise<THREE.Texture> {
    const src = URL.createObjectURL(new Blob([await this.bytes(url, guess)], { type: 'image/webp' }));
    const img = new Image();
    img.src = src;
    await img.decode();
    URL.revokeObjectURL(src);
    return new THREE.Texture(img);
  }

  async gltf(url: string, guess?: number): Promise<GLTF> {
    return this.gltfLoader.parseAsync(await this.bytes(url, guess), '');
  }

  private report() {
    let got = 0;
    let size = 0;
    for (const i of this.items) {
      got += Math.min(i.got, i.size);
      size += i.size;
    }
    this.onProgress(size ? got / size : 0);
  }
}

function fromDataUrl(url: string): ArrayBuffer {
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
