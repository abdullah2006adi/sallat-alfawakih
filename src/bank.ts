// أسئلة كتبها صاحب اللعبة من شاشة «تعديل الأسئلة». تُحفظ في متصفحه، وتحل محل أسئلة الصفحة.
import { draftsOf, type Draft } from './core/questions';

const KEY = 'fruit-basket-questions';

export function loadBank(): Draft[] | null {
  try {
    const list = draftsOf(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
    return list.length ? list : null;
  } catch {
    return null; // التخزين ممنوع أو تالف
  }
}

/** null يعيد أسئلة الصفحة. ويعود false إن لم يسمح المتصفح بالحفظ. */
export function saveBank(questions: Draft[] | null): boolean {
  try {
    if (questions) localStorage.setItem(KEY, JSON.stringify({ questions }));
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
