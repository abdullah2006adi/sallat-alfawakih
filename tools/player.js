// لاعب آلي يعمل داخل الصفحة: يرى الثمار ويرسل أحداث فأرة أو لمس حقيقية إلى اللعبة، فيُختبر الطريق كله.
// يُحقن بأداة اللقطات واختبار الجولات المتتابعة، ولا يدخل في نسخة النشر.
(() => {
  const g = window.game;
  const canvas = g.stage.canvas;
  const touch = g.input.kind === 'touch';
  const TOUCH_TOP = 0.6;
  const TOUCH_BOTTOM = 0.97;
  const p = { x: 0.5, y: 0.82 };
  let down = false;
  let run = false;
  let want = 'right'; // right الصحيح وحده، وall كل شيء، وwrong الخاطئ وحده، وnone لا شيء
  let last = 0;
  const waits = [];

  const send = (type) => {
    const r = canvas.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, clientX: r.left + p.x * r.width, clientY: r.top + p.y * r.height, pointerId: 1, isPrimary: true, pointerType: touch ? 'touch' : 'mouse' };
    if (type === 'pointerdown' || type === 'pointerup') init.button = touch ? 0 : 2;
    init.buttons = down || type === 'pointerdown' ? (touch ? 1 : 2) : 0;
    if (type === 'pointerup') init.buttons = 0;
    // الفأرة ممسوكة: يصل مقدار حركتها لا موضعها
    if (document.pointerLockElement && type === 'pointermove') Object.assign(init, { movementX: (p.x - g.input.sx) * r.width, movementY: (p.y - g.input.sy) * r.height });
    (type === 'pointerdown' ? canvas : document).dispatchEvent(new PointerEvent(type, init));
  };
  const hold = (on) => {
    if (on === down) return;
    if (!on) down = false;
    send(on ? 'pointerdown' : 'pointerup');
    down = on;
  };

  const tick = (now) => {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    for (let i = waits.length - 1; i >= 0; i--) {
      let ok = false;
      try {
        ok = waits[i].test(g.sim, g);
      } catch {}
      if (!ok) continue;
      if (waits[i].freeze) g.paused = true;
      waits.splice(i, 1)[0].done(true);
    }
    if (!run || g.paused) return;
    const sim = g.sim;
    if (!sim || sim.phase !== 'play') return hold(false);
    const ok = (f) => want === 'all' || (want === 'right' && f.correct) || (want === 'wrong' && !f.correct);
    const next = sim.flights.filter((f) => f.state === 'flying' && ok(f)).sort((a, b) => a.t0 + a.arc.T - b.t0 - b.arc.T)[0];
    if (!next) return hold(false);
    const left = next.t0 + next.arc.T - sim.time;
    const v = g.stage.view;
    const s = v.project(next.arc.target, g.stage.yaw, g.stage.pitchAdd);
    const y = touch ? TOUCH_TOP + ((v.yTop - next.arc.target.y) / (v.yTop - v.yBottom)) * (TOUCH_BOTTOM - TOUCH_TOP) : s.y;
    const k = 1 - Math.exp(-dt / 0.09);
    p.x += (s.x - p.x) * k;
    p.y += (y - p.y) * k;
    if (!touch || down) send('pointermove');
    hold(left < 0.34);
  };
  requestAnimationFrame(tick);

  window.bot = {
    play(policy = 'right') {
      want = policy;
      run = true;
    },
    stop() {
      run = false;
      hold(false);
    },
    /** ينتظر لحظة بعينها، ثم يثبّت المشهد عندها لتُؤخذ صورته. */
    when: (test, freeze = true) => new Promise((done) => waits.push({ test, done, freeze })),
    go() {
      g.paused = false;
    },
    /** يكمل بقية الجولة في لحظة على المنطق نفسه: skill نسبة ما يلتقطه من الصحيح. */
    finish(skill = 1) {
      const sim = g.sim;
      run = false;
      hold(false);
      for (let i = 0; i < 60000 && sim.phase !== 'end'; i++) {
        const f = sim.flights.filter((x) => x.state === 'flying' && (x.correct ? (x.id * 37) % 100 < skill * 100 : x.id % 7 === 0 && skill < 1)).sort((a, b) => a.t0 + a.arc.T - b.t0 - b.arc.T)[0];
        if (f) Object.assign(sim.input, { x: f.arc.target.x, y: f.arc.target.y });
        sim.input.held = Boolean(f) && f.t0 + f.arc.T - sim.time < 0.3;
        sim.step(1 / 120);
        if (sim.phase !== 'end') sim.events.length = 0;
      }
    },
    at: p,
    hold,
    move: () => send('pointermove'),
  };
})();
