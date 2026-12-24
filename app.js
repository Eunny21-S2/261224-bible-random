const LONG_TEXT = 80; // 이 글자 수를 넘으면 본문 글씨를 조금 줄인다

const $ = (id) => document.getElementById(id);
const card = $('card');
const textEl = $('text');
const refEl = $('ref');
const envelopeBack = document.querySelector('.envelope-back');
const envelopeFront = document.querySelector('.envelope-front');
const controlsEl = document.querySelector('.controls');
const drawBtn = $('draw');
const copyBtn = $('copy');
const saveBtn = $('save');
const preview = $('preview');
const toastEl = $('toast');
const soundBtn = $('sound');

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let picks = [];
let current = null;
let animating = false;
let toastTimer;

const refOf = (v) => `${v.book} ${v.chapter}${v.book === '시편' ? '편' : '장'} ${v.verse}절`;

function pickNext() {
  const pool = picks.filter((v) => v !== current);
  return pool[Math.floor(Math.random() * pool.length)];
}

function render(verse) {
  // 문맥 단위(lines)마다 묶어서, 줄이 그 사이에서만 바뀌게 한다
  textEl.replaceChildren(
    ...verse.lines.flatMap((line, i) => {
      const span = document.createElement('span');
      span.textContent = line;
      return i ? [' ', span] : [span];
    })
  );
  textEl.classList.toggle('long', verse.text.length > LONG_TEXT);
  refEl.textContent = refOf(verse);
  refEl.hidden = false;
}

async function play(el, keyframes, options) {
  if (reduceMotion.matches || !el.animate) return;
  // 애니메이션이 중단되어도 말씀은 표시되어야 하므로 오류는 무시한다
  await el.animate(keyframes, options).finished.catch(() => {});
}

// 봉투가 나타나고, 카드가 그 안에서 올라온 뒤, 봉투만 아래로 빠져 언덕 뒤로 들어간다
function pullFromEnvelope() {
  // 카드 윗부분만 봉투 입구에 살짝 보이도록 내려 둘 거리
  const depth = Math.round(card.offsetHeight - envelopeFront.clientHeight + 30);
  // 봉투 덮개 끝까지 버튼 영역 뒤로 완전히 숨는 거리
  const exit = Math.ceil(
    controlsEl.getBoundingClientRect().top - envelopeBack.getBoundingClientRect().top + 8
  );

  return Promise.all([
    ...[envelopeBack, envelopeFront].map((el) =>
      play(
        el,
        [
          { opacity: 0, transform: 'translateY(24px)', easing: 'ease-out' },
          { opacity: 1, transform: 'none', offset: 0.16 },
          { opacity: 1, transform: 'none', offset: 0.6, easing: 'cubic-bezier(0.5, 0, 0.85, 0.7)' },
          { opacity: 1, transform: `translateY(${exit}px)` },
        ],
        { duration: 1300 }
      )
    ),
    play(card, [{ opacity: 0 }, { opacity: 1 }], { duration: 100, delay: 200, fill: 'backwards' }),
    // 내려간 만큼 카드 아래를 잘라서 봉투 밖으로 비치지 않게 한다
    play(
      card,
      [
        { transform: `translateY(${depth}px)`, clipPath: `inset(-60px -60px ${depth}px)` },
        { transform: 'none', clipPath: 'inset(-60px -60px 0px)' },
      ],
      { duration: 600, delay: 200, fill: 'backwards', easing: 'cubic-bezier(0.3, 0.1, 0.2, 1)' }
    ),
  ]);
}

async function draw() {
  if (animating) return;
  const next = pickNext();
  if (!next) return;

  animating = true;
  if (!soundMuted()) startSound();
  await play(
    card,
    [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'translateY(20px)' },
    ],
    { duration: 200, easing: 'ease-in' }
  );

  current = next;
  render(next);
  copyBtn.disabled = false;
  saveBtn.disabled = false;
  document.body.classList.add('drawn');
  window.scrollTo({ top: 0 });

  playDrawEffect();
  await pullFromEnvelope();
  animating = false;
}

async function writeClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 권한이 막힌 경우 아래 방식으로 다시 시도한다
    }
  }
  // 휴대폰에서 http://192.168.x.x 로 접속하면 Clipboard API를 쓸 수 없다
  const area = document.createElement('textarea');
  area.value = text;
  area.readOnly = true;
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  document.body.append(area);
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  copyBtn.focus({ preventScroll: true });
  return ok;
}

async function copyVerse() {
  if (!current) return;
  const ok = await writeClipboard(`${current.text}\n- ${refOf(current)} (개역한글)`);
  if (ok) playCopyEffect();
  showToast(ok ? '말씀을 복사했습니다' : '복사하지 못했습니다. 말씀을 길게 눌러 복사해 주세요');
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

function showLoadError() {
  card.classList.add('error');
  textEl.textContent =
    location.protocol === 'file:'
      ? '파일을 직접 열면 말씀을 불러올 수 없습니다. VS Code에서 index.html을 오른쪽 클릭한 뒤 "Open with Live Server"로 열어 주세요.'
      : '말씀을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.';
}

// 카드 라벨: 접속한 기기의 오늘 날짜 (YY.MM.DD)
function showToday() {
  const now = new Date();
  $('today').textContent = [now.getFullYear() % 100, now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('.');
}

showToday();
// 켜 둔 채 자정을 넘겨도 화면을 다시 볼 때 날짜를 맞춘다
document.addEventListener('visibilitychange', showToday);

/* ---------- 이미지로 저장: 카드를 캔버스에 새로 그린다 ---------- */

const IMAGE = { width: 1080, height: 1350 }; // 4:5
const CARD = { x: 90, y: 185, width: 900, height: 1000 };
const FLAKE = new Path2D('M0-11v22M-9.5-5.5l19 11M9.5-5.5l-19 11M-2.5-8.5L0-6l2.5-2.5M-2.5 8.5L0 6l2.5 2.5');
const STAR = new Path2D('M0-11c.8 7.4 3.2 10.2 11 11-7.8.8-10.2 3.6-11 11-.8-7.4-3.2-10.2-11-11 7.8-.8 10.2-3.6 11-11z');
// [x, y, 크기, 진하기]
const IMAGE_STARS = [
  [70, 90, 1.5, 0.9], [215, 60, 0.7, 0.6], [330, 128, 0.9, 0.7], [760, 70, 1, 0.8], [905, 125, 0.7, 0.6],
  [1010, 75, 1.7, 0.9], [42, 420, 0.9, 0.7], [1040, 500, 1.1, 0.8], [48, 860, 1.2, 0.8], [1036, 930, 0.8, 0.6],
  [90, 1265, 1.5, 0.9], [370, 1290, 0.8, 0.6], [640, 1250, 0.9, 0.7], [985, 1275, 1.4, 0.9],
];
const IMAGE_FLAKES = [
  [140, 150, 1.5, 0.4], [430, 60, 1.9, 0.35], [650, 120, 1.2, 0.35], [860, 45, 1.5, 0.4], [40, 260, 1.4, 0.35],
  [1040, 300, 1.8, 0.4], [44, 640, 1.8, 0.4], [1038, 720, 1.3, 0.35], [40, 1080, 1.3, 0.35], [1042, 1120, 1.7, 0.4],
  [230, 1255, 1.9, 0.4], [505, 1300, 1.4, 0.35], [790, 1295, 1.8, 0.4],
];

const imageFont = (size) => `400 ${size}px "Gowun Batang", "Nanum Myeongjo", AppleMyungjo, Batang, serif`;

let imageFile = null;
let savingImage = false;

function paintAt(ctx, x, y, scaleX, scaleY, paint) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scaleX, scaleY);
  paint();
  ctx.restore();
}

// 화면에 있는 SVG 장식(리본, 코너)의 path를 그대로 가져와 그린다
function paintPaths(ctx, paths, ribbon) {
  const inherited = (path, name) => path.closest(`[${name}]`)?.getAttribute(name);
  for (const path of paths) {
    const shape = new Path2D(path.getAttribute('d'));
    const fill = inherited(path, 'fill');
    const stroke = inherited(path, 'stroke');
    if (fill !== 'none') {
      ctx.fillStyle = fill.startsWith('url') ? ribbon : fill;
      ctx.fill(shape);
    }
    if (stroke && stroke !== 'none') {
      ctx.save();
      ctx.globalAlpha *= Number(inherited(path, 'stroke-opacity') ?? 1);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = Number(inherited(path, 'stroke-width') ?? 1);
      ctx.lineCap = 'round';
      ctx.stroke(shape);
      ctx.restore();
    }
  }
}

function paintBackground(ctx) {
  const { width, height } = IMAGE;
  ctx.fillStyle = '#1a2e25';
  ctx.fillRect(0, 0, width, height);
  const glow = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, 860);
  glow.addColorStop(0, 'rgba(255, 222, 150, 0.36)');
  glow.addColorStop(0.6, 'rgba(240, 200, 110, 0.17)');
  glow.addColorStop(1, 'rgba(240, 200, 110, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  ctx.lineCap = 'round';
  for (const [x, y, size, alpha] of IMAGE_STARS) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#d4af37';
    paintAt(ctx, x, y, size, size, () => ctx.fill(STAR));
  }
  for (const [x, y, size, alpha] of IMAGE_FLAKES) {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.1;
    paintAt(ctx, x, y, size, size, () => ctx.stroke(FLAKE));
  }
  ctx.globalAlpha = 1;
}

function paintCard(ctx) {
  const { x, y, width, height } = CARD;
  const right = x + width;
  const bottom = y + height;

  ctx.save();
  ctx.shadowColor = 'rgba(6, 16, 11, 0.45)';
  ctx.shadowBlur = 70;
  ctx.shadowOffsetY = 28;
  ctx.fillStyle = '#fffdf9';
  ctx.fillRect(x, y, width, height);
  ctx.restore();

  // 종이의 옅은 눈꽃 무늬
  ctx.strokeStyle = 'rgba(176, 141, 87, 0.08)';
  ctx.lineWidth = 1.3;
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 6; col++) {
      const size = (row + col) % 2 ? 2.2 : 3;
      paintAt(ctx, x + 75 + col * 150, y + 80 + row * 140, size, size, () => ctx.stroke(FLAKE));
    }
  }

  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 3;
  ctx.strokeRect(x, y, width, height);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.5)';
  for (const inset of [23, 31]) ctx.strokeRect(x + inset, y + inset, width - inset * 2, height - inset * 2);

  const corner = document.querySelectorAll('#corner path');
  ctx.globalAlpha = 0.85;
  for (const [cx, cy, sx, sy] of [[x + 44, y + 44, 2.2, 2.2], [right - 44, y + 44, -2.2, 2.2], [x + 44, bottom - 44, 2.2, -2.2], [right - 44, bottom - 44, -2.2, -2.2]]) {
    paintAt(ctx, cx, cy, sx, sy, () => paintPaths(ctx, corner));
  }
  ctx.globalAlpha = 1;

  // 리본 (원본 좌표 120 x 84)
  const gradient = (from, to) => {
    const g = ctx.createLinearGradient(0, from, 0, to);
    g.addColorStop(0, '#b23c51');
    g.addColorStop(0.5, '#8b2635');
    g.addColorStop(1, '#6e1b28');
    return g;
  };
  const half = document.querySelectorAll('#bow-half path');
  paintAt(ctx, IMAGE.width / 2 - 132, y - 72, 2.2, 2.2, () => {
    paintPaths(ctx, half, gradient(0, 50));
    paintAt(ctx, 120, 0, -1, 1, () => paintPaths(ctx, half, gradient(0, 50)));
    ctx.fillStyle = gradient(20, 42);
    ctx.fill(new Path2D('M57 20h6a7 7 0 0 1 7 7v8a7 7 0 0 1-7 7h-6a7 7 0 0 1-7-7v-8a7 7 0 0 1 7-7z'));
    paintPaths(ctx, document.querySelectorAll('.bow > path'));
  });
}

// 화면과 같이 문맥 단위 사이에서만 줄을 바꾼다
function wrapUnits(ctx, units, maxWidth) {
  const rows = [];
  for (const unit of units) {
    const joined = rows.length ? `${rows.at(-1)} ${unit}` : unit;
    if (rows.length && ctx.measureText(joined).width <= maxWidth) rows[rows.length - 1] = joined;
    else rows.push(unit);
  }
  return rows;
}

function layoutText(ctx, units) {
  const maxWidth = CARD.width - 170;
  const maxHeight = CARD.height - 360;
  for (let size = 56; ; size -= 2) {
    ctx.font = imageFont(size);
    const lineHeight = Math.round(size * 1.72);
    let rows = wrapUnits(ctx, units, maxWidth);
    const fits =
      rows.length * lineHeight <= maxHeight && units.every((u) => ctx.measureText(u).width <= maxWidth);
    if (!fits && size > 30) continue;
    // 줄 수가 늘지 않는 한 폭을 좁혀서 줄 길이를 고르게 맞춘다
    for (let width = maxWidth - 20; width > 200; width -= 20) {
      const narrower = wrapUnits(ctx, units, width);
      if (narrower.length > rows.length || narrower.some((r) => ctx.measureText(r).width > width)) break;
      rows = narrower;
    }
    return { size, lineHeight, rows };
  }
}

function paintVerse(ctx, verse) {
  const center = IMAGE.width / 2;
  const { size, lineHeight, rows } = layoutText(ctx, verse.lines);
  const textHeight = rows.length * lineHeight;
  // 본문 + 구분선·장절(130)을 카드 가운데에 놓는다
  const top = CARD.y + (CARD.height - textHeight - 130) / 2;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#24332b';
  ctx.font = imageFont(size);
  rows.forEach((row, i) => ctx.fillText(row, center, top + lineHeight * (i + 0.5)));

  const dividerY = top + textHeight + 44;
  for (const side of [-1, 1]) {
    const line = ctx.createLinearGradient(center + side * 300, 0, center + side * 34, 0);
    line.addColorStop(0, 'rgba(212, 175, 55, 0)');
    line.addColorStop(1, 'rgba(212, 175, 55, 0.8)');
    ctx.fillStyle = line;
    ctx.fillRect(side < 0 ? center - 300 : center + 34, dividerY - 1, 266, 2);
  }
  ctx.fillStyle = '#d4af37';
  paintAt(ctx, center, dividerY, 1.3, 1.3, () => ctx.fill(STAR));

  ctx.fillStyle = '#8a6b3c';
  ctx.font = imageFont(38);
  ctx.fillText(refOf(verse), center, dividerY + 62);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(176, 141, 87, 0.8)';
  ctx.font = imageFont(26);
  ctx.fillText($('today').textContent, CARD.x + CARD.width - 124, CARD.y + CARD.height - 66);
}

async function createImage(verse) {
  // 글꼴이 아직 안 왔으면 잠깐만 기다리고, 끝내 못 받으면 기기 글꼴로 그린다
  await Promise.race([
    document.fonts.load(imageFont(40), verse.text + refOf(verse) + $('today').textContent).catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]);
  const canvas = document.createElement('canvas');
  Object.assign(canvas, IMAGE);
  const ctx = canvas.getContext('2d');
  paintBackground(ctx);
  paintCard(ctx);
  paintVerse(ctx, verse);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('이미지를 만들지 못함');
  const name = `verse-${verse.code}-${verse.chapter}-${verse.verse}.png`;
  return { file: new File([blob], name, { type: 'image/png' }), url: canvas.toDataURL('image/png') };
}

const canShareImage = (file) => Boolean(navigator.canShare?.({ files: [file] }));

function downloadImage(file) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  if (preview.open) preview.close();
  showToast('말씀 이미지를 저장했습니다');
}

// 공유 창을 열었거나 사용자가 닫았으면 true, 열지 못했으면 false
async function shareImage(file) {
  try {
    await navigator.share({ files: [file] });
    return true;
  } catch (err) {
    return err.name === 'AbortError';
  }
}

async function shareFromPreview() {
  if (await shareImage(imageFile)) preview.close();
  else showToast('공유하지 못했습니다. 이미지를 길게 눌러 저장해 주세요');
}

function showPreview(verse, { file, url }) {
  const android = /Android/i.test(navigator.userAgent);
  // 카카오톡 같은 앱 안의 브라우저에서는 다운로드가 되지 않는다
  const inApp = /KAKAOTALK|; wv\)|NAVER\(|Instagram|FBA[NV]|Line\//i.test(navigator.userAgent);
  $('preview-img').src = url;
  $('preview-img').alt = `${verse.text} - ${refOf(verse)}`;
  const canSave = android && !inApp;
  $('preview-save').hidden = !canSave;
  $('preview-hint').textContent = canSave ? '저장하거나 바로 공유해 보세요' : '이미지를 길게 눌러 저장하세요';
  $('preview-share').hidden = !canShareImage(file);
  preview.showModal();
}

// PC는 바로 다운로드, 아이폰은 공유 창(이미지 저장), 그 밖의 휴대폰은 저장·공유를 고르는 창
async function saveImage() {
  if (!current || savingImage) return;
  savingImage = true;
  try {
    const verse = current;
    const image = await createImage(verse);
    imageFile = image.file;
    const phone = window.matchMedia('(pointer: coarse)').matches;
    const android = /Android/i.test(navigator.userAgent);
    if (!phone) downloadImage(image.file);
    else if (android || !canShareImage(image.file) || !(await shareImage(image.file))) showPreview(verse, image);
  } catch (err) {
    console.error(err);
    showToast('이미지를 만들지 못했습니다. 다시 시도해 주세요');
  } finally {
    savingImage = false;
  }
}

/* ---------- 소리: 파일 없이 Web Audio로 합성 ---------- */

// 고요한 밤 거룩한 밤 (F. X. Gruber, 1818). [MIDI 음, 길이], 길이 1 = 8분음표, 한 마디 = 6
const MELODY = [
  [67, 1.5], [69, 0.5], [67, 1], [64, 3],
  [67, 1.5], [69, 0.5], [67, 1], [64, 3],
  [74, 2], [74, 1], [71, 3],
  [72, 2], [72, 1], [67, 3],
  [69, 2], [69, 1], [72, 1.5], [71, 0.5], [69, 1],
  [67, 1.5], [69, 0.5], [67, 1], [64, 3],
  [69, 2], [69, 1], [72, 1.5], [71, 0.5], [69, 1],
  [67, 1.5], [69, 0.5], [67, 1], [64, 3],
  [74, 2], [74, 1], [77, 1.5], [74, 0.5], [71, 1],
  [72, 3], [76, 3],
  [72, 1.5], [67, 0.5], [64, 1], [67, 1.5], [65, 0.5], [62, 1],
  [60, 6],
];
// 반 마디(3)마다의 화음: [낮은음, 가운데음, 높은음]
const C = [48, 55, 64];
const F = [53, 60, 69];
const G = [43, 53, 59];
const CHORDS = [C, C, C, C, G, G, C, C, F, F, C, C, F, F, C, C, G, G, C, C, C, G, C, C];
const BEAT = 0.54; // 8분음표 길이(초)
const LOOP = 78 * BEAT; // 12마디 연주 + 1마디 쉼
const AHEAD = 1.6; // 미리 예약해 두는 시간(초). 타이머가 느려져도 끊기지 않게 한다

// 한 번 연주할 분량의 음표 목록. beat 순서로 정렬해 둔다
const SCORE = (() => {
  const notes = [];
  let beat = 0;
  for (const [midi, length] of MELODY) {
    notes.push({ beat, midi, volume: 0.17, decay: 1.4 + length * 0.4 });
    beat += length;
  }
  CHORDS.forEach((chord, i) => {
    chord.forEach((midi, k) => {
      notes.push({ beat: i * 3 + k, midi, volume: k ? 0.045 : 0.07, decay: 2.4 });
    });
  });
  return notes.sort((a, b) => a.beat - b.beat);
})();

let audio = null; // createAudio()의 결과. 처음 소리를 켤 때 만든다
let soundOn = false;
let musicTimer;
let nextNote = 0;
let loopStart = 0;

function createAudio(ctx) {
  const master = ctx.createGain();
  master.connect(ctx.destination);

  // 점점 잦아드는 잡음을 울림으로 써서 작은 예배당 같은 잔향을 만든다
  const impulse = ctx.createBuffer(2, ctx.sampleRate * 2, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
    }
  }
  const reverb = ctx.createConvolver();
  reverb.buffer = impulse;
  const wet = ctx.createGain();
  wet.gain.value = 0.35;
  reverb.connect(wet).connect(master);

  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  return { ctx, master, reverb, noise };
}

// 오르골 음(복사 효과음): 배음 몇 개를 얹고 빠르게 줄어들게 한다
function bell({ ctx, master, reverb }, time, midi, volume, decay) {
  const freq = 440 * 2 ** ((midi - 69) / 12);
  for (const [ratio, level, length] of [[1, 1, 1], [2, 0.22, 0.6], [4.02, 0.1, 0.25]]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq * ratio;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume * level, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + decay * length);
    osc.connect(gain);
    gain.connect(master);
    gain.connect(reverb);
    osc.start(time);
    osc.stop(time + decay * length + 0.02);
  }
}

// 배경음악 음: 부드럽게 눌리는 건반처럼 둥글게 시작해 천천히 잦아든다
function warmNote({ ctx, master, reverb }, time, midi, volume, decay) {
  const freq = 440 * 2 ** ((midi - 69) / 12);
  for (const [ratio, level, length] of [[1, 1, 1], [2, 0.16, 0.7], [3, 0.04, 0.4]]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq * ratio;
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(volume * level, time + 0.05);
    gain.gain.setTargetAtTime(0, time + 0.05, (decay * length) / 4);
    osc.connect(gain);
    gain.connect(master);
    gain.connect(reverb);
    osc.start(time);
    osc.stop(time + 0.05 + decay * length * 1.5);
  }
}

// 포근한 음: 배음 없이 천천히 부풀었다가 길게 사라진다
function softTone({ ctx, master, reverb }, time, midi, volume, length) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(volume, time + 0.18);
  gain.gain.setTargetAtTime(0, time + 0.18, length / 5);
  osc.connect(gain);
  gain.connect(master);
  gain.connect(reverb);
  osc.start(time);
  osc.stop(time + 0.18 + length);
}

// 종이가 스치는 소리: 잡음의 음역을 from에서 to로 옮긴다
function swish({ ctx, master, noise }, time, duration, from, to, volume) {
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  source.buffer = noise;
  filter.type = 'bandpass';
  filter.Q.value = 0.9;
  filter.frequency.setValueAtTime(from, time);
  filter.frequency.exponentialRampToValueAtTime(to, time + duration);
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(volume, time + duration * 0.4);
  gain.gain.linearRampToValueAtTime(0, time + duration);
  source.connect(filter).connect(gain).connect(master);
  source.start(time, Math.random() * 0.2);
  source.stop(time + duration);
}

function scheduleMusic() {
  const { ctx } = audio;
  while (true) {
    const note = SCORE[nextNote];
    const time = loopStart + note.beat * BEAT;
    if (time > ctx.currentTime + AHEAD) return;
    if (time >= ctx.currentTime) warmNote(audio, time, note.midi, note.volume, note.decay);
    nextNote++;
    if (nextNote === SCORE.length) {
      nextNote = 0;
      loopStart += LOOP;
    }
  }
}

function soundMuted() {
  try {
    return localStorage.getItem('sound') === 'off';
  } catch {
    return false;
  }
}

function rememberMuted(muted) {
  try {
    localStorage.setItem('sound', muted ? 'off' : 'on');
  } catch {
    // 저장이 막힌 브라우저에서는 이번 접속에만 적용된다
  }
}

// 브라우저가 자동 재생을 막으므로 반드시 버튼을 누른 순간에 불러야 한다
function startSound() {
  if (!window.AudioContext) return;
  if (!audio) {
    audio = createAudio(new AudioContext());
    loopStart = audio.ctx.currentTime + 0.3;
  }
  if (audio.ctx.state !== 'running') audio.ctx.resume().catch(() => {});
  if (soundOn) return;
  soundOn = true;
  scheduleMusic();
  musicTimer = setInterval(scheduleMusic, 400);
  showSoundState();
}

function stopSound() {
  soundOn = false;
  clearInterval(musicTimer);
  audio.ctx.suspend(); // 멈춘 자리에서 다시 이어진다
  showSoundState();
}

function toggleSound() {
  if (soundOn) stopSound();
  else startSound();
  rememberMuted(!soundOn);
}

function showSoundState() {
  soundBtn.classList.toggle('on', soundOn);
  soundBtn.setAttribute('aria-label', soundOn ? '소리 끄기' : '소리 켜기');
}

// 봉투 연출(pullFromEnvelope)의 시간에 맞춘 효과음
function playDrawEffect() {
  if (!soundOn) return;
  const t = audio.ctx.currentTime + 0.02;
  let tone = t;
  if (!reduceMotion.matches) {
    swish(audio, t, 0.25, 500, 1300, 0.1); // 봉투가 나타남
    swish(audio, t + 0.2, 0.6, 1600, 3800, 0.13); // 카드가 올라옴
    swish(audio, t + 0.78, 0.55, 700, 220, 0.12); // 봉투가 빠짐
    tone = t + 0.72;
  }
  // 솔·도·미 화음이 거의 함께 은은하게 번진다
  [67, 72, 76].forEach((midi, i) => softTone(audio, tone + i * 0.06, midi, 0.09, 1.8));
}

function playCopyEffect() {
  if (!soundOn) return;
  const t = audio.ctx.currentTime + 0.02;
  bell(audio, t, 88, 0.12, 0.5);
  bell(audio, t + 0.09, 91, 0.12, 0.8);
}

// 다른 앱으로 가거나 화면을 끄면 멈추고, 돌아오면 이어서 연주한다
document.addEventListener('visibilitychange', () => {
  if (!soundOn) return;
  if (document.hidden) audio.ctx.suspend();
  else audio.ctx.resume().catch(() => {});
});

async function init() {
  drawBtn.addEventListener('click', draw);
  copyBtn.addEventListener('click', copyVerse);
  saveBtn.addEventListener('click', saveImage);
  $('preview-save').addEventListener('click', () => downloadImage(imageFile));
  $('preview-share').addEventListener('click', shareFromPreview);
  $('preview-close').addEventListener('click', () => preview.close());
  soundBtn.addEventListener('click', toggleSound);

  try {
    const res = await fetch('picks.json');
    if (!res.ok) throw new Error(`picks.json ${res.status}`);
    picks = await res.json();
    drawBtn.disabled = false;
  } catch (err) {
    console.error(err);
    showLoadError();
  }
}

init();
