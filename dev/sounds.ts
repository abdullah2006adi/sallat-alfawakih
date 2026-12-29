// صفحة الاستماع: أصوات الثمار والرجال بمحرك اللعبة نفسه، ليحكم عليها صاحب المشروع بأذنه.
// تُبنى ملفاً واحداً بالأمر: node tools/audio/listen.mjs
import { GameAudio } from '../src/audio/audio';
import * as cues from '../src/audio/cues';
import { LEVELS, THROW } from '../src/config';
import type { FruitKind } from '../src/core/fruits';
import { releasePoint } from '../src/core/sim';

const FRUIT: [FruitKind, string][] = [
  ['apple', 'التفاحة الحمراء'], ['greenApple', 'التفاحة الخضراء'], ['orange', 'البرتقالة'], ['lemon', 'الليمونة'], ['mango', 'المانجو'], ['pear', 'الكمثرى'],
  ['pineapple', 'الأناناس'], ['banana', 'الموز'], ['grapes', 'العنب'], ['pomegranate', 'الرمانة'], ['melon', 'الشمام'], ['pumpkin', 'القرع'], ['watermelon', 'البطيخة'],
];
const AIRS: [FruitKind, string, string][] = [
  ['apple', 'لفحة حريرية', 'التفاح والبرتقال والليمون'],
  ['mango', 'لفحة معها حفيف ورق', 'المانجو والكمثرى والأناناس'],
  ['banana', 'لفّات متتابعة', 'الموز'],
  ['grapes', 'لفحة معها خشخشة حبات', 'العنب والرمان'],
  ['watermelon', 'لفحة غليظة', 'البطيخ والشمام والقرع'],
];
const MEN = ['الفتى', 'الفلاح', 'الشيخ'];
const T = LEVELS.medium.flightTime;

const audio = new GameAudio();
const ready = audio.load((url) => fetch(url).then((r) => r.arrayBuffer()), ['sfx', 'ambience', 'rhythm']);
const volumes = (back: boolean) => audio.setVolumes({ sfx: 0.9, ambience: back ? 0.7 : 0, rhythm: 0.6 }); // كما في إعدادات اللعبة
volumes(false);
const now = document.getElementById('now')!;
let timers: number[] = [];
let turn = 0;
let tag = 0;

const after = (seconds: number, f: () => void) => timers.push(window.setTimeout(f, seconds * 1000));
const basket = () => ({ x: Math.random() * 1.2 - 0.6, y: 0.85, z: -1.5 });

/** زر يوقف ما قبله ثم يُسمع صوته، ويضيء ما دام يُسمع. */
function add(row: string, name: string, note: string, seconds: number, play: () => void) {
  const b = document.createElement('button');
  b.append(name);
  if (note) b.append(Object.assign(document.createElement('small'), { textContent: note }));
  b.onclick = async () => {
    audio.unlock();
    await ready;
    for (const t of timers) clearTimeout(t);
    timers = [];
    audio.hush();
    for (const x of document.querySelectorAll('.on')) x.classList.remove('on');
    now.textContent = '';
    b.classList.add('on');
    after(seconds, () => b.classList.remove('on'));
    play();
  };
  document.getElementById(row)!.append(b);
}

for (const [kind, name] of FRUIT)
  add('throws', name, '', THROW.shout + T + 0.5, () => {
    const who = turn++ % 3;
    const id = ++tag;
    const from = releasePoint(who, 0);
    const to = basket();
    now.textContent = `رمى ${MEN[who]} ${name}.`;
    cues.shout(audio, who, kind, from, id);
    after(THROW.shout, () => cues.fly(audio, kind, from, to, T, id));
    after(THROW.shout + T, () => audio.hush(id));
    after(THROW.shout + T + 0.08, () => cues.land(audio, kind, true, to, Math.random()));
  });
for (const [kind, name, note] of AIRS) add('airs', name, note, T, () => cues.fly(audio, kind, releasePoint(turn++ % 3, 0), basket(), T, ++tag));
for (const [who, name] of MEN.entries())
  for (const [kind, note] of [['apple', 'ثمرة خفيفة'], ['watermelon', 'ثمرة ثقيلة']] as const) add('men', name, note, 0.5, () => cues.shout(audio, who, kind, releasePoint(who, 0), ++tag));

document.getElementById('back')!.onchange = (e) => {
  const on = (e.target as HTMLInputElement).checked;
  audio.unlock();
  audio.startAmbience();
  audio.setRhythm(on);
  volumes(on);
};
