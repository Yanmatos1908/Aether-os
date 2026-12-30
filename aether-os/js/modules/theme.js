/** Alternância de tema claro/escuro. */

const KEY = 'aether:theme';
const root = document.documentElement;

/** @returns {'dark'|'light'} Tema ativo. */
export const getTheme = () => (root.dataset.theme === 'light' ? 'light' : 'dark');

/**
 * Aplica o tema e avisa os componentes que desenham em canvas.
 * @param {'dark'|'light'} theme
 * @returns {void}
 */
function apply(theme) {
  root.dataset.theme = theme;
  try { localStorage.setItem(KEY, theme); } catch { /* modo privado */ }
  document.dispatchEvent(new CustomEvent('themechange', { detail: theme }));
}

/** Alterna o tema com transição suave. @returns {void} */
export function toggleTheme() {
  const next = getTheme() === 'dark' ? 'light' : 'dark';
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return apply(next);
  if (document.startViewTransition) {
    document.startViewTransition(() => apply(next));
    return;
  }
  root.classList.add('theme-transition');
  apply(next);
  setTimeout(() => root.classList.remove('theme-transition'), 500);
}

/** @param {HTMLButtonElement} button Botão de alternância. @returns {void} */
export function initTheme(button) {
  button.addEventListener('click', toggleTheme);
}
