/** Gráfico de barras + linha em Canvas puro, com tooltip. */
import { getState, subscribe, dayKey } from './storage.js';

const PAD = { top: 16, right: 12, bottom: 28, left: 32 };
let ui;
let ctx;
let data = [];
let hover = -1;
let size = { width: 0, height: 0 };

/** @param {object} state @returns {{label: string, long: string, tasks: number, focus: number}[]} 7 dias. */
function buildSeries({ completions, sessions }) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - i));
    const key = dayKey(date);
    return {
      label: date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', ''),
      long: date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }),
      tasks: completions.filter((c) => c.day === key).length,
      focus: sessions.filter((day) => day === key).length,
    };
  });
}

/** @returns {{max: number, slot: number, x: Function, y: Function}} Escalas do gráfico. */
function scales() {
  const max = Math.max(4, Math.ceil(Math.max(...data.flatMap((d) => [d.tasks, d.focus])) / 4) * 4);
  const slot = (size.width - PAD.left - PAD.right) / data.length;
  const plot = size.height - PAD.top - PAD.bottom;
  return {
    max,
    slot,
    x: (i) => PAD.left + slot * (i + 0.5),
    y: (value) => PAD.top + plot * (1 - value / max),
  };
}

/** Desenha o gráfico inteiro. @returns {void} */
function draw() {
  if (!size.width) return;
  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue(name).trim();
  const { max, slot, x, y } = scales();
  ctx.clearRect(0, 0, size.width, size.height);
  ctx.font = `12px ${color('--font')}`;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;

  for (let step = 0; step <= 4; step += 1) {
    const value = (max / 4) * step;
    ctx.strokeStyle = color('--border');
    ctx.beginPath();
    ctx.moveTo(PAD.left, y(value));
    ctx.lineTo(size.width - PAD.right, y(value));
    ctx.stroke();
    ctx.fillStyle = color('--muted');
    ctx.textAlign = 'right';
    ctx.fillText(String(value), PAD.left - 8, y(value));
  }

  const width = Math.min(46, slot * 0.55);
  data.forEach((day, i) => {
    if (i === hover) {
      ctx.fillStyle = color('--surface');
      ctx.fillRect(x(i) - slot / 2, PAD.top, slot, y(0) - PAD.top);
    }
    const height = y(0) - y(day.tasks);
    if (height > 0) {
      ctx.fillStyle = color('--accent');
      ctx.beginPath();
      const radius = [Math.min(6, height), Math.min(6, height), 0, 0];
      if (ctx.roundRect) ctx.roundRect(x(i) - width / 2, y(day.tasks), width, height, radius);
      else ctx.rect(x(i) - width / 2, y(day.tasks), width, height);
      ctx.fill();
    }
    ctx.fillStyle = color('--muted');
    ctx.textAlign = 'center';
    ctx.fillText(day.label, x(i), size.height - PAD.bottom / 2);
  });

  ctx.strokeStyle = color('--accent-2');
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  data.forEach((day, i) => ctx[i ? 'lineTo' : 'moveTo'](x(i), y(day.focus)));
  ctx.stroke();
  ctx.fillStyle = color('--accent-2');
  data.forEach((day, i) => {
    ctx.beginPath();
    ctx.arc(x(i), y(day.focus), i === hover ? 6 : 3.5, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** Posiciona o tooltip no dia ativo. */
function showTooltip() {
  const day = data[hover];
  ui.tooltip.hidden = !day;
  if (!day) return;
  const { x, y } = scales();
  ui.tooltip.textContent = `${day.label}, ${day.long}\nTarefas: ${day.tasks}\nCiclos de foco: ${day.focus}`;
  const half = ui.tooltip.offsetWidth / 2;
  const top = Math.max(ui.tooltip.offsetHeight, y(Math.max(day.tasks, day.focus)) - 10);
  ui.tooltip.style.left = `${Math.min(size.width - half, Math.max(half, x(hover)))}px`;
  ui.tooltip.style.top = `${top}px`;
}

/** @param {number} index Dia destacado (-1 = nenhum). */
function setHover(index) {
  if (index === hover) return;
  hover = index;
  draw();
  showTooltip();
}

/** Recalcula a série e a tabela acessível. */
function refresh() {
  data = buildSeries(getState());
  const rows = [['Dia', 'Tarefas concluídas', 'Ciclos de foco'], ...data.map((d) => [d.long, d.tasks, d.focus])];
  ui.table.replaceChildren(...rows.map((cells) => {
    const tr = document.createElement('tr');
    tr.append(...cells.map((value) => Object.assign(document.createElement('td'), { textContent: value })));
    return tr;
  }));
  draw();
  showTooltip();
}

/** Ajusta a resolução ao tamanho CSS e à densidade da tela. */
function resize() {
  const { width, height } = ui.canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  size = { width, height };
  ui.canvas.width = Math.round(width * ratio);
  ui.canvas.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  draw();
  showTooltip();
}

/** @param {PointerEvent} event */
function onPointer(event) {
  const px = event.clientX - ui.canvas.getBoundingClientRect().left;
  const index = Math.floor((px - PAD.left) / scales().slot);
  setHover(index >= 0 && index < data.length ? index : -1);
}

/**
 * @param {{canvas: HTMLCanvasElement, tooltip: HTMLElement, table: HTMLTableElement}} elements
 * @returns {void}
 */
export function initAnalytics(elements) {
  ui = elements;
  ctx = ui.canvas.getContext('2d');
  ui.canvas.addEventListener('pointermove', onPointer);
  ui.canvas.addEventListener('pointerdown', onPointer);
  ui.canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') setHover(-1); });
  ui.canvas.addEventListener('blur', () => setHover(-1));
  ui.canvas.addEventListener('keydown', (event) => {
    const delta = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!delta) return;
    event.preventDefault();
    setHover(hover === -1 ? 6 : (hover + delta + 7) % 7);
  });
  new ResizeObserver(resize).observe(ui.canvas);
  document.addEventListener('themechange', draw);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); }); // virada do dia
  subscribe(refresh);
  refresh();
}
