/** Ponto de entrada: inicializa módulos e a paleta de comandos. */
import { getState } from './modules/storage.js';
import { initTheme, toggleTheme } from './modules/theme.js';
import { initTasks, createTask, moveTask, openTaskDialog, COLUMNS } from './modules/tasks.js';
import { initPomodoro, togglePomodoro, resetPomodoro } from './modules/pomodoro.js';
import { initAnalytics } from './modules/analytics.js';
import { initNotes } from '../notes/notes.js';
import { initHabits } from '../habits/habits.js';
import { initFinance } from '../finance/finance.js';
import { initBackup } from '../backup/backup.js';

const VIEWS = Object.freeze({ dashboard: 'Dashboard', notes: 'Notas', habits: 'Hábitos', finance: 'Finanças', backup: 'Backup' });

/** @param {string} selector @returns {Element} */
const $ = (selector) => document.querySelector(selector);

let toastTimeout;

/**
 * Exibe um aviso temporário.
 * @param {string} message
 * @param {string} [actionLabel]
 * @param {() => void} [action]
 * @returns {void}
 */
function notify(message, actionLabel, action) {
  const toast = $('#toast');
  const button = $('#toast-action');
  clearTimeout(toastTimeout);
  $('#toast-text').textContent = message;
  button.hidden = !action;
  button.textContent = actionLabel ?? '';
  button.onclick = () => { action?.(); toast.hidden = true; };
  toast.hidden = false;
  toastTimeout = setTimeout(() => { toast.hidden = true; }, 7000);
}

/** @param {string} text @returns {string} Sem acentos e em minúsculas. */
const normalize = (text) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/**
 * Mostra uma tela da SPA e sincroniza abas e URL.
 * @param {string} name Chave de VIEWS; valores desconhecidos caem no dashboard.
 * @returns {void}
 */
function showView(name) {
  const view = Object.hasOwn(VIEWS, name) ? name : 'dashboard';
  document.querySelectorAll('[data-view]').forEach((node) => { node.hidden = node.dataset.view !== view; });
  document.querySelectorAll('.tabs a').forEach((link) => {
    if (link.hash === `#/${view}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (location.hash !== `#/${view}`) history.replaceState(null, '', `#/${view}`);
  document.dispatchEvent(new CustomEvent('aether:view', { detail: view }));
}

/** @param {string} id Seção para rolar e focar. */
function goTo(id) {
  showView(Object.hasOwn(VIEWS, id) ? id : 'dashboard');
  const section = document.getElementById(id) ?? $('[data-view="dashboard"]');
  section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  section.focus({ preventScroll: true });
}

/** Configura a paleta Ctrl/Cmd+K. @returns {void} */
function initPalette() {
  const dialog = $('#palette');
  const input = $('#palette-input');
  const list = $('#palette-list');
  let results = [];
  let selected = 0;

  /** @param {string} query @returns {{label: string, group: string, run: Function}[]} */
  function commands(query) {
    const { tasks } = getState();
    const all = [
      ...Object.entries(VIEWS).map(([id, label]) => ({ label: `Abrir ${label}`, group: 'Navegar', run: () => goTo(id) })),
      { label: 'Ir para o Quadro de tarefas', group: 'Navegar', run: () => goTo('board') },
      { label: 'Ir para o Pomodoro', group: 'Navegar', run: () => goTo('pomodoro') },
      { label: 'Ir para o Gráfico', group: 'Navegar', run: () => goTo('analytics') },
      { label: 'Nova tarefa…', group: 'Criar', run: () => openTaskDialog() },
      { label: 'Trocar tema claro/escuro', group: 'Aparência', run: toggleTheme },
      { label: 'Iniciar ou pausar Pomodoro', group: 'Timer', run: togglePomodoro },
      { label: 'Reiniciar Pomodoro', group: 'Timer', run: () => resetPomodoro() },
      ...tasks.flatMap((task) => [
        { label: `Editar: ${task.title}`, group: 'Tarefa', run: () => openTaskDialog(task.id) },
        ...COLUMNS.filter((c) => c.id !== task.status).map((column) => ({
          label: `Mover “${task.title}” para ${column.label}`,
          group: 'Tarefa',
          run: () => moveTask(task.id, column.id),
        })),
      ]),
    ];
    const words = normalize(query).split(/\s+/).filter(Boolean);
    const found = all.filter((c) => {
      const haystack = normalize(`${c.group} ${c.label}`);
      return words.every((w) => haystack.includes(w));
    });
    const title = query.trim().slice(0, 120);
    if (title) {
      found.push({ label: `Criar tarefa “${title}”`, group: 'Criar', run: () => { createTask({ title }); notify('Tarefa criada.'); } });
    }
    return found;
  }

  /** Marca o item selecionado. */
  function highlight() {
    [...list.children].forEach((item, i) => item.setAttribute('aria-selected', String(i === selected)));
    const current = list.children[selected];
    if (!current) return;
    input.setAttribute('aria-activedescendant', current.id);
    current.scrollIntoView({ block: 'nearest' });
  }

  /** Redesenha a lista conforme a busca. */
  function render() {
    results = commands(input.value);
    selected = 0;
    list.replaceChildren(...results.map((command, i) => {
      const item = document.createElement('li');
      item.id = `cmd-${i}`;
      item.dataset.index = String(i);
      item.setAttribute('role', 'option');
      item.append(
        Object.assign(document.createElement('span'), { textContent: command.label }),
        Object.assign(document.createElement('small'), { textContent: command.group }),
      );
      return item;
    }));
    highlight();
  }

  /** @param {number} index Executa o comando. */
  function run(index) {
    const command = results[index];
    if (!command) return;
    dialog.close();
    // Espera o diálogo devolver o foco antes de agir.
    requestAnimationFrame(() => command.run());
  }

  /** Abre ou fecha a paleta. */
  function toggle() {
    if (dialog.open) return dialog.close();
    if (document.querySelector('dialog[open]')) return; // não empilha modais
    input.value = '';
    render();
    dialog.showModal();
    input.focus();
  }

  input.addEventListener('input', render);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    const count = results.length;
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count) {
      event.preventDefault();
      selected = (selected + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
      highlight();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      run(selected);
    }
  });
  list.addEventListener('click', (event) => {
    const item = event.target.closest('li');
    if (item) run(Number(item.dataset.index));
  });
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  $('#palette-open').addEventListener('click', toggle);
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      toggle();
    }
  });
}

/** Inicializa a aplicação. */
function init() {
  $('#today').textContent = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  initTheme($('#theme-toggle'));
  initTasks({ board: $('#kanban'), dialog: $('#task-dialog'), form: $('#task-form'), newButton: $('#task-new'), notify });
  initPomodoro({
    ring: $('#pomo-ring'), time: $('#pomo-time'), status: $('#pomo-status'), toggle: $('#pomo-toggle'),
    reset: $('#pomo-reset'), modes: $('#pomo-modes'), count: $('#pomo-count'), notify,
  });
  initAnalytics({ canvas: $('#chart'), tooltip: $('#chart-tooltip'), table: $('#chart-table') });
  initPalette();
  initNotes($('#notes'), { notify });
  initHabits($('#habits'), { notify });
  initFinance($('#finance'), { notify });
  initBackup($('#backup'), { notify });
  window.addEventListener('hashchange', () => showView(location.hash.replace('#/', '')));
  showView(location.hash.replace('#/', ''));
}

init();
