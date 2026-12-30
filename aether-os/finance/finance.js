/** Controle financeiro. Valores guardados em centavos para evitar erro de ponto flutuante. */
import { getState, update, subscribe, dayKey } from '../js/modules/storage.js';

const CATEGORIES = {
  expense: ['Moradia', 'Alimentação', 'Transporte', 'Saúde', 'Lazer', 'Educação', 'Outros'],
  income: ['Salário', 'Freelance', 'Investimentos', 'Outros'],
};
const TEMPLATE = `
<div class="finance">
  <div class="finance__totals">
    <article class="card glass"><h2>Saldo atual</h2><strong data-balance></strong></article>
    <article class="card glass"><h2>Entradas</h2><strong class="finance__in" data-income></strong></article>
    <article class="card glass"><h2>Saídas</h2><strong class="finance__out" data-expense></strong></article>
  </div>
  <section class="card glass">
    <h2>Novo lançamento</h2>
    <form class="finance__form" data-form>
      <label>Tipo <select name="type"><option value="expense">Despesa</option><option value="income">Receita</option></select></label>
      <label>Descrição <input name="description" required maxlength="80"></label>
      <label>Valor (R$) <input name="amount" type="number" required min="0.01" max="999999999" step="0.01" inputmode="decimal"></label>
      <label>Categoria <select name="category"></select></label>
      <label>Data <input name="date" type="date" required></label>
      <button type="submit" class="btn btn--primary">Registrar</button>
    </form>
  </section>
  <section class="card glass">
    <div class="card__header">
      <h2>Orçamento do mês</h2>
      <input type="month" data-month aria-label="Mês do orçamento">
    </div>
    <label class="finance__budget">Limite de gastos (R$) <input type="number" data-budget min="0" max="999999999" step="0.01"></label>
    <div class="finance__bar" data-bar role="progressbar" aria-label="Orçamento utilizado" aria-valuemin="0" aria-valuemax="100"><span></span></div>
    <p data-summary class="hint"></p>
    <ul class="finance__categories" data-categories></ul>
  </section>
  <section class="card glass finance__history">
    <h2>Lançamentos</h2>
    <ul data-list></ul>
  </section>
</div>`;

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const format = (cents) => money.format(cents / 100);
const entries = () => getState().transactions ?? [];
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
let ui;

/** @param {object[]} list @param {'income'|'expense'} type @returns {number} Soma em centavos. */
export const total = (list, type) => list.filter((t) => t.type === type).reduce((sum, t) => sum + t.amount, 0);

/** @param {string} tag @param {string} [text] @param {string} [className] @returns {HTMLElement} */
const el = (tag, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });

/** Atualiza totais, barra, categorias e histórico. */
function render() {
  const all = entries();
  const income = total(all, 'income');
  const expense = total(all, 'expense');
  ui.balance.textContent = format(income - expense);
  ui.balance.classList.toggle('finance__out', income < expense);
  ui.income.textContent = format(income);
  ui.expense.textContent = format(expense);

  const month = ui.month.value || dayKey().slice(0, 7);
  const monthly = all.filter((t) => t.type === 'expense' && t.date.startsWith(month));
  const spent = total(monthly, 'expense');
  const budget = getState().budget ?? 0;
  const percent = budget ? Math.round((spent / budget) * 100) : 0;
  if (document.activeElement !== ui.budget) ui.budget.value = budget ? (budget / 100).toFixed(2) : '';
  ui.bar.firstElementChild.style.width = `${Math.min(percent, 100)}%`;
  ui.bar.dataset.level = percent > 100 ? 'over' : percent >= 80 ? 'warn' : 'ok';
  ui.bar.setAttribute('aria-valuenow', String(Math.min(percent, 100)));
  ui.summary.textContent = !budget
    ? `Gasto no mês: ${format(spent)}. Defina um limite para acompanhar.`
    : spent > budget
      ? `${format(spent)} de ${format(budget)} (${percent}%). Estourou em ${format(spent - budget)}.`
      : `${format(spent)} de ${format(budget)} (${percent}%). Restam ${format(budget - spent)}.`;

  const byCategory = new Map();
  monthly.forEach((t) => byCategory.set(t.category, (byCategory.get(t.category) ?? 0) + t.amount));
  ui.categories.replaceChildren(...[...byCategory].sort((a, b) => b[1] - a[1]).map(([name, value]) => {
    const li = el('li');
    li.append(el('span', name), el('span', format(value)));
    return li;
  }));

  ui.list.replaceChildren(...[...all].sort((a, b) => b.date.localeCompare(a.date)).map((t) => {
    const li = el('li');
    const info = el('div');
    info.append(el('strong', t.description), el('small', `${t.category} · ${t.date.split('-').reverse().join('/')}`));
    const remove = el('button', '×', 'btn btn--danger');
    remove.type = 'button';
    remove.dataset.remove = t.id;
    remove.setAttribute('aria-label', `Excluir ${t.description}`);
    const sign = t.type === 'income' ? '+' : '−';
    li.append(info, el('span', `${sign} ${format(t.amount)}`, t.type === 'income' ? 'finance__in' : 'finance__out'), remove);
    return li;
  }));
  if (!all.length) ui.list.append(el('li', 'Nenhum lançamento ainda.', 'hint'));
}

/**
 * @param {HTMLElement} container
 * @param {{notify: Function}} options
 * @returns {void}
 */
export function initFinance(container, { notify }) {
  container.innerHTML = TEMPLATE;
  const q = (name) => container.querySelector(`[data-${name}]`);
  ui = Object.fromEntries(['balance', 'income', 'expense', 'month', 'budget', 'bar', 'summary', 'categories', 'list'].map((n) => [n, q(n)]));
  const form = q('form');
  const fillCategories = () => form.elements.category.replaceChildren(...CATEGORIES[form.elements.type.value].map((c) => new Option(c)));
  const resetForm = (type = 'expense') => {
    form.reset();
    form.elements.type.value = type;
    form.elements.date.value = dayKey();
    fillCategories();
  };
  resetForm();
  ui.month.value = dayKey().slice(0, 7);

  form.elements.type.addEventListener('change', fillCategories);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const amount = Math.round(Number(data.amount) * 100);
    if (!data.description.trim() || !(amount > 0)) return notify('Informe descrição e um valor positivo.');
    update((draft) => {
      (draft.transactions ??= []).push({ ...data, id: newId(), description: data.description.trim(), amount });
    });
    resetForm(data.type);
    notify('Lançamento registrado.');
  });
  ui.month.addEventListener('change', render);
  ui.budget.addEventListener('change', () => {
    const cents = Math.max(0, Math.round(Number(ui.budget.value) * 100) || 0);
    update((draft) => { draft.budget = cents; });
  });
  ui.list.addEventListener('click', (event) => {
    const id = event.target.dataset.remove;
    if (!id) return;
    const removed = entries().find((t) => t.id === id);
    update((draft) => { draft.transactions = draft.transactions.filter((t) => t.id !== id); });
    notify('Lançamento excluído.', 'Desfazer', () => update((draft) => { (draft.transactions ??= []).push(removed); }));
  });
  subscribe(render);
  render();
}
