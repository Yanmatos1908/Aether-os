/** Central de backup: exportar, importar e resetar todos os dados. */
import { getState, update, subscribe } from '../js/modules/storage.js';
import { getTheme, toggleTheme } from '../js/modules/theme.js';

const MAX_BYTES = 5 * 1024 * 1024;
const TEMPLATE = `
<div class="backup">
  <section class="card glass">
    <h2>Exportar</h2>
    <p class="hint" data-counts></p>
    <button type="button" class="btn btn--primary" data-export>Baixar backup (.json)</button>
  </section>
  <section class="card glass">
    <h2>Importar</h2>
    <p class="hint">Substitui todos os dados atuais pelos do arquivo.</p>
    <button type="button" class="btn" data-import>Escolher arquivo…</button>
    <input type="file" accept=".json,application/json" data-file hidden>
  </section>
  <section class="card glass backup__danger">
    <h2>Resetar sistema</h2>
    <p class="hint">Apaga tarefas, Pomodoro, notas, hábitos e finanças. Exige duas confirmações.</p>
    <button type="button" class="btn" data-reset>Apagar tudo</button>
  </section>
</div>`;

const isText = (v) => typeof v === 'string';
const isDay = (v) => isText(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isCount = (v) => Number.isFinite(v) && v >= 0;

/** Regras de validação de cada item das coleções. */
const SCHEMA = {
  tasks: (t) => isText(t.id) && isText(t.title) && isText(t.description) && ['todo', 'doing', 'done'].includes(t.status),
  completions: (c) => isText(c.taskId) && isDay(c.day),
  sessions: isDay,
  notes: (n) => isText(n.id) && isText(n.title) && isText(n.body) && isCount(n.updatedAt),
  habits: (h) => isText(h.id) && isText(h.name) && isDay(h.createdAt) && Array.isArray(h.done) && h.done.every(isDay),
  transactions: (t) => isText(t.id) && ['income', 'expense'].includes(t.type) && isText(t.description)
    && isText(t.category) && isCount(t.amount) && isDay(t.date),
};

/**
 * @param {string} text Conteúdo do arquivo.
 * @returns {{data: object, theme: ?string}} Dados validados.
 * @throws {Error} Se o arquivo não for um backup válido do AetherOS.
 */
export function parseBackup(text) {
  const file = JSON.parse(text);
  if (file?.app !== 'AetherOS' || typeof file.data !== 'object' || !file.data) throw new Error('não é um backup do AetherOS');
  const data = {};
  for (const [name, isValid] of Object.entries(SCHEMA)) {
    const list = file.data[name] ?? [];
    if (!Array.isArray(list) || !list.every((item) => item !== null && isValid(item))) {
      throw new Error(`dados inválidos em "${name}"`);
    }
    data[name] = list;
  }
  data.budget = isCount(file.data.budget) ? file.data.budget : 0;
  const timer = file.data.timer;
  // Importa o timer pausado, para não concluir um ciclo antigo.
  data.timer = timer && ['focus', 'short', 'long'].includes(timer.mode) && isCount(timer.remaining)
    ? { mode: timer.mode, remaining: timer.remaining, endsAt: null }
    : null;
  return { data, theme: ['dark', 'light'].includes(file.theme) ? file.theme : null };
}

/** Pede aos módulos que gravem edições pendentes. */
const flush = () => document.dispatchEvent(new CustomEvent('aether:flush'));

/** Substitui todo o estado. @param {object} data */
const replaceState = (data) => update((draft) => {
  Object.keys(draft).forEach((key) => delete draft[key]);
  Object.assign(draft, structuredClone(data));
});

/** Gera e baixa o arquivo de backup. @returns {void} */
export function exportBackup() {
  flush();
  const payload = { app: 'AetherOS', version: 2, exportedAt: new Date().toISOString(), theme: getTheme(), data: getState() };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `aetheros-backup-${payload.exportedAt.slice(0, 10)}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** @param {File} file @param {Function} notify */
async function importBackup(file, notify) {
  try {
    if (file.size > MAX_BYTES) throw new Error('arquivo maior que 5 MB');
    const { data, theme } = parseBackup(await file.text());
    if (!confirm('Substituir TODOS os dados atuais pelos do arquivo?')) return;
    flush();
    replaceState(data);
    if (theme && theme !== getTheme()) toggleTheme();
    const saved = localStorage.getItem('aether:data') === JSON.stringify(getState());
    notify(saved ? 'Backup restaurado.' : 'Restaurado na tela, mas o navegador não conseguiu salvar.');
  } catch (error) {
    notify(`Não foi possível importar: ${error.message}.`);
  }
}

/** Reset com confirmação dupla. @param {Function} notify */
function resetSystem(notify) {
  if (!confirm('Apagar todos os dados do AetherOS? Exporte um backup antes, se quiser guardá-los.')) return;
  if (prompt('Confirmação final: digite RESETAR') !== 'RESETAR') return notify('Reset cancelado.');
  flush();
  replaceState({ tasks: [], completions: [], sessions: [], timer: null });
  localStorage.removeItem('aether:data:backup');
  notify('Sistema resetado.');
}

/**
 * @param {HTMLElement} container
 * @param {{notify: Function}} options
 * @returns {void}
 */
export function initBackup(container, { notify }) {
  container.innerHTML = TEMPLATE;
  const q = (name) => container.querySelector(`[data-${name}]`);
  const counts = () => {
    const s = getState();
    q('counts').textContent = `Tarefas: ${s.tasks.length} · Ciclos: ${s.sessions.length} · Notas: ${s.notes?.length ?? 0} · Hábitos: ${s.habits?.length ?? 0} · Lançamentos: ${s.transactions?.length ?? 0}`;
  };
  q('export').addEventListener('click', exportBackup);
  q('import').addEventListener('click', () => q('file').click());
  q('file').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    if (file) await importBackup(file, notify);
    event.target.value = '';
  });
  q('reset').addEventListener('click', () => resetSystem(notify));
  subscribe(counts);
  counts();
}
