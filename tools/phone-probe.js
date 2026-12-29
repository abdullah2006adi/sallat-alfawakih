// يقيس اللعبة على الجوال أثناء التجربة، ويرسل ما قاسه إلى tools/phone.mjs. تحقنه الأداة في الصفحة وحدها، ولا يدخل نسخة النشر.
// مكتوب بلغة قديمة عمداً: إن كان المتصفح أقدم من أن يقرأ اللعبة، وصل خطؤه.
(function () {
  history.replaceState(null, '', '#test'); // تتيح اللعبة نفسها للقياس حين يكون هذا في عنوانها

  function send(o) {
    fetch('/report', { method: 'POST', body: JSON.stringify(o), keepalive: true }).catch(function () {});
  }

  // الأخطاء: ما يقع في البرنامج، وما لم يصل من ملفات، وما تكتبه اللعبة نفسها في السجل. والخطأ المتكرر يُرسل مرة
  var told = [];
  function fail(text) {
    if (told.indexOf(text) >= 0 || told.length >= 30) return;
    told.push(text);
    send({ kind: 'error', text: text });
  }
  function words(x) {
    return x && x.message ? x.message + ' ' + (x.stack || '') : String(x);
  }
  addEventListener(
    'error',
    function (e) {
      fail(e.target === window ? e.message + ' ' + String(e.filename).split('/').pop() + ':' + e.lineno : 'لم يصل ملف ' + (e.target.src || e.target.href));
    },
    true,
  );
  addEventListener('unhandledrejection', function (e) {
    fail(words(e.reason));
  });
  var log = console.error;
  console.error = function () {
    fail(Array.prototype.map.call(arguments, words).join(' '));
    log.apply(console, arguments);
  };

  var game;
  var last = 0;
  var sum = 0;
  var gaps = [];

  function flush() {
    if (gaps.length > 30) {
      var s = gaps.slice().sort(function (a, b) { return a - b; });
      var stage = game.stage;
      send({
        kind: 'play',
        seconds: sum / 1000,
        fps: (1000 * gaps.length) / sum,
        worst: s[Math.floor(s.length * 0.99)],
        slow: gaps.filter(function (x) { return x > 34; }).length,
        frames: gaps.length,
        quality: stage.quality,
        size: [stage.canvas.width, stage.canvas.height],
        sound: game.audio.ctx ? game.audio.ctx.state : 'none',
        level: game.sim.level,
      });
    }
    gaps = [];
    sum = 0;
  }

  requestAnimationFrame(function tick(now) {
    requestAnimationFrame(tick);
    if (!game) {
      if (!window.game) return;
      game = window.game;
      var gl = game.stage.renderer.getContext();
      var info = gl.getExtension('WEBGL_debug_renderer_info');
      send({ kind: 'ready', ms: performance.now(), screen: [innerWidth, innerHeight, devicePixelRatio], gpu: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER), agent: navigator.userAgent });
    }
    // زمن اللعب وحده: لا الشاشات ولا الإيقاف ولا ما بعد النهاية
    var on = game.mode === 'round' && !game.paused && game.sim.phase !== 'end';
    if (on && last) {
      gaps.push(now - last);
      sum += now - last;
    }
    last = on ? now : 0;
    if (gaps.length && (!on || sum > 10000)) flush();
  });
})();
