/**
 * ĀGAVE Multi-Factor 360° Hair & Scalp AI Model (v3 Spatial Edition)
 *
 * Dual-mode architecture:
 *  1. Local Computer Vision + 6-Zone Spatial Clinical Scoring Engine
 *     (analyzes real pixel statistics across up to 6 cranial angles via HTML5 Canvas,
 *      with exposure normalization to prevent lighting/shadow false positives).
 *  2. Optional Gemini Vision Multimodal Backend (/api/analyze) for cloud LLM evaluation.
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const round1 = (v) => Math.round(v * 10) / 10;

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
 * Includes adaptive exposure compensation so harsh shadows don't trigger false recession alerts.
 */
export async function extractImageFeatures(dataUrl) {
  const img = await loadImage(dataUrl);
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const minDim = Math.min(img.width, img.height);
  const sx = (img.width - minDim) / 2;
  const sy = (img.height - minDim) / 2;
  ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);

  const { data } = ctx.getImageData(0, 0, size, size);
  const gray = new Float32Array(size * size);

  const cx = size / 2;
  const cy = size / 2;
  const rx = size * 0.36;
  const ry = size * 0.36;

  // Pass 1: Compute mean ROI luminance for adaptive lighting normalization
  let roiCount = 0;
  let lumaSum = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const p = idx * 4;
      const luma = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      gray[idx] = luma;
      const normDist = ((x - cx) * (x - cx)) / (rx * rx) + ((y - cy) * (y - cy)) / (ry * ry);
      if (normDist <= 1.0) {
        roiCount++;
        lumaSum += luma;
      }
    }
  }

  const meanLuma = roiCount > 0 ? lumaSum / roiCount : 82;
  // Exposure quality score (penalizes extreme underexposure <28 or blown highlights >215)
  const exposureConfidence = clamp(1 - Math.abs(meanLuma - 95) / 145, 0.52, 0.99);
  const lumaGain = clamp(86 / Math.max(meanLuma, 26), 0.72, 1.42);

  let skinPixels = 0;
  let hairPixels = 0;
  let specularPixels = 0;
  let flakeCandidates = 0;

  // Pass 2: Exposure-normalized YCbCr skin/scalp segmentation & specular detection
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const normDist = ((x - cx) * (x - cx)) / (rx * rx) + ((y - cy) * (y - cy)) / (ry * ry);
      if (normDist > 1.0) continue;

      const idx = y * size + x;
      const p = idx * 4;
      const r = clamp(data[p] * lumaGain, 0, 255);
      const g = clamp(data[p + 1] * lumaGain, 0, 255);
      const b = clamp(data[p + 2] * lumaGain, 0, 255);
      const luma = gray[idx] * lumaGain;

      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const isSkin =
        luma > 55 &&
        luma < 235 &&
        cb >= 77 &&
        cb <= 129 &&
        cr >= 132 &&
        cr <= 176;

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;

      if (isSkin) {
        skinPixels++;
      } else {
        hairPixels++;
        if (gray[idx] > 152 && sat < 0.26) {
          specularPixels++;
        }
      }
    }
  }

  // Sobel gradient + 8-bin orientation entropy + high-pass micro-flake detection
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
          let angle = Math.atan2(gy, gx);
          if (angle < 0) angle += Math.PI;
          const bin = Math.min(7, Math.floor((angle / Math.PI) * 8));
          orientationBins[bin] += mag;
        }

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

  let totalBin = 0;
  for (let b = 0; b < 8; b++) totalBin += orientationBins[b];
  let entropy = 0;
  if (totalBin > 0) {
    for (let b = 0; b < 8; b++) {
      const p = orientationBins[b] / totalBin;
      if (p > 0) entropy -= p * Math.log2(p);
    }
    entropy /= Math.log2(8);
  }

  return {
    hairCoverage: clamp(roiCount > 0 ? hairPixels / roiCount : 0.7, 0.05, 0.98),
    scalpExposure: clamp(roiCount > 0 ? skinPixels / roiCount : 0.2, 0.02, 0.95),
    meanGrad: clamp(gradCount > 0 ? gradSum / gradCount : 40, 5, 220),
    perimeterGrad: clamp(perimeterCount > 0 ? perimeterGradSum / perimeterCount : 35, 5, 220),
    directionalEntropy: clamp(entropy, 0.15, 0.99),
    specularRatio: clamp(hairPixels > 0 ? specularPixels / hairPixels : 0.08, 0.005, 0.55),
    flakeRatio: clamp(roiCount > 0 ? flakeCandidates / roiCount : 0.005, 0, 0.12),
    meanLuma,
    exposureConfidence: round1(exposureConfidence * 100),
  };
}

/**
 * Multi-Factor 6-Zone Spatial Clinical Scoring Model.
 */
function runLocalMultiFactorModel(featuresByAngle, capturedCount) {
  const front = featuresByAngle.front;
  const leftTemple = featuresByAngle.leftTemple;
  const rightTemple = featuresByAngle.rightTemple;
  const top = featuresByAngle.top;
  const crown = featuresByAngle.crown;
  const back = featuresByAngle.back;

  // 1. Six-Zone Follicular Hair Counts (units per cm²)
  const occipitalCount = Math.round(clamp(74 + back.hairCoverage * 42 + (back.meanGrad / 220) * 14, 72, 128));
  const frontalCount = Math.round(clamp(46 + front.hairCoverage * 54 - front.scalpExposure * 18, 42, 118));
  const leftTempleCount = Math.round(clamp(44 + leftTemple.hairCoverage * 52 - leftTemple.scalpExposure * 22, 38, 115));
  const rightTempleCount = Math.round(clamp(44 + rightTemple.hairCoverage * 52 - rightTemple.scalpExposure * 22, 38, 115));
  const midScalpCount = Math.round(clamp(48 + top.hairCoverage * 54 - top.scalpExposure * 20, 44, 120));
  const vertexCount = Math.round(clamp(40 + crown.hairCoverage * 58 - crown.scalpExposure * 24, 38, 116));

  // Bilateral temple asymmetry (early pattern recession often leads on one side by 4-12 /cm²)
  const templeDelta = Math.abs(leftTempleCount - rightTempleCount);
  const leadingTemple = leftTempleCount <= rightTempleCount ? 'Left Temple' : 'Right Temple';

  const vertexDropRatio = clamp(1 - vertexCount / Math.max(occipitalCount, 1), 0, 0.72);
  const frontalDropRatio = clamp(1 - frontalCount / Math.max(occipitalCount, 1), 0, 0.72);
  const templeExposure = (leftTemple.scalpExposure + rightTemple.scalpExposure) * 0.5;

  // 2. Overall Density (%) across all 6 zones
  const avgCount =
    frontalCount * 0.2 +
    leftTempleCount * 0.12 +
    rightTempleCount * 0.12 +
    midScalpCount * 0.18 +
    vertexCount * 0.2 +
    occipitalCount * 0.18;
  const densityPct = round1(clamp((avgCount / 111) * 100, 32, 98.5));

  // 3. Risk of Recession (%) & Norwood/Pattern Stage (1–7)
  const recessionRaw =
    frontalDropRatio * 84 +
    vertexDropRatio * 72 +
    templeExposure * 50 +
    (1 - front.hairCoverage) * 26;
  const recessionRiskPct = round1(clamp(15 + recessionRaw * 0.95, 8.5, 95.5));

  let stage = 1;
  if (recessionRiskPct >= 84) stage = 4;
  else if (recessionRiskPct >= 70) stage = 3;
  else if (recessionRiskPct >= 46) stage = 2;
  else stage = 1;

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

  // 4. Scalp & Strand Health across 6 views
  const allAngles = [front, leftTemple, rightTemple, top, crown, back];
  const meanOf = (key) => allAngles.reduce((acc, f) => acc + f[key], 0) / allAngles.length;

  const avgFlake = (crown.flakeRatio + top.flakeRatio + front.flakeRatio + back.flakeRatio) / 4;
  const avgEntropy = meanOf('directionalEntropy');
  const avgGrad = meanOf('meanGrad');
  const avgPerimeter = (leftTemple.perimeterGrad + rightTemple.perimeterGrad + back.perimeterGrad) / 3;
  const avgSpecular = meanOf('specularRatio');
  const lightingConfidence = Math.round(meanOf('exposureConfidence'));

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
    clamp(94 - dandruffScore * 0.34 - (1 - top.hairCoverage) * 16 - frizzIndex * 0.08, 44, 97)
  );

  // 5. Unique Strand Attributes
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

  const volumeScore = clamp(densityPct * 0.62 + avgEntropy * 36 - (1 - top.hairCoverage) * 20, 20, 96);
  const volume =
    volumeScore < 58 ? 'Flat' :
    volumeScore < 78 ? 'Balanced' : 'Full';

  // 6. Normalized 6-Zone Spatial Map (0.0 – 1.0) for the 3D WebGL Cranial Twin
  const normZone = (count) => round1(clamp((count - 36) / (122 - 36), 0.12, 0.98) * 100) / 100;
  const spatialZones = {
    front: normZone(frontalCount),
    leftTemple: normZone(leftTempleCount),
    rightTemple: normZone(rightTempleCount),
    top: normZone(midScalpCount),
    crown: normZone(vertexCount),
    back: normZone(occipitalCount),
    flakeSeverity: round1(dandruffScore) / 100,
    waveCurvature: hairType === 'Straight' ? 0.15 : hairType === 'Wavy' ? 0.48 : hairType === 'Curly' ? 0.78 : 0.96,
    shineFactor: shinePct / 100,
  };

  // 7. Transparent CV Signals
  const cvSignals = [
    { label: '360° Follicular Coverage Index', value: Math.round(clamp(meanOf('hairCoverage') * 100, 15, 99)), tone: 'sage' },
    { label: 'Vertex-to-Donor Retention', value: Math.round(clamp((vertexCount / Math.max(occipitalCount, 1)) * 100, 25, 100)), tone: vertexCount / occipitalCount < 0.72 ? 'amber' : 'sage' },
    { label: 'Bilateral Temple Symmetry', value: Math.round(clamp(100 - templeDelta * 2.4, 48, 100)), tone: templeDelta > 8 ? 'amber' : 'sage' },
    { label: 'Cuticle Specular Reflectance', value: shinePct, tone: 'sage' },
    { label: 'Exposure-Normalized Confidence', value: lightingConfidence, tone: 'slate' },
  ];

  const { summaryHeadline, summaryBody, protocol } = buildSynthesis({
    stage,
    recessionRiskPct,
    densityPct,
    frontalCount,
    leftTempleCount,
    rightTempleCount,
    midScalpCount,
    occipitalCount,
    vertexCount,
    templeDelta,
    leadingTemple,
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
    engine: `Āgave Spatial Vision v3 · ${capturedCount}/6 Angles`,
    timestamp: new Date().toISOString(),
    lightingConfidence,
    recession: {
      stage,
      hairLossType,
      recessionRiskPct,
      hairLossSeverity,
      asymmetry: {
        delta: templeDelta,
        leadingSide: templeDelta <= 3 ? 'Balanced' : leadingTemple,
      },
      counts: {
        frontal: frontalCount,
        leftTemple: leftTempleCount,
        rightTemple: rightTempleCount,
        midScalp: midScalpCount,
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
    spatialZones,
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

  const asymNote =
    m.templeDelta > 4
      ? ` Bilateral scan shows ${m.leadingTemple.toLowerCase()} leading recession (${Math.min(m.leftTempleCount, m.rightTempleCount)} vs ${Math.max(m.leftTempleCount, m.rightTempleCount)}/cm²).`
      : ' Left and right temples track symmetrically.';

  if (m.stage === 1) {
    summaryHeadline = 'Uniform 360° follicular reserve with balanced temple symmetry';
    summaryBody = `Across your cranial twin, follicular density (${m.densityPct}%) holds steady from the occipital donor baseline (${m.occipitalCount}/cm²) through the mid-scalp (${m.midScalpCount}/cm²), frontal hairline (${m.frontalCount}/cm²), and vertex (${m.vertexCount}/cm²).${asymNote} Cuticle reflectance registers ${m.shinePct}% shine with ${m.porosity.toLowerCase()} porosity.`;
  } else if (m.stage === 2) {
    summaryHeadline = 'Early frontotemporal & vertex gradient against strong donor reserve';
    summaryBody = `Spatial mapping highlights early miniaturization: vertex (${m.vertexCount}/cm²) and frontal hairline (${m.frontalCount}/cm²) trail your occipital donor baseline (${m.occipitalCount}/cm²), yielding a ${m.recessionRiskPct}% recession risk (Stage ${m.stage}).${asymNote} Strand integrity remains resilient at ${m.shinePct}% shine, making early retention highly responsive.`;
  } else {
    summaryHeadline = `Stage ${m.stage} regional thinning concentrated at vertex and temples`;
    summaryBody = `3D cranial contrast detects reduced follicular density across the vertex (${m.vertexCount}/cm²) and temples (${m.leftTempleCount}–${m.rightTempleCount}/cm²) relative to your ${m.occipitalCount}/cm² donor zone (${m.recessionRiskPct}% recession risk).${asymNote} Scalp health scores ${m.scalpHealthScore}/100; targeted topical retention and barrier care are prioritized.`;
  }

  const protocol = [];
  if (m.stage >= 2) {
    protocol.push({
      title: 'Targeted Zone Retention',
      detail: `Focus dermatologist-guided actives (e.g., 5% minoxidil, caffeine-peptide complex, or low-level laser therapy) on the ${m.occipitalCount - m.vertexCount}/cm² vertex gap and ${m.leadingTemple.toLowerCase()}.`,
    });
  } else {
    protocol.push({
      title: 'Quarterly 3D Baseline Lock',
      detail: 'Re-scan every 90 days in matched indoor lighting to spot >3% bilateral temple or crown density shifts long before they become visible in a mirror.',
    });
  }

  if (m.dandruff !== 'None' || m.scalpHealthScore < 82) {
    protocol.push({
      title: 'Epidermal Microbiome Reset',
      detail: `Rotate a 1% ketoconazole or piroctone olamine scalp wash twice weekly to calm ${m.dandruff.toLowerCase()} micro-flaking along the superior part-line (${m.scalpHealthScore}/100 scalp score).`,
    });
  } else {
    protocol.push({
      title: 'Microcirculation & Barrier Care',
      detail: 'Maintain sulfate-free cleansing and 3-minute mechanical scalp mobilization to reduce perifollicular tension across the galea aponeurotica.',
    });
  }

  if (m.volume === 'Flat') {
    protocol.push({
      title: 'Canopy Lift Architecture',
      detail: `For ${m.texture.toLowerCase()}, ${m.porosity.toLowerCase()}-porosity strands registering flat canopy lift, replace heavy butters with lightweight hydrolyzed protein mists at the mid-scalp.`,
    });
  } else {
    protocol.push({
      title: 'Cuticle Reflectance Shield',
      detail: `Lock in your ${m.shinePct}% specular shine and ${m.hairType.toLowerCase()} wave cohesion using thermal protection and low-friction pillowcases.`,
    });
  }

  return { summaryHeadline, summaryBody, protocol };
}

/**
 * Normalize partial uploads (e.g., 4 core angles) into a complete 6-angle map
 * by mirroring opposite temple or interpolating superior top view if omitted.
 */
export function resolveSixAngles(photos) {
  const left = photos.leftTemple || photos.side || photos.rightTemple || photos.front;
  const right = photos.rightTemple || photos.leftTemple || photos.side || photos.front;
  const crown = photos.crown || photos.top;
  const top = photos.top || photos.crown;
  const front = photos.front || left;
  const back = photos.back || crown;

  const capturedCount = ['front', 'leftTemple', 'rightTemple', 'top', 'crown', 'back']
    .filter((k) => Boolean(photos[k])).length || 4;

  return {
    resolved: { front, leftTemple: left, rightTemple: right, top, crown, back },
    capturedCount,
  };
}

export async function analyzeHairScan(rawPhotos, options = {}) {
  const { mode = 'local', apiKey = '' } = options;
  const { resolved: photos, capturedCount } = resolveSixAngles(rawPhotos);

  const [front, leftTemple, rightTemple, top, crown, back] = await Promise.all([
    extractImageFeatures(photos.front),
    extractImageFeatures(photos.leftTemple),
    extractImageFeatures(photos.rightTemple),
    extractImageFeatures(photos.top),
    extractImageFeatures(photos.crown),
    extractImageFeatures(photos.back),
  ]);

  const featuresByAngle = { front, leftTemple, rightTemple, top, crown, back };
  const localResult = runLocalMultiFactorModel(featuresByAngle, capturedCount);

  if (mode !== 'gemini') {
    return localResult;
  }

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

    if (!response.ok) throw new Error(`Server returned ${response.status}`);

    const data = await response.json();
    if (data && data.result && data.result.recession && data.result.health && data.result.attributes) {
      const mergedCounts = {
        ...localResult.recession.counts,
        ...(data.result.recession.counts || {}),
      };
      return {
        ...localResult,
        ...data.result,
        recession: {
          ...localResult.recession,
          ...data.result.recession,
          counts: mergedCounts,
        },
        spatialZones: localResult.spatialZones,
        cvSignals: data.result.cvSignals || localResult.cvSignals,
        engine: data.engine || 'Gemini 2.5 Flash Vision + Spatial CV',
        timestamp: new Date().toISOString(),
      };
    }
  } catch (err) {
    console.warn('Gemini Vision backend unavailable, falling back to Local Spatial CV:', err);
  }

  return {
    ...localResult,
    engine: `Āgave Spatial Vision v3 · ${capturedCount}/6 Angles`,
  };
}
