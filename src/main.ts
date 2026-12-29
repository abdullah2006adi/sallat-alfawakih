import './ui/style.css';
import type { Object3D } from 'three';
import { THROWERS } from './config';
import { App } from './app';
import { Loader } from './render/assets';
import type { BasketData } from './render/basket';
import type { FruitShape } from './render/fruit';
import { loadFonts } from './render/label';
import type { ManData } from './render/rig';
import { Stage } from './render/stage';
import { World } from './render/world';
import amiriUrl from './assets/fonts/amiri.woff2?url';
import cairoUrl from './assets/fonts/cairo.woff2?url';
import backdropUrl from './assets/scene/backdrop.webp?url';
import mapsUrl from './assets/scene/maps.webp?url';

const models = import.meta.glob('./assets/models/*.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const data = import.meta.glob('./assets/models/*.json', { import: 'default', eager: true }) as Record<string, unknown>;
const root = document.querySelector<HTMLElement>('#app')!;
const ui = document.querySelector<HTMLElement>('#ui')!;

async function start() {
  let stage: Stage;
  try {
    stage = new Stage(document.querySelector<HTMLCanvasElement>('#stage')!);
  } catch {
    ui.innerHTML = '<div class="nogl"><h2>تعذر تشغيل الرسوم</h2><p>حدّث المتصفح، أو افتح اللعبة من متصفح آخر.</p></div>';
    return;
  }
  const app = new App(stage, root, ui);
  const loader = new Loader((f) => app.screens.progress(f * 0.94));
  const model = async (name: string, kb: number) => {
    const url = models[`./assets/models/${name}.glb`];
    return url ? loader.gltf(url, kb) : null;
  };
  try {
    const [cairo, amiri, map, maps, basket, fruits, ...men] = await Promise.all([
      loader.bytes(cairoUrl, 36),
      loader.bytes(amiriUrl, 77),
      loader.texture(backdropUrl, 1150),
      loader.texture(mapsUrl, 250),
      model('basket', 1600),
      model('fruits', 1600),
      ...THROWERS.map((t) => model(t.id, 1200)),
      app.audio.load((url) => loader.bytes(url, 290)),
    ]);
    await loadFonts(cairo, amiri);
    const fake = await import('../dev/placeholder');
    const menData = data['./assets/models/men.json'] as Record<string, ManData> | undefined;
    const world = new World(stage, {
      map,
      maps,
      basket: basket ? { gltf: basket, data: data['./assets/models/basket.json'] as BasketData } : fake.fakeBasket(),
      fruits: fruits ? { gltf: fruits, shapes: data['./assets/models/fruits.json'] as Record<string, FruitShape> } : fake.fakeFruits(),
      men: THROWERS.map((t, i) => {
        const g = men[i];
        return g && menData ? { model: g.scene as Object3D, data: menData[t.id] } : fake.fakeMan(t.height, ['#7f93a8', '#d8d0c0', '#6d6f45'][i]);
      }),
    });
    app.hud.setImage(map.image as CanvasImageSource);
    app.world = world;
    app.fit();
    await world.warm();
    await app.hud.warm();
    app.screens.progress(1);
    app.open(world);
    Object.assign(window, { ready: true, game: app });
  } catch (e) {
    console.error(e);
    app.screens.showError('تعذر تحميل اللعبة', 'تحقق من الاتصال، ثم أعد فتح الصفحة.', app.bridge.embedded);
  }
}

void start();
