/** Pomodoro com anel SVG e alerta via Web Audio API. */
import { getState, update, subscribe, dayKey } from './storage.js';

const MODES = Object.freeze({
  focus: { label: 'Foco', seconds: 25 * 60 },
  short: { label: 'Pausa curta', seconds: 5 * 60 },
  long: { label: 'Pausa longa', seconds: 15 * 60 },
});

let ui;
let audio = null;
let interval = null;
let circumference = 0;

/** @param {string} mode @returns {object} Timer parado e cheio. */
const fresh = (mode) => ({ mode, remaining: MODES[mode].seconds, endsAt: null });

/** @returns {{mode: string, remaining: number, endsAt: ?number}} Timer salvo ou novo. */
const timer = () => (MODES[getState().timer?.mode] ? getState().timer : fresh('focus'));

/** @returns {number} Segundos restantes; usa o relógio, imune a abas em segundo plano. */
function secondsLeft() {
  const { endsAt, remaining } = timer();
  return endsAt ? Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)) : remaining;
}

/** Cria/retoma o AudioContext (exige gesto do usuário). */
function unlockAudio() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return;
  audio ??= new Context();
  if (audio.state === 'suspended') audio.resume();
}

/** Toca um arpejo suave (Dó, Mi, Sol). @returns {void} */
export function playChime() {
  if (!audio) return;
  [523.25, 659.25, 783.99].forEach((frequency, i) => {
    const start = audio.currentTime + i * 0.18;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.2);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 1.25);
  });
}

/** Atualiza anel, relógio e controles. */
function render() {
  const { mode, endsAt } = timer();
  const left = secondsLeft();
  const total = MODES[mode].seconds;
  const text = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
  ui.time.textContent = text;
  ui.ring.style.strokeDashoffset = String(circumference * (1 - left / total));
  const status = endsAt ? `${MODES[mode].label} em andamento` : left < total ? 'Pausado' : 'Pronto';
  if (ui.status.textContent !== status) ui.status.textContent = status;
  ui.toggle.textContent = endsAt ? 'Pausar' : left < total ? 'Retomar' : 'Iniciar';
  ui.modes.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  const today = dayKey();
  const count = getState().sessions.filter((day) => day === today).length;
  ui.count.textContent = `${count} ${count === 1 ? 'ciclo' : 'ciclos'} hoje`;
  document.title = endsAt ? `${text} · AetherOS` : 'AetherOS';
}

/** Encerra o ciclo, registra o foco e sugere o próximo modo. */
function finish() {
  const { mode, endsAt } = timer();
  let next = 'focus';
  update((draft) => {
    if (mode === 'focus') {
      draft.sessions.push(dayKey(new Date(endsAt)));
      next = draft.sessions.length % 4 === 0 ? 'long' : 'short';
    }
    draft.timer = fresh(next);
  });
  playChime();
  ui.notify(`${MODES[mode].label} concluído. Próximo: ${MODES[next].label}.`);
}

/** Verifica o fim do ciclo e liga/desliga o intervalo. */
function tick() {
  const { endsAt } = timer();
  if (endsAt && Date.now() >= endsAt) return finish();
  if (endsAt && !interval) interval = setInterval(tick, 250);
  if (!endsAt && interval) { clearInterval(interval); interval = null; }
  render();
}

/** Inicia ou pausa. @returns {void} */
export function togglePomodoro() {
  unlockAudio();
  const current = timer();
  const left = secondsLeft();
  update((draft) => {
    draft.timer = current.endsAt
      ? { ...current, remaining: left, endsAt: null }
      : { ...current, endsAt: Date.now() + left * 1000 };
  });
}

/** @param {'focus'|'short'|'long'} [mode] Reinicia no modo dado (ou no atual). */
export function resetPomodoro(mode = timer().mode) {
  update((draft) => { draft.timer = fresh(mode); });
}

/**
 * @param {{ring: SVGCircleElement, time: HTMLElement, status: HTMLElement, toggle: HTMLButtonElement,
 *   reset: HTMLButtonElement, modes: HTMLElement, count: HTMLElement, notify: Function}} elements
 * @returns {void}
 */
export function initPomodoro(elements) {
  ui = elements;
  circumference = 2 * Math.PI * ui.ring.r.baseVal.value;
  ui.ring.style.strokeDasharray = String(circumference);
  ui.toggle.addEventListener('click', togglePomodoro);
  ui.reset.addEventListener('click', () => resetPomodoro());
  ui.modes.addEventListener('click', (event) => {
    const button = event.target.closest('[data-mode]');
    if (button) resetPomodoro(button.dataset.mode);
  });
  // Após recarregar, o primeiro gesto libera o áudio de um timer já em curso.
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  document.addEventListener('keydown', unlockAudio, { once: true });
  subscribe(tick);
  tick();
}
