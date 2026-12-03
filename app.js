import { analyzeHairScan } from './ai-model.js';
import { generateSamplePreset } from './sample-scans.js';

const ANGLES = ['crown', 'side', 'back', 'front'];
const ANGLE_LABELS = {
  crown: 'Crown',
  side: 'Temple',
  back: 'Occipital',
  front: 'Hairline',
};

const METRIC_INFO = {
  hairlossStage: {
    title: 'Hairloss Stage',
    body: 'Estimated Norwood-Hamilton / pattern progression stage (Stages 1–7) derived by comparing frontal hairline geometry, temple exposure, and vertex coverage against your occipital donor zone.',
  },
  recessionRisk: {
    title: 'Risk of Recession',
    body: 'Probability score (0–100%) reflecting early frontal-temporal and crown miniaturization signals detected in your four-angle scan.',
  },
  hairLossSeverity: {
    title: 'Hair Loss Severity',
    body: 'Categorical summary (None, Mild, Moderate, Advanced) of overall follicular thinning relative to a healthy occipital baseline.',
  },
  scalpHairCounts: {
    title: 'Scalp Hair Counts (per cm²)',
    body: 'Estimated follicular unit density across three clinical zones: Frontal hairline, Occipital (back donor zone), and Vertex (crown). A large gap between Occipital and Vertex/Frontal is a primary marker of pattern thinning.',
  },
  scalpHealth: {
    title: 'Scalp Health Score',
    body: 'Composite 0–100 index combining scalp clarity (absence of flaking), surface balance, and follicular coverage.',
  },
  splitEnds: {
    title: 'Split Ends',
    body: 'Evaluates high-frequency fraying and structural noise along outer strand perimeters to classify tip integrity.',
  },
  breakage: {
    title: 'Breakage',
    body: 'Measures mid-shaft discontinuity and uneven length variance across lateral and occipital views.',
  },
  frizz: {
    title: 'Frizz',
    body: 'Quantifies stray strand dispersion and local directional entropy relative to cuticle smoothness.',
  },
  dandruff: {
    title: 'Dandruff',
    body: 'Detects high-contrast micro-flakes on dark hair and scalp regions using high-pass luminance filtering.',
  },
  density: {
    title: 'Hair Density',
    body: 'Overall percentage of follicular coverage across the scalp weighted across frontal, occipital, and vertex measurements.',
  },
  hairType: {
    title: 'Hair Type',
    body: 'Classifies natural strand geometry (Straight, Wavy, Curly, Coily) from directional gradient entropy across all four angles.',
  },
  texture: {
    title: 'Strand Texture',
    body: 'Estimates individual shaft caliber (Fine, Medium, Coarse) based on edge gradient magnitude and contrast.',
  },
  porosity: {
    title: 'Porosity',
    body: 'Inferred from cuticle smoothness, specular reflectance, and frizz dispersion—indicating how readily your hair absorbs and retains moisture.',
  },
  volume: {
    title: 'Volume',
    body: 'Assesses root lift and canopy fullness by combining density, strand curvature, and crown silhouette.',
  },
  shine: {
    title: 'Shine',
    body: 'Measures specular light reflection across aligned hair cuticles (0–100%). Higher shine correlates with flatter, healthier cuticles.',
  },
};

const STORAGE_HISTORY_KEY = 'agave_scan_history_v1';
const STORAGE_SETTINGS_KEY = 'agave_ai_settings_v1';

// App state
const state = {
  photos: { crown: null, side: null, back: null, front: null },
  settings: loadSettings(),
  currentReport: null,
  activeCameraAngle: null,
  cameraStream: null,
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
const heroSampleBtn = document.getElementById('heroSampleBtn');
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
// Photo Upload, Drag-and-Drop & Sample Presets
// ============================================================================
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

  updateAnalyzeButtonState();
}

function updateAnalyzeButtonState() {
  const ready = ANGLES.every((a) => Boolean(state.photos[a]));
  runAnalysisBtn.disabled = !ready;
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

// Wire file inputs, dropzones, remove buttons
ANGLES.forEach((angle) => {
  const card = document.querySelector(`.angle-card[data-angle="${angle}"]`);
  const fileInput = card.querySelector('.angle-file-input');
  const dropzone = card.querySelector('.angle-preview');
  const removeBtn = card.querySelector('.angle-remove');

  fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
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

  dropzone.addEventListener('dragleave', () => {
    card.classList.remove('drag-over');
  });

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    card.classList.remove('drag-over');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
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

heroSampleBtn.addEventListener('click', () => {
  loadPreset('early-recession', true);
});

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
  } catch (err) {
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
  const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  if (state.activeCameraAngle) {
    setAnglePhoto(state.activeCameraAngle, dataUrl);
  }
  closeCamera();
});

document.querySelectorAll('.camera-trigger').forEach((btn) => {
  btn.addEventListener('click', () => openCameraForAngle(btn.dataset.angle));
});
closeCameraModal.addEventListener('click', closeCamera);
cancelCameraBtn.addEventListener('click', closeCamera);

// ============================================================================
// Analysis Execution & Scanning Animation
// ============================================================================
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runAnalysis() {
  if (!ANGLES.every((a) => Boolean(state.photos[a]))) return;

  dashboard.hidden = true;
  scanningState.hidden = false;
  scanningState.scrollIntoView({ behavior: 'smooth', block: 'center' });

  const steps = [
    { pct: 24, title: 'Extracting follicular density maps…', detail: 'Measuring frontal, occipital, and vertex hair-to-scalp contrast' },
    { pct: 56, title: 'Evaluating strand geometry & shine…', detail: 'Running directional Sobel gradients and specular reflectance' },
    { pct: 84, title: 'Computing multi-factor clinical model…', detail: 'Synthesizing recession risk, scalp health, and porosity' },
  ];

  // Kick off real analysis concurrently with smooth visual cadence
  const analysisPromise = analyzeHairScan({ ...state.photos }, state.settings);

  for (const step of steps) {
    scanningStepTitle.textContent = step.title;
    scanTelemetry.textContent = step.detail;
    scanProgressFill.style.width = `${step.pct}%`;
    await sleep(420);
  }

  const report = await analysisPromise;
  scanProgressFill.style.width = '100%';
  scanningStepTitle.textContent = 'Report ready';
  await sleep(240);

  scanningState.hidden = true;
  state.currentReport = report;
  renderDashboard(report, { ...state.photos });
  persistScanToHistory(report);
  renderHistory();

  dashboard.hidden = false;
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
  // Header metadata & 4-angle thumbnail strip
  const dt = new Date(report.timestamp);
  reportTimestamp.textContent = `Analyzed ${dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} at ${dt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
  modelBadge.textContent = report.engine;

  if (photos) {
    dashboardThumbStrip.innerHTML = ANGLES.map((angle) => `
      <div class="thumb-item">
        <img src="${photos[angle]}" alt="${ANGLE_LABELS[angle]}" />
        <span>${ANGLE_LABELS[angle]}</span>
      </div>
    `).join('');
  }

  // Pillar 1: Recession & Loss
  const { recession } = report;
  document.getElementById('valHairLossType').textContent = recession.hairLossType;
  document.getElementById('valStageLabel').textContent = `Stage ${recession.stage}`;

  // Stage gauge needle: Stage 1 = -72deg, Stage 7 = +72deg
  const needleDeg = -72 + ((Math.min(7, Math.max(1, recession.stage)) - 1) / 6) * 144;
  document.getElementById('stageNeedleGroup').setAttribute('transform', `rotate(${needleDeg} 100 96)`);

  document.getElementById('valRecessionRisk').textContent = `${recession.recessionRiskPct}%`;
  const recTone = recession.recessionRiskPct < 35 ? 'sage' : recession.recessionRiskPct < 75 ? 'amber' : 'coral';
  setBar('barRecessionRisk', recession.recessionRiskPct, recTone);

  document.getElementById('valHairLossSeverity').textContent = recession.hairLossSeverity;
  const lossMeta = severityBarMeta(recession.hairLossSeverity, false);
  setBar('barHairLossSeverity', lossMeta.pct, lossMeta.tone);

  document.getElementById('valCountFrontal').textContent = recession.counts.frontal;
  document.getElementById('valCountOccipital').textContent = recession.counts.occipital;
  document.getElementById('valCountVertex').textContent = recession.counts.vertex;

  // Pillar 2: Scalp & Strand Health
  const { health } = report;
  document.getElementById('valScalpHealth').textContent = health.scalpHealthScore;
  const scalpTone = health.scalpHealthScore >= 75 ? 'sage' : health.scalpHealthScore >= 58 ? 'amber' : 'coral';
  setBar('barScalpHealth', health.scalpHealthScore, scalpTone);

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
  const typePct = { Straight: 28, Wavy: 54, Curly: 76, Coily: 92 }[attributes.hairType] || 50;
  setBar('barHairType', typePct, 'slate');

  document.getElementById('valTexture').textContent = attributes.texture;
  const texPct = { Fine: 32, Medium: 62, Coarse: 86 }[attributes.texture] || 55;
  setBar('barTexture', texPct, 'slate');

  document.getElementById('valPorosity').textContent = attributes.porosity;
  const porPct = { Low: 32, Medium: 58, High: 84 }[attributes.porosity] || 55;
  setBar('barPorosity', porPct, 'slate');

  document.getElementById('valVolume').textContent = attributes.volume;
  const volMap = {
    Flat: { pct: 34, tone: 'coral' },
    Balanced: { pct: 68, tone: 'sage' },
    Full: { pct: 90, tone: 'sage' },
  };
  const volMeta = volMap[attributes.volume] || { pct: 55, tone: 'slate' };
  setBar('barVolume', volMeta.pct, volMeta.tone);

  document.getElementById('valShine').textContent = `${attributes.shinePct}%`;
  setBar('barShine', attributes.shinePct, attributes.shinePct >= 75 ? 'sage' : 'amber');

  // Pillar 4: AI Synthesis & CV Factor Weights
  document.getElementById('aiSummaryHeadline').textContent = report.synthesis.headline;
  document.getElementById('aiSummaryBody').textContent = report.synthesis.body;

  const factorBars = document.getElementById('factorBars');
  factorBars.innerHTML = (report.cvSignals || []).map((sig) => `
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

  const protocolList = document.getElementById('protocolList');
  protocolList.innerHTML = (report.synthesis.protocol || []).map((item) => `
    <li><strong>${item.title}:</strong> ${item.detail}</li>
  `).join('');
}

// Pillar Tabs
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
  });
});

// ============================================================================
// History Persistence
// ============================================================================
function persistScanToHistory(report) {
  const history = loadHistory();
  history.unshift(report);
  saveHistory(history);
}

function renderHistory() {
  const history = loadHistory();
  if (!history.length) {
    historyList.innerHTML = '<div class="history-empty">No scans saved yet. Run an analysis above to start tracking your baseline.</div>';
    return;
  }

  historyList.innerHTML = history.map((item, idx) => {
    const dt = new Date(item.timestamp);
    const dateStr = dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    return `
      <div class="history-row" data-history-index="${idx}">
        <div>
          <strong>${dateStr}</strong>
          <div style="font-size:0.76rem;color:var(--text-muted);margin-top:2px;">${item.engine}</div>
        </div>
        <div class="history-metrics">
          <span>Stage <strong>${item.recession.stage}</strong></span>
          <span>Density <strong>${item.attributes.densityPct}%</strong></span>
          <span>Scalp <strong>${item.health.scalpHealthScore}</strong></span>
          <span>Recession Risk <strong>${item.recession.recessionRiskPct}%</strong></span>
        </div>
      </div>
    `;
  }).join('');

  historyList.querySelectorAll('.history-row').forEach((row) => {
    row.addEventListener('click', () => {
      const idx = Number(row.dataset.historyIndex);
      const item = loadHistory()[idx];
      if (!item) return;
      renderDashboard(item, null);
      dashboard.hidden = false;
      dashboard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

clearHistoryBtn.addEventListener('click', () => {
  saveHistory([]);
  renderHistory();
});

// ============================================================================
// Metric Info Modal & AI Settings Modal
// ============================================================================
document.querySelectorAll('.info-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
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
    engineStatusText.textContent = 'Gemini Vision (Cloud Multimodal AI) + Local CV Active';
  } else {
    engineStatusText.textContent = 'Āgave Local Vision Model v2 · Multi-Factor CV Active';
  }
}

openModelSettingsBtn.addEventListener('click', () => {
  document.querySelectorAll('input[name="aiMode"]').forEach((radio) => {
    radio.checked = radio.value === state.settings.mode;
  });
  geminiApiKeyInput.value = state.settings.apiKey || '';
  apiKeyGroup.hidden = state.settings.mode !== 'gemini';
  settingsModal.hidden = false;
});

document.querySelectorAll('input[name="aiMode"]').forEach((radio) => {
  radio.addEventListener('change', () => {
    apiKeyGroup.hidden = radio.value !== 'gemini';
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

// Header scroll translucency
window.addEventListener('scroll', () => {
  siteHeader.classList.toggle('scrolled', window.scrollY > 24);
}, { passive: true });

// Initial render
syncEngineStatusUI();
renderHistory();
