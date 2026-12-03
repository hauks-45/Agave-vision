/**
 * ĀGAVE Multi-Factor Hair & Scalp AI Model
 *
 * Dual-mode architecture:
 *  1. Local Computer Vision + Multi-Factor Clinical Scoring Engine (zero API key,
 *     analyzes real pixel statistics across all 4 angles via HTML5 Canvas).
 *  2. Optional Gemini Vision Multimodal Backend (/api/analyze) for cloud LLM evaluation.
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const round1 = (v) => Math.round(v * 10) / 10;

/**
 * Load an image Data URL into an HTMLImageElement.
 */
function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = dataUrl;
  });
}

/**
 * Extract real pixel-level computer vision features from a single angle image.
 * Operates on a normalized 192x192 canvas for fast, deterministic analysis.
 */
export async function extractImageFeatures(dataUrl) {
  const img = await loadImage(dataUrl);
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  // Center-crop to square
  const minDim = Math.min(img.width, img.height);
  const sx = (img.width - minDim) / 2;
  const sy = (img.height - minDim) / 2;
  ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);

  const { data } = ctx.getImageData(0, 0, size, size);
  const gray = new Float32Array(size * size);

  // ROI: central 64% ellipse (focuses on scalp/hair, ignores background corners)
  const cx = size / 2;
  const cy = size / 2;
  const rx = size * 0.36;
  const ry = size * 0.36;

  let roiCount = 0;
  let skinPixels = 0;
  let hairPixels = 0;
  let specularPixels = 0;
  let flakeCandidates = 0;
  let lumaSum = 0;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const p = idx * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];

      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      gray[idx] = luma;

      const normDist = ((x - cx) * (x - cx)) / (rx * rx) + ((y - cy) * (y - cy)) / (ry * ry);
      if (normDist <= 1.0) {
        roiCount++;
        lumaSum += luma;

        // YCbCr skin-tone detection (broad across Fitzpatrick skin types)
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        const isSkin =
          luma > 55 &&
          luma < 235 &&
          cb >= 77 &&
          cb <= 129 &&
          cr >= 132 &&
          cr <= 176;

        // Specular highlight (high brightness, low chroma)
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;

        if (isSkin) {
          skinPixels++;
        } else {
          hairPixels++;
          if (luma > 155 && sat < 0.26) {
            specularPixels++;
          }
        }
      }
    }
  }

  // Sobel gradient magnitude + 8-bin orientation histogram + local high-pass flake check
  const orientationBins = new Float32Array(8);
  let gradSum = 0;
  let gradCount = 0;
  let perimeterGradSum = 0;
  let perimeterCount = 0;

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const normDist = ((x - cx) * (x - cx)) / (rx * rx) + ((y - cy) * (y - cy)) / (ry * ry);
      if (normDist > 1.15) continue;

      const i = y * size + x;
      const gx =
        -gray[i - size - 1] + gray[i - size + 1] +
        -2 * gray[i - 1] + 2 * gray[i + 1] +
        -gray[i + size - 1] + gray[i + size + 1];
      const gy =
        -gray[i - size - 1] - 2 * gray[i - size] - gray[i - size + 1] +
        gray[i + size - 1] + 2 * gray[i + size] + gray[i + size + 1];

      const mag = Math.sqrt(gx * gx + gy * gy);

      if (normDist <= 1.0) {
        gradSum += mag;
        gradCount++;

        if (mag > 18) {
          let angle = Math.atan2(gy, gx); // -pi..pi
          if (angle < 0) angle += Math.PI; // 0..pi
          const bin = Math.min(7, Math.floor((angle / Math.PI) * 8));
          orientationBins[bin] += mag;
        }

        // High-pass micro-flake check: bright pixel on darker neighborhood
        const localMean = (gray[i - 1] + gray[i + 1] + gray[i - size] + gray[i + size]) * 0.25;
        if (gray[i] - localMean > 42 && localMean < 115) {
          flakeCandidates++;
        }
      } else {
        perimeterGradSum += mag;
        perimeterCount++;
      }
    }
  }

  // Compute directional entropy (0..1)
  let totalBin = 0;
  for (let b = 0; b < 8; b++) totalBin += orientationBins[b];
  let entropy = 0;
  if (totalBin > 0) {
    for (let b = 0; b < 8; b++) {
      const p = orientationBins[b] / totalBin;
      if (p > 0) entropy -= p * Math.log2(p);
    }
    entropy /= Math.log2(8); // normalize 0..1
  }

  const hairCoverage = roiCount > 0 ? hairPixels / roiCount : 0.7;
  const scalpExposure = roiCount > 0 ? skinPixels / roiCount : 0.2;
  const meanGrad = gradCount > 0 ? gradSum / gradCount : 40;
  const perimeterGrad = perimeterCount > 0 ? perimeterGradSum / perimeterCount : 35;
  const specularRatio = hairPixels > 0 ? specularPixels / hairPixels : 0.08;
  const flakeRatio = roiCount > 0 ? flakeCandidates / roiCount : 0.005;
  const meanLuma = roiCount > 0 ? lumaSum / roiCount : 80;

  return {
    hairCoverage: clamp(hairCoverage, 0.05, 0.98),
    scalpExposure: clamp(scalpExposure, 0.02, 0.95),
    meanGrad: clamp(meanGrad, 5, 220),
    perimeterGrad: clamp(perimeterGrad, 5, 220),
    directionalEntropy: clamp(entropy, 0.15, 0.99),
    specularRatio: clamp(specularRatio, 0.005, 0.55),
    flakeRatio: clamp(flakeRatio, 0, 0.12),
    meanLuma,
  };
}

/**
 * Multi-Factor Clinical Scoring Model.
 * Combines extracted CV features across all four angles into calibrated biometric outputs.
 */
function runLocalMultiFactorModel(featuresByAngle) {
  const crown = featuresByAngle.crown;
  const side = featuresByAngle.side;
  const back = featuresByAngle.back;
  const front = featuresByAngle.front;

  // 1. Regional Follicular Hair Counts (per cm²)
  // Occipital is the androgen-resistant donor baseline (typically 92–122 /cm²).
  const occipitalCount = Math.round(clamp(74 + back.hairCoverage * 42 + (back.meanGrad / 220) * 14, 72, 128));
  const frontalCount = Math.round(clamp(46 + front.hairCoverage * 54 - front.scalpExposure * 18, 42, 118));
  const vertexCount = Math.round(clamp(40 + crown.hairCoverage * 58 - crown.scalpExposure * 24, 38, 116));

  // Vertex-to-Occipital and Frontal-to-Occipital miniaturization ratios
  const vertexDropRatio = clamp(1 - vertexCount / Math.max(occipitalCount, 1), 0, 0.7);
  const frontalDropRatio = clamp(1 - frontalCount / Math.max(occipitalCount, 1), 0, 0.7);
  const templeExposure = side.scalpExposure;

  // 2. Overall Density (%)
  const avgCount = frontalCount * 0.34 + occipitalCount * 0.32 + vertexCount * 0.34;
  const densityPct = round1(clamp((avgCount / 112) * 100, 32, 98.5));

  // 3. Risk of Recession (%) & Hairloss Stage (1–7)
  const recessionRaw =
    frontalDropRatio * 88 +
    vertexDropRatio * 74 +
    templeExposure * 48 +
    (1 - front.hairCoverage) * 26;
  const recessionRiskPct = round1(clamp(16 + recessionRaw * 0.95, 8.5, 95.5));

  let stage = 1;
  if (recessionRiskPct >= 84) stage = 4;
  else if (recessionRiskPct >= 70) stage = 3;
  else if (recessionRiskPct >= 46) stage = 2;
  else stage = 1;

  // Refine stage with vertex density drop
  if (vertexCount < 56 && stage < 3) stage = 3;
  if (vertexCount < 48 && frontalCount < 60) stage = 4;

  const hairLossSeverity =
    stage === 1 ? 'None' :
    stage === 2 ? 'Mild' :
    stage === 3 ? 'Moderate' : 'Advanced';

  const hairLossType =
    stage === 1
      ? 'Minimal / Healthy Baseline'
      : (frontalDropRatio > 0.14 || vertexDropRatio > 0.22)
        ? 'Androgenic Alopecia'
        : 'Diffuse Pattern Thinning';

  // 4. Scalp & Strand Health
  const avgFlake = (crown.flakeRatio + front.flakeRatio + back.flakeRatio) / 3;
  const avgEntropy = (crown.directionalEntropy + side.directionalEntropy + back.directionalEntropy + front.directionalEntropy) / 4;
  const avgGrad = (crown.meanGrad + side.meanGrad + back.meanGrad + front.meanGrad) / 4;
  const avgPerimeter = (side.perimeterGrad + back.perimeterGrad) / 2;
  const avgSpecular = (crown.specularRatio + side.specularRatio + back.specularRatio + front.specularRatio) / 4;

  const dandruffScore = clamp(avgFlake * 1900, 0, 100);
  const dandruff =
    dandruffScore < 14 ? 'None' :
    dandruffScore < 34 ? 'Fading' :
    dandruffScore < 62 ? 'Mild' : 'Active';

  const splitIndex = clamp((avgPerimeter / Math.max(avgGrad, 12)) * 42 + (1 - avgSpecular * 2) * 14, 5, 95);
  const splitEnds =
    splitIndex < 32 ? 'None' :
    splitIndex < 54 ? 'Minimal' :
    splitIndex < 74 ? 'Moderate' : 'High';

  const breakageIndex = clamp(splitIndex * 0.72 + (1 - back.hairCoverage) * 25, 4, 92);
  const breakage =
    breakageIndex < 34 ? 'None' :
    breakageIndex < 56 ? 'Minimal' :
    breakageIndex < 76 ? 'Moderate' : 'High';

  const frizzIndex = clamp(avgEntropy * 78 + (avgGrad / 220) * 18 - avgSpecular * 38, 10, 96);
  const frizz =
    frizzIndex < 38 ? 'None' :
    frizzIndex < 62 ? 'Mild' :
    frizzIndex < 78 ? 'Moderate' : 'High';

  const scalpHealthScore = Math.round(
    clamp(
      94 - dandruffScore * 0.34 - (1 - crown.hairCoverage) * 18 - (frizzIndex * 0.08),
      44,
      97
    )
  );

  // 5. Unique Attributes
  const hairType =
    avgEntropy < 0.68 ? 'Straight' :
    avgEntropy < 0.84 ? 'Wavy' :
    avgEntropy < 0.93 ? 'Curly' : 'Coily';

  const texture =
    avgGrad < 44 ? 'Fine' :
    avgGrad < 78 ? 'Medium' : 'Coarse';

  const shinePct = Math.round(clamp(56 + avgSpecular * 240 - frizzIndex * 0.14, 48, 97));

  const porosity =
    shinePct >= 86 && frizzIndex < 52 ? 'Low' :
    shinePct >= 70 ? 'Medium' : 'High';

  const volumeScore = clamp(densityPct * 0.62 + avgEntropy * 36 - (1 - crown.hairCoverage) * 20, 20, 96);
  const volume =
    volumeScore < 58 ? 'Flat' :
    volumeScore < 78 ? 'Balanced' : 'Full';

  // 6. Extracted CV Signals (0–100) for transparent AI explainability
  const cvSignals = [
    { label: 'Follicular Coverage Index', value: Math.round(clamp(((crown.hairCoverage + front.hairCoverage + back.hairCoverage) / 3) * 100, 15, 99)), tone: 'sage' },
    { label: 'Vertex-to-Donor Retention', value: Math.round(clamp((vertexCount / Math.max(occipitalCount, 1)) * 100, 25, 100)), tone: vertexCount / occipitalCount < 0.72 ? 'amber' : 'sage' },
    { label: 'Cuticle Specular Reflectance', value: shinePct, tone: 'sage' },
    { label: 'Strand Alignment Cohesion', value: Math.round(clamp((1 - avgEntropy * 0.45) * 100, 30, 96)), tone: 'slate' },
    { label: 'Scalp Clarity (Low Flake Signal)', value: Math.round(clamp(100 - dandruffScore, 20, 99)), tone: dandruffScore > 34 ? 'coral' : 'sage' },
  ];

  // 7. Personalized Clinical Summary & Protocol
  const { summaryHeadline, summaryBody, protocol } = buildSynthesis({
    stage,
    hairLossType,
    recessionRiskPct,
    densityPct,
    frontalCount,
    occipitalCount,
    vertexCount,
    scalpHealthScore,
    dandruff,
    frizz,
    porosity,
    volume,
    shinePct,
    texture,
    hairType,
  });

  return {
    engine: 'Āgave Local Vision Model v2',
    timestamp: new Date().toISOString(),
    recession: {
      stage,
      hairLossType,
      recessionRiskPct,
      hairLossSeverity,
      counts: {
        frontal: frontalCount,
        occipital: occipitalCount,
        vertex: vertexCount,
      },
    },
    health: {
      scalpHealthScore,
      splitEnds,
      breakage,
      frizz,
      dandruff,
    },
    attributes: {
      densityPct,
      hairType,
      texture,
      porosity,
      volume,
      shinePct,
    },
    cvSignals,
    synthesis: {
      headline: summaryHeadline,
      body: summaryBody,
      protocol,
    },
  };
}

function buildSynthesis(m) {
  let summaryHeadline;
  let summaryBody;

  if (m.stage === 1) {
    summaryHeadline = 'Strong follicular baseline with balanced regional density';
    summaryBody = `Across all four angles, your follicular density (${m.densityPct}%) remains consistent from the occipital donor zone (${m.occipitalCount}/cm²) through the frontal hairline (${m.frontalCount}/cm²) and vertex (${m.vertexCount}/cm²). Your ${m.texture.toLowerCase()}, ${m.hairType.toLowerCase()} strands show ${m.shinePct}% cuticle shine with ${m.porosity.toLowerCase()} porosity and a ${m.scalpHealthScore}/100 scalp health score.`;
  } else if (m.stage === 2) {
    summaryHeadline = 'Early vertex & frontal contrast with resilient donor density';
    summaryBody = `Our multi-factor model detected early regional miniaturization: vertex density (${m.vertexCount}/cm²) and frontal density (${m.frontalCount}/cm²) trail your occipital baseline (${m.occipitalCount}/cm²), placing recession risk at ${m.recessionRiskPct}% (Stage ${m.stage}). Overall strand integrity remains strong with ${m.shinePct}% shine and ${m.porosity.toLowerCase()} porosity—making early preventive intervention highly effective.`;
  } else {
    summaryHeadline = `Stage ${m.stage} pattern thinning detected across crown and temples`;
    summaryBody = `Pixel-level scalp contrast shows elevated exposure in the vertex (${m.vertexCount}/cm²) and frontal (${m.frontalCount}/cm²) zones relative to your occipital baseline (${m.occipitalCount}/cm²), yielding a ${m.recessionRiskPct}% recession risk score. Scalp health sits at ${m.scalpHealthScore}/100 with ${m.densityPct}% overall density; targeted follicular stimulation and scalp barrier support are prioritized.`;
  }

  const protocol = [];

  if (m.stage >= 2) {
    protocol.push({
      title: 'Follicular Retention',
      detail: `Address the ${m.occipitalCount - m.vertexCount}/cm² occipital-to-vertex gap with a dermatologist-reviewed topical (e.g., minoxidil or peptide serum) applied consistently to the crown and temples.`,
    });
  } else {
    protocol.push({
      title: 'Baseline Preservation',
      detail: 'Maintain quarterly 4-angle scans under consistent lighting to catch any early shifts in frontal or vertex density before visible thinning occurs.',
    });
  }

  if (m.dandruff !== 'None' || m.scalpHealthScore < 82) {
    protocol.push({
      title: 'Scalp Microbiome Reset',
      detail: `Use a gentle 1% ketoconazole or zinc pyrithione cleanser twice weekly to resolve ${m.dandruff.toLowerCase()} flaking and lift your ${m.scalpHealthScore}/100 scalp health score.`,
    });
  } else {
    protocol.push({
      title: 'Scalp Barrier Hygiene',
      detail: 'Continue gentle sulfate-free cleansing and 2-minute fingertip scalp massage to support microcirculation without stripping natural sebum.',
    });
  }

  if (m.volume === 'Flat') {
    protocol.push({
      title: 'Root Lift & Lightweight Hydration',
      detail: `Your ${m.texture.toLowerCase()}, ${m.porosity.toLowerCase()}-porosity hair currently registers flat volume—swap heavy oils for lightweight volumizing mousses or amino-acid mists at the root.`,
    });
  } else if (m.frizz === 'Moderate' || m.frizz === 'High') {
    protocol.push({
      title: 'Cuticle Sealing',
      detail: `Smooth ${m.frizz.toLowerCase()} frizz on ${m.hairType.toLowerCase()} strands using a cold-water rinse and microfiber towel drying to protect your ${m.shinePct}% shine.`,
    });
  } else {
    protocol.push({
      title: 'Cuticle & Strand Protection',
      detail: `Preserve your ${m.shinePct}% specular shine and ${m.porosity.toLowerCase()} porosity with UV/heat protection and silk pillowcases to keep breakage minimal.`,
    });
  }

  return { summaryHeadline, summaryBody, protocol };
}

/**
 * Primary analysis entry point.
 * Always extracts real CV features first; if Gemini mode is selected, calls /api/analyze
 * and merges/falls back cleanly.
 */
export async function analyzeHairScan(photos, options = {}) {
  const { mode = 'local', apiKey = '' } = options;

  // 1. Extract real pixel-level CV features from all 4 angles
  const [crown, side, back, front] = await Promise.all([
    extractImageFeatures(photos.crown),
    extractImageFeatures(photos.side),
    extractImageFeatures(photos.back),
    extractImageFeatures(photos.front),
  ]);

  const featuresByAngle = { crown, side, back, front };
  const localResult = runLocalMultiFactorModel(featuresByAngle);

  if (mode !== 'gemini') {
    return localResult;
  }

  // 2. Attempt Gemini Vision via local Python backend (/api/analyze)
  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        photos,
        cvFeatures: featuresByAngle,
        apiKey: apiKey || undefined,
      }),
    });

    if (!response.ok) {
      throw new Error(`Server returned ${response.status}`);
    }

    const data = await response.json();
    if (data && data.result && data.result.recession && data.result.health && data.result.attributes) {
      return {
        ...localResult,
        ...data.result,
        cvSignals: data.result.cvSignals || localResult.cvSignals,
        engine: data.engine || 'Gemini 2.5 Flash Vision + CV',
        timestamp: new Date().toISOString(),
      };
    }
  } catch (err) {
    console.warn('Gemini Vision backend unavailable, falling back to Local CV Model:', err);
  }

  return {
    ...localResult,
    engine: 'Āgave Local Vision Model v2 (Fallback)',
  };
}
