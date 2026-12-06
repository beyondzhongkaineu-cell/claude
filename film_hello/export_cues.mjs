// 导出配乐卡点表 cues.json 与全部文字 text.txt（字体子集用）
import { writeFileSync } from 'fs';
import * as S from './src/script.js';
const cues = {
  bpm: S.BPM, dur: S.DUR,
  ticks: S.typingTicks(),
  dings: Object.values(S.TYPED).filter((l) => l.ding).map((l) => l.ding),
  slams: Object.entries(S.SLAMS).map(([id, s]) => ({ id, t: s.t })),
  cards: S.CARD_T,
  moments: S.MOMENTS,
};
writeFileSync(new URL('cues.json', import.meta.url), JSON.stringify(cues, null, 1));
const all = [...Object.values(S.TYPED).map((l) => l.text), ...Object.values(S.SLAMS).map((s) => s.text), ...S.QUESTIONS,
  S.TITLE.cn, S.TITLE.credit, S.BRUSH, '昨天（鞠躬）·'].join('');
writeFileSync(new URL('text.txt', import.meta.url), all);
console.log('ticks', cues.ticks.length, 'cards', cues.cards.length, 'chars', new Set(all).size);
