import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import index from '../src/assets/audio/sfx.json';
import { GameAudio } from '../src/audio/audio';
import { loopOf, markerAt, pick, seal, stepOf } from '../src/audio/sprite';
import { THROWERS } from '../src/config';
import { FRUITS, KINDS } from '../src/core/fruits';

const DIR = 'src/assets/audio/';
const ONCE = ['go', 'end']; // لا يتكرران في الجولة

describe('ملفات الصوت', () => {
  it('لكل صوت متكرر ثلاثة تنويعات على الأقل، ولكل حالة من حالات السلة كذلك', () => {
    for (const [name, s] of Object.entries(index.sounds)) {
      const steps = 'steps' in s ? s.steps : 1;
      expect(s.at.length % steps, name).toBe(0);
      expect(s.at.length / steps, name).toBeGreaterThanOrEqual(ONCE.includes(name) ? 1 : 3);
    }
  });

  it('مقاطع الملف الواحد متتابعة لا تتداخل، وبينها صمت يكفي', () => {
    let end = 0.2; // نافذة البحث عن نبضة المزامنة
    for (const [at, length] of Object.values(index.sounds).flatMap((s) => s.at)) {
      expect(at).toBeGreaterThanOrEqual(end + 0.049);
      expect(length).toBeGreaterThan(0.05);
      end = at + length;
    }
  });

  it('المؤثرات والأجواء بصيغة MP3', () => {
    // ملف الإيقاع يُستبدل، وقد يكون البديل بصيغة أخرى، فلا يُفحص هنا
    for (const f of ['sfx.mp3', 'ambience.mp3']) {
      const [a, b] = readFileSync(DIR + f);
      expect(a === 0xff && (b & 0xe6) === 0xe2, f).toBe(true); // بداية إطار من الطبقة الثالثة
    }
  });

  it('لكل ثمرة صوتها في الهواء، والأنواع الخمسة كلها مستعملة، ولكل رامٍ صيحته بشدتين', () => {
    const used = new Set(KINDS.map((k) => `air-${FRUITS[k].air}`));
    expect([...used].sort()).toEqual(Object.keys(index.sounds).filter((n) => n.startsWith('air-')).sort());
    expect(used.size).toBe(5);
    for (const i of THROWERS.keys()) expect(index.sounds[`voice-${i}` as 'voice-0'].steps).toBe(2);
  });

  it('مجموع الملفات لا يتجاوز 1150 كيلوبايت', () => {
    const kb = ['sfx.mp3', 'ambience.mp3', 'rhythm.mp3', 'sfx.json'].reduce((sum, f) => sum + statSync(DIR + f).size / 1024, 0);
    expect(kb, 'إن كان ملف الإيقاع بديلاً فخفف ضغطه').toBeLessThanOrEqual(1150);
  });
});

describe('حسابات الصوت', () => {
  it('لا يتكرر التنويع نفسه مرتين متتاليتين، ولا يُهمل أي تنويع', () => {
    for (const n of [3, 4, 5]) {
      const seen = new Set<number>();
      let last = -1;
      for (let k = 0; k < 400; k++) {
        const i = pick(n, last);
        expect(i).not.toBe(last);
        expect(i >= 0 && i < n).toBe(true);
        seen.add((last = i));
      }
      expect(seen.size).toBe(n);
    }
    expect(pick(1, 0)).toBe(0);
  });

  it('صوت الوقوع يتبع امتلاء السلة', () => {
    expect([0, 0.05, 0.2, 0.4, 0.5, 1, 7, -1].map((a) => stepOf(a, 3))).toEqual([0, 0, 1, 1, 2, 2, 2, 0]);
  });

  it('يُعرف مقدار الصمت الذي يضيفه المتصفح في أول الملف مهما كان', () => {
    for (const rate of [44100, 48000])
      for (const late of [0, 1105, 2257, 4000]) {
        const data = new Float32Array(rate).fill(0.001); // ضوضاء خافتة قبل النبضة
        const at = Math.round(index.sync * rate) + late;
        for (let i = 0; i < 0.004 * rate; i++) data[at + i] = 0.7;
        data.fill(0.9, Math.round(0.25 * rate) + late); // أول مؤثر أعلى من النبضة ولا يربكها
        expect(markerAt(data, rate) - index.sync).toBeCloseTo(late / rate, 4);
      }
  });

  it('حدود الحلقتين أعداد صحيحة من العينات، والملف البديل يُكرَّر كله بقوة الأصل', () => {
    for (const rate of [44100, 48000])
      for (const m of [index.ambience, index.rhythm]) {
        const l = loopOf(new Float32Array(Math.round((m.period + 2 * m.pad + 0.05) * rate)), rate, m);
        for (const t of [l.start, l.end]) expect(Math.abs(t * rate - Math.round(t * rate))).toBeLessThan(1e-6);
        expect(l.gain).toBe(m.gain);
      }
    const other = loopOf(new Float32Array(20 * 48000).fill(0.5), 48000, index.rhythm);
    expect(other).toMatchObject({ start: 0, end: 20 });
    expect(other.gain * 0.5).toBeCloseTo(index.rhythm.rms, 6);
    expect(loopOf(new Float32Array(48000), 48000, index.rhythm).gain).toBe(0);
  });

  it('آخر الحلقة يتصل بأولها', () => {
    const [start, end] = [3000, 9000];
    const data = Float32Array.from({ length: 12000 }, (_, i) => Math.sin((i * Math.PI * 2) / 600) + (i > 6000 ? 0.2 : 0)); // فرق مفتعل بين الطرفين
    const before = Math.abs(data[end - 1] - data[start - 1]);
    seal(data, start, end);
    expect(before).toBeGreaterThan(0.15);
    expect(data[end - 1]).toBeCloseTo(data[start - 1], 6);
    seal(data, 0, 5000); // ملف بديل بلا زيادة في أوله
    expect(data.every(Number.isFinite)).toBe(true);
  });
});

it('اللعبة تكتمل بلا صوت حيث لا يوجد Web Audio', async () => {
  const a = new GameAudio();
  await a.load(() => Promise.reject(new Error('لا شبكة')), ['sfx', 'ambience', 'rhythm']);
  a.unlock();
  a.startAmbience();
  a.setRhythm(true);
  a.setVolumes({ sfx: 1, ambience: 0.5, rhythm: 0 });
  a.setListener(0.1);
  a.play('land', { x: NaN, amount: 2 });
  a.suspend();
  a.resume();
  a.dispose();
});
