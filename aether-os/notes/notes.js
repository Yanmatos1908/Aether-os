/** Notas rápidas: Markdown básico, prévia ao vivo, busca e salvamento automático. */
import { getState, update, subscribe } from '../js/modules/storage.js';

const TEMPLATE = `
<div class="notes">
  <aside class="card glass notes__side">
    <div class="card__header">
      <h2>Notas</h2>
      <button type="button" class="btn btn--primary" data-new>Nova</button>
    </div>
    <input type="search" class="notes__field" data-search placeholder="Buscar por título…" aria-label="Buscar nota por título">
    <ul class="notes__list" data-list></ul>
  </aside>
  <section class="card glass notes__main" aria-label="Editor de nota">
    <p class="notes__empty" data-empty>Crie ou selecione uma nota.</p>
    <div class="notes__editor" data-editor>
      <div class="notes__bar">
        <input class="notes__field" data-title maxlength="120" placeholder="Título" aria-label="Título da nota">
        <span class="hint" data-status role="status"></span>
        <button type="button" class="btn btn--danger" data-delete>Excluir</button>
      </div>
      <div class="notes__panes">
        <textarea class="notes__field" data-body placeholder="# Título&#10;**negrito**, - lista, \`código\`" aria-label="Conteúdo em Markdown"></textarea>
        <article class="notes__preview" data-preview aria-label="Visualização"></article>
      </div>
    </div>
  </section>
</div>`;

const notes = () => getState().notes ?? [];
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
let ui;
let selectedId = null;
let shownId = null;
let timeout = null;

/**
 * Converte **negrito** e `código` em nós DOM (sem innerHTML, imune a XSS).
 * @param {HTMLElement} parent
 * @param {string} text
 * @returns {HTMLElement} O próprio parent.
 */
function inline(parent, text) {
  text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).forEach((part) => {
    if (/^`[^`]+`$/.test(part)) {
      parent.append(Object.assign(document.createElement('code'), { textContent: part.slice(1, -1) }));
    } else if (/^\*\*[^*]+\*\*$/.test(part)) {
      parent.append(inline(document.createElement('strong'), part.slice(2, -2)));
    } else {
      parent.append(part);
    }
  });
  return parent;
}

/**
 * @param {string} source Texto em Markdown.
 * @returns {DocumentFragment} Títulos, listas, parágrafos e blocos de código.
 */
export function renderMarkdown(source) {
  const root = document.createDocumentFragment();
  let list = null;
  let code = null;
  for (const line of source.split('\n')) {
    if (line.startsWith('```')) {
      if (code) code = null;
      else {
        const pre = document.createElement('pre');
        code = pre.appendChild(document.createElement('code'));
        root.append(pre);
      }
      list = null;
      continue;
    }
    if (code) { code.append(`${line}\n`); continue; }
    const heading = line.match(/^(#{1,3})\s+(.*)/);
    const item = line.match(/^\s*-\s+(.*)/);
    if (item) {
      if (!list) { list = document.createElement('ul'); root.append(list); }
      list.append(inline(document.createElement('li'), item[1]));
      continue;
    }
    list = null;
    if (heading) root.append(inline(document.createElement(`h${heading[1].length + 1}`), heading[2]));
    else if (line.trim()) root.append(inline(document.createElement('p'), line));
  }
  return root;
}

/** Grava imediatamente a edição pendente. @returns {void} */
function flush() {
  if (timeout === null) return;
  clearTimeout(timeout);
  timeout = null;
  const id = shownId;
  const title = ui.title.value;
  const body = ui.body.value;
  update((draft) => {
    const note = draft.notes?.find((n) => n.id === id);
    if (note) Object.assign(note, { title, body, updatedAt: Date.now() });
  });
  ui.status.textContent = 'Salvo';
}

/** Agenda o salvamento e atualiza a prévia. */
function onInput() {
  ui.status.textContent = 'Salvando…';
  ui.preview.replaceChildren(renderMarkdown(ui.body.value));
  clearTimeout(timeout);
  timeout = setTimeout(flush, 400);
}

/** Redesenha a lista e o editor sem atrapalhar a digitação. */
function render() {
  const all = notes();
  if (!all.some((n) => n.id === selectedId)) selectedId = all[0]?.id ?? null;
  const query = ui.search.value.trim().toLocaleLowerCase('pt-BR');
  const found = all
    .filter((n) => n.title.toLocaleLowerCase('pt-BR').includes(query))
    .sort((a, b) => b.updatedAt - a.updatedAt);

  ui.list.replaceChildren(...found.map((note) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'notes__item';
    button.dataset.id = note.id;
    button.setAttribute('aria-current', String(note.id === selectedId));
    button.append(
      Object.assign(document.createElement('strong'), { textContent: note.title || 'Sem título' }),
      Object.assign(document.createElement('small'), { textContent: new Date(note.updatedAt).toLocaleDateString('pt-BR') }),
    );
    const li = document.createElement('li');
    li.append(button);
    return li;
  }));
  if (!found.length) ui.list.append(Object.assign(document.createElement('li'), { className: 'hint', textContent: 'Nenhuma nota.' }));

  const note = all.find((n) => n.id === selectedId);
  ui.editor.hidden = !note;
  ui.empty.hidden = Boolean(note);
  if (!note) { shownId = null; return; }
  const changed = note.id !== shownId;
  if (changed || (timeout === null && (ui.title.value !== note.title || ui.body.value !== note.body))) {
    shownId = note.id;
    ui.title.value = note.title;
    ui.body.value = note.body;
    ui.preview.replaceChildren(renderMarkdown(note.body));
    if (changed) ui.status.textContent = '';
  }
}

/** Cria uma nota vazia e foca o título. */
function create() {
  flush();
  const note = { id: newId(), title: '', body: '', updatedAt: Date.now() };
  selectedId = note.id;
  ui.search.value = '';
  update((draft) => { (draft.notes ??= []).push(note); });
  ui.title.focus();
}

/** Exclui a nota aberta, com opção de desfazer. @param {Function} notify */
function remove(notify) {
  flush();
  const note = notes().find((n) => n.id === shownId);
  if (!note) return;
  update((draft) => { draft.notes = draft.notes.filter((n) => n.id !== note.id); });
  notify('Nota excluída.', 'Desfazer', () => {
    selectedId = note.id;
    update((draft) => { (draft.notes ??= []).push(note); });
  });
}

/**
 * @param {HTMLElement} container Seção onde o módulo é montado.
 * @param {{notify: Function}} options
 * @returns {void}
 */
export function initNotes(container, { notify }) {
  container.innerHTML = TEMPLATE;
  const q = (name) => container.querySelector(`[data-${name}]`);
  ui = Object.fromEntries(['list', 'search', 'title', 'body', 'preview', 'editor', 'empty', 'status'].map((n) => [n, q(n)]));
  q('new').addEventListener('click', create);
  q('delete').addEventListener('click', () => remove(notify));
  ui.search.addEventListener('input', render);
  ui.title.addEventListener('input', onInput);
  ui.body.addEventListener('input', onInput);
  ui.list.addEventListener('click', (event) => {
    const button = event.target.closest('[data-id]');
    if (!button) return;
    flush();
    selectedId = button.dataset.id;
    render();
  });
  document.addEventListener('aether:flush', flush);
  window.addEventListener('pagehide', flush);
  subscribe(render);
  render();
}
