(function () {
  window.Montsuzuri = window.Montsuzuri || {};

  const THEMES = {
    gold: {
      id: 'gold',
      nameJa: '漆黒×金箔',
      subtitle: '艶やかな黒漆の闇に金箔と金粉が舞い上がる伝統美',
      isLightPaper: false,
      inkMode: 0,
      bgCss: 'radial-gradient(circle at 50% 45%, #17141d 0%, #0a090e 58%, #040407 100%)',
      bgTopRgb: [0.045, 0.040, 0.060],
      bgBotRgb: [0.014, 0.012, 0.020],
      crestFill: '#f3cf7a',
      crestStroke: '#ffe7a8',
      accentHex: '#e5b85c',
      glowRgb01: [0.95, 0.76, 0.30],
      plumeRgb01: [0.92, 0.68, 0.22],
      plumeRgb01Alt: [0.68, 0.34, 0.14],
      particleColors: ['#ffe69c', '#e6b84c', '#fff3cc', '#b8862d'],
      defaultDissipation: 0.72,
      defaultCurl: 30,
      defaultBloom: 0.78,
      defaultPlume: 'smolder',
    },
    crimson: {
      id: 'crimson',
      nameJa: '紅蓮×噴火炎',
      subtitle: '海底火山のごとく紅蓮の炎と火の粉が揺らめき昇る力強き紋',
      isLightPaper: false,
      inkMode: 0,
      bgCss: 'radial-gradient(circle at 50% 85%, #240c0a 0%, #100709 54%, #050305 100%)',
      bgTopRgb: [0.045, 0.018, 0.022],
      bgBotRgb: [0.110, 0.025, 0.014],
      crestFill: '#ffebd2',
      crestStroke: '#ff8a4c',
      accentHex: '#ff6b3d',
      glowRgb01: [1.0, 0.42, 0.14],
      plumeRgb01: [1.0, 0.36, 0.08],
      plumeRgb01Alt: [1.0, 0.74, 0.22],
      particleColors: ['#ffdf8e', '#ff7b3b', '#ff3e1d', '#ffd2b3'],
      defaultDissipation: 0.92,
      defaultCurl: 36,
      defaultBloom: 0.95,
      defaultPlume: 'eruption',
    },
    sumi: {
      id: 'sumi',
      nameJa: '和紙×水墨',
      subtitle: '生成りの越前和紙に濃淡の墨と藍墨が滲み広がる静謐の美',
      isLightPaper: true,
      inkMode: 1,
      bgCss: 'radial-gradient(circle at 50% 45%, #f5efe2 0%, #ebe2cf 64%, #ded3bd 100%)',
      bgTopRgb: [0.955, 0.928, 0.875],
      bgBotRgb: [0.900, 0.862, 0.790],
      crestFill: '#1a1c20',
      crestStroke: '#2d3138',
      accentHex: '#b83b2b',
      glowRgb01: [0.85, 0.85, 0.88],
      plumeRgb01: [0.78, 0.80, 0.86],
      plumeRgb01Alt: [0.65, 0.22, 0.18],
      particleColors: ['#2a2c30', '#50555e', '#9a3628', '#15171a'],
      defaultDissipation: 0.42,
      defaultCurl: 24,
      defaultBloom: 0.28,
      defaultPlume: 'contour',
    },
    indigo: {
      id: 'indigo',
      nameJa: '深藍×蒼海',
      subtitle: '阿波藍の深淵に揺らめく水面光条と白銀の波紋が響く紋章',
      isLightPaper: false,
      inkMode: 0,
      bgCss: 'radial-gradient(circle at 50% 35%, #0e2240 0%, #061124 58%, #020812 100%)',
      bgTopRgb: [0.032, 0.095, 0.195],
      bgBotRgb: [0.008, 0.025, 0.068],
      crestFill: '#e6f4ff',
      crestStroke: '#7fd4ff',
      accentHex: '#52c4ff',
      glowRgb01: [0.24, 0.72, 0.98],
      plumeRgb01: [0.18, 0.62, 0.96],
      plumeRgb01Alt: [0.65, 0.92, 1.0],
      particleColors: ['#e8f8ff', '#7fd8ff', '#45a8ff', '#a8ffea'],
      defaultDissipation: 0.65,
      defaultCurl: 26,
      defaultBloom: 0.72,
      defaultPlume: 'smolder',
    },
  };

  const MOTIFS = [
    { id: 'tomoe', nameJa: '巴', kanji: '巴', defaultSymmetry: 3, desc: '水の渦や神の魂を象る、回転と調和の代表的な和紋。' },
    { id: 'katabami', nameJa: '片喰', kanji: '喰', defaultSymmetry: 3, desc: '繁殖力の強さから「家運隆盛・子孫繁栄」を願う武家の名紋。' },
    { id: 'kikko', nameJa: '亀甲', kanji: '亀', defaultSymmetry: 6, desc: '長寿吉兆の象徴である亀の甲羅を正六角形で象る端正な紋。' },
    { id: 'ume', nameJa: '梅鉢', kanji: '梅', defaultSymmetry: 5, desc: '寒中に百花に先駆けて咲く生命力と学問・高潔の象徴。' },
    { id: 'sakura', nameJa: '桜', kanji: '桜', defaultSymmetry: 5, desc: '先端の繊細な切れ込みを持つ優美な日本の花紋。' },
    { id: 'asa', nameJa: '麻の葉', kanji: '麻', defaultSymmetry: 6, desc: 'まっすぐ健やかに育つ麻を正三角形の幾何学で表現した伝統文様。' },
    { id: 'uroko', nameJa: '鱗', kanji: '鱗', defaultSymmetry: 3, desc: '龍や蛇の鱗を模した魔除けと再生の三角形紋。' },
    { id: 'takanoha', nameJa: '鷹の羽', kanji: '鷹', defaultSymmetry: 2, desc: '鋭い威厳と尚武の精神を象徴する矢羽根・猛禽の紋。' },
    { id: 'kiku', nameJa: '菊花', kanji: '菊', defaultSymmetry: 16, desc: '高貴さと延命長寿を願う、精密な放射花弁の紋章。' },
    { id: 'seigaiha', nameJa: '青海波', kanji: '波', defaultSymmetry: 6, desc: '無限に広がる穏やかな波のごとく平穏と繁栄が続く吉祥紋。' },
    { id: 'shippo', nameJa: '七宝', kanji: '宝', defaultSymmetry: 4, desc: '円弧の交差が無限の縁（円）を繋ぐ円満と調和の文様。' },
    { id: 'tsuru', nameJa: '対い鶴', kanji: '鶴', defaultSymmetry: 2, desc: '翼を広げ向かい合う鶴を幾何学的に象った瑞祥・長寿の紋。' },
  ];

  const FRAMES = [
    { id: 'none', nameJa: '外郭なし', prefixJa: '' },
    { id: 'maru', nameJa: '丸輪', prefixJa: '丸に' },
    { id: 'double_maru', nameJa: '二重丸', prefixJa: '二重丸に' },
    { id: 'sumikiri', nameJa: '隅切り角', prefixJa: '隅切り角に' },
    { id: 'hishi', nameJa: '菱輪', prefixJa: '菱に' },
    { id: 'yukiwa', nameJa: '雪輪', prefixJa: '雪輪に' },
    { id: 'mokko', nameJa: '木瓜', prefixJa: '木瓜に' },
    { id: 'hakkaku', nameJa: '八角', prefixJa: '八角に' },
  ];

  const CORES = [
    { id: 'none', nameJa: '中心核なし' },
    { id: 'hoshi', nameJa: '星核' },
    { id: 'hanabishi', nameJa: '花菱' },
    { id: 'kotomoe', nameJa: '小巴' },
    { id: 'ken', nameJa: '剣放射' },
    { id: 'kikusin', nameJa: '菊芯' },
  ];

  const PLUME_MODES = [
    { id: 'none', nameJa: '静止（ドラッグのみ）', desc: '自動噴出を止め、画面をなぞった時だけ流体が動きます' },
    { id: 'smolder', nameJa: '穏やかな燻り', desc: '下方から繊細な金煙・水霧が揺らぎながら立ち昇ります' },
    { id: 'eruption', nameJa: '紅蓮の噴火', desc: '火山のごとく熱気ある上昇プルームと火の粉が噴き上がります' },
    { id: 'contour', nameJa: '輪郭から常時湧出', desc: '家紋の輪郭線そのものから静かに気流や墨が滲み出します' },
  ];

  const PRESETS = [
    {
      id: 'tomoe_gold',
      title: '丸に三つ巴（漆黒金箔）',
      desc: '渦を巻く巴と金箔の余韻が溶け合う王道紋',
      params: {
        motif: 'tomoe',
        frame: 'maru',
        core: 'none',
        symmetry: 3,
        rotation: 0,
        scale: 0.92,
        strokeWidth: 3.2,
        style: 'solid',
        addSwords: false,
        doubleLayer: false,
        showGuides: false,
        seedText: '風林火山',
        theme: 'gold',
        plumeMode: 'smolder',
      },
    },
    {
      id: 'katabami_crimson',
      title: '隅切り角に剣片喰（紅蓮噴火）',
      desc: '火の粉を伴う力強い剣片喰と紅蓮の上昇炎',
      params: {
        motif: 'katabami',
        frame: 'sumikiri',
        core: 'kikusin',
        symmetry: 3,
        rotation: 0,
        scale: 0.90,
        strokeWidth: 3.0,
        style: 'solid',
        addSwords: true,
        doubleLayer: false,
        showGuides: false,
        seedText: '紅蓮',
        theme: 'crimson',
        plumeMode: 'eruption',
      },
    },
    {
      id: 'sakura_sumi',
      title: '雪輪に八重桜・陰（和紙水墨）',
      desc: '生成りの和紙に藍墨と朱が滲む繊細な陰紋',
      params: {
        motif: 'sakura',
        frame: 'yukiwa',
        core: 'kikusin',
        symmetry: 5,
        rotation: 0,
        scale: 0.92,
        strokeWidth: 2.6,
        style: 'outline',
        addSwords: false,
        doubleLayer: true,
        showGuides: false,
        seedText: '雪月花',
        theme: 'sumi',
        plumeMode: 'contour',
      },
    },
    {
      id: 'seigaiha_indigo',
      title: '丸に青海波（深藍蒼海）',
      desc: '蒼海の光条に浮かぶ無限の吉祥波紋',
      params: {
        motif: 'seigaiha',
        frame: 'double_maru',
        core: 'none',
        symmetry: 6,
        rotation: 0,
        scale: 0.92,
        strokeWidth: 2.8,
        style: 'solid',
        addSwords: false,
        doubleLayer: false,
        showGuides: false,
        seedText: '蒼海',
        theme: 'indigo',
        plumeMode: 'smolder',
      },
    },
    {
      id: 'kikko_gold',
      title: '亀甲に花菱（黄金幾何）',
      desc: '長寿を祝う亀甲の稜線と重厚な花菱',
      params: {
        motif: 'kikko',
        frame: 'none',
        core: 'hanabishi',
        symmetry: 6,
        rotation: 0,
        scale: 0.94,
        strokeWidth: 3.2,
        style: 'solid',
        addSwords: false,
        doubleLayer: true,
        showGuides: false,
        seedText: '鶴亀',
        theme: 'gold',
        plumeMode: 'contour',
      },
    },
    {
      id: 'kiku_crimson',
      title: '八角に十六菊（烈火）',
      desc: '精密な十六弁の菊花と八角外郭の威厳',
      params: {
        motif: 'kiku',
        frame: 'hakkaku',
        core: 'kikusin',
        symmetry: 16,
        rotation: 0,
        scale: 0.92,
        strokeWidth: 2.4,
        style: 'solid',
        addSwords: false,
        doubleLayer: true,
        showGuides: false,
        seedText: '天照',
        theme: 'crimson',
        plumeMode: 'eruption',
      },
    },
  ];

  function clamp(v, min, max) {
    if (!Number.isFinite(v)) return min;
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function hashString(str) {
    const s = String(str || '紋綴');
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb01(hex) {
    const clean = String(hex || '#ffffff').replace('#', '').trim();
    const full =
      clean.length === 3
        ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
        : clean.padEnd(6, '0').slice(0, 6);
    const num = parseInt(full, 16);
    if (!Number.isFinite(num)) return [1, 1, 1];
    return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
  }

  window.Montsuzuri.THEMES = THEMES;
  window.Montsuzuri.MOTIFS = MOTIFS;
  window.Montsuzuri.FRAMES = FRAMES;
  window.Montsuzuri.CORES = CORES;
  window.Montsuzuri.PLUME_MODES = PLUME_MODES;
  window.Montsuzuri.PRESETS = PRESETS;
  window.Montsuzuri.UTIL = {
    clamp,
    lerp,
    rand,
    hashString,
    mulberry32,
    hexToRgb01,
  };
})();
