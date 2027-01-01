// تسلسل اللعبة: تحميل، ثم بداية، ثم شرح، ثم جولة، ثم نتيجة. وفيها الحلقة الرئيسة والإيقاف والجودة التلقائية.
import { BASKET, BRIDGE, STEP, type Level } from './config';
import { GameAudio } from './audio/audio';
import * as cues from './audio/cues';
import { loadBank, saveBank } from './bank';
import { Bridge } from './bridge/bridge';
import { FRUITS, type FruitKind } from './core/fruits';
import { clamp } from './core/math';
import { draftsOf, parseLesson, type Draft, type LessonSet } from './core/questions';
import { Sim, type SimEvent } from './core/sim';
import { View } from './core/view';
import { Input } from './input';
import type { Stage } from './render/stage';
import type { World } from './render/world';
import { loadSettings, saveSettings } from './settings';
import { Hud } from './ui/hud';
import { hudRects, type Insets } from './ui/layout';
import { Screens } from './ui/screens';

type Mode = 'loading' | 'start' | 'guide' | 'round' | 'result' | 'error';

/** يقيس زمن الإطار ويخفض الجودة عند الحاجة. لا يرفعها أثناء اللعب حتى لا يلاحظ اللاعب تبدلاً. */
class Governor {
  private sum = 0;
  private n = 0;
  private skip = 30;
  /** أول اختبار على شاشة البداية: هل يحتمل الجهاز أعلى جودة؟ */
  private trial = true;
  constructor(private readonly set: (q: number) => void) {}

  frame(ms: number, q: number, playing: boolean) {
    if (this.skip-- > 0 || ms > 250) return;
    this.sum += ms;
    if (++this.n < 50) return;
    const avg = this.sum / this.n;
    this.sum = this.n = 0;
    if (avg > 23 && q > 0) {
      this.trial = false;
      this.apply(q - 1);
    } else if (this.trial && !playing && q < 2) {
      if (avg < 17.4) this.apply(q + 1);
      else this.trial = false;
    }
  }

  private apply(q: number) {
    this.set(q);
    this.skip = 24;
  }
}

export class App {
  readonly settings = loadSettings();
  readonly audio = new GameAudio();
  readonly hud = new Hud();
  readonly screens: Screens;
  readonly input: Input;
  readonly bridge = new Bridge();
  mode: Mode = 'loading';
  sim: Sim | null = null;
  world!: World;
  paused = false;
  lesson: LessonSet;
  private bank: Draft[] | null; // أسئلة كتبها صاحب اللعبة
  private acc = 0;
  private last = 0;
  private lines = 1;
  private resumeAt = 0;
  private resumeShown = 0;
  private wasHeld = false;
  private wasStill = false; // متوقفة في الإطار السابق
  private rotate = false;
  private guide = { step: 0, at: 0, from: 0, moved: 0, held: 0, done: 0 };
  private readonly governor = new Governor((q) => this.stage.setQuality(q));
  private readonly probe: HTMLElement;
  private readonly aim = { x: 0, y: 0 };
  /** إطارات متتابعة للقياس في الاختبارات. */
  frames = 0;

  constructor(readonly stage: Stage, private readonly root: HTMLElement, ui: HTMLElement) {
    this.input = new Input(root, stage.canvas, stage, () => {
      const { sx, sy } = this.world.restBasket;
      return this.sim?.input ?? this.world.free ?? { x: sx.x, y: sy.x };
    });
    this.screens = new Screens(
      {
        // كل زر يبدأ اللعب أو يعود إليه يمسك الفأرة
        start: (level) => (this.begin(level), this.input.grab()),
        skipLesson: () => (this.endGuide(), this.input.grab()),
        resume: () => (this.resume(), this.input.grab()),
        replay: () => (this.play(this.sim?.level ?? this.settings.level), this.input.grab()),
        quit: () => this.quit(),
        proceed: () => this.bridge.proceed(),
        settings: () => this.applySettings(),
        click: () => this.audio.play('click'),
        editor: { save: (list) => this.edit(list), original: () => draftsOf(this.bridge.page()), closed: () => this.home() },
      },
      this.settings,
    );
    this.probe = document.createElement('div');
    this.probe.className = 'safe';
    ui.append(this.hud.root, this.screens.root, this.probe);
    this.bank = this.bridge.embedded ? null : loadBank();
    this.lesson = this.ownLesson();
    this.bridge.onLesson = (set) => {
      this.lesson = set;
      if (this.mode !== 'loading') this.home();
    };
    this.input.onGesture = () => this.wakeAudio();
    this.input.onLost = () => this.pause();
    document.addEventListener('click', () => this.wakeAudio(), true);
    this.hud.pause.addEventListener('click', () => this.pause());
    addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.repeat || this.screens.back() || this.input.justLost) return;
      if (this.running) this.pause();
      else if (!this.input.grips) this.resume(); // المتصفح لا يمسك الفأرة بهذا المفتاح، فصاحبها يعود بزر «متابعة»
    });
    addEventListener('blur', () => this.input.kind === 'mouse' && this.pause()); // ضغط خارج اللعبة، كأن يضغط على شاشة أخرى
    document.addEventListener('visibilitychange', () => document.hidden && this.pause());
    addEventListener('pagehide', () => this.pause());
    addEventListener('resize', () => this.fit());
    addEventListener('orientationchange', () => setTimeout(() => this.fit(), 250));
    stage.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.pause();
    });
    stage.canvas.addEventListener('webglcontextrestored', () => this.stage.relight());
    this.applySettings(false);
  }

  /** أسئلة اللعبة حين تُفتح وحدها: ما كتبه صاحبها، وإلا فأسئلة الصفحة. */
  private ownLesson(): LessonSet {
    const page = this.bridge.local();
    const own = this.bank && parseLesson({ questions: this.bank });
    return own && !own.error ? { ...own, level: page.level } : page;
  }

  private edit(list: Draft[]): boolean {
    const same = JSON.stringify(list) === JSON.stringify(draftsOf(this.bridge.page()));
    this.bank = same ? null : list;
    this.lesson = this.ownLesson();
    return saveBank(this.bank);
  }

  private wakeAudio() {
    this.audio.unlock();
    this.audio.startAmbience();
  }

  private get insets(): Insets {
    const s = getComputedStyle(this.probe);
    const px = (v: string) => parseFloat(v) || 0;
    return { t: px(s.paddingTop), r: px(s.paddingRight), b: px(s.paddingBottom), l: px(s.paddingLeft) };
  }

  /** يبني وصف الشاشة: منه مدى السلة، ومواضع الواجهة التي تتجنبها الثمار. */
  fit() {
    // إطار أخفاه الدرس مقاسه صفر، فيُجهَّز المشهد بمقاس صغير إلى أن يظهر
    const w = Math.max(320, this.root.clientWidth);
    const h = Math.max(180, this.root.clientHeight);
    const touch = this.input.kind === 'touch';
    const safe = this.insets;
    this.lines = this.lesson.questions.length ? this.hud.linesFor(this.lesson.questions.map((q) => q.text), w, h, safe) : 1;
    const layout = this.hud.resize(w, h, this.lines, safe);
    const view = new View({ width: w, height: h, touch, ...hudRects(layout, w, h) });
    this.stage.resize(w, h, view);
    this.world?.setView(view);
    this.sim?.setView(view);
    this.root.style.setProperty('--u', String(clamp(Math.min(w / 844, h / 390), 0.8, 2.2)));
    this.rotate = touch && h > w * 1.05 && !this.screens.editing; // الكتابة أسهل والجوال بالطول
    this.screens.showRotate(this.rotate);
    if (this.rotate) this.input.release();
  }

  private applySettings(save = true) {
    const s = this.settings;
    this.stage.calm = this.hud.calm = s.calm;
    this.root.classList.toggle('calm', s.calm);
    this.audio.setVolumes({ sfx: s.sfx, ambience: s.ambience, rhythm: s.rhythm });
    this.audio.setRhythm(s.rhythmOn && this.mode === 'round');
    if (s.quality !== 'auto' && s.quality !== this.stage.quality) this.stage.setQuality(s.quality);
    if (save) saveSettings(s);
  }

  /** في الشرح أو الجولة، ولم يوقفها اللاعب. وعد العودة منها. */
  private get running(): boolean {
    return (this.mode === 'guide' || this.mode === 'round') && (!this.paused || this.resumeAt > 0);
  }

  /** الفأرة ممسوكة داخل اللعبة ولا سهم لها من أول الشرح إلى آخر الجولة، ولا تُترك إلا حين تتوقف: إيقاف مؤقت أو نتيجة. */
  private get playing(): boolean {
    return this.running && !this.rotate;
  }

  /** المشهد جاهز: تبدأ الحلقة، وتُنتظر أسئلة الدرس إن كانت اللعبة داخله، ثم تظهر شاشة البداية. */
  async open(world: World) {
    this.world = world;
    world.onLand = (kind, correct) => this.landed(kind, correct);
    if (this.settings.quality === 'auto') this.stage.setQuality(this.input.kind === 'touch' ? 1 : 2);
    this.fit();
    this.last = performance.now();
    this.stage.renderer.setAnimationLoop((now) => this.frame(now));
    this.bridge.ready();
    if (this.bridge.embedded) this.screens.waiting();
    await this.bridge.lesson(BRIDGE.initTimeout);
    this.home();
  }

  home() {
    if (this.mode === 'round' || this.mode === 'guide') this.input.release();
    this.sim = null;
    this.resumeAt = 0;
    this.paused = false;
    this.hud.show(false);
    this.audio.setRhythm(false);
    if (this.lesson.error) {
      this.mode = 'error';
      this.screens.showError('لا يمكن بدء اللعبة', this.lesson.error, this.bridge.embedded);
      return;
    }
    this.mode = 'start';
    this.fit();
    this.screens.showStart(this.lesson, this.settings.level, this.bridge.embedded ? null : () => this.bank ?? draftsOf(this.bridge.page()));
  }

  private begin(level: Level) {
    this.settings.level = level;
    saveSettings(this.settings);
    this.wakeAudio();
    if (this.settings.seen) this.play(level);
    else this.startGuide();
  }

  // ---------- الشرح ----------

  private startGuide() {
    this.mode = 'guide';
    this.screens.hideAll();
    this.fit();
    this.guide = { step: -1, at: 0, from: 0, moved: 0, held: 0, done: 0 };
    this.nextTip();
  }

  private nextTip() {
    const g = this.guide;
    g.step++;
    g.at = this.world.time;
    g.moved = g.held = g.done = 0;
    const touch = this.input.kind === 'touch';
    const tips = touch
      ? ['اسحب إصبعك على الشاشة، فتتحرك السلة معه', 'أبقِ إصبعك فتمتد السلة، وارفعه فتعود', 'السلة الممدودة وحدها تلتقط، فاختر متى تلتقط ومتى تدع الثمرة تمرّ']
      : ['حرّك الفأرة، فتتحرك السلة معها', 'اضغط الزر الأيمن مطوّلاً، فتمتد السلة', 'السلة الممدودة وحدها تلتقط، فاختر متى تلتقط ومتى تدع الثمرة تمرّ'];
    if (g.step >= tips.length) return this.endGuide();
    this.screens.showGuide(g.step === 2 ? 'basket' : touch ? 'finger' : 'mouse', tips[g.step], g.step, tips.length);
  }

  /** كل خطوة تنتهي بفعل اللاعب، أو بعد ثلاث ثوانٍ ونصف. فلا يتجاوز الشرح كله عشر ثوانٍ. */
  private stepGuide(dt: number) {
    const g = this.guide;
    const age = this.world.time - g.at;
    if (g.done) {
      if (this.world.time > g.done) this.nextTip();
      return;
    }
    const x = this.world.restBasket.sx.x;
    if (g.step === 0) g.moved += Math.abs(x - g.from);
    g.from = x;
    if (g.step === 1 && this.input.held) g.held += dt;
    const ok = g.step === 0 ? g.moved > 0.45 : g.step === 1 ? g.held > 0.35 : age > 2.8;
    if (ok || age > 3.3) {
      if (ok && g.step < 2) this.screens.guideDone();
      g.done = this.world.time + (ok && g.step < 2 ? 0.45 : 0);
    }
  }

  private endGuide() {
    this.settings.seen = true;
    saveSettings(this.settings);
    this.play(this.settings.level);
  }

  // ---------- الجولة ----------

  play(level: Level, seed?: number) {
    this.screens.hideAll();
    this.paused = false;
    this.resumeAt = 0;
    this.mode = 'round';
    this.fit();
    const from = this.sim?.basket ?? this.world.restBasket;
    const sim = new Sim({ questions: this.lesson.questions, level, seconds: this.lesson.seconds, view: this.stage.view, seed: seed ?? (Math.random() * 2 ** 31) | 0 });
    // السلة تبقى حيث هي، فلا تقفز عند بداية الجولة
    sim.basket.sx.x = from.sx.x;
    sim.basket.sy.x = from.sy.x;
    sim.basket.reach = from.reach;
    sim.input.x = from.sx.x;
    sim.input.y = from.sy.x;
    this.sim = sim;
    this.acc = 0;
    this.world.begin(sim);
    this.hud.show(true);
    this.hud.setPoints(0);
    this.hud.setTime(sim.timeLeft);
    this.hud.question(sim.current.q.text, 0, sim.states.length, sim.current.q.correct.length, sim.current.attempts, this.insets);
    this.audio.setRhythm(this.settings.rhythmOn);
  }

  /** يوقف الشرح أو الجولة، ومنها عد العودة. */
  pause() {
    if (!this.running || this.sim?.phase === 'end') return;
    this.paused = true;
    this.resumeAt = 0;
    // مفتاح الإدخال يتابع. ومن يمد السلة بمفتاح المسافة لحظة الإيقاف يضغط به الزر حين يتركه، فلا يُحدَّد له
    const keys = this.input.kind === 'mouse' && !this.input.held;
    this.input.release();
    this.mouse();
    this.audio.setRhythm(false);
    this.screens.showPause(this.mode === 'guide', keys);
  }

  /** عودة بعد عد قصير، حتى يستعد اللاعب. أما الشرح فيكمل فوراً. */
  private resume() {
    if (!this.paused) return;
    this.screens.hidePause();
    if (this.mode === 'guide') return void (this.paused = false);
    this.resumeAt = performance.now() + 1500;
    this.resumeShown = 9;
  }

  private quit() {
    this.paused = false;
    this.screens.hidePause();
    this.sim?.quit();
    this.flush();
  }

  private flush() {
    const sim = this.sim;
    if (!sim) return;
    for (const e of sim.events) this.event(e, sim);
    sim.events.length = 0;
  }

  private event(e: SimEvent, sim: Sim) {
    const { audio, hud, world } = this;
    world.event(e, sim);
    switch (e.type) {
      case 'countdown':
        hud.countdown(String(e.n));
        audio.play('count');
        break;
      case 'question': {
        const st = sim.states[e.index];
        hud.question(st.q.text, e.index, sim.states.length, st.q.correct.length, st.attempts, this.insets);
        if (e.index === 0) {
          hud.countdown('ابدأ!');
          audio.play('go');
        } else audio.play('question');
        break;
      }
      case 'grab':
        audio.play('pluck', world.men[e.plan.thrower].held);
        if (sim.stock[e.plan.thrower][e.plan.slot].source === 'tree') audio.play('crack', { ...pos(world.men[e.plan.thrower].held), delay: 0.03 });
        break;
      case 'shout':
        cues.shout(audio, e.plan.thrower, e.plan.kind, e.plan.start, e.plan.id);
        break;
      case 'release':
        cues.fly(audio, e.flight.plan.kind, e.flight.arc.start, e.flight.arc.target, e.flight.arc.T, e.flight.plan.id);
        break;
      case 'catch': {
        audio.hush(e.flight.plan.id);
        const at = this.stage.toScreen({ x: sim.basket.pos.x, y: sim.basket.pos.y + 0.12, z: sim.basket.pos.z });
        hud.setTries(e.attemptsLeft, sim.current.attempts);
        if (e.correct) {
          hud.gain(at.x, at.y, e.points);
          hud.setProgress(sim.index, sim.states.length, sim.current.got.size, sim.current.q.correct.length);
        } else hud.wrong(at.x, at.y);
        break;
      }
      case 'rim':
        audio.hush(e.flight.plan.id);
        audio.play('rim', pos(e.flight.pos));
        break;
      case 'miss':
        audio.play('fade', pos(e.flight.pos));
        break;
      case 'questionEnd':
        hud.review(e.missing);
        audio.play(e.reason === 'complete' ? 'mastery' : 'questionEnd', { delay: 0.2 }); // بعد وقع آخر ثمرة
        break;
      case 'tick':
        hud.beat();
        audio.play('tick');
        break;
      case 'end':
        this.finish(sim);
        break;
    }
  }

  /** وقعت الثمرة في السلة: صوتها، واهتزاز الجوال بقدر ثقلها. */
  private landed(kind: FruitKind, correct: boolean) {
    const { pos, pile } = this.world.basket;
    cues.land(this.audio, kind, correct, pos, pile.items.length / BASKET.pileMax);
    if (this.settings.vibrate) navigator.vibrate?.(correct ? Math.round(12 + 16 * FRUITS[kind].weight) : [24, 40, 24]);
  }

  private finish(sim: Sim) {
    const r = sim.result!;
    this.mode = 'result';
    this.input.release();
    this.audio.setRhythm(false);
    this.audio.play('end', { gain: r.completed ? 1 : 0.8 });
    this.bridge.result(r, this.lesson.rejected);
    setTimeout(() => {
      if (this.sim !== sim) return;
      this.hud.show(false);
      this.screens.showResult(r, this.bridge.embedded);
    }, r.endReason === 'quit' ? 0 : 650);
  }

  // ---------- الحلقة ----------

  /** تُترك الفأرة ويظهر سهمها حالما تتوقف اللعبة. تُستدعى كل إطار، ومع الإيقاف نفسه: على جهاز بطيء قد يتأخر الإطار التالي. */
  private mouse() {
    const { input, playing } = this;
    const { classList } = document.documentElement;
    input.keep(playing);
    classList.toggle('playing', playing);
    classList.toggle('held', input.locked);
  }

  private frame(now: number) {
    const ms = now - this.last;
    this.last = now;
    const dt = clamp(ms / 1000, 0, 0.1);
    const { sim, world, input } = this;
    this.frames++;
    this.mouse();

    if (this.resumeAt && !this.rotate) {
      const left = Math.ceil((this.resumeAt - now) / 500);
      if (left < this.resumeShown && left > 0) this.hud.countdown(String((this.resumeShown = left)));
      if (now >= this.resumeAt) {
        this.resumeAt = 0;
        this.paused = false;
        this.audio.setRhythm(this.settings.rhythmOn);
      }
    }
    const still = this.paused || this.rotate;
    if (still !== this.wasStill) {
      this.wasStill = still;
      if (still) this.audio.hush();
      else if (sim && this.mode === 'round') for (const f of sim.flights) if (f.state === 'flying') cues.fly(this.audio, f.plan.kind, f.pos, f.arc.target, f.arc.T, f.plan.id, sim.time - f.t0);
    }
    const aimed = !still && input.target(this.aim);
    const held = !still && input.held && (this.mode === 'round' || this.mode === 'guide');
    if (held && !this.wasHeld) this.audio.play('creak', pos(world.basket.pos));
    this.wasHeld = held;

    let alpha = 1;
    if (sim) {
      if (aimed) {
        sim.input.x = this.aim.x;
        sim.input.y = this.aim.y;
      }
      sim.input.held = held;
      if (!still) {
        this.acc += dt;
        while (this.acc >= STEP) {
          this.acc -= STEP;
          sim.step(STEP);
          if (sim.events.length) this.flush();
        }
      }
      alpha = this.acc / STEP;
      this.hud.setTime(sim.timeLeft);
    } else {
      world.free = this.mode === 'guide' && aimed ? { x: this.aim.x, y: this.aim.y, held } : null;
      if (this.mode === 'guide' && !still) this.stepGuide(dt);
    }
    world.update(sim, alpha, still ? 0 : dt, dt);
    this.audio.setListener(this.stage.yaw);
    this.stage.render();
    if (this.settings.quality === 'auto') this.governor.frame(ms, this.stage.quality, this.mode === 'round');
  }
}

const pos = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y, z: p.z });
