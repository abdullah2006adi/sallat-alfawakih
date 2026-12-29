// بديل عن إمساك الفأرة في متصفح الاختبار. المتصفح يمسك فأرة الجهاز الحقيقية ولو كان بلا نافذة، فتعلق يد من يعمل على الجهاز أثناء الفحص.
// قواعده قواعد Chrome نفسها: لا إمساك بلا ضغطة، ولا بعد إفلات اللاعب بأقل من ثانية وربع، ومفتاح Esc يفلتها ولا يصل إلى الصفحة،
// وأحداث الفأرة كلها إلى العنصر الممسك بها: موضعها ثابت، وحركتها في movementX وmovementY.
// يُحقن قبل برنامج الصفحة من tools/cdp.mjs. ويقرأ الفحص حاله من window.grip
(() => {
  let by = null; // العنصر الممسك بها
  let own = false; // آخر إفلات كان من الصفحة
  let escaped = -Infinity;
  let spot = { x: 0, y: 0 };
  const seen = { x: 0, y: 0 };
  const grip = (window.grip = {
    asked: 0,
    refused: 0,
    /** لا يأذن أبداً، كإطار معزول بلا إذن. */
    deny: false,
    /** كم طلباً تالياً يُرفض رفضاً مؤقتاً، كالذي يقع بعد Esc مباشرة. */
    busy: 0,
    get held() {
      return Boolean(by);
    },
    /** حركة لا تتسع لها النافذة: كأن اليد دفعت الفأرة إلى ما وراء الشاشة. */
    push(dx, dy, steps = 20, buttons = 0) {
      return new Promise((done) => {
        let n = 0;
        const step = () => {
          if (!by || n++ >= steps) return done();
          by.dispatchEvent(new PointerEvent('pointermove', { ...base(), button: -1, buttons, movementX: dx / steps, movementY: dy / steps }));
          requestAnimationFrame(step);
        };
        step();
      });
    },
  });
  const base = () => ({ bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: spot.x, clientY: spot.y });
  const say = (name) => document.dispatchEvent(new Event(name, { bubbles: true }));
  const drop = (mine) => {
    if (!by) return;
    own = mine;
    if (!mine) escaped = performance.now();
    by = null;
    say('pointerlockchange');
  };

  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => by });
  Document.prototype.exitPointerLock = () => void setTimeout(() => drop(true), 8);
  Element.prototype.requestPointerLock = function () {
    grip.asked++;
    const pressed = navigator.userActivation.isActive;
    return new Promise((done, fail) => {
      const no = (name, text) => {
        grip.refused++;
        say('pointerlockerror');
        fail(new DOMException(text, name));
      };
      setTimeout(() => {
        if (grip.deny) return no('SecurityError', "Blocked pointer lock on an element because the element's frame is sandboxed and the 'allow-pointer-lock' permission is not set.");
        if (!own && !pressed) return no('NotAllowedError', 'A user gesture is required to request Pointer Lock.');
        if (grip.busy > 0 || (!own && performance.now() - escaped < 1250)) return grip.busy--, no('SecurityError', 'Pointer lock cannot be acquired immediately after the user has exited the lock.');
        spot = { ...seen };
        by = this;
        say('pointerlockchange');
        done();
      }, 12);
    });
  };

  addEventListener('blur', () => drop(false));
  addEventListener(
    'keydown',
    (e) => {
      if (!by || e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      drop(false);
    },
    true,
  );
  for (const name of ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mousemove', 'mouseup', 'click', 'auxclick', 'dblclick', 'contextmenu'])
    addEventListener(
      name,
      (e) => {
        if (!e.isTrusted || (e.pointerType && e.pointerType !== 'mouse')) return;
        if (!by) return void Object.assign(seen, { x: e.clientX, y: e.clientY });
        e.stopImmediatePropagation();
        const copy = new e.constructor(name, { ...base(), button: e.button, buttons: e.buttons, detail: e.detail, movementX: e.movementX, movementY: e.movementY });
        if (!by.dispatchEvent(copy)) e.preventDefault();
      },
      { capture: true, passive: false },
    );
})();
