// الصوت: مؤثرات قصيرة من ملف واحد، وحلقتا الأجواء والإيقاع، على Web Audio مباشرة.
// الأصوات وفهرسها sfx.json يصنعها tools/audio/make.py، فلا يُعدَّل الفهرس باليد.
import ambienceUrl from '../assets/audio/ambience.mp3?url';
import rhythmUrl from '../assets/audio/rhythm.mp3?url';
import index from '../assets/audio/sfx.json';
import sfxUrl from '../assets/audio/sfx.mp3?url';
import { CAMERA } from '../config';
import type { AirSound } from '../core/fruits';
import { loopOf, markerAt, pick, seal, stepOf, type LoopMeta } from './sprite';

export type SfxName =
  | 'pluck' | 'crack' | 'creak' | 'land' | 'rim' | 'good' | 'bad' | 'fade'
  | 'question' | 'questionEnd' | 'mastery' | 'count' | 'go' | 'tick' | 'end' | 'click'
  | `voice-${0 | 1 | 2}` // صيحة الشاب ثم الفلاح ثم الشيخ لحظة الرمي
  | `air-${AirSound}`; // الثمرة في الهواء بحسب نوعها

export interface Place {
  x: number;
  y: number;
  z: number;
}

/** الموضع بالمتر، والكاميرا عند (0, 1.12, 0) تنظر نحو -Z. بلا موضع يُسمع الصوت في الوسط بكامل مستواه. */
export interface PlayOptions extends Partial<Place> {
  gain?: number;
  rate?: number;
  delay?: number; // بالثانية
  amount?: number; // من 0 إلى 1: امتلاء السلة لصوت land، وثقل الثمرة لصيحة الرامي
  to?: Place; // يسير الصوت من موضعه إلى هنا
  travel?: number; // في هذه المدة بالثانية
  from?: number; // يبدأ من وسط الصوت، بعد هذه المدة من زمن اللعب
  tag?: number; // رقم الثمرة التي يتبعها، ليسكت معها
}

interface Sound {
  gain: number;
  vary: number; // تفاوت السرعة
  at: number[][]; // موضع كل تنويع وطوله بالثانية
  steps?: number; // مجموعات التنويعات بحسب امتلاء السلة
  roll?: number; // سرعة خفوته مع البعد
  duck?: number; // يخفض الأجواء والإيقاع تحته
}

interface Voice {
  tag?: number;
  src: AudioBufferSourceNode;
  gain: GainNode;
}

type Bed = 'ambience' | 'rhythm';
type Track = 'sfx' | Bed;

const SOUNDS: Record<SfxName, Sound> = index.sounds;
const LOOPS: Record<Bed, LoopMeta> = index;
const URLS: Record<Track, string> = { sfx: sfxUrl, ambience: ambienceUrl, rhythm: rhythmUrl };

const MIX = {
  voices: 16, // أقصى عدد للمؤثرات معاً
  near: 1.5, // ما كان أقرب من هذا البعد يُسمع بكامل مستواه
  roll: 0.45,
  wide: 2, // توسيع المواضع يميناً ويساراً حتى تُميَّز في السماعة
  duck: 0.45,
  limiter: { threshold: -5, knee: 3, ratio: 20, attack: 0.002, release: 0.12 },
  output: 0.85, // المحدِّد يرفع الصوت كله 3.8 ديسيبل من تلقاء نفسه، وهذا يبقي أعلى ذروة تحت الحد
};
const WAKE = ['visibilitychange', 'pointerdown', 'touchend', 'keydown'];

export class GameAudio {
  private ctx?: AudioContext;
  private bus!: Record<Track, GainNode>;
  private duck!: GainNode;
  private readonly buffers: Partial<Record<Track, AudioBuffer>> = {};
  private readonly span: Partial<Record<Bed, ReturnType<typeof loopOf>>> = {}; // حدود التكرار وكسبه
  private readonly loops: Partial<Record<Bed, Voice>> = {};
  private readonly on: Record<Bed, boolean> = { ambience: false, rhythm: false };
  private readonly last: Partial<Record<SfxName, { i: number; t: number }>> = {};
  private voices: Voice[] = [];
  private volumes: Record<Track, number> = { sfx: 1, ambience: 1, rhythm: 1 };
  private shift = 0; // فرق صمت البداية بين هذا المتصفح والفهرس
  private paused = false;
  private touched = -Infinity;

  /** ما تعذر تحميله يبقى صامتاً وتكتمل اللعبة بدونه، والحلقة التي تتأخر تبدأ حين تصل. */
  async load(get: (url: string) => Promise<ArrayBuffer>, tracks: Track[]): Promise<void> {
    if (typeof OfflineAudioContext === 'undefined') return;
    const decoder = new OfflineAudioContext(1, 1, 48000);
    const read = async (track: Track) => {
      try {
        const b = await decoder.decodeAudioData(await get(URLS[track]));
        const rate = b.sampleRate;
        if (track === 'sfx') this.shift = markerAt(b.getChannelData(0), rate) - index.sync;
        else {
          const m = (this.span[track] = loopOf(b.getChannelData(0), rate, LOOPS[track]));
          for (let i = 0; i < b.numberOfChannels; i++) seal(b.getChannelData(i), Math.round(m.start * rate), Math.round(m.end * rate));
        }
        this.buffers[track] = b;
        this.sync();
      } catch (e) {
        console.warn(`تعذر تحميل الصوت: ${track}`, e);
      }
    };
    await Promise.all(tracks.map(read));
  }

  /** داخل أول لمسة من اللاعب، ولا يضر تكراره. إنشاء السياق هنا هو ما يقبله سفاري وغيره. */
  unlock(): void {
    this.touched = performance.now();
    try {
      if (!this.ctx) this.open();
    } catch {
      this.ctx = undefined; // جهاز بلا مخرج صوت
    }
    this.wake();
    this.sync();
  }

  play(name: SfxName, o: PlayOptions = {}): void {
    try {
      this.start(name, o);
    } catch {
      // قيمة غير صالحة أو سياق مغلق: لا يتوقف اللعب لأجل صوت
    }
  }

  /** يخفت صوت ثمرة بعينها، أو أصوات كل الثمار والرماة إن لم يُذكر رقم. */
  hush(tag?: number, tau = 0.03): void {
    for (const v of this.voices) if (v.tag !== undefined && (tag === undefined || v.tag === tag)) this.release(v, tau);
  }

  setVolumes(v: { sfx: number; ambience: number; rhythm: number }): void {
    this.volumes = { ...v };
    if (!this.ctx) return;
    for (const t of ['sfx', 'ambience', 'rhythm'] as const) this.bus[t].gain.setTargetAtTime(v[t] ** 2, this.ctx.currentTime, 0.04);
  }

  setRhythm(on: boolean): void {
    this.on.rhythm = on;
    this.sync();
  }

  startAmbience(): void {
    this.on.ambience = true;
    this.sync();
  }

  /** التفات الكاميرا بالراديان، والموجب إلى اليمين. */
  setListener(yaw: number): void {
    const l = this.ctx?.listener;
    if (!l) return;
    const x = Math.sin(yaw);
    const z = -Math.cos(yaw);
    if (l.forwardX) {
      l.forwardX.value = x;
      l.forwardZ.value = z;
    } else l.setOrientation(x, 0, z, 0, 1, 0); // فايرفوكس
  }

  suspend(): void {
    this.paused = true;
    this.ctx?.suspend().catch(() => {});
  }

  resume(): void {
    this.paused = false;
    this.wake();
  }

  dispose(): void {
    if (!this.ctx) return;
    for (const e of WAKE) document.removeEventListener(e, this.wake, true);
    removeEventListener('pageshow', this.wake);
    this.ctx.onstatechange = null;
    this.ctx.close().catch(() => {});
    this.ctx = undefined;
    this.voices = [];
    delete this.loops.ambience;
    delete this.loops.rhythm;
  }

  private open(): void {
    if (typeof AudioContext === 'undefined') return;
    const c = new AudioContext();
    const limiter = new DynamicsCompressorNode(c, MIX.limiter);
    limiter.connect(new GainNode(c, { gain: MIX.output })).connect(c.destination);
    // المحدِّد يبدأ كاتماً ثم يستقر، ولا يستقر في فايرفوكس مع الصمت التام. هذه إشارة لا تُسمع توقظه
    const hum = new ConstantSourceNode(c, { offset: 1e-5 });
    hum.connect(limiter);
    hum.start();
    this.duck = new GainNode(c);
    this.duck.connect(limiter);
    const bus = (t: Track, to: AudioNode) => {
      const g = new GainNode(c, { gain: this.volumes[t] ** 2 });
      g.connect(to);
      return g;
    };
    this.bus = { sfx: bus('sfx', limiter), ambience: bus('ambience', this.duck), rhythm: bus('rhythm', this.duck) };
    if (c.listener.positionY) c.listener.positionY.value = CAMERA.height;
    else c.listener.setPosition(0, CAMERA.height, 0);
    c.onstatechange = this.wake;
    for (const e of WAKE) document.addEventListener(e, this.wake, true);
    addEventListener('pageshow', this.wake);
    this.ctx = c;
  }

  /** يتوقف مع اختفاء الصفحة ويعود معها. مكالمة الآيفون تترك السياق متوقفاً، فتعيده أقرب لمسة إن لم يعد وحده. */
  private readonly wake = (): void => {
    const c = this.ctx;
    if (!c || this.paused || c.state === 'closed') return;
    if (document.hidden) c.suspend().catch(() => {});
    else if (c.state !== 'running') c.resume().catch(() => {});
  };

  private start(name: SfxName, o: PlayOptions): void {
    const c = this.ctx;
    const buffer = this.buffers.sfx;
    // ما يُطلب والسياق متوقف يُهمل، وإلا انطلق كله دفعة واحدة عند العودة. وتُستثنى لحظة الفتح
    if (!c || !buffer || (c.state !== 'running' && performance.now() - this.touched > 500)) return;
    const s = SOUNDS[name];
    const t = Math.max(c.currentTime, 0.06) + Math.max(0, o.delay ?? 0); // في أول 60 جزءاً من الألف يستقر المحدِّد
    const last = this.last[name];
    if (last && !o.from && Math.abs(t - last.t) < 0.04) return; // الصوت نفسه مرتين في لحظة واحدة يعلو ولا يفيد
    const n = s.at.length / (s.steps ?? 1);
    const i = pick(n, last?.i);
    this.last[name] = { i, t };
    const [at, length] = s.at[stepOf(o.amount ?? 0, s.steps ?? 1) * n + i];
    const rate = (o.rate ?? 1) * (1 + s.vary * (2 * Math.random() - 1));
    const skip = (o.from ?? 0) * rate;
    if (skip >= length) return;

    const placed = o.x !== undefined || o.y !== undefined || o.z !== undefined;
    const src = new AudioBufferSourceNode(c, { buffer, playbackRate: rate });
    // التوزيع بين السماعتين يخفض صوت الوسط 3 ديسيبل، فيُعاد هنا
    const level = s.gain * (o.gain ?? 1) * (1 - 0.15 * Math.random()) * (placed ? Math.SQRT2 : 1);
    const gain = new GainNode(c, { gain: level });
    if (skip) {
      gain.gain.setValueAtTime(0, t); // بداية من وسط الموجة، فلا تفرقع
      gain.gain.linearRampToValueAtTime(level, t + 0.08);
    }
    src.connect(gain);
    if (placed) {
      const panner = new PannerNode(c, {
        panningModel: 'equalpower',
        distanceModel: 'inverse',
        refDistance: MIX.near,
        rolloffFactor: s.roll ?? MIX.roll,
        positionX: (o.x ?? 0) * MIX.wide,
        positionY: o.y ?? CAMERA.height,
        positionZ: o.z ?? -MIX.near,
      });
      if (o.to) {
        const end = t + (o.travel ?? (length - skip) / rate);
        for (const [p, v] of [[panner.positionX, o.to.x * MIX.wide], [panner.positionY, o.to.y], [panner.positionZ, o.to.z]] as const) {
          p.setValueAtTime(p.value, t);
          p.linearRampToValueAtTime(v, end);
        }
      }
      gain.connect(panner).connect(this.bus.sfx);
    } else gain.connect(this.bus.sfx);
    src.start(t, at + this.shift + skip, length - skip);

    if (s.duck) {
      this.hush(undefined, 0.08); // الثمار التي في الهواء تلاشت
      const g = this.duck.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(MIX.duck, t, 0.06);
      g.setTargetAtTime(1, t + length, 0.45);
    }
    const voice: Voice = { tag: o.tag, src, gain };
    this.voices.push(voice);
    if (this.voices.length > MIX.voices) this.release(this.voices.shift()!, 0.015);
    src.onended = () => {
      gain.disconnect();
      this.voices = this.voices.filter((v) => v !== voice);
    };
  }

  private release(v: Voice, tau: number): void {
    const t = this.ctx!.currentTime;
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setTargetAtTime(0, t, tau);
    v.src.stop(t + tau * 6);
  }

  /** يشغّل الحلقتين أو يوقفهما بحسب المطلوب، متى توفر الملف والسياق. */
  private sync(): void {
    const c = this.ctx;
    if (!c) return;
    for (const bed of ['ambience', 'rhythm'] as const) {
      const buffer = this.buffers[bed];
      const m = this.span[bed];
      const playing = this.loops[bed];
      if (this.on[bed] && !playing && buffer && m) {
        const src = new AudioBufferSourceNode(c, { buffer, loop: true, loopStart: m.start, loopEnd: m.end });
        const gain = new GainNode(c, { gain: 0 });
        gain.gain.setTargetAtTime(m.gain, c.currentTime, bed === 'ambience' ? 0.6 : 0.03);
        src.connect(gain).connect(this.bus[bed]);
        src.start(c.currentTime, m.start);
        this.loops[bed] = { src, gain };
      } else if (!this.on[bed] && playing) {
        this.release(playing, 0.15);
        delete this.loops[bed];
      }
    }
  }
}
