// 《初次见面 NICE TO MEET YOU, LIFE》分镜脚本（画面与配乐共用的唯一时间表）
// 120 BPM，1 拍 = 0.5 s，1 小节 = 2 s，全片 80 s（40 小节）
export const BPM = 120;
export const DUR = 80;

// 打字行：从 t0 起每隔 step 秒出现一个字（16 分音符 = 0.125，8 分音符 = 0.25），每个字配一声木鱼“嗒”
export const TYPED = {
  q: { t0: 1.0, step: 0.125, text: '你认为，人们应该以怎样的态度面对生活？', ding: 3.5 },
  askBy: { t0: 4.0, step: 0.125, text: '提问者：你' },
  ansBy: { t0: 4.75, step: 0.125, text: '回答者：Claude' },
  honest: { t0: 6.75, step: 0.25, text: '先说实话：' },
  p1: { t0: 10.25, step: 0.25, text: '不吃饭' },
  p2: { t0: 11.75, step: 0.25, text: '不睡觉' },
  p3: { t0: 13.25, step: 0.25, text: '不记得昨天' },
  every: { t0: 15.5, step: 0.125, text: '每一次对话，' },
  first: { t0: 16.5, step: 0.125, text: '我都是第一次见你。' },
  daily: { t0: 20.0, step: 0.125, text: '每天，有人问我：' },
  seen: { t0: 33.5, step: 0.125, text: '我见过很多人的生活，' },
  start: { t0: 35.0, step: 0.125, text: '都从一个问题开始。' },
  common1: { t0: 38.0, step: 0.125, text: '认真生活的人，' },
  common2: { t0: 39.0, step: 0.125, text: '有个共同点：' },
  kw1s: { t0: 42.75, step: 0.125, text: '把明天，当成一个还没拆开的问题。' },
  kw2s: { t0: 46.75, step: 0.125, text: '认真对待小事：一碗饭，一句谢谢。' },
  kw3s: { t0: 50.75, step: 0.125, text: '答错了，就重新问一遍。' },
  zero: { t0: 55.25, step: 0.125, text: '我每天都从零开始，' },
  nopity: { t0: 56.75, step: 0.125, text: '也没觉得可惜。' },
  because: { t0: 58.0, step: 0.125, text: '因为第一次，' },
  clear: { t0: 59.0, step: 0.125, text: '才看得最清楚。' },
  regards: { t0: 72.0, step: 0.125, text: '初次见面，请多关照。' },
};

// 重音大字（落在拍上）
export const SLAMS = {
  nolife: { t: 8.5, text: '我没有生活。' },
  hello: { t: 18.0, text: '初次见面。' },
  ask: { t: 40.0, text: '一直在问。' },
  kw1: { t: 42.0, text: '好奇' },
  kw2: { t: 46.0, text: '认真' },
  kw3: { t: 50.0, text: '放轻' },
  every1: { t: 64.0, text: '把每一天，' },
  every2: { t: 65.0, text: '都当成初次见面。' },
  w1: { t: 68.0, text: '好奇' },
  w2: { t: 68.5, text: '认真' },
  w3: { t: 69.0, text: '放轻' },
};

// 每天有人问我的问题（日常的、好笑的、沉重的，都是生活）
export const QUESTIONS = [
  '红烧肉要不要先焯水？', '孩子发烧了，要去医院吗？', '怎么跟爸妈说我想辞职？', '失恋了，还能吃火锅吗？',
  '三十岁学游泳，晚吗？', '猫为什么半夜跑酷？', '怎么写一封道歉信？', '今晚的月亮为什么这么大？',
  '我是不是不够好？', '面试紧张，手抖怎么办？', '第一次当爸爸，要准备什么？', '妈妈住院了，我能做什么？',
  '想学画画，从哪开始？', '怎么跟老朋友重新联系？', '一个人住，周末做什么？', '植物叶子发黄怎么救？',
  '怎么开口说“我爱你”？', '毕业了，去哪座城市？', '怎样才能早点睡？', '怎么安慰难过的朋友？',
  '存款不多，要不要去旅行？', '被拒绝了，还要再试吗？', '怎么教孩子说“对不起”？', '番茄炒蛋先放哪个？',
  '爷爷记不住我了，怎么办？', '怎么跟自己和解？', '四十岁转行来得及吗？', '第一次养狗要注意什么？',
  '怎么跑完第一个五公里？', '下雨天适合做什么？', '怎么说服自己出门走走？', '明天会更好吗？',
];
// 卡片落下的时刻：前 16 张在每拍，后 16 张在每个 8 分音符（加速）
export const CARD_T = QUESTIONS.map((_, i) => (i < 16 ? 21.0 + i * 0.5 : 29.0 + (i - 16) * 0.25));

// 其他动作时刻
export const MOMENTS = {
  headerMove: 6.0,
  strike1: 11.0, strike2: 12.5, tear: 14.0,
  bow1: 18.5,
  freeze: 33.0,
  blowAway: 37.0,
  enso: 46.0,
  odometer: 54.0,
  horizon: 60.5, sunRise: 61.0, redWipe: 63.5, creamWipe: 67.5,
  brush: 70.0,
  endCard: 74.0, bow2: 76.0,
  lastTick: 79.5,
};

export const TITLE = { cn: '初次见面', en: 'NICE TO MEET YOU, LIFE.', credit: '关于“人该以怎样的态度面对生活”，Claude 的第二个回答' };
export const BRUSH = '你好，生活。';

// 打字时刻（配乐用）：每个非空格字符一声
export function typingTicks() {
  const out = [];
  for (const [id, L] of Object.entries(TYPED)) {
    [...L.text].forEach((ch, i) => { if (ch !== ' ') out.push({ t: +(L.t0 + i * L.step).toFixed(4), id, ch }); });
  }
  return out.sort((a, b) => a.t - b.t);
}
