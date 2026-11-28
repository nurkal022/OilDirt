// шрифты — локально (работа без интернета)
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/roboto-mono/600.css';
import '@fontsource/roboto-mono/700.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildLab, LAYOUT, Display } from './scene/lab.js';
import { Apparatus } from './scene/apparatus.js';
import { SampleView } from './scene/sample.js';
import { Effects } from './scene/particles.js';
import { Probe, DEFAULT_TIPS } from './scene/probes.js';
import { controlPanel, viewPanel, instrumentPanel, graphPanel, modelPanel, guidePanel } from './ui/panels.js';
import { Interaction } from './interaction.js';
import { Sound } from './audio.js';
import { state, actions, initWorker, onChange, preset, setProbes, replayFrame } from './state.js';
import { SceneControls, fieldAt } from './scene/controls3d.js';
import { wristPanel, updateWrist } from './ui/wrist.js';
import { consolePanel, helpPanel } from './ui/console.js';
import { fmtL } from './ui/panel.js';
import { buildDock } from './ui/dock.js';
import { labTick } from './labs.js';
import { presetDensities } from './physics/params.js';

// ---------- рендер ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFramebufferScaleFactor(1.0);
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const bg = new THREE.Color(0x1b2129);
scene.background = bg;
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.6;

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.02, 60);
camera.position.set(0, 1.62, 0.45);
const dolly = new THREE.Group();
dolly.add(camera);
scene.add(dolly);

scene.add(new THREE.HemisphereLight(0xf2f6ff, 0x4a4f57, 1.3));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(1.5, 3, 1.2);
scene.add(sun);
const hoodLight = new THREE.PointLight(0xfff4e0, 3, 2.5, 2);
hoodLight.position.set(0, 2.0, -0.85);
scene.add(hoodLight);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(LAYOUT.sampleCenter);
controls.enableDamping = true;
controls.maxDistance = 4;
controls.minDistance = 0.25;
controls.update();

// ---------- сцена ----------
const { room, shadow } = buildLab(scene);
const apparatus = new Apparatus(scene);
const sample = new SampleView(LAYOUT.sampleSize, state.cfg.N);
sample.group.position.copy(LAYOUT.sampleCenter);
scene.add(sample.group);
const effects = new Effects(scene, apparatus);

// подпись масштаба у образца
const scaleLabel = new Display(0.2, 0.03, 640);
scaleLabel.mesh.position.set(LAYOUT.sampleCenter.x, LAYOUT.grateY - 0.035, LAYOUT.sampleCenter.z + LAYOUT.sampleSize / 2 + 0.06);
scaleLabel.mesh.rotation.x = -0.5;
scene.add(scaleLabel.mesh);
const drawScaleLabel = () => scaleLabel.draw((c, w, h) => {
  c.fillStyle = '#cfe8ff'; c.font = '600 34px Inter, Roboto, sans-serif'; c.textAlign = 'center';
  c.fillText(`куб L = ${fmtL(state.cfg.L)} · показан ×${+(LAYOUT.sampleSize / state.cfg.L).toPrecision(2)}  →  поток`, w / 2, h / 2 + 15);
});
drawScaleLabel();

const probes = DEFAULT_TIPS.map((_, i) => new Probe(i, scene));
const placeProbes = () => probes.forEach((p, i) => p.setTipLocal(...DEFAULT_TIPS[i]));
placeProbes();
setProbes(probes);

// ---------- панели ----------
const hooks = {
  mode: () => { sample.setMode(state.view.mode); panels.view.dirty = true; panels.wrist.dirty = true; hooks.syncDock?.(); },
  slice: () => { sample.setSlice(state.view.slice, state.view.slicePos); panels.view.dirty = true; hooks.syncDock?.(); },
  probes: placeProbes,
  toggle: () => {},
};
let guide;
const SHOW_MODEL = false;
const SHOW_LABS = false; // панель «Лабораторные работы» пока скрыта: true — вернуть
const panels = {
  ...(SHOW_LABS ? { guide: guidePanel(() => {}) } : {}),
  control: controlPanel(),
  view: viewPanel(hooks),
  instr: instrumentPanel(probes),
  graph: graphPanel(),
  // панель «Модель» (уравнения, допущения, источники) пока скрыта: SHOW_MODEL = true — вернуть
  ...(SHOW_MODEL ? { model: modelPanel() } : {}),
  wrist: wristPanel({ hooks, summon: () => summonPanels(), toBench: () => toBench() }),
  // только в VR: пульт на краю стола и справка
  console: consolePanel({ hooks, toBench: () => toBench(), summon: () => summonPanels(), toggleHelp: () => showHelp(!panels.help.mesh.visible), exitXR: () => renderer.xr.getSession()?.end() }),
  help: helpPanel({ onClose: () => showHelp(false) }),
};
guide = panels.guide;
scene.add(panels.wrist.mesh);
// пульт — у переднего края стола (z ≈ −0.39), ниже линии взгляда на образец, наклонён к пользователю
panels.console.mesh.position.set(0, 1.0, -0.3);
panels.console.mesh.rotation.set(-0.6, 0, 0);
panels.help.mesh.position.set(0, 1.62, -0.72);
for (const k of ['console', 'help']) { panels[k].mesh.visible = false; scene.add(panels[k].mesh); }
function showHelp(on) { panels.help.mesh.visible = on; panels.help.dirty = true; }
for (const p of Object.values(panels)) p.live = () => state.running;
// дуга вокруг пользователя: угол (град, 0 — вперёд), высота центра
// углы подобраны так, чтобы стенки вытяжного шкафа (x = ±0.78, z ∈ [−1.2, −0.4]) не закрывали панели
const ARC = [['control', -80, 1.68], ['view', -80, 1.08], ['guide', -116, 1.52], ['instr', 78, 1.6], ['graph', 112, 1.5], ['model', 150, 1.5]];
function layoutPanels(cx = 0, cz = 0.05, yaw = 0, R = 1.18, spread = 1) {
  for (const [k, deg, y] of ARC) {
    if (!panels[k]) continue;
    const a = THREE.MathUtils.degToRad(deg * spread) + yaw;
    const p = panels[k];
    p.mesh.position.set(cx + R * Math.sin(a), y, cz - R * Math.cos(a));
    p.mesh.lookAt(cx, y, cz);
    if (!p.mesh.parent) scene.add(p.mesh);
  }
}
layoutPanels();
// «Панели ко мне»: та же дуга, но вокруг текущего положения головы и плотнее
function summonPanels() {
  const head = interaction.head(new THREE.Vector3());
  const dir = interaction.viewDir(new THREE.Vector3());
  const yaw = Math.atan2(dir.x, -dir.z);
  layoutPanels(head.x, head.z, yaw, 0.95, 0.72);
}

const interaction = new Interaction({ renderer, camera, scene, dolly, controls });
Object.values(panels).forEach((p) => interaction.add(p.mesh));
probes.forEach((p) => interaction.add(p.grabZone));

const sound = new Sound();
interaction.onFirstGesture = () => sound.start();
interaction.onClick = () => sound.click();
interaction.onRecenter = () => { if (toBench()) sound.click(); };
interaction.add(panels.wrist.mesh);

// поля для щупа: текущий снимок или кадр перемотки
const getField = (u, v, w) => {
  const f = replayFrame() ?? state.snap;
  return f ? fieldAt(f.T, f.tex, f.N, u, v, w) : null;
};
const sceneControls = new SceneControls({ scene, state, actions, sample, probes, interaction, hooks, getField });

// ---------- ракурсы для ПК ----------
const tween = { t: 1 };
function flyTo(pos, target) {
  Object.assign(tween, { t: 0, p0: camera.position.clone(), q0: controls.target.clone(), p1: pos, q1: target });
}
const views = [
  ['Установка', () => flyTo(new THREE.Vector3(0.12, 1.62, 0.02), LAYOUT.sampleCenter.clone().add(new THREE.Vector3(0, 0.08, 0)))],
  ...(SHOW_LABS ? [['Лабораторные работы', () => panelView(panels.guide)]] : []),
  ['Эксперимент', () => panelView(panels.control)],
  ['Вид и сечение', () => panelView(panels.view)],
  ['Приборы', () => panelView(panels.instr)],
  ['Графики', () => panelView(panels.graph)],
  ...(SHOW_MODEL ? [['Модель и уравнения', () => panelView(panels.model)]] : []),
];
function panelView(p) {
  const n = new THREE.Vector3(0, 0, 1).applyQuaternion(p.mesh.quaternion);
  const w = p.mesh.geometry.parameters.width;
  flyTo(p.mesh.position.clone().addScaledVector(n, 0.15 + w * 0.95), p.mesh.position.clone());
}
const vbox = document.getElementById('views');
views.forEach(([name, fn]) => { const b = document.createElement('button'); b.textContent = name; b.onclick = fn; vbox.appendChild(b); });
const help = document.getElementById('help');
const toggleHelp = () => help.classList.toggle('show');
help.addEventListener('click', toggleHelp);
buildDock({ hooks, onHelp: toggleHelp });

// ---------- данные ----------
let fresh = false;
const loads = () => {
  const d = presetDensities(preset());
  const S0w = d.m[0] / 1000 / d.porosity;
  let vo = 0; for (let c = 1; c < 5; c++) vo += d.m[c] / 900;
  sample.uniforms.uWaterLoad.value = S0w;
  sample.uniforms.uOilLoad.value = vo / d.porosity;
};
loads();
onChange((what) => {
  if (what === 'snap') fresh = true;
  if (what === 'reset') { loads(); drawScaleLabel(); }
  // перерисовываются только панели, зависящие от изменения
  const deps = { cfg: ['control', 'instr', 'model', 'graph', 'wrist'], speed: ['control', 'wrist'], run: ['control', 'guide', 'wrist'], runs: ['graph'], reset: Object.keys(panels), replay: ['control', 'instr', 'graph', 'wrist'] };
  if (what === 'replay') { replayShown = undefined; fresh = true; }
  for (const k of deps[what] ?? []) if (panels[k]) panels[k].dirty = true;
  if (what === 'snap' && !state.running) ['control', 'instr', 'graph', 'model'].forEach((k) => { if (panels[k]) panels[k].dirty = true; });
  if (what === 'run' && !state.running) setTimeout(() => Object.values(panels).forEach((p) => { p.dirty = true; }), 300);
});
initWorker();
// панели рисуются на canvas — перерисовать, когда загрузится шрифт Inter
Promise.all(['500', '600', '700'].map((w) => document.fonts?.load(`${w} 24px Inter`, 'Аа°₀'))).catch(() => {});
document.fonts?.ready.then(() => Object.values(panels).forEach((p) => { p.dirty = true; }));

// ---------- режимы входа ----------
let entering = false;
let pendingRecenter = 0;
// «К столу»: пользователь перед установкой, панели — на свои места вокруг
function toBench() {
  if (!interaction.recenter()) return false;
  layoutPanels();
  return true;
}
async function enter(mode) {
  if (!navigator.xr || entering || renderer.xr.isPresenting) return;
  entering = true;
  let session;
  try {
    session = await navigator.xr.requestSession(mode, {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['hand-tracking', 'layers'],
    });
  } catch (e) {
    console.warn('XR session failed', e);
    showNote(`Не удалось войти (${mode}): ${e.name}: ${e.message}`, false);
    const err = document.getElementById('splash-err');
    err.textContent = `Не удалось войти: ${e.message}. Нажмите ещё раз.`;
    err.hidden = false;
    entering = false;
    return;
  }
  entering = false;
  sound.start();
  document.body.classList.add('in-xr');
  panels.console.mesh.visible = true;
  showHelp(true);
  const ar = mode === 'immersive-ar';
  room.visible = !ar;
  scene.background = ar ? null : bg;
  await renderer.xr.setSession(session);
  renderer.xr.setFoveation(1);
  dolly.position.set(0, 0, 0);
  dolly.rotation.set(0, 0, 0);
  camera.position.set(0, 0, 0);
  pendingRecenter = 90; // как только придёт поза головы — к столу
  // системная перецентровка Quest (долгое нажатие кнопки Meta)
  renderer.xr.getReferenceSpace()?.addEventListener('reset', () => { pendingRecenter = 90; });
  session.addEventListener('end', () => {
    document.body.classList.remove('in-xr');
    panels.console.mesh.visible = false;
    showHelp(false);
    room.visible = true;
    scene.background = bg;
    dolly.position.set(0, 0, 0);
    dolly.rotation.set(0, 0, 0);
    camera.quaternion.identity();
    interaction.snapReady = true;
    camera.position.set(0, 1.62, 0.45);
    controls.update();
  });
}
const ui = document.getElementById('xr');
let note;
// fade — скрыть через 5 с (на ПК); иначе подсказка остаётся, чтобы в очках была видна причина
function showNote(text, fade) {
  note?.remove();
  note = document.createElement('div');
  note.className = 'note';
  note.textContent = text;
  ui.appendChild(note);
  if (fade) setTimeout(() => { note.style.transition = 'opacity .6s'; note.style.opacity = '0'; setTimeout(() => note.remove(), 700); }, 5000);
}
async function setupButtons() {
  const vr = await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false);
  const ar = await navigator.xr?.isSessionSupported('immersive-ar').catch(() => false);
  const mk = (label, cls, fn) => { const b = document.createElement('button'); b.textContent = label; b.className = cls; b.onclick = fn; ui.appendChild(b); return b; };
  if (vr) mk('Войти в VR', 'primary', () => enter('immersive-vr'));
  if (ar) mk('Смешанная реальность (MR)', '', () => enter('immersive-ar'));
  if (!vr && !ar) {
    const headset = /OculusBrowser|Quest/i.test(navigator.userAgent);
    if (navigator.xr) {
      // isSessionSupported может ответить false (например, при самоподписанном сертификате) — даём попробовать вручную
      mk('Попробовать войти в VR', 'primary', () => enter('immersive-vr'));
      if (headset) mk('Попробовать MR', '', () => enter('immersive-ar'));
    }
    const why = !window.isSecureContext ? 'страница не считается защищённой (нужен HTTPS)'
      : !navigator.xr ? 'в браузере нет WebXR (navigator.xr отсутствует)'
      : 'браузер ответил, что VR-сессия не поддерживается';
    showNote(`VR недоступен: ${why}. Режим ПК (мышь).`, !headset);
  }
}
setupButtons();

// ---------- заставка в очках: вся страница — кнопка входа в VR ----------
// ?quest=1 добавляет офлайн-APK; в Quest Browser без APK определяем по user agent
const HEADSET = new URLSearchParams(location.search).has('quest') || /OculusBrowser|Quest/i.test(navigator.userAgent);
if (HEADSET) {
  document.body.classList.add('headset');
  const splash = document.getElementById('splash');
  splash.addEventListener('click', () => enter('immersive-vr'));
  document.getElementById('splash-pc').addEventListener('click', (e) => { e.stopPropagation(); document.body.classList.add('pc-mode'); });
  const arBtn = document.getElementById('splash-ar');
  arBtn.addEventListener('click', (e) => { e.stopPropagation(); enter('immersive-ar'); });
  navigator.xr?.isSessionSupported('immersive-ar').then((ok) => { arBtn.hidden = !ok; }).catch(() => {});
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------- цикл ----------
const clock = new THREE.Timer();
let tDisp = 0, tLab = 0, panelRR = 0;
let replayShown; // какой кадр сейчас в 3D-текстуре

renderer.setAnimationLoop(() => {
  clock.update();
  const dt = Math.min(0.05, clock.getDelta());
  const now = performance.now();
  if (!renderer.xr.isPresenting) {
    if (tween.t < 1) {
      tween.t = Math.min(1, tween.t + dt / 0.7);
      const e = tween.t < 0.5 ? 2 * tween.t * tween.t : 1 - (-2 * tween.t + 2) ** 2 / 2;
      camera.position.lerpVectors(tween.p0, tween.p1, e);
      controls.target.lerpVectors(tween.q0, tween.q1, e);
    }
    controls.update();
  }
  if (pendingRecenter > 0 && renderer.xr.isPresenting) pendingRecenter = toBench() ? 0 : pendingRecenter - 1;
  interaction.update(dt);

  const s = state.snap;
  const rf = replayFrame();
  if (rf) {
    if (replayShown !== rf) { replayShown = rf; sample.setData(rf.tex, rf.N); }
  } else if (fresh && s) {
    fresh = false;
    sample.setData(s.tex, s.N);
    effects.setSnapshot(s);
  }
  for (const p of probes) p.read(rf ?? s, state);
  sceneControls.update();
  if (!window.__lab?.forceWrist) updateWrist(panels.wrist, interaction, renderer.xr.isPresenting); // forceWrist — отладка на ПК
  sample.uniforms.uTmax.value = Math.max(state.cfg.Tf, 100);
  sample.uniforms.uTamb.value = state.cfg.Tamb;

  effects.update(dt, state);
  apparatus.update(state, s);
  sound.update(state);

  if (now - tDisp > 250) {
    tDisp = now;
    apparatus.drawDisplays(state, s);
    const cam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    probes.forEach((p) => p.drawLabel(cam));
  }
  if (now - tLab > 500) {
    tLab = now;
    if (labTick() && guide) guide.dirty = true;
  }
  // не более двух загрузок текстур панелей за кадр, по кругу
  const plist = Object.values(panels);
  let budget = 2;
  for (let k = 0; k < plist.length; k++) {
    const p = plist[(panelRR + k) % plist.length];
    if (!p.mesh.visible) continue;
    if (p.update(now, budget > 0)) budget--;
  }
  panelRR = (panelRR + 1) % plist.length;

  renderer.render(scene, camera);
});

// для отладки из консоли
window.__lab = { state, actions, scene, renderer, sample, effects, probes, panels, camera, controls, interaction, sceneControls, summonPanels };
