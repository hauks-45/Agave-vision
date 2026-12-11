import { analyzeHairScan, resolveSixAngles } from './ai-model.js';
import { generateSamplePreset } from './sample-scans.js';
import { CranialTwin3D, CRANIAL_ZONES, METRIC_CAMERA_TOUR } from './head-3d.js';

const ANGLES = ['front', 'leftTemple', 'rightTemple', 'top', 'crown', 'back'];
const ANGLE_LABELS = {
  front: 'Hairline',
  leftTemple: 'L-Temple',
  rightTemple: 'R-Temple',
  top: 'Part-Line',
  crown: 'Vertex',
  back: 'Occipital',
};

const ZONE_TO_DEFAULT_METRIC = {
  front: 'hairlossStage',
  leftTemple: 'recessionRisk',
  rightTemple: 'hairLossSeverity',
  top: 'scalpHealth',
  crown: 'countVertex',
  back: 'countOccipital',
};

const METRIC_INFO = {
  hairlossStage: {
    title: 'Hairloss Stage',
    body: 'Estimated Norwood-Hamilton / pattern progression stage (Stages 1–7) derived by comparing anterior M-contour geometry, bilateral temple depth, and vertex density against your occipital donor reserve.',
  },
  recessionRisk: {
    title: 'Risk of Recession',
    body: 'Probability score (0–100%) reflecting frontotemporal miniaturization and vertex-to-donor follicular drop across your exposure-normalized 360° scan.',
  },
  hairLossSeverity: {
    title: 'Hair Loss & Bilateral Symmetry',
    body: 'Evaluates overall thinning severity alongside left-versus-right temple follicular asymmetry—early androgenic recession frequently leads on one temple by 5–12 units/cm².',
  },
  scalpHairCounts: {
    title: 'Regional Scalp Hair Counts (per cm²)',
    body: 'Estimated follicular unit density across Frontal hairline, Occipital permanent donor zone, and Vertex swirl. Click any zone to orbit your 3D Cranial Twin directly to that anatomical region.',
  },
  scalpHealth: {
    title: 'Scalp Health Score',
    body: 'Composite 0–100 index combining superior part-line epidermal clarity, micro-flake absence, and exposure-compensated follicular spacing.',
  },
  splitEnds: {
    title: 'Split Ends',
    body: 'Evaluates high-frequency fraying and structural noise along outer strand perimeters across posterior and lateral views.',
  },
  breakage: {
    title: 'Breakage',
    body: 'Measures mid-shaft discontinuity and uneven length variance across bilateral temporal and occipital views.',
  },
  frizz: {
    title: 'Frizz',
    body: 'Quantifies stray strand dispersion and local directional entropy relative to cuticle smoothness.',
  },
  dandruff: {
    title: 'Dandruff',
    body: 'Detects high-contrast micro-flakes along the superior part-line and crown using high-pass luminance filtering.',
  },
  density: {
    title: 'Global Hair Density',
    body: 'Weighted 360° percentage of follicular coverage across all six cranial regions.',
  },
  hairType: {
    title: 'Hair Type',
    body: 'Classifies natural 3D strand curvature (Straight, Wavy, Curly, Coily) from directional gradient entropy and renders matching wave geometry in 3D Strands mode.',
  },
  texture: {
    title: 'Strand Texture',
    body: 'Estimates individual shaft caliber (Fine, Medium, Coarse) from Sobel edge gradient magnitude.',
  },
  porosity: {
    title: 'Porosity',
    body: 'Inferred from cuticle specular reflectance and frizz dispersion—indicating how readily your hair absorbs and loses moisture.',
  },
  volume: {
    title: 'Volume',
    body: 'Assesses root lift and canopy fullness by combining 6-zone density, strand curvature, and crown silhouette.',
  },
  shine: {
    title: 'Specular Shine',
    body: 'Measures anisotropic light reflection across aligned hair cuticles (0–100%), driving the Kajiya-Kay specular shader on your 3D twin.',
  },
};

const STORAGE_HISTORY_KEY = 'agave_scan_history_v2';
const STORAGE_SETTINGS_KEY = 'agave_ai_settings_v2';

const state = {
  photos: {
    front: null,
    leftTemple: null,
    rightTemple: null,
    top: null,
    crown: null,
    back: null,
  },
  resolvedPhotos: null,
  settings: loadSettings(),
  currentReport: null,
  activeMetricKey: 'hairlossStage',
  activeCameraAngle: null,
  cameraStream: null,
  twin3d: null,
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return { mode: 'local', apiKey: '' };
}

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(state.settings));
  } catch (_) {}
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (_) {
    return [];
  }
}

function saveHistory(items) {
  try {
    localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(items.slice(0, 12)));
  } catch (_) {}
}

// ============================================================================
// DOM References
// ============================================================================
const siteHeader = document.getElementById('siteHeader');
const headerEngineLabel = document.getElementById('headerEngineLabel');
const heroSampleBtn = document.getElementById('heroSampleBtn');
const captureReadinessPill = document.getElementById('captureReadinessPill');
const runAnalysisBtn = document.getElementById('runAnalysisBtn');
const clearPhotosBtn = document.getElementById('clearPhotosBtn');
const engineStatusText = document.getElementById('engineStatusText');
const scanningState = document.getElementById('scanningState');
const scanningStepTitle = document.getElementById('scanningStepTitle');
const scanProgressFill = document.getElementById('scanProgressFill');
const scanTelemetry = document.getElementById('scanTelemetry');
const dashboard = document.getElementById('dashboard');
const dashboardThumbStrip = document.getElementById('dashboardThumbStrip');
const reportTimestamp = document.getElementById('reportTimestamp');
const modelBadge = document.getElementById('modelBadge');
const historyList = document.getElementById('historyList');
const clearHistoryBtn = document.getElementById('clearHistoryBtn');

// 3D Cranial Stage DOM
const cranialCanvas = document.getElementById('cranialCanvas');
const spatialPinsLayer = document.getElementById('spatialPinsLayer');
const hudZoneCode = document.getElementById('hudZoneCode');
const hudAngleThumb = document.getElementById('hudAngleThumb');
const hudMetricTitle = document.getElementById('hudMetricTitle');
const hudMetricValue = document.getElementById('hudMetricValue');
const hudMetricDelta = document.getElementById('hudMetricDelta');
const hudMetricSubtitle = document.getElementById('hudMetricSubtitle');
const prevMetricBtn = document.getElementById('prevMetricBtn');
const nextMetricBtn = document.getElementById('nextMetricBtn');
const autoTourBtn = document.getElementById('autoTourBtn');
const autoTourLabel = document.getElementById('autoTourLabel');
const timeSimReadout = document.getElementById('timeSimReadout');

// Modals
const infoModal = document.getElementById('infoModal');
const infoModalTitle = document.getElementById('infoModalTitle');
const infoModalBody = document.getElementById('infoModalBody');
const closeInfoModal = document.getElementById('closeInfoModal');

const cameraModal = document.getElementById('cameraModal');
const cameraModalTitle = document.getElementById('cameraModalTitle');
const cameraVideo = document.getElementById('cameraVideo');
const closeCameraModal = document.getElementById('closeCameraModal');
const cancelCameraBtn = document.getElementById('cancelCameraBtn');
const snapPhotoBtn = document.getElementById('snapPhotoBtn');

const settingsModal = document.getElementById('settingsModal');
const openModelSettingsBtn = document.getElementById('openModelSettingsBtn');
const closeSettingsModal = document.getElementById('closeSettingsModal');
const saveSettingsBtn = document.getElementById('saveSettingsBtn');
const apiKeyGroup = document.getElementById('apiKeyGroup');
const geminiApiKeyInput = document.getElementById('geminiApiKeyInput');

// ============================================================================
// 6-Angle Upload, Drag-and-Drop & Readiness Check
// ============================================================================
function hasMinimumCoreAngles() {
  const hasFront = Boolean(state.photos.front);
  const hasTemple = Boolean(state.photos.leftTemple || state.photos.rightTemple);
  const hasCrown = Boolean(state.photos.crown || state.photos.top);
  const hasBack = Boolean(state.photos.back);
  return hasFront && hasTemple && hasCrown && hasBack;
}

function updateReadinessUI() {
  const count = ANGLES.filter((a) => Boolean(state.photos[a])).length;
  const ready = hasMinimumCoreAngles();
  runAnalysisBtn.disabled = !ready;

  if (count === 6) {
    captureReadinessPill.textContent = '6 / 6 Angles · Full 360° Spatial Lock';
    captureReadinessPill.classList.add('ready');
  } else if (ready) {
    captureReadinessPill.textContent = `${count} / 6 Angles · Core 3D Lock Ready`;
    captureReadinessPill.classList.add('ready');
  } else {
    captureReadinessPill.textContent = `${count} / 6 Angles · Need 4 Core Views`;
    captureReadinessPill.classList.remove('ready');
  }
}

function setAnglePhoto(angle, dataUrl) {
  state.photos[angle] = dataUrl;
  const card = document.querySelector(`.angle-card[data-angle="${angle}"]`);
  if (!card) return;

  const img = card.querySelector('.angle-img');
  const placeholder = card.querySelector('.angle-placeholder');
  const removeBtn = card.querySelector('.angle-remove');

  if (dataUrl) {
    img.src = dataUrl;
    img.hidden = false;
    placeholder.hidden = true;
    removeBtn.hidden = false;
  } else {
    img.src = '';
    img.hidden = true;
    placeholder.hidden = false;
    removeBtn.hidden = true;
  }

  updateReadinessUI();
}

function handleFileUpload(angle, file) {
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = () => setAnglePhoto(angle, reader.result);
  reader.readAsDataURL(file);
}

function loadPreset(presetId, autoRun = false) {
  document.querySelectorAll('.preset-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === presetId);
  });

  const samplePhotos = generateSamplePreset(presetId);
  ANGLES.forEach((angle) => setAnglePhoto(angle, samplePhotos[angle]));

  if (autoRun) {
    runAnalysis();
  }
}

function clearAllPhotos() {
  ANGLES.forEach((angle) => setAnglePhoto(angle, null));
  document.querySelectorAll('.preset-pill').forEach((btn) => btn.classList.remove('active'));
}

ANGLES.forEach((angle) => {
  const card = document.querySelector(`.angle-card[data-angle="${angle}"]`);
  if (!card) return;
  const fileInput = card.querySelector('.angle-file-input');
  const dropzone = card.querySelector('.angle-preview');
  const removeBtn = card.querySelector('.angle-remove');

  fileInput.addEventListener('change', (e) => {
    if (e.target.files?.[0]) {
      handleFileUpload(angle, e.target.files[0]);
      e.target.value = '';
    }
  });

  dropzone.addEventListener('click', (e) => {
    if (e.target === removeBtn) return;
    fileInput.click();
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    card.classList.add('drag-over');
  });

  dropzone.addEventListener('dragleave', () => card.classList.remove('drag-over'));

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    card.classList.remove('drag-over');
    if (e.dataTransfer.files?.[0]) {
      handleFileUpload(angle, e.dataTransfer.files[0]);
    }
  });

  removeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setAnglePhoto(angle, null);
  });
});

document.querySelectorAll('.preset-pill').forEach((btn) => {
  btn.addEventListener('click', () => loadPreset(btn.dataset.preset, false));
});

heroSampleBtn.addEventListener('click', () => loadPreset('early-recession', true));
clearPhotosBtn.addEventListener('click', clearAllPhotos);
runAnalysisBtn.addEventListener('click', runAnalysis);

// ============================================================================
// Camera Capture Flow
// ============================================================================
async function openCameraForAngle(angle) {
  state.activeCameraAngle = angle;
  cameraModalTitle.textContent = `Capture · ${ANGLE_LABELS[angle]}`;
  cameraModal.hidden = false;

  try {
    state.cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } },
      audio: false,
    });
    cameraVideo.srcObject = state.cameraStream;
  } catch (_) {
    closeCamera();
    alert('Camera access is unavailable or was denied. You can upload a photo instead.');
  }
}

function closeCamera() {
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach((t) => t.stop());
    state.cameraStream = null;
  }
  cameraVideo.srcObject = null;
  cameraModal.hidden = true;
}

snapPhotoBtn.addEventListener('click', () => {
  if (!cameraVideo.videoWidth) return;
  const canvas = document.createElement('canvas');
  const size = Math.min(cameraVideo.videoWidth, cameraVideo.videoHeight);
  canvas.width = 480;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  const sx = (cameraVideo.videoWidth - size) / 2;
  const sy = (cameraVideo.videoHeight - size) / 2;
  ctx.drawImage(cameraVideo, sx, sy, size, size, 0, 0, 480, 480);
  if (state.activeCameraAngle) {
    setAnglePhoto(state.activeCameraAngle, canvas.toDataURL('image/jpeg', 0.9));
  }
  closeCamera();
});

document.querySelectorAll('.camera-trigger').forEach((btn) => {
  btn.addEventListener('click', () => openCameraForAngle(btn.dataset.angle));
});
closeCameraModal.addEventListener('click', closeCamera);
cancelCameraBtn.addEventListener('click', closeCamera);

// ============================================================================
// 3D Cranial Twin Initialization & Metric Choreography
// ============================================================================
function ensureCranialTwin() {
  if (!state.twin3d) {
    state.twin3d = new CranialTwin3D({
      canvas: cranialCanvas,
      pinsLayer: spatialPinsLayer,
      onZoneSelect: (zoneId) => {
        syncAutoTourButton(false);
        const metricKey = ZONE_TO_DEFAULT_METRIC[zoneId] || 'hairlossStage';
        selectMetricFocus(metricKey, false);
      },
    });
  }
  return state.twin3d;
}

function selectMetricFocus(metricKey, pan3D = true) {
  if (!state.currentReport) return;
  const twin = ensureCranialTwin();

  const step = pan3D
    ? twin.focusMetric(metricKey)
    : METRIC_CAMERA_TOUR.find((m) => m.key === metricKey) || METRIC_CAMERA_TOUR[0];

  state.activeMetricKey = step.key;

  // Highlight active metric card / count button
  document.querySelectorAll('[data-focus-metric]').forEach((el) => {
    el.classList.toggle('is-focused', el.dataset.focusMetric === step.key);
  });

  // Highlight active angle thumbnail in top strip
  dashboardThumbStrip.querySelectorAll('.thumb-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.angle === step.zone);
  });

  // Update 3D Spatial HUD Callout
  const zoneMeta = CRANIAL_ZONES[step.zone] || CRANIAL_ZONES.front;
  hudZoneCode.textContent = zoneMeta.code;
  hudMetricTitle.textContent = step.title;
  hudMetricValue.textContent = step.getValue(state.currentReport);
  hudMetricDelta.textContent = step.getDelta(state.currentReport);
  hudMetricSubtitle.textContent = step.subtitle;

  const thumbSrc = state.resolvedPhotos?.[step.zone];
  if (thumbSrc) {
    hudAngleThumb.src = thumbSrc;
    hudAngleThumb.hidden = false;
  } else {
    hudAngleThumb.hidden = true;
  }
}

function stepMetricTour(dir) {
  if (!state.currentReport) return;
  ensureCranialTwin().stopAutoTour();
  syncAutoTourButton(false);
  const idx = METRIC_CAMERA_TOUR.findIndex((m) => m.key === state.activeMetricKey);
  const nextIdx = (idx + dir + METRIC_CAMERA_TOUR.length) % METRIC_CAMERA_TOUR.length;
  selectMetricFocus(METRIC_CAMERA_TOUR[nextIdx].key, true);
}

function syncAutoTourButton(isPlaying) {
  autoTourBtn.classList.toggle('playing', isPlaying);
  autoTourLabel.textContent = isPlaying ? 'Pause 3D Tour' : 'Guided 3D Tour';
}

prevMetricBtn.addEventListener('click', () => stepMetricTour(-1));
nextMetricBtn.addEventListener('click', () => stepMetricTour(1));

autoTourBtn.addEventListener('click', () => {
  const twin = ensureCranialTwin();
  if (twin.autoTourTimer) {
    twin.stopAutoTour();
    syncAutoTourButton(false);
  } else {
    syncAutoTourButton(true);
    twin.startAutoTour((step) => selectMetricFocus(step.key, false));
  }
});

// Render Mode Switcher (3D Strands | Topography | Photo UV)
document.querySelectorAll('[data-render-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-render-mode]').forEach((b) => b.classList.toggle('active', b === btn));
    ensureCranialTwin().setRenderMode(btn.dataset.renderMode);
  });
});

// 3D Follicular Time-Horizon Simulator
const TIME_SIM_LABELS = {
  '-1': 'Projected +18m Untreated',
  '0': 'Scanned Baseline',
  '1': 'Projected +18m Protocol',
};

document.querySelectorAll('[data-time-sim]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-time-sim]').forEach((b) => b.classList.toggle('active', b === btn));
    const simVal = btn.dataset.timeSim;
    timeSimReadout.textContent = TIME_SIM_LABELS[simVal] || 'Scanned Baseline';
    ensureCranialTwin().setTimeSimulation(Number(simVal));
  });
});

// Clicking ANY metric card or regional count button pans the 3D head!
document.querySelectorAll('[data-focus-metric]').forEach((card) => {
  card.addEventListener('click', (e) => {
    if (e.target.closest('.info-btn')) return;
    e.stopPropagation();
    ensureCranialTwin().stopAutoTour();
    syncAutoTourButton(false);
    selectMetricFocus(card.dataset.focusMetric, true);
  });
});

// ============================================================================
// Analysis Execution & Scanning Pipeline
// ============================================================================
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runAnalysis() {
  if (!hasMinimumCoreAngles()) return;

  if (state.twin3d) {
    state.twin3d.stopAutoTour();
    syncAutoTourButton(false);
  }

  dashboard.hidden = true;
  scanningState.hidden = false;
  scanningState.scrollIntoView({ behavior: 'smooth', block: 'center' });

  const steps = [
    { pct: 25, title: 'Normalizing ambient exposure…', detail: 'Eliminating harsh shadow bias across frontal, bilateral temples & vertex' },
    { pct: 58, title: 'Extracting 6-zone follicular density…', detail: 'Computing Sobel wave entropy, cuticle shine & temple symmetry' },
    { pct: 86, title: 'Synthesizing 3D Cranial Twin…', detail: 'Projecting M-line topography and GPU strand vectors' },
  ];

  const { resolved } = resolveSixAngles(state.photos);
  state.resolvedPhotos = resolved;

  const analysisPromise = analyzeHairScan({ ...state.photos }, state.settings);

  for (const step of steps) {
    scanningStepTitle.textContent = step.title;
    scanTelemetry.textContent = step.detail;
    scanProgressFill.style.width = `${step.pct}%`;
    await sleep(390);
  }

  const report = await analysisPromise;
  scanProgressFill.style.width = '100%';
  scanningStepTitle.textContent = '3D Cranial Twin ready';
  await sleep(220);

  scanningState.hidden = true;
  state.currentReport = report;

  // Reveal dashboard FIRST so WebGL canvas measures real non-zero dimensions
  dashboard.hidden = false;
  renderDashboard(report, resolved);

  const twin = ensureCranialTwin();
  await twin.setScanData(report, resolved);
  selectMetricFocus('hairlossStage', true);

  persistScanToHistory(report);
  renderHistory();

  dashboard.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ============================================================================
// Dashboard Rendering
// ============================================================================
function severityBarMeta(label, invertGood = false) {
  const map = {
    None: { pct: invertGood ? 92 : 12, tone: 'sage' },
    Minimal: { pct: invertGood ? 76 : 28, tone: 'sage' },
    Fading: { pct: 40, tone: 'coral' },
    Mild: { pct: 48, tone: 'amber' },
    Moderate: { pct: 72, tone: 'amber' },
    High: { pct: 88, tone: 'coral' },
    Active: { pct: 86, tone: 'coral' },
    Advanced: { pct: 90, tone: 'coral' },
  };
  return map[label] || { pct: 55, tone: 'slate' };
}

function setBar(elId, pct, tone) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.className = `metric-bar-fill tone-${tone}`;
  el.style.width = `${Math.max(8, Math.min(100, pct))}%`;
}

function renderDashboard(report, photos) {
  const dt = new Date(report.timestamp);
  reportTimestamp.textContent = `Analyzed ${dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} at ${dt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} · Exposure Confidence ${report.lightingConfidence || 94}%`;
  modelBadge.textContent = report.engine;

  if (photos) {
    dashboardThumbStrip.innerHTML = ANGLES.map((angle) => `
      <button type="button" class="thumb-item" data-angle="${angle}" title="Orbit 3D head to ${ANGLE_LABELS[angle]}">
        <img src="${photos[angle]}" alt="${ANGLE_LABELS[angle]}" />
        <span>${ANGLE_LABELS[angle]}</span>
      </button>
    `).join('');

    dashboardThumbStrip.querySelectorAll('.thumb-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const angle = btn.dataset.angle;
        ensureCranialTwin().stopAutoTour();
        syncAutoTourButton(false);
        selectMetricFocus(ZONE_TO_DEFAULT_METRIC[angle] || 'hairlossStage', true);
      });
    });
  } else {
    dashboardThumbStrip.innerHTML = '';
  }

  // Pillar 1: Recession & Counts
  const { recession } = report;
  document.getElementById('valHairLossType').textContent = recession.hairLossType;
  document.getElementById('valStageLabel').textContent = `Stage ${recession.stage}`;

  const needleDeg = -72 + ((Math.min(7, Math.max(1, recession.stage)) - 1) / 6) * 144;
  document.getElementById('stageNeedleGroup').setAttribute('transform', `rotate(${needleDeg} 100 96)`);

  document.getElementById('valRecessionRisk').textContent = `${recession.recessionRiskPct}%`;
  const recTone = recession.recessionRiskPct < 35 ? 'sage' : recession.recessionRiskPct < 75 ? 'amber' : 'coral';
  setBar('barRecessionRisk', recession.recessionRiskPct, recTone);

  document.getElementById('valHairLossSeverity').textContent = recession.hairLossSeverity;
  const asym = recession.asymmetry;
  document.getElementById('valAsymmetryTag').textContent =
    asym && asym.delta > 3 ? `${asym.leadingSide} -${asym.delta}/cm²` : 'Symmetric';

  const lossMeta = severityBarMeta(recession.hairLossSeverity, false);
  setBar('barHairLossSeverity', lossMeta.pct, lossMeta.tone);

  document.getElementById('valCountFrontal').textContent = recession.counts.frontal;
  document.getElementById('valCountOccipital').textContent = recession.counts.occipital;
  document.getElementById('valCountVertex').textContent = recession.counts.vertex;

  // Pillar 2: Scalp & Strand Health
  const { health } = report;
  document.getElementById('valScalpHealth').textContent = health.scalpHealthScore;
  setBar('barScalpHealth', health.scalpHealthScore, health.scalpHealthScore >= 75 ? 'sage' : health.scalpHealthScore >= 58 ? 'amber' : 'coral');

  document.getElementById('valSplitEnds').textContent = health.splitEnds;
  const splitMeta = severityBarMeta(health.splitEnds, true);
  setBar('barSplitEnds', splitMeta.pct, splitMeta.tone);

  document.getElementById('valBreakage').textContent = health.breakage;
  const breakMeta = severityBarMeta(health.breakage, true);
  setBar('barBreakage', breakMeta.pct, breakMeta.tone);

  document.getElementById('valFrizz').textContent = health.frizz;
  const frizzMeta = severityBarMeta(health.frizz, false);
  setBar('barFrizz', Math.max(25, frizzMeta.pct), frizzMeta.tone);

  document.getElementById('valDandruff').textContent = health.dandruff;
  const dandruffMeta = severityBarMeta(health.dandruff, false);
  setBar('barDandruff', Math.max(20, dandruffMeta.pct), dandruffMeta.tone);

  // Pillar 3: Unique Attributes
  const { attributes } = report;
  document.getElementById('valDensity').textContent = `${attributes.densityPct}%`;
  setBar('barDensity', attributes.densityPct, attributes.densityPct >= 70 ? 'sage' : attributes.densityPct >= 52 ? 'amber' : 'coral');

  document.getElementById('valHairType').textContent = attributes.hairType;
  setBar('barHairType', { Straight: 28, Wavy: 54, Curly: 76, Coily: 92 }[attributes.hairType] || 50, 'slate');

  document.getElementById('valTexture').textContent = attributes.texture;
  setBar('barTexture', { Fine: 32, Medium: 62, Coarse: 86 }[attributes.texture] || 55, 'slate');

  document.getElementById('valPorosity').textContent = attributes.porosity;
  setBar('barPorosity', { Low: 32, Medium: 58, High: 84 }[attributes.porosity] || 55, 'slate');

  document.getElementById('valVolume').textContent = attributes.volume;
  const volMeta = {
    Flat: { pct: 34, tone: 'coral' },
    Balanced: { pct: 68, tone: 'sage' },
    Full: { pct: 90, tone: 'sage' },
  }[attributes.volume] || { pct: 55, tone: 'slate' };
  setBar('barVolume', volMeta.pct, volMeta.tone);

  document.getElementById('valShine').textContent = `${attributes.shinePct}%`;
  setBar('barShine', attributes.shinePct, attributes.shinePct >= 75 ? 'sage' : 'amber');

  // Pillar 4: AI Synthesis
  document.getElementById('aiSummaryHeadline').textContent = report.synthesis.headline;
  document.getElementById('aiSummaryBody').textContent = report.synthesis.body;

  document.getElementById('factorBars').innerHTML = (report.cvSignals || []).map((sig) => `
    <div class="factor-row">
      <div class="factor-row-head">
        <span>${sig.label}</span>
        <span>${sig.value}%</span>
      </div>
      <div class="metric-bar">
        <div class="metric-bar-fill tone-${sig.tone}" style="width: ${sig.value}%"></div>
      </div>
    </div>
  `).join('');

  document.getElementById('protocolList').innerHTML = (report.synthesis.protocol || []).map((item) => `
    <li><strong>${item.title}:</strong> ${item.detail}</li>
  `).join('');
}

// Pillar Filter Tabs (also pan 3D head to representative region when switching pillar!)
const TAB_DEFAULT_METRIC = {
  all: 'hairlossStage',
  recession: 'recessionRisk',
  health: 'scalpHealth',
  attributes: 'shine',
  insights: 'countVertex',
};

document.querySelectorAll('.pillar-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const selected = tab.dataset.tab;
    document.querySelectorAll('.pillar-tab').forEach((t) => {
      t.classList.toggle('active', t === tab);
      t.setAttribute('aria-selected', String(t === tab));
    });

    document.querySelectorAll('.pillar-block').forEach((block) => {
      block.hidden = selected !== 'all' && block.dataset.pillar !== selected;
    });

    if (state.currentReport && TAB_DEFAULT_METRIC[selected]) {
      selectMetricFocus(TAB_DEFAULT_METRIC[selected], true);
    }
  });
});

// ============================================================================
// Longitudinal History Persistence
// ============================================================================
function persistScanToHistory(report) {
  const history = loadHistory();
  history.unshift(report);
  saveHistory(history);
}

function renderHistory() {
  const history = loadHistory();
  if (!history.length) {
    historyList.innerHTML = '<div class="history-empty">No scans saved yet. Generate a 3D Cranial Twin above to begin longitudinal tracking.</div>';
    return;
  }

  historyList.innerHTML = history.map((item, idx) => {
    const dt = new Date(item.timestamp);
    const dateStr = dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    return `
      <div class="history-row" data-history-index="${idx}">
        <div>
          <strong>${dateStr}</strong>
          <div style="font-size:0.75rem;color:var(--text-muted);margin-top:2px;">${item.engine}</div>
        </div>
        <div class="history-metrics">
          <span>Stage <strong>${item.recession.stage}</strong></span>
          <span>Density <strong>${item.attributes.densityPct}%</strong></span>
          <span>Vertex <strong>${item.recession.counts.vertex}/cm²</strong></span>
          <span>Scalp <strong>${item.health.scalpHealthScore}</strong></span>
        </div>
      </div>
    `;
  }).join('');

  historyList.querySelectorAll('.history-row').forEach((row) => {
    row.addEventListener('click', async () => {
      const item = loadHistory()[Number(row.dataset.historyIndex)];
      if (!item) return;
      state.currentReport = item;
      state.resolvedPhotos = null;
      dashboard.hidden = false;
      renderDashboard(item, null);
      const twin = ensureCranialTwin();
      await twin.setScanData(item, null);
      selectMetricFocus('hairlossStage', true);
      dashboard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

clearHistoryBtn.addEventListener('click', () => {
  saveHistory([]);
  renderHistory();
});

// ============================================================================
// Metric Info & Engine Settings Modals
// ============================================================================
document.querySelectorAll('.info-btn').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const info = METRIC_INFO[btn.dataset.info];
    if (!info) return;
    infoModalTitle.textContent = info.title;
    infoModalBody.textContent = info.body;
    infoModal.hidden = false;
  });
});

closeInfoModal.addEventListener('click', () => (infoModal.hidden = true));
infoModal.addEventListener('click', (e) => {
  if (e.target === infoModal) infoModal.hidden = true;
});

function syncEngineStatusUI() {
  if (state.settings.mode === 'gemini') {
    engineStatusText.textContent = 'Gemini 2.5 Flash Vision + 6-Zone Spatial CV Active';
    headerEngineLabel.textContent = 'Gemini + Spatial CV';
  } else {
    engineStatusText.textContent = 'Āgave Spatial Vision v3 · Exposure-Normalized CV Ready';
    headerEngineLabel.textContent = 'Spatial CV v3';
  }
}

openModelSettingsBtn.addEventListener('click', () => {
  document.querySelectorAll('input[name="aiMode"]').forEach((r) => {
    r.checked = r.value === state.settings.mode;
  });
  geminiApiKeyInput.value = state.settings.apiKey || '';
  apiKeyGroup.hidden = state.settings.mode !== 'gemini';
  settingsModal.hidden = false;
});

document.querySelectorAll('input[name="aiMode"]').forEach((r) => {
  r.addEventListener('change', () => {
    apiKeyGroup.hidden = r.value !== 'gemini';
  });
});

saveSettingsBtn.addEventListener('click', () => {
  const checked = document.querySelector('input[name="aiMode"]:checked');
  state.settings.mode = checked ? checked.value : 'local';
  state.settings.apiKey = geminiApiKeyInput.value.trim();
  saveSettings();
  syncEngineStatusUI();
  settingsModal.hidden = true;
});

closeSettingsModal.addEventListener('click', () => (settingsModal.hidden = true));
settingsModal.addEventListener('click', (e) => {
  if (e.target === settingsModal) settingsModal.hidden = true;
});

window.addEventListener('scroll', () => {
  siteHeader.classList.toggle('scrolled', window.scrollY > 24);
}, { passive: true });

// Initial boot
syncEngineStatusUI();
updateReadinessUI();
renderHistory();
