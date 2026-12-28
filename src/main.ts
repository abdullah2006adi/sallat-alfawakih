import './ui/style.css';
import { View } from './core/view';
import { Backdrop } from './render/backdrop';
import { Loader } from './render/assets';
import { Stage } from './render/stage';
import backdropUrl from './assets/scene/backdrop.webp?url';
import mapsUrl from './assets/scene/maps.webp?url';

const stage = new Stage(document.querySelector<HTMLCanvasElement>('#stage')!);
const loader = new Loader(() => {});
const [map, maps] = await Promise.all([loader.texture(backdropUrl), loader.texture(mapsUrl)]);
const backdrop = new Backdrop(map, maps);
stage.scene.add(backdrop.group);

const fit = () => stage.resize(innerWidth, innerHeight, new View({ width: innerWidth, height: innerHeight, touch: matchMedia('(pointer: coarse)').matches }));
addEventListener('resize', fit);
fit();
let last = performance.now();
stage.renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  backdrop.update(now / 1000);
  stage.follow(0, 0.5, dt, now / 1000);
  stage.render();
});
Object.assign(window, { ready: true, stage });
