// أصحاب الأعمال المستعملة في اللعبة، كما تظهر في شاشة «المصادر». التفاصيل والروابط في Docs/ASSET_MANIFEST.md

export interface Credit {
  name: string;
  by?: string;
  license?: string;
  /** أصحاب الأعمال التي جُمع منها هذا العمل. */
  from?: string[];
}

const CC = 'CC BY 4.0';

export const CREDITS: { title: string; items: Credit[]; link?: string }[] = [
  {
    title: 'مجسمات من Sketchfab، عُدِّلت للعبة',
    items: [
      { name: 'Watermelon', by: 'Lassi Kaukonen', license: CC },
      { name: 'Pineapple', by: 'Lassi Kaukonen', license: CC },
      { name: 'Pears in a Basket', by: 'Lassi Kaukonen', license: CC },
      { name: 'Mango', by: 'STUDIO DUCKBILL', license: CC },
      { name: 'Cantaloupe', by: 'ramus.kaulitzke', license: CC },
      { name: 'Apple', by: 'Eydeet', license: CC },
      { name: 'Fruit Pack', by: 'Meerschaum Digital', license: CC, from: ['mjkzz', 'Moshe Caine', 'Imagineer', 'STUDIO DUCKBILL', 'tanophotogrammetry', 'nash808', 'Yu', 'Smallpoly'] },
    ],
    link: 'creativecommons.org/licenses/by/4.0',
  },
  {
    title: 'مجسمات من Poly Haven',
    items: [
      { name: 'Food Apple 01, Food Pomegranate 01', by: 'Oliver Harries', license: 'CC0' },
      { name: 'Lemon', by: 'Kuutti Siitonen', license: 'CC0' },
      { name: 'Bananas', by: 'Alexander Shulha', license: 'CC0' },
    ],
  },
  {
    title: 'الأصوات',
    items: [
      { name: 'Versilian Community Sample Library', by: 'Versilian Studios', license: 'CC0' },
      { name: 'BigSoundBank', by: 'Joseph SARDIN', license: 'CC0' },
      { name: 'Voice Clip Pack - Male Adventurer RPG', by: 'Brandon Song', license: 'CC0' },
      { name: 'Male Grunt/Yelling sounds', by: 'HaelDB', license: 'CC0' },
      { name: '15 vocal male strain/hurt/pain/jump sounds', by: 'qubodup', license: 'CC0' },
    ],
  },
  {
    title: 'الخطوط',
    items: [
      { name: 'Cairo', by: 'The Cairo Project Authors', license: 'SIL OFL 1.1' },
      { name: 'Amiri', by: 'The Amiri Project Authors', license: 'SIL OFL 1.1' },
    ],
  },
  { title: 'البرمجة', items: [{ name: 'three.js', by: 'three.js authors', license: 'MIT' }] },
];
