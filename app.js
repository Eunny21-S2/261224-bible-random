const LONG_TEXT = 80; // 이 글자 수를 넘으면 본문 글씨를 조금 줄인다

const $ = (id) => document.getElementById(id);
const card = $('card');
const textEl = $('text');
const refEl = $('ref');
const drawBtn = $('draw');
const copyBtn = $('copy');
const toastEl = $('toast');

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

async function play(keyframes, options) {
  if (reduceMotion.matches || !card.animate) return;
  // 애니메이션이 중단되어도 말씀은 표시되어야 하므로 오류는 무시한다
  await card.animate(keyframes, options).finished.catch(() => {});
}

async function draw() {
  if (animating) return;
  const next = pickNext();
  if (!next) return;

  animating = true;
  await play(
    [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'translateY(-28px) rotate(-1.5deg)' },
    ],
    { duration: 220, easing: 'ease-in' }
  );

  current = next;
  render(next);
  copyBtn.disabled = false;
  document.body.classList.add('drawn');
  window.scrollTo({ top: 0 });

  await play(
    [
      { opacity: 0, transform: 'translateY(56px) rotate(1.5deg)' },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 620, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
  );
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

async function init() {
  drawBtn.addEventListener('click', draw);
  copyBtn.addEventListener('click', copyVerse);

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
