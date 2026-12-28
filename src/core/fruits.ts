// أنواع الثمار وصفاتها التي يحتاجها المنطق. لا علاقة لأي صفة هنا بصحة الإجابة.
import { plain } from './sacred';

export type FruitKind =
  | 'apple'
  | 'greenApple'
  | 'orange'
  | 'pomegranate'
  | 'mango'
  | 'pear'
  | 'lemon'
  | 'banana'
  | 'grapes'
  | 'watermelon'
  | 'melon'
  | 'pumpkin'
  | 'pineapple';

export interface FruitInfo {
  source: 'tree' | 'ground';
  wide: boolean; // تتسع لكلمة طويلة
  card: boolean; // تحمل بطاقة كريمية بدل الكتابة على سطحها
  natural: number; // قطرها الطبيعي بالمتر، تعود إليه عند دخول السلة
  size: number; // نصيبها من مدى الأحجام: 0 الأصغر، و1 الأكبر
}

export const FRUITS: Record<FruitKind, FruitInfo> = {
  apple: { source: 'tree', wide: false, card: false, natural: 0.085, size: 0.45 },
  greenApple: { source: 'tree', wide: false, card: false, natural: 0.085, size: 0.45 },
  orange: { source: 'tree', wide: false, card: false, natural: 0.085, size: 0.45 },
  pomegranate: { source: 'tree', wide: false, card: false, natural: 0.1, size: 0.55 },
  mango: { source: 'tree', wide: true, card: false, natural: 0.115, size: 0.7 },
  pear: { source: 'tree', wide: false, card: false, natural: 0.095, size: 0.6 },
  lemon: { source: 'tree', wide: true, card: false, natural: 0.08, size: 0.5 },
  banana: { source: 'tree', wide: true, card: true, natural: 0.17, size: 1 },
  grapes: { source: 'tree', wide: true, card: true, natural: 0.16, size: 0.9 },
  watermelon: { source: 'ground', wide: true, card: false, natural: 0.22, size: 1 },
  melon: { source: 'ground', wide: true, card: false, natural: 0.17, size: 0.9 },
  pumpkin: { source: 'ground', wide: true, card: false, natural: 0.2, size: 0.95 },
  pineapple: { source: 'ground', wide: true, card: true, natural: 0.18, size: 1 },
};

export const KINDS = Object.keys(FRUITS) as FruitKind[];

/** الإجابة الطويلة تحتاج ثمرة عريضة. */
export function isLong(word: string): boolean {
  return plain(word).length >= 9;
}
