/** Persistência em LocalStorage: única fonte de verdade da aplicação. */

const KEY = 'aether:data';
const listeners = new Set();

/** @returns {{tasks: object[], completions: object[], sessions: string[], timer: ?object}} Estado vazio. */
const emptyState = () => ({ tasks: [], completions: [], sessions: [], timer: null });

/** @returns {object} Estado lido do disco, já validado. */
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyState();
    try {
      const data = JSON.parse(raw);
      const state = { ...emptyState(), ...data };
      for (const k of ['tasks', 'completions', 'sessions']) {
        if (!Array.isArray(state[k])) throw new TypeError(`Campo inválido: ${k}`);
      }
      return state;
    } catch (error) {
      localStorage.setItem(`${KEY}:backup`, raw); // preserva dados corrompidos
      console.error('AetherOS: dados inválidos; cópia salva em backup.', error);
      return emptyState();
    }
  } catch (error) {
    console.warn('AetherOS: LocalStorage indisponível.', error);
    return emptyState();
  }
}

let state = load();

/** Notifica todos os assinantes. */
const emit = () => listeners.forEach((fn) => fn(state));

/** Grava o estado; falhas de cota não interrompem o app. */
function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (error) {
    console.warn('AetherOS: não foi possível salvar.', error);
  }
}

/** @returns {object} Estado atual (tratar como somente leitura). */
export const getState = () => state;

/**
 * Aplica uma mutação, salva e notifica.
 * @param {(draft: object) => void} mutate Função que altera uma cópia do estado.
 * @returns {void}
 */
export function update(mutate) {
  const draft = structuredClone(state);
  mutate(draft);
  state = draft;
  persist();
  emit();
}

/**
 * @param {(state: object) => void} fn Chamado a cada mudança.
 * @returns {() => boolean} Cancela a assinatura.
 */
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** @param {Date} [date] @returns {string} Chave local AAAA-MM-DD. */
export function dayKey(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Sincroniza entre abas abertas.
window.addEventListener('storage', (event) => {
  if (event.key !== KEY) return;
  state = load();
  emit();
});
