// أصوات الثمرة من يد الرامي إلى السلة. تتبع نوعها وثقلها وحدهما، فلا تكشف صحة الإجابة قبل وقوعها.
import { FRUITS, type FruitKind } from '../core/fruits';
import { lerp } from '../core/math';
import type { GameAudio, Place } from './audio';

const VOICES = ['voice-0', 'voice-1', 'voice-2'] as const;
const AIR = 1.7; // مدة الطيران التي صُنعت لها أصوات الهواء

/** صيحة الجهد لحظة الرمي. لكل رجل صيحات خفيفة وأخرى أشد، والأشد لما ثقله النصف فأكثر. */
export function shout(audio: GameAudio, thrower: number, kind: FruitKind, { x, y, z }: Place, tag: number): void {
  const h = FRUITS[kind].weight;
  audio.play(VOICES[thrower], { x, y, z, amount: h * h, gain: lerp(0.75, 1.05, h), tag });
}

/** صوتها في الهواء، يسير معها ويبلغ السلة معها. time: مدة الطيران كلها، وfrom: ما مضى منها. */
export function fly(audio: GameAudio, kind: FruitKind, { x, y, z }: Place, to: Place, time: number, tag: number, from = 0): void {
  audio.play(`air-${FRUITS[kind].air}`, { x, y, z, to, travel: time - from, rate: AIR / time, from, tag });
}

/** وقوعها في السلة بقدر ثقلها، ثم نقرة الصواب أو الخطأ. fill: امتلاء السلة من 0 إلى 1. */
export function land(audio: GameAudio, kind: FruitKind, correct: boolean, { x, y, z }: Place, fill: number): void {
  const h = FRUITS[kind].weight;
  audio.play('land', { x, y, z, amount: fill, rate: lerp(1.1, 0.86, h), gain: lerp(0.85, 1.15, h) });
  audio.play(correct ? 'good' : 'bad', { delay: 0.06 });
}
