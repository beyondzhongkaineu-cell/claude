// 导出配乐用事件表 life_events.json，并核验模拟中的关键事实（碰撞时刻、枪的周期、四枪互不干扰）
import { writeFileSync } from 'fs';
import * as S from './src/scenes.js';
import { Grid, place, PATTERNS } from './src/life.js';
const A = S.buildAll();
const seqOf = { soup: A.soup, glider: A.glider, gun: A.gun, fin: A.fin, title: A.title };
const dims = { soup: [84, 84], glider: [84, 84], gun: [110, 90], fin: [170, 170], title: [40, 40] };
const ticks = S.ticks().map((tk) => {
  const seq = seqOf[tk.scene];
  const a = seq[tk.gen - 1], b = seq[tk.gen];
  let births = 0, deaths = 0, sx = 0, sy = 0;
  for (let i = 0; i < b.c.length; i++) {
    if (b.c[i] && !a.c[i]) { births++; sx += i % b.w; sy += (i / b.w) | 0; }
    if (a.c[i] && !b.c[i]) deaths++;
  }
  const [w, h] = dims[tk.scene];
  return { ...tk, births, deaths, bx: births ? +(sx / births / w).toFixed(3) : 0.5, by: births ? +(sy / births / h).toFixed(3) : 0.5, pop: b.pop() };
});
// 滑翔机场景：与背景不同的格子数
const diff = A.glider.map((g, k) => { let d = 0; for (let i = 0; i < g.c.length; i++) if (g.c[i] !== A.bg[k].c[i]) d++; return d; });
const contact = diff.findIndex((d, k) => k > 0 && d !== 11);
const die = diff.findIndex((d, k) => k > 0 && d === 0);
console.log('glider scene: diff[0]', diff[0], 'contact gen', contact, '→ T', S.T_GL0 + contact / 4, ' vanish gen', die, '→ T', S.T_GL0 + die / 4);
// 单枪：数出离开枪体的滑翔机
function emissions(seq, bbox) {
  const out = []; let last = 0;
  seq.forEach((g, k) => {
    let n = 0; for (const [x, y] of g.cells()) if (x < bbox[0] || x > bbox[2] || y < bbox[1] || y > bbox[3]) n++;
    const gl = Math.floor(n / 5);
    if (gl > last) { out.push(k); last = gl; }
  });
  return out;
}
const gunE = emissions(A.gun, [6, 8, 8 + 36 + 2, 10 + 9 + 2]);
console.log('gun emissions (gens):', gunE.join(','), '→ T', gunE.map((k) => (S.T_GUN0 + k / 8).toFixed(2)).join(','));
// 四枪：人口应等于 4 × 单枪（同相位），说明互不干扰
const iso = []; { let g = new Grid(110, 90); place(g, PATTERNS.gosper, 8, 10); for (let k = 0; k < A.fin.length; k++) { iso.push(g.pop()); g = g.step(); } }
const bad = A.fin.findIndex((g, k) => g.pop() !== 4 * iso[k]);
console.log('finale 4-gun additive check: first mismatch gen', bad, '(−1 = all good), gens', A.fin.length);
// 四枪的发射时刻（与单枪同相）
const finE = gunE.map((k) => k).concat(gunE.map((k) => k + 30 * 4)).filter((k) => k >= S.FIN_PREROLL && k <= S.FIN_PREROLL + 96);
const all = { ticks, rules: S.RULES, glider: { contact, die }, gunEmit: gunE.map((k) => +(S.T_GUN0 + k / 8).toFixed(4)),
  finEmit: (() => { const o = []; for (let k = S.FIN_PREROLL + 1; k <= S.FIN_PREROLL + 95; k++) if (gunE.some((e) => (k - e) % 30 === 0 && k >= e)) o.push(+(S.T_FIN0 + (k - S.FIN_PREROLL) / 8).toFixed(4)); return o; })() };
writeFileSync(new URL('life_events.json', import.meta.url), JSON.stringify(all));
const txt = S.CAPTIONS.map((c) => c.text).join('') + S.TITLE.cn + S.TITLE.credit + Object.values(S.LABELS).join('') + '第代人口';
writeFileSync(new URL('text.txt', import.meta.url), txt);
console.log('ticks', ticks.length, 'finEmit', all.finEmit.join(','));
