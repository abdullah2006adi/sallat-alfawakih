import './ui/style.css';
import type { Object3D } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { THROWERS } from './config';
import { App } from './app';
import { Bridge } from './bridge/bridge';
import { Loader } from './render/assets';
import type { BasketData } from './render/basket';
import type { FruitShape } from './render/fruit';
import { loadFonts } from './render/label';
import type { ManData } from './render/rig';
import { Stage } from './render/stage';
import { World } from './render/world';
import { el } from './ui/dom';
import amiriUrl from './assets/fonts/amiri.woff2?url';
import cairoUrl from './assets/fonts/cairo.woff2?url';
import backdropUrl from './assets/scene/backdrop.webp?url';
import mapsUrl from './assets/scene/maps.webp?url';

const models = import.meta.glob('./assets/models/*.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const data = import.meta.glob('./assets/models/*.json', { import: 'default', eager: true }) as Record<string, unknown>;
const root = document.querySelector<HTMLElement>('#app')!;
const ui = document.querySelector<HTMLElement>('#ui')!;

async function start() {
  const stage = new Stage(document.querySelector<HTMLCanvasElement>('#stage')!);
  const app = new App(stage, root, ui);
  // التنزيل ثم التجهيز، ولكل منهما نصيبه من النسبة
  const DOWNLOAD = 0.8;
  const loader = new Loader((f) => app.screens.progress(f * DOWNLOAD));
  const model = async (name: string, kb: number) => {
    const url = models[`./assets/models/${name}.glb`];
    if (!url) throw new Error(`مجسم مفقود: ${name}`);
    return loader.gltf(url, kb);
  };
  try {
    const fonts = Promise.all([loader.bytes(cairoUrl, 36), loader.bytes(amiriUrl, 77)]).then(async ([cairo, amiri]) => {
      await loadFonts(cairo, amiri);
      app.screens.fontReady();
    });
    const [map, maps, basket, fruits, ...men] = await Promise.all([
      loader.texture(backdropUrl, 1150),
      loader.texture(mapsUrl, 250),
      model('basket', 1600),
      model('fruits', 1600),
      ...THROWERS.map((t) => model(t.id, 1200)),
      app.audio.load((url) => loader.bytes(url, 300), ['sfx']),
      fonts,
    ]);
    const menData = data['./assets/models/men.json'] as Record<string, ManData>;
    const world = new World(stage, {
      map,
      maps,
      basket: { gltf: basket, data: data['./assets/models/basket.json'] as BasketData },
      fruits: { gltf: fruits, shapes: data['./assets/models/fruits.json'] as Record<string, FruitShape> },
      men: THROWERS.map((t, i) => ({ model: (men[i] as GLTF).scene as Object3D, data: menData[t.id] })),
    });
    app.hud.setImage(map.image as CanvasImageSource);
    app.world = world;
    app.fit();
    await world.warm((f) => app.screens.progress(DOWNLOAD + f * (0.98 - DOWNLOAD)));
    await app.hud.warm();
    app.screens.progress(1);
    // شاشة البداية لا تحتاج إلى الأجواء والإيقاع، فيكتمل تحميلهما بعد ظهورها
    void app.audio.load(new Loader(() => {}).bytes, ['ambience', 'rhythm']);
    await app.open(world);
    // للاختبار واللقطات فقط: يُفتح الرابط بـ #test
    if (location.hash.startsWith('#test')) Object.assign(window, { ready: true, game: app });
  } catch (e) {
    console.error(e);
    app.screens.showError('تعذر تحميل اللعبة', 'تحقق من الاتصال، ثم أعد المحاولة.', app.bridge.embedded, true);
  }
}

/** جهاز لا تعمل عليه اللعبة: يعرف الطالب السبب، ويُبلَّغ الدرس ليفتح له غيرها. */
function unsupported(e: unknown) {
  console.error(e);
  const bridge = new Bridge();
  const text = 'حدّث المتصفح، أو افتح اللعبة من متصفح آخر.';
  const next = bridge.embedded && el('button', { cls: 'btn main', type: 'button', onclick: () => bridge.proceed() }, 'تابع الدرس');
  document.getElementById('loading')!.hidden = true;
  ui.replaceChildren(el('section', { cls: 'screen error dim' }, el('div', { cls: 'panel small' }, el('h2', {}, 'تعذر تشغيل الرسوم'), el('p', {}, text), next)));
  bridge.unplayable(`تعذر تشغيل الرسوم. ${text}`);
}

// إن لم يصل ملف الشكل فلا تُفتح اللعبة بدونه، ورسالة الخطأ عندها من index.html
const page = document.documentElement.dataset;
if (!page.unstyled) {
  page.started = 'yes';
  document.getElementById('stuck')!.hidden = true;
  start().catch(unsupported);
}
