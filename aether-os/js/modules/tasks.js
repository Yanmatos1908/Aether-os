/** Kanban: CRUD de tarefas e Drag and Drop nativo. */
import { getState, update, subscribe, dayKey } from './storage.js';

export const COLUMNS = Object.freeze([
  { id: 'todo', label: 'A Fazer' },
  { id: 'doing', label: 'Em Progresso' },
  { id: 'done', label: 'Concluído' },
]);

const SVG_NS = 'http://www.w3.org/2000/svg';
let ui;
let draggedId = null;
let editingId = null;

/**
 * Cria um elemento. Texto sempre via textContent (seguro contra XSS).
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/**
 * @param {string} action @param {string} icon @param {string} label
 * @returns {HTMLButtonElement} Botão de ação do cartão.
 */
function actionButton(action, icon, label) {
  const button = el('button', `btn btn--mini${action === 'delete' ? ' btn--danger' : ''}`);
  button.type = 'button';
  button.dataset.action = action;
  button.setAttribute('aria-label', label);
  button.title = label;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#i-${icon}`);
  svg.append(use);
  button.append(svg);
  return button;
}

/**
 * Mantém o histórico de conclusões coerente com o status.
 * @param {object} draft @param {string} id @param {string} status
 */
function syncCompletion(draft, id, status) {
  const index = draft.completions.findIndex((c) => c.taskId === id);
  if (status === 'done' && index === -1) draft.completions.push({ taskId: id, day: dayKey() });
  if (status !== 'done' && index !== -1) draft.completions.splice(index, 1);
}

/**
 * @param {{title: string, description?: string, status?: string}} data
 * @returns {void}
 */
export function createTask({ title, description = '', status = 'todo' }) {
  if (!title.trim()) return;
  const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  update((draft) => {
    draft.tasks.push({ id, title: title.trim(), description: description.trim(), status });
    syncCompletion(draft, id, status);
  });
}

/**
 * Move uma tarefa de coluna e/ou posição.
 * @param {string} id
 * @param {string} status Coluna de destino.
 * @param {?string} [beforeId] Inserir antes desta tarefa; null = fim.
 * @returns {void}
 */
export function moveTask(id, status, beforeId = null) {
  if (beforeId === id || !getState().tasks.some((t) => t.id === id)) return;
  update((draft) => {
    const [task] = draft.tasks.splice(draft.tasks.findIndex((t) => t.id === id), 1);
    task.status = status;
    const at = draft.tasks.findIndex((t) => t.id === beforeId);
    draft.tasks.splice(at === -1 ? draft.tasks.length : at, 0, task);
    syncCompletion(draft, id, status);
  });
}

/**
 * Exclui e devolve uma função para desfazer. O histórico de conclusão é mantido.
 * @param {string} id
 * @returns {?(() => void)}
 */
export function deleteTask(id) {
  const index = getState().tasks.findIndex((t) => t.id === id);
  if (index === -1) return null;
  const task = structuredClone(getState().tasks[index]);
  update((draft) => { draft.tasks.splice(index, 1); });
  return () => update((draft) => { draft.tasks.splice(index, 0, task); });
}

/** @param {?string} [id] Tarefa a editar; omita para criar. @returns {void} */
export function openTaskDialog(id = null) {
  const task = getState().tasks.find((t) => t.id === id);
  editingId = task?.id ?? null;
  const { form, dialog } = ui;
  form.reset();
  dialog.querySelector('h2').textContent = task ? 'Editar tarefa' : 'Nova tarefa';
  if (task) {
    form.elements.title.value = task.title;
    form.elements.description.value = task.description;
    form.elements.status.value = task.status;
  }
  dialog.showModal();
}

/** Salva o formulário do modal. @param {SubmitEvent} event */
function onSubmit(event) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(ui.form));
  if (!data.title.trim()) {
    ui.form.elements.title.value = '';
    ui.form.reportValidity();
    return;
  }
  if (editingId) {
    update((draft) => {
      const task = draft.tasks.find((t) => t.id === editingId);
      if (!task) return;
      task.title = data.title.trim();
      task.description = data.description.trim();
    });
    const current = getState().tasks.find((t) => t.id === editingId);
    if (current && current.status !== data.status) moveTask(editingId, data.status);
  } else {
    createTask(data);
  }
  ui.dialog.close();
}

/** @param {object} task @param {number} column @returns {HTMLLIElement} */
function renderCard(task, column) {
  const card = el('li', 'task');
  card.draggable = true;
  card.tabIndex = 0;
  card.dataset.id = task.id;
  card.dataset.status = task.status;
  card.append(el('p', 'task__title', task.title));
  if (task.description) card.append(el('p', 'task__desc', task.description));
  const actions = el('div', 'task__actions');
  const left = actionButton('left', 'left', 'Mover para a coluna anterior');
  const right = actionButton('right', 'right', 'Mover para a próxima coluna');
  left.disabled = column === 0;
  right.disabled = column === COLUMNS.length - 1;
  actions.append(left, right, actionButton('edit', 'edit', 'Editar'), actionButton('delete', 'trash', 'Excluir'));
  card.append(actions);
  return card;
}

/** Redesenha o quadro, preservando o foco do teclado. @param {object} state */
function render({ tasks }) {
  const active = document.activeElement?.closest?.('.task');
  const focusId = active && ui.board.contains(active) ? active.dataset.id : null;
  ui.board.replaceChildren(...COLUMNS.map((column, index) => {
    const items = tasks.filter((t) => t.status === column.id);
    const section = el('section', 'column');
    section.dataset.status = column.id;
    section.setAttribute('aria-label', column.label);
    const header = el('header', 'column__header');
    header.append(el('h3', '', column.label), el('span', 'column__count', String(items.length)));
    const list = el('ul', 'column__list');
    list.append(...items.map((task) => renderCard(task, index)));
    if (!items.length) list.append(el('li', 'column__empty', 'Solte uma tarefa aqui'));
    section.append(header, list);
    return section;
  }));
  if (focusId) ui.board.querySelector(`[data-id="${CSS.escape(focusId)}"]`)?.focus();
}

/** @param {HTMLElement} card @param {number} delta -1 ou 1 */
function shift(card, delta) {
  const index = COLUMNS.findIndex((c) => c.id === card.dataset.status) + delta;
  if (COLUMNS[index]) moveTask(card.dataset.id, COLUMNS[index].id);
}

/** Remove destaques de arraste. */
const clearOver = () => ui.board.querySelectorAll('.is-over').forEach((n) => n.classList.remove('is-over'));

/** Delegação de eventos: clique, teclado e Drag and Drop. */
function bindBoard() {
  const { board, notify } = ui;

  board.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const card = button.closest('.task');
    const { action } = button.dataset;
    if (action === 'left') shift(card, -1);
    if (action === 'right') shift(card, 1);
    if (action === 'edit') openTaskDialog(card.dataset.id);
    if (action === 'delete') {
      const undo = deleteTask(card.dataset.id);
      if (undo) notify('Tarefa excluída.', 'Desfazer', undo);
    }
  });

  board.addEventListener('keydown', (event) => {
    const card = event.target.closest('.task');
    if (!card || event.target !== card) return;
    if (event.altKey && event.key === 'ArrowLeft') { event.preventDefault(); shift(card, -1); }
    else if (event.altKey && event.key === 'ArrowRight') { event.preventDefault(); shift(card, 1); }
    else if (event.key === 'Enter') { event.preventDefault(); openTaskDialog(card.dataset.id); }
  });

  board.addEventListener('dragstart', (event) => {
    const card = event.target.closest('.task');
    if (!card) return;
    draggedId = card.dataset.id;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', draggedId); // exigido pelo Firefox
    requestAnimationFrame(() => card.classList.add('is-dragging'));
  });

  board.addEventListener('dragover', (event) => {
    const column = event.target.closest('.column');
    if (!column || !draggedId) return;
    event.preventDefault();
    if (!column.classList.contains('is-over')) {
      clearOver();
      column.classList.add('is-over');
    }
  });

  board.addEventListener('drop', (event) => {
    const column = event.target.closest('.column');
    if (!column || !draggedId) return;
    event.preventDefault();
    const before = [...column.querySelectorAll('.task')].find((card) => {
      const box = card.getBoundingClientRect();
      return card.dataset.id !== draggedId && event.clientY < box.top + box.height / 2;
    });
    const id = draggedId;
    draggedId = null;
    clearOver();
    moveTask(id, column.dataset.status, before?.dataset.id ?? null);
  });

  board.addEventListener('dragend', (event) => {
    draggedId = null;
    event.target.classList?.remove('is-dragging');
    clearOver();
  });
}

/**
 * @param {{board: HTMLElement, dialog: HTMLDialogElement, form: HTMLFormElement,
 *   newButton: HTMLButtonElement, notify: Function}} elements
 * @returns {void}
 */
export function initTasks(elements) {
  ui = elements;
  ui.form.elements.status.append(...COLUMNS.map((c) => new Option(c.label, c.id)));
  ui.form.addEventListener('submit', onSubmit);
  ui.dialog.querySelector('[data-close]').addEventListener('click', () => ui.dialog.close());
  ui.newButton.addEventListener('click', () => openTaskDialog());
  bindBoard();
  subscribe(render);
  render(getState());
}
