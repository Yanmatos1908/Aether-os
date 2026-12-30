/** Rastreador de hábitos: matriz semanal, sequência e consistência. */
import { getState, update, subscribe, dayKey } from '../js/modules/storage.js';

const DAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const TEMPLATE = `
<section class="card glass habits">
  <div class="card__header">
    <h2>Hábitos</h2>
    <div class="habits__week">
      <button type="button" class="btn" data-prev aria-label="Semana anterior">‹</button>
      <span data-range></span>
      <button type="button" class="btn" data-next aria-label="Próxima semana">›</button>
      <button type="button" class="btn" data-today>Hoje</button>
    </div>
  </div>
  <form class="habits__form" data-form>
    <input name="name" required maxlength="60" autocomplete="off" placeholder="Novo hábito diário" aria-label="Nome do hábito">
    <button type="submit" class="btn btn--primary">Adicionar</button>
  </form>
  <div class="habits__scroll"><table class="habits__table"><thead></thead><tbody></tbody></table></div>
  <p class="hint">Sequência: dias seguidos até hoje. Consistência: dias feitos desde o início do hábito.</p>
</section>`;

const habits = () => getState().habits ?? [];
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
let ui;
let offset = 0;

/** @param {string} key AAAA-MM-DD @returns {Date} Data local ao meio-dia. */
const parseKey = (key) => new Date(`${key}T12:00:00`);

/** @param {Date} date @param {number} amount @returns {Date} */
const addDays = (date, amount) => {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + amount);
  return copy;
};

/** @returns {Date[]} Os sete dias (Seg a Dom) da semana exibida. */
function weekDays() {
  const today = parseKey(dayKey());
  const monday = addDays(today, -((today.getDay() + 6) % 7) + offset * 7);
  return DAYS.map((_, i) => addDays(monday, i));
}

/**
 * @param {string[]} done Dias concluídos.
 * @returns {number} Dias consecutivos. Hoje em aberto ainda não quebra a sequência.
 */
export function streak(done) {
  const set = new Set(done);
  let cursor = parseKey(dayKey());
  if (!set.has(dayKey(cursor))) cursor = addDays(cursor, -1);
  let count = 0;
  while (set.has(dayKey(cursor))) {
    count += 1;
    cursor = addDays(cursor, -1);
  }
  return count;
}

/** @param {{createdAt: string, done: string[]}} habit @returns {number} Percentual de 0 a 100. */
export function consistency({ createdAt, done }) {
  const today = dayKey();
  const past = done.filter((d) => d <= today);
  const start = [createdAt, ...past].sort()[0];
  const total = Math.round((parseKey(today) - parseKey(start)) / 86_400_000) + 1;
  return total > 0 ? Math.round((past.length / total) * 100) : 0;
}

/** @param {string} tag @param {string} [text] @returns {HTMLElement} */
const el = (tag, text = '') => Object.assign(document.createElement(tag), { textContent: text });

/** Redesenha a matriz, preservando o foco. */
function render() {
  const focusKey = document.activeElement?.dataset?.key;
  const week = weekDays();
  const today = dayKey();
  const short = (d) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  ui.range.textContent = `${short(week[0])} – ${short(week[6])}`;
  ui.next.disabled = offset >= 0;

  const head = el('tr');
  head.append(el('th', 'Hábito'), ...week.map((d, i) => {
    const th = el('th', DAYS[i]);
    th.append(el('small', String(d.getDate())));
    if (dayKey(d) === today) th.className = 'is-today';
    return th;
  }), el('th', 'Sequência'), el('th', 'Consistência'), el('th'));
  ui.head.replaceChildren(head);

  ui.body.replaceChildren(...habits().map((habit) => {
    const row = el('tr');
    row.append(el('th', habit.name));
    week.forEach((date) => {
      const key = dayKey(date);
      const checked = habit.done.includes(key);
      const button = el('button', checked ? '✓' : '');
      button.type = 'button';
      button.className = 'habits__check';
      button.disabled = key > today;
      button.dataset.id = habit.id;
      button.dataset.day = key;
      button.dataset.key = `${habit.id}|${key}`;
      button.setAttribute('aria-pressed', String(checked));
      button.setAttribute('aria-label', `${habit.name}, ${short(date)}`);
      const cell = el('td');
      cell.append(button);
      row.append(cell);
    });
    const days = streak(habit.done);
    const remove = el('button', '×');
    remove.type = 'button';
    remove.className = 'btn btn--danger';
    remove.dataset.remove = habit.id;
    remove.setAttribute('aria-label', `Excluir ${habit.name}`);
    const last = el('td');
    last.append(remove);
    row.append(el('td', `${days} ${days === 1 ? 'dia' : 'dias'}`), el('td', `${consistency(habit)}%`), last);
    return row;
  }));

  if (!habits().length) {
    const cell = el('td', 'Nenhum hábito ainda.');
    cell.colSpan = 11;
    const row = el('tr');
    row.append(cell);
    ui.body.append(row);
  }
  if (focusKey) ui.body.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
}

/**
 * @param {HTMLElement} container
 * @param {{notify: Function}} options
 * @returns {void}
 */
export function initHabits(container, { notify }) {
  container.innerHTML = TEMPLATE;
  const q = (selector) => container.querySelector(selector);
  ui = { range: q('[data-range]'), next: q('[data-next]'), head: q('thead'), body: q('tbody') };
  const move = (value) => { offset = value; render(); };
  q('[data-prev]').addEventListener('click', () => move(offset - 1));
  ui.next.addEventListener('click', () => move(offset + 1));
  q('[data-today]').addEventListener('click', () => move(0));

  q('[data-form]').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = event.target.elements.name.value.trim();
    if (!name) return;
    update((draft) => { (draft.habits ??= []).push({ id: newId(), name, createdAt: dayKey(), done: [] }); });
    event.target.reset();
  });

  ui.body.addEventListener('click', (event) => {
    const { id, day, remove } = event.target.dataset;
    if (day) {
      update((draft) => {
        const habit = draft.habits.find((h) => h.id === id);
        habit.done = habit.done.includes(day) ? habit.done.filter((d) => d !== day) : [...habit.done, day];
      });
    }
    if (remove) {
      const habit = habits().find((h) => h.id === remove);
      update((draft) => { draft.habits = draft.habits.filter((h) => h.id !== remove); });
      notify('Hábito excluído.', 'Desfazer', () => update((draft) => { (draft.habits ??= []).push(habit); }));
    }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); }); // virada do dia
  subscribe(render);
  render();
}
