import './style.css';
import { generateKamon, normalizeName, type KamonParams } from './params';
import { buildPlan } from './paths';
import { renderKamon, type RenderOptions } from './render';
import { kamonName, MOTIF_NAMES } from './name';
import { exportPng } from './export';
import { playCeremony, reducedMotion, type Ceremony } from './ceremony';
import { playInkBurst, renderCrestMask, warmInk, brushDurationMs, bloomDurationMs, type InkHandle } from './ink';

const INK = '#211c14';
const PAPER = '#fbf8ee';

/**
 * 開幕ゲートの上限(ms)。紋マスクと WebGL の支度が整うまで幕を上げないが、
 * 遅い端末で待ちぼうけにならないようここで打ち切る。打ち切った場合の遅れは
 * 墨側の絶対時計が吸収する(正しい位相から描き始める)。
 */
const GATE_MS = 400;

const form = document.getElementById('form') as HTMLFormElement;
const input = document.getElementById('name-input') as HTMLInputElement;
const result = document.getElementById('result') as HTMLElement;
const frame = document.getElementById('kamon-frame') as HTMLElement;
const container = document.getElementById('kamon-container') as HTMLElement;
const inkCanvas = document.getElementById('ink-canvas') as HTMLCanvasElement;
const bloom = document.getElementById('bloom') as HTMLElement;
const shockEl = document.getElementById('shockwave') as HTMLElement;
const splashEl = document.getElementById('splash-layer') as unknown as SVGSVGElement;
const elementEl = document.getElementById('element-layer') as unknown as SVGSVGElement;
const incantEl = document.getElementById('incant') as HTMLElement;
const shineEl = document.getElementById('shine') as HTMLElement;
const ownerEl = document.getElementById('kamon-owner') as HTMLElement;
const nameEl = document.getElementById('kamon-name') as HTMLElement;
const sealEl = document.getElementById('kamon-seal') as HTMLElement;
const meiCutEl = document.getElementById('mei-cut') as HTMLElement;
const metaEl = document.getElementById('kamon-meta') as HTMLElement;
const actionsEl = document.querySelector('.actions') as HTMLElement;
const saveBtn = document.getElementById('save-btn') as HTMLButtonElement;
const shareBtn = document.getElementById('share-btn') as HTMLButtonElement;
const invertBtn = document.getElementById('invert-btn') as HTMLButtonElement;

interface State {
  name: string;
  params: KamonParams;
  monName: string;
  inverted: boolean;
}

let state: State | null = null;
let ceremony: Ceremony | null = null;
let ink: InkHandle | null = null;
let reveals: Animation[] = [];
let drawSeq = 0; // draw 世代。非同期で用意した筆紋が古い生成に紛れ込むのを防ぐ
let revealed = false; // result セクションを一度でも表示したか

const KANJI_NUM: Record<number, string> = {
  3: '三', 4: '四', 5: '五', 6: '六', 7: '七',
  8: '八', 9: '九', 10: '十', 11: '十一', 12: '十二',
};

function colors(inverted: boolean): RenderOptions {
  return inverted ? { ink: PAPER, paper: INK } : { ink: INK, paper: PAPER };
}

/** 銘・落款・紋籍の各テキストを用意する(銘は一文字ずつ span に分割) */
function setTexts(): void {
  if (!state) return;
  const p = state.params;
  ownerEl.textContent = `「${state.name}」の紋`;
  nameEl.replaceChildren(
    ...[...state.monName].map((ch) => {
      const s = document.createElement('span');
      s.textContent = ch;
      return s;
    }),
  );
  sealEl.textContent = [...state.name][0] ?? '紋';
  metaEl.textContent =
    `意匠 ${MOTIF_NAMES[p.motif]} ・ 紋数 ${KANJI_NUM[p.n]} ・ ` +
    `紋籍 第${p.seed.toString(16).toUpperCase().padStart(8, '0')}号`;
}

/** 爆ぜとクライマックス以降の余韻: 詠唱・膨張・衝撃波・集中線・残光・捺印・銘の顕現 */
function reveal(burst: number, at: number): void {
  const ease = 'cubic-bezier(0.2, 0.7, 0.2, 1)';

  // 詠唱: 落墨のあいだ、結びの文言が紋場に浮かび、爆ぜと同時に霧散する
  reveals.push(
    incantEl.animate(
      [
        { opacity: 0, transform: 'translateY(8px)', filter: 'blur(4px)' },
        { opacity: 0.85, transform: 'none', filter: 'blur(0px)', offset: 0.3 },
        { opacity: 0.85, offset: 0.78 },
        { opacity: 0, transform: 'translateY(-8px) scale(1.05)', filter: 'blur(5px)' },
      ],
      { duration: burst + 240, easing: 'ease-in-out' },
    ),
  );
  const show = (el: HTMLElement, delay: number, dur = 480): void => {
    reveals.push(
      el.animate(
        [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
        { delay, duration: dur, easing: ease, fill: 'backwards' },
      ),
    );
  };

  // ぐわっと: 落墨から完成まで、紋場そのものが膨らみ続ける
  reveals.push(
    frame.animate(
      [{ transform: 'scale(0.94)' }, { transform: 'scale(1)' }],
      { duration: Math.max(1, at - 150), easing: 'cubic-bezier(0.16, 0.7, 0.2, 1)', fill: 'both' },
    ),
  );

  // 打ち込みの衝撃: 沈み込んで据わる紋場、衝撃波、墨の集中線、朱の残光
  reveals.push(
    frame.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(0.968)', offset: 0.3 },
        { transform: 'scale(1.015)', offset: 0.65 },
        { transform: 'scale(1)' },
      ],
      { delay: Math.max(0, at - 160), duration: 360, easing: 'ease-in-out' },
    ),
  );
  reveals.push(
    shockEl.animate(
      [
        { opacity: 0.85, transform: 'scale(0.94)' },
        { opacity: 0, transform: 'scale(1.26)' },
      ],
      { delay: Math.max(0, at - 120), duration: 600, easing: 'cubic-bezier(0.1, 0.6, 0.3, 1)' },
    ),
  );
  reveals.push(
    bloom.animate(
      [{ opacity: 0 }, { opacity: 0.85, offset: 0.22 }, { opacity: 0 }],
      { delay: Math.max(0, at - 120), duration: 1000, easing: 'ease-out' },
    ),
  );

  // 納刀の一閃: 銘の柱(PC=縦 / スマホ=横)を刃のように走り抜ける
  {
    const mobile = window.matchMedia('(max-width: 600px)').matches;
    const base = mobile ? 'translateY(-50%)' : 'translateX(-50%)';
    const axis = mobile ? 'scaleX' : 'scaleY';
    reveals.push(
      meiCutEl.animate(
        [
          { opacity: 0, transform: `${base} ${axis}(0)` },
          { opacity: 1, transform: `${base} ${axis}(1)`, offset: 0.4 },
          { opacity: 1, transform: `${base} ${axis}(1)`, offset: 0.7 },
          { opacity: 0, transform: `${base} ${axis}(1)` },
        ],
        { delay: at + 180, duration: 460, easing: 'cubic-bezier(0.25, 0.85, 0.2, 1)', fill: 'backwards' },
      ),
    );
  }

  // 銘のカットイン: 一閃に続けて、銘が立ち上がる
  show(ownerEl, at + 60);
  reveals.push(
    nameEl.animate(
      [
        { opacity: 0, transform: 'translateY(-40px) skewY(4deg) scale(1.08)' },
        { opacity: 1, transform: 'translateY(3px) skewY(-1deg) scale(1)', offset: 0.6 },
        { opacity: 1, transform: 'translateY(0) skewY(0deg) scale(1)' },
      ],
      { delay: at + 260, duration: 300, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)', fill: 'backwards' },
    ),
  );

  // 落款は勢いよく捺す
  const sealAt = at + 520;
  reveals.push(
    sealEl.animate(
      [
        { opacity: 0, transform: 'scale(2.6) rotate(-16deg)' },
        { opacity: 1, transform: 'scale(0.86) rotate(-2deg)', offset: 0.6 },
        { opacity: 1, transform: 'scale(1) rotate(-3deg)' },
      ],
      { delay: sealAt, duration: 240, easing: 'cubic-bezier(0.3, 1.2, 0.3, 1)', fill: 'backwards' },
    ),
  );
  show(metaEl, sealAt + 120);
  show(actionsEl, sealAt + 220, 520);

  // 箔押し: 決めのあと、刃金の光が紋の表面を一度だけ走り抜ける
  const sweep = shineEl.animate(
    [
      { opacity: 0, transform: 'translateX(-130%) rotate(0deg)' },
      { opacity: 1, offset: 0.28 },
      { opacity: 0, transform: 'translateX(130%) rotate(0deg)' },
    ],
    { delay: at + 300, duration: 780, easing: 'cubic-bezier(0.35, 0, 0.2, 1)', fill: 'backwards' },
  );
  reveals.push(sweep);
  // 光が抜けたら、紋はそのまま箔押しになる(以降はなぞると光が動く)
  sweep.finished.then(startFoil).catch(() => undefined);
}

/* ---------- 箔押し — 完成した紋の表面で、金の光が指を追う ---------- */

let foilOn = false;

function moveFoil(e: PointerEvent): void {
  const r = frame.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width; // 0(左端)〜1(右端)
  const y = (e.clientY - r.top) / r.height;
  // 光条は指の少し先を行き、上下位置で傾く(箔が光を拾う角度)
  shineEl.style.transform =
    `translateX(${((x - 0.5) * 230).toFixed(1)}%) rotate(${((y - 0.5) * -14).toFixed(1)}deg)`;
  // 中央をなぞるほど強く光る
  shineEl.style.opacity = (0.35 + (1 - Math.abs(x - 0.5) * 2) * 0.5).toFixed(2);
}

function fadeFoil(): void {
  shineEl.style.opacity = '0';
}

function startFoil(): void {
  if (foilOn || reducedMotion()) return;
  foilOn = true;
  // 遷移を効かせる前に、基準値と同じ静止姿勢を明示的に置く。
  // ここを飛ばすと、一閃の終わりから逆走する光が見えてしまう。
  shineEl.style.transform = 'translateX(-130%) rotate(0deg)';
  shineEl.style.opacity = '0';
  shineEl.classList.add('foil');
  frame.addEventListener('pointermove', moveFoil);
  frame.addEventListener('pointerleave', fadeFoil);
  frame.addEventListener('pointercancel', fadeFoil);
}

function stopFoil(): void {
  if (!foilOn) return;
  foilOn = false;
  frame.removeEventListener('pointermove', moveFoil);
  frame.removeEventListener('pointerleave', fadeFoil);
  frame.removeEventListener('pointercancel', fadeFoil);
  shineEl.classList.remove('foil');
  shineEl.style.transform = '';
  shineEl.style.opacity = '';
}

/** 紋(SVG)から、筆演出が使う白=墨のマスクを起こす。失敗しても演出は続ける */
function buildCrestMask(plan: ReturnType<typeof buildPlan>): Promise<HTMLCanvasElement | undefined> {
  const maskSvg = renderKamon(plan, { ink: '#ffffff', paper: '#000000' });
  maskSvg.setAttribute('width', '360');
  maskSvg.setAttribute('height', '360');
  return renderCrestMask(new XMLSerializer().serializeToString(maskSvg)).catch(() => undefined);
}

async function draw(withCeremony: boolean): Promise<void> {
  if (!state) return;
  const seq = ++drawSeq; // draw 世代。非同期の支度が古い生成に紛れ込むのを防ぐ
  ceremony?.cancel();
  ceremony = null;
  ink?.cancel();
  ink = null;
  for (const a of reveals) a.cancel();
  reveals = [];
  stopFoil();

  const plan = buildPlan(state.params);
  const animated = withCeremony && !reducedMotion();

  /*
   * 開幕ゲート — 支度が済むまで幕を上げない。
   *
   * 墨のマスク生成と WebGL の初期化は初回だけ重い同期処理を含む。以前はこれを
   * 演出の開始後に踏んでいたため、メインスレッドが止まって詠唱がつっかえ、
   * さらに墨だけが数百ms 後ろへずれて「書き上がった紋」と「書いている墨」が
   * 画面上で重なっていた。先に済ませてしまえば、どちらも起きない。
   * 2回目以降はキャッシュに当たるので、この待ちは実質ゼロになる。
   */
  let mask: HTMLCanvasElement | undefined;
  let pending: Promise<HTMLCanvasElement | undefined> | undefined;
  if (animated) {
    pending = buildCrestMask(plan);
    warmInk(inkCanvas);
    mask = await Promise.race([
      pending,
      new Promise<undefined>((r) => setTimeout(() => r(undefined), GATE_MS)),
    ]);
    if (seq !== drawSeq) return; // 待つ間に次の生成が始まっていた
  }

  const svg = renderKamon(plan, colors(state.inverted));
  container.replaceChildren(svg);
  setTexts();
  result.hidden = false;

  if (!revealed) {
    revealed = true;
    if (!reducedMotion()) {
      reveals.push(
        result.animate(
          [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }],
          { duration: 650, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
        ),
      );
    }
  }

  if (!animated) {
    // 儀式を伴わない表示(反転・共有リンクからの復元)でも箔押しは効かせる
    startFoil();
    return;
  }

  {
    const { seed, n } = state.params;

    // 拍子(拡散フェーズ + 筆フェーズ)。ink.ts と揃える
    const totalMs = brushDurationMs(n);
    const bloomMs = bloomDurationMs();
    const startMs = 500; // 最初の一滴まで(詠唱テキストを単独で浮かび上がらせる時間)
    const writeStartMs = startMs + bloomMs; // 筆フェーズ開始(拡散が引いた後)
    const writeMs = totalMs - bloomMs; // 筆フェーズの長さ
    const climaxAt = writeStartMs + writeMs; // 紋の書き上がり = 決めの時刻

    // 演出全体で共有する時計の原点。WAAPI も WebGL もここからの経過で動かす
    const t0 = performance.now();

    // 飛墨・八百万(雷/風など)は「筆で書く〜決め」に同期させる。
    // 拡散中(序)は WebGL の墨だけにして、SVG の演出は重ねない。
    ceremony = playCeremony(svg, plan, {
      inverted: state.inverted,
      seed,
      splash: splashEl,
      element: elementEl,
      motif: state.params.motif,
      minimal: true, // 紋場内の主役は筆紋(WebGL)。旧・連撃は省く
      burstAt: writeStartMs,
      climaxAt,
    });

    // 墨拡散 → 白く引く → 筆で紋を書く
    const startInk = (crest: HTMLCanvasElement): void => {
      ink = playInkBurst(inkCanvas, {
        seed,
        n,
        startAt: t0 + startMs,
        durationMs: totalMs + 400,
        crest,
      });
    };
    if (mask) {
      startInk(mask);
    } else {
      // ゲートで待ち切れなかった分。遅れて届いても絶対時計が位相を合わせる
      pending?.then((late) => {
        if (seq !== drawSeq || !late) return;
        startInk(late);
      });
    }

    // 紋(SVG)は筆書きの「最後まで」伏せておき、書き上がってから受け渡す。
    // WebGL の筆は書き終え(p=1)を durationMs まで保持しているので、その上に
    // SVG をフェードインさせるとちらつかずに手渡せる(書いてる途中で完成画像を出さない)。
    reveals.push(
      svg.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        { delay: climaxAt, duration: 260, easing: 'ease-out', fill: 'backwards' },
      ),
    );

    reveal(writeStartMs, climaxAt);
  }
}

function generate(rawName: string, withCeremony: boolean = true): void {
  const name = normalizeName(rawName);
  if (!name) {
    input.focus();
    return;
  }
  const params = generateKamon(name);
  state = { name, params, monName: kamonName(params), inverted: state?.inverted ?? false };
  input.blur();
  void draw(withCeremony);
  const url = new URL(location.href);
  url.searchParams.set('n', name);
  history.replaceState(null, '', url);
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  generate(input.value, true);
  // スマホでキーボード dismiss(~300ms)を待ってから紋場を中央スクロール
  if (window.matchMedia('(max-width: 600px)').matches) {
    setTimeout(() => {
      frame.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 400);
  }
});

saveBtn.addEventListener('click', () => {
  const svg = container.querySelector('svg');
  if (!svg || !state) return;
  exportPng(svg, `kamon-${state.name}.png`).catch((err) => {
    console.error(err);
    alert('画像の保存に失敗しました。');
  });
});

shareBtn.addEventListener('click', () => {
  if (!state) return;
  const url = new URL(location.href);
  const text = `「${state.name}」の紋は「${state.monName}」でした。 #あなたの紋`;
  const intent = new URL('https://twitter.com/intent/tweet');
  intent.searchParams.set('text', text);
  intent.searchParams.set('url', url.toString());
  window.open(intent, '_blank', 'noopener');
});

invertBtn.addEventListener('click', () => {
  if (!state) return;
  state.inverted = !state.inverted;
  invertBtn.setAttribute('aria-pressed', String(state.inverted));
  void draw(false);
  if (!reducedMotion()) {
    container.querySelector('svg')?.animate([{ opacity: 0.35 }, { opacity: 1 }], {
      duration: 260,
      easing: 'ease-out',
    });
  }
});

/* デバッグギャラリー: ?debug=gallery で多数のシードを一覧表示(M3の目視レビュー用) */
function renderGallery(): void {
  const names = [
    '山田太郎', '佐藤花子', 'すずき', 'タナカ', 'watanabe', 'ito hiroshi',
    '高橋', '小林一茶', '紫式部', '宮本武蔵', 'あい', 'ん',
    'Claude', 'Anthropic', 'kamon', '紋', '雪月花', '風林火山',
    '春夏秋冬', 'a', 'zz', '12345', '田中田中田中', '東京都港区',
  ];
  document.querySelector('main')!.style.display = 'none';
  const grid = document.createElement('div');
  grid.id = 'gallery';
  // ?motif=tomoe&style=stroke で特定モチーフを n=3..12 で強制表示(調整用)
  const q = new URLSearchParams(location.search);
  const forceMotif = q.get('motif') as KamonParams['motif'] | null;
  const forceStyle = q.get('style') as KamonParams['lineStyle'] | null;
  const forceComp = q.get('comp') as KamonParams['composition'] | null;
  names.forEach((n, i) => {
    let params = generateKamon(n);
    if (forceMotif) params = { ...params, motif: forceMotif, n: 3 + (i % 10) };
    if (forceStyle) params = { ...params, lineStyle: forceStyle };
    if (forceComp) params = { ...params, composition: forceComp, accent: 'none' };
    const fig = document.createElement('figure');
    fig.appendChild(renderKamon(buildPlan(params), colors(false)));
    const cap = document.createElement('figcaption');
    cap.textContent = `${n} — ${kamonName(params)}`;
    fig.appendChild(cap);
    grid.appendChild(fig);
  });
  document.body.appendChild(grid);
}

/* デバッグ: ?debug=ink&n=名前&t=秒 で筆紋を任意時刻で凍結表示(シェーダ調整用) */
async function freezeInk(): Promise<void> {
  const q = new URLSearchParams(location.search);
  const name = normalizeName(q.get('n') ?? '宮本武蔵');
  const params = generateKamon(name);
  state = { name, params, monName: kamonName(params), inverted: false };
  const plan = buildPlan(params);
  container.replaceChildren(renderKamon(plan, colors(false)));
  setTexts();
  result.hidden = false;
  document.querySelector('.stage')?.scrollIntoView({ block: 'center' });

  const maskSvg = renderKamon(plan, { ink: '#ffffff', paper: '#000000' });
  maskSvg.setAttribute('width', '360');
  maskSvg.setAttribute('height', '360');
  const mask = await renderCrestMask(new XMLSerializer().serializeToString(maskSvg));

  const freeze = (t: number): void => {
    ink?.cancel();
    ink = playInkBurst(inkCanvas, {
      seed: params.seed, n: params.n, startAt: performance.now(), durationMs: 2000, crest: mask, freezeAt: t,
    });
  };
  freeze(Number(q.get('t') ?? '0.5'));

  // リロードせず t を変えて確認・キャプチャするためのフック(調整用)。
  // 筆書き中の見え方を確かめるため、合成は和紙 + 筆紋レイヤーのみ(完成SVGは敷かない)。
  interface InkDebug { freeze: (t: number) => void; cap: () => string }
  (window as unknown as { ink: InkDebug }).ink = {
    freeze,
    cap: (): string => {
      const side = 480;
      const out = document.createElement('canvas');
      out.width = side;
      out.height = side;
      const ctx = out.getContext('2d')!;
      ctx.fillStyle = PAPER;
      ctx.fillRect(0, 0, side, side);
      ctx.drawImage(inkCanvas, 0, 0, side, side);
      return out.toDataURL('image/png').split(',')[1];
    },
  };
}

/*
 * WebGL の初期化を、誰も待っていない時間に済ませておく。
 * 初回だけ数百ms の同期処理になるので、初期表示を描き終えた直後の暇な隙に
 * 片付けておく。名前を打ち始めた時点でも念のため呼ぶ(済んでいれば即返る)。
 */
function scheduleWarm(): void {
  const warm = (): void => { warmInk(inkCanvas); };
  const idle = (window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
  }).requestIdleCallback;
  if (idle) idle(warm, { timeout: 300 });
  else setTimeout(warm, 200);
  // 保険。アイドルが回る前に触られた時のために、フォーカスの描画を挟んでから走らせる
  input.addEventListener('focus', () => setTimeout(warm, 0), { once: true });
}

const query = new URLSearchParams(location.search);
if (query.get('debug') === 'ink') {
  freezeInk();
} else if (query.get('debug') === 'gallery') {
  renderGallery();
} else {
  scheduleWarm();
  const initial = query.get('n');
  if (initial) {
    input.value = initial;
    generate(initial, false);
  }
}
