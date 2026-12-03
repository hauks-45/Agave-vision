/**
 * Procedural Studio Sample Scans
 *
 * Generates realistic, calibrated 4-angle scalp/hair preview images on HTML5 Canvas
 * so users can test the real pixel-level CV pipeline immediately without needing to
 * upload photos first. Each preset has distinct hair coverage, scalp contrast,
 * strand wave frequency, specular shine, and flake levels.
 */

function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function drawAngleSample(angle, cfg, seed) {
  const size = 360;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rand = seededRandom(seed);

  // Studio neutral dark slate backdrop
  const bg = ctx.createRadialGradient(size * 0.5, size * 0.42, 20, size * 0.5, size * 0.5, size * 0.72);
  bg.addColorStop(0, '#3D4048');
  bg.addColorStop(1, '#1B1D22');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Head silhouette & skin tone
  const skinBase = cfg.skinTone || '#C99B7F';
  const skinShadow = cfg.skinShadow || '#9C7158';
  const hairDark = cfg.hairDark || '#201915';
  const hairMid = cfg.hairMid || '#392C25';
  const hairHighlight = cfg.hairHighlight || '#6F5A4D';

  const cx = size * 0.5;
  const cy = size * 0.54;

  // Draw head shape depending on angle
  ctx.save();
  ctx.beginPath();
  if (angle === 'crown') {
    ctx.ellipse(cx, cy - 8, 122, 134, 0, 0, Math.PI * 2);
  } else if (angle === 'side') {
    ctx.ellipse(cx - 4, cy, 114, 132, -0.06, 0, Math.PI * 2);
  } else if (angle === 'back') {
    ctx.ellipse(cx, cy - 4, 118, 130, 0, 0, Math.PI * 2);
  } else {
    ctx.ellipse(cx, cy + 12, 112, 136, 0, 0, Math.PI * 2);
  }
  ctx.closePath();

  const skinGrad = ctx.createRadialGradient(cx - 20, cy - 30, 15, cx, cy, 145);
  skinGrad.addColorStop(0, skinBase);
  skinGrad.addColorStop(1, skinShadow);
  ctx.fillStyle = skinGrad;
  ctx.fill();
  ctx.clip();

  // Base hair mass coverage
  const density = cfg.densities[angle]; // 0.35..0.95
  const hairRegionTop = angle === 'front' ? size * (0.14 + (1 - density) * 0.24) : size * 0.08;
  const hairRegionBottom = angle === 'front' ? size * 0.56 : size * 0.92;

  // Soft scalp shadow under hair
  const hairGrad = ctx.createRadialGradient(cx, cy - 25, 16, cx, cy, 135);
  hairGrad.addColorStop(0, hairMid);
  hairGrad.addColorStop(1, hairDark);
  ctx.fillStyle = hairGrad;

  ctx.beginPath();
  if (angle === 'front') {
    // M-shaped recession curve scaled by (1 - density)
    const recede = (1 - density) * 58;
    ctx.moveTo(0, 0);
    ctx.lineTo(size, 0);
    ctx.lineTo(size, hairRegionBottom);
    ctx.quadraticCurveTo(size * 0.78, hairRegionTop + recede * 0.7, size * 0.68, hairRegionTop + recede);
    ctx.quadraticCurveTo(size * 0.5, hairRegionTop - 8, size * 0.32, hairRegionTop + recede);
    ctx.quadraticCurveTo(size * 0.22, hairRegionTop + recede * 0.7, 0, hairRegionBottom);
    ctx.closePath();
  } else if (angle === 'side') {
    const templeInset = (1 - density) * 52;
    ctx.moveTo(0, 0);
    ctx.lineTo(size, 0);
    ctx.lineTo(size, size * 0.78);
    ctx.quadraticCurveTo(cx + 24, size * 0.62, cx - 10 + templeInset, size * 0.45);
    ctx.quadraticCurveTo(cx - 50 + templeInset, size * 0.26, 0, size * 0.42);
    ctx.closePath();
  } else {
    ctx.rect(0, 0, size, size);
  }
  ctx.fill();

  // If crown thinning, reveal realistic scalp glow at the vertex swirl
  if (angle === 'crown' && density < 0.85) {
    const spotRadius = (0.92 - density) * 115;
    const scalpSpot = ctx.createRadialGradient(cx + 6, cy - 6, 4, cx + 6, cy - 6, spotRadius);
    scalpSpot.addColorStop(0, `rgba(205, 158, 132, ${Math.min(0.88, (0.92 - density) * 1.45)})`);
    scalpSpot.addColorStop(0.55, `rgba(180, 136, 112, ${Math.min(0.5, (0.92 - density) * 0.85)})`);
    scalpSpot.addColorStop(1, 'rgba(32, 25, 21, 0)');
    ctx.fillStyle = scalpSpot;
    ctx.beginPath();
    ctx.arc(cx + 6, cy - 6, spotRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  // Draw individual hair strands (gives real Sobel gradient, directional entropy, and specular shine)
  const strandCount = Math.round(900 + density * 1600);
  const waveAmp = cfg.waveAmp || 4; // low = straight, mid = wavy, high = curly
  const shineProb = cfg.shineProb || 0.22;

  for (let i = 0; i < strandCount; i++) {
    const x0 = cx + (rand() - 0.5) * 230;
    const y0 = hairRegionTop - 20 + rand() * (hairRegionBottom - hairRegionTop + 40);

    // Skip strands over exposed forehead on front angle
    if (angle === 'front' && y0 > hairRegionTop + (1 - density) * 42 + 12) continue;

    const len = 18 + rand() * 34;
    const baseAngle =
      angle === 'crown'
        ? Math.atan2(y0 - (cy - 6), x0 - (cx + 6)) + 0.55
        : angle === 'side'
          ? 0.45 + (rand() - 0.5) * 0.4
          : Math.PI * 0.5 + (rand() - 0.5) * 0.35;

    const isHighlight = rand() < shineProb;
    ctx.strokeStyle = isHighlight ? hairHighlight : (rand() < 0.5 ? hairDark : hairMid);
    ctx.lineWidth = cfg.strandWidth || 1.35;
    ctx.globalAlpha = isHighlight ? 0.55 : 0.72;

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    const mx = x0 + Math.cos(baseAngle) * (len * 0.5) + (rand() - 0.5) * waveAmp * 2;
    const my = y0 + Math.sin(baseAngle) * (len * 0.5) + (rand() - 0.5) * waveAmp * 2;
    const x1 = x0 + Math.cos(baseAngle) * len;
    const y1 = y0 + Math.sin(baseAngle) * len;
    ctx.quadraticCurveTo(mx, my, x1, y1);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Specular studio light band for Shine signal
  if (cfg.specularIntensity > 0) {
    const sheen = ctx.createLinearGradient(cx - 90, cy - 80, cx + 90, cy + 40);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.48, `rgba(248,246,242,${cfg.specularIntensity})`);
    sheen.addColorStop(0.55, `rgba(255,255,255,${cfg.specularIntensity * 0.65})`);
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, size, size * 0.65);
  }

  // Optional subtle flakes for dandruff signal
  if (cfg.flakeCount > 0) {
    ctx.fillStyle = 'rgba(240, 238, 232, 0.85)';
    for (let f = 0; f < cfg.flakeCount; f++) {
      const fx = cx + (rand() - 0.5) * 140;
      const fy = cy - 30 + (rand() - 0.5) * 110;
      ctx.beginPath();
      ctx.arc(fx, fy, 1 + rand() * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();

  // Subtle editorial vignette
  const vig = ctx.createRadialGradient(cx, cy, size * 0.34, cx, cy, size * 0.65);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(10,11,14,0.45)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, size, size);

  return canvas.toDataURL('image/jpeg', 0.9);
}

const PRESET_CONFIGS = {
  'early-recession': {
    densities: { crown: 0.58, side: 0.64, back: 0.92, front: 0.68 },
    waveAmp: 6.5,
    strandWidth: 1.55,
    shineProb: 0.28,
    specularIntensity: 0.24,
    flakeCount: 16,
    hairDark: '#1C1613',
    hairMid: '#322721',
    hairHighlight: '#7A675B',
    seedBase: 1042,
  },
  'healthy-dense': {
    densities: { crown: 0.93, side: 0.91, back: 0.96, front: 0.92 },
    waveAmp: 3.2,
    strandWidth: 1.3,
    shineProb: 0.34,
    specularIntensity: 0.3,
    flakeCount: 0,
    hairDark: '#151314',
    hairMid: '#282426',
    hairHighlight: '#7D7A82',
    seedBase: 2088,
  },
  'thinning-dry': {
    densities: { crown: 0.42, side: 0.52, back: 0.84, front: 0.48 },
    waveAmp: 9.5,
    strandWidth: 1.15,
    shineProb: 0.14,
    specularIntensity: 0.08,
    flakeCount: 44,
    hairDark: '#261E18',
    hairMid: '#43352B',
    hairHighlight: '#725E50',
    seedBase: 3177,
  },
};

export function generateSamplePreset(presetId = 'early-recession') {
  const cfg = PRESET_CONFIGS[presetId] || PRESET_CONFIGS['early-recession'];
  return {
    crown: drawAngleSample('crown', cfg, cfg.seedBase + 1),
    side: drawAngleSample('side', cfg, cfg.seedBase + 2),
    back: drawAngleSample('back', cfg, cfg.seedBase + 3),
    front: drawAngleSample('front', cfg, cfg.seedBase + 4),
  };
}
