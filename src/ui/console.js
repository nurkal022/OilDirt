// VR: «Пульт» на краю стола (всегда перед пользователем) и панель «Как пользоваться».
import { Panel, THEME } from './panel.js';
import { state, actions } from '../state.js';
import { MODES } from '../scene/sample.js';

const F = THEME.font;
const SLICES = [['none', 'выкл'], ['x', 'X'], ['z', 'Z'], ['y', 'Y']];

export function consolePanel({ hooks, toBench, summon, toggleHelp, exitXR }) {
  const p = new Panel({ width: 0.62, height: 0.33, px: 1100, title: 'Пульт' });
  p.movable = false;
  p.autoRefresh = 1;

  // ряд 1 — опыт и навигация
  const r1 = 104, h1 = 92, w1 = 252, g = 12, x0 = 24;
  p.button(x0, r1, w1, h1, () => (state.running ? '⏸  Пауза' : '▶  Пуск'), () => actions.setRunning(!state.running),
    { active: () => state.running, color: THEME.ok, size: 34, weight: 700 });
  p.button(x0 + (w1 + g), r1, w1, h1, '⟲  Сброс', () => actions.reset(), { size: 30 });
  p.button(x0 + 2 * (w1 + g), r1, w1, h1, '⌖  К столу', () => toBench(), { size: 30 });
  p.button(x0 + 3 * (w1 + g), r1, w1, h1, '?  Справка', () => toggleHelp(), { size: 30 });

  // ряд 2 — режим вида (все 5 сразу)
  const r2 = 250, w2 = 200;
  MODES.forEach((m, i) => p.button(x0 + i * (w2 + 13), r2, w2, 84, m.name, () => { state.view.mode = m.id; hooks.mode(); },
    { active: () => state.view.mode === m.id, size: 28, weight: 700 }));

  // ряд 3 — сечение, панели, выход
  const r3 = 380, w3 = 336;
  p.button(x0, r3, w3, 84, () => `Сечение: ${SLICES.find(([id]) => id === state.view.slice)?.[1] ?? 'выкл'}  ▸`, () => {
    const i = SLICES.findIndex(([id]) => id === state.view.slice);
    state.view.slice = SLICES[(i + 1) % SLICES.length][0]; hooks.slice();
  }, { active: () => state.view.slice !== 'none', color: THEME.accent2, size: 28 });
  p.button(x0 + (w3 + 12), r3, w3, 84, 'Панели ко мне', () => summon(), { size: 28 });
  p.button(x0 + 2 * (w3 + 12), r3, w3 + 16, 84, '✕  Выйти из VR', () => exitXR(), { active: () => true, color: THEME.bad, size: 30, weight: 700 });

  p.draw = (c) => {
    c.textBaseline = 'alphabetic';
    c.font = `700 40px ${F}`; c.fillStyle = THEME.text; c.textAlign = 'right';
    c.fillText(`${state.cfg.Tf.toFixed(0)} °C · ${state.cfg.U.toFixed(2)} м/с`, 1076, 56);
    c.textAlign = 'left';
    c.font = `700 20px ${F}`; c.fillStyle = THEME.dim;
    c.fillText('РЕЖИМ ВИДА', 28, 240);
    c.font = `500 22px ${F}`;
    c.fillText('Курок — нажать · держать курок — тянуть ручки · B / Y — к столу · левая рука — быстрое меню', 28, 506);
  };
  return p;
}

const HELP = [
  ['Курок', 'нажать кнопку; луч на кубе — поставить термопару'],
  ['Держать курок', 'тянуть ручку T₀, рычаг U₀, ручку сечения, панели'],
  ['Пуск', '«▶ Пуск» на пульте или красная кнопка на фене'],
  ['Левый стик', 'шагать по комнате'],
  ['Правый стик', 'повернуться на 30°'],
  ['B / Y', 'вернуться к столу (если стол далеко или не та высота)'],
  ['Левая рука', 'посмотрите на неё — появится быстрое меню'],
  ['Пульт', 'на краю стола: режимы вида, сечение, выход из VR'],
];

export function helpPanel({ onClose }) {
  const p = new Panel({ width: 0.72, height: 0.5, px: 1200, title: 'Как пользоваться' });
  p.movable = false;
  p.button(1200 - 24 - 360, 1200 * 0.5 / 0.72 - 24 - 96, 360, 96, 'Понятно, начать', () => onClose(),
    { active: () => true, size: 34, weight: 700 });
  p.draw = (c) => {
    c.textBaseline = 'alphabetic';
    HELP.forEach(([k, v], i) => {
      const y = 150 + i * 70;
      c.font = `700 30px ${F}`; c.fillStyle = THEME.accent; c.fillText(k, 32, y);
      c.font = `500 26px ${F}`; c.fillStyle = THEME.text; c.fillText(v, 330, y);
    });
    c.font = `500 24px ${F}`; c.fillStyle = THEME.dim;
    c.fillText('Справку можно открыть снова кнопкой «? Справка» на пульте.', 32, 1200 * 0.5 / 0.72 - 60);
  };
  return p;
}
