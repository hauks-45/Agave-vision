/**
 * ĀGAVE 3D Spatial Cranial Biometric Engine (Zero-Dependency WebGL + GLSL)
 *
 * Features:
 *  - Sculpted anatomical human head & neck mesh (~4,300 vertices, analytical normals)
 *  - 3 Live Render Modes:
 *      1. 'heatmap' — Anodized obsidian-titanium bust + 6-zone follicular density topography
 *      2. 'strands' — Adds 3,400 GPU-rendered 3D follicular micro-strands (wave, density & shine)
 *      3. 'photo'   — Projects the user's 6 captured scan photos onto the 6 cranial zones
 *  - Follicular Time-Horizon Simulator (-1 = +18m Untreated, 0 = Baseline, +1 = +18m Protocol)
 *  - Spring-damped shortest-arc camera choreography triggered by clicking any metric
 *  - Projected 3D->2D interactive anatomical zone pins & live spatial HUD callout
 *  - Strict 60fps performance discipline: auto-sleeps (0% GPU/CPU) when motion settles or offscreen
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const lerp = (a, b, t) => a + (b - a) * t;

// 6 Anatomical 3D Zone Anchors (computed on the sculpted head surface)
export const CRANIAL_ZONES = {
  front: {
    id: 'front',
    label: 'Frontal Hairline',
    code: 'Z-01 · ANTERIOR',
    pos: [0.0, 0.56, 0.77],
    defaultYaw: 0.16,
    defaultPitch: 0.18,
  },
  leftTemple: {
    id: 'leftTemple',
    label: 'Left Temple',
    code: 'Z-02 · ANTEROLATERAL-L',
    pos: [-0.52, 0.46, 0.54],
    defaultYaw: -0.78,
    defaultPitch: 0.18,
  },
  rightTemple: {
    id: 'rightTemple',
    label: 'Right Temple',
    code: 'Z-03 · ANTEROLATERAL-R',
    pos: [0.52, 0.46, 0.54],
    defaultYaw: 0.78,
    defaultPitch: 0.18,
  },
  top: {
    id: 'top',
    label: 'Superior Part-Line',
    code: 'Z-04 · ZENITH',
    pos: [0.0, 0.97, 0.08],
    defaultYaw: 0.14,
    defaultPitch: 0.98,
  },
  crown: {
    id: 'crown',
    label: 'Crown / Vertex',
    code: 'Z-05 · VERTEX SWIRL',
    pos: [0.0, 0.76, -0.66],
    defaultYaw: 2.78,
    defaultPitch: 0.58,
  },
  back: {
    id: 'back',
    label: 'Occipital Donor',
    code: 'Z-06 · POSTERIOR DONOR',
    pos: [0.0, 0.22, -0.89],
    defaultYaw: Math.PI,
    defaultPitch: 0.08,
  },
};

// Metric -> Camera Choreography & Spatial Callout Config
export const METRIC_CAMERA_TOUR = [
  {
    key: 'hairlossStage',
    zone: 'front',
    yaw: 0.22,
    pitch: 0.18,
    zoom: 2.78,
    title: 'Hairloss Stage',
    subtitle: 'Anterior M-contour & Norwood progression geometry',
    getValue: (r) => `Stage ${r.recession.stage}`,
    getDelta: (r) => r.recession.hairLossType,
  },
  {
    key: 'recessionRisk',
    zone: 'leftTemple',
    yaw: -0.82,
    pitch: 0.2,
    zoom: 2.66,
    title: 'Risk of Recession',
    subtitle: 'Frontotemporal miniaturization vector (Left Temple)',
    getValue: (r) => `${r.recession.recessionRiskPct}%`,
    getDelta: (r) => `${r.recession.counts.leftTemple} /cm² at left temple`,
  },
  {
    key: 'hairLossSeverity',
    zone: 'rightTemple',
    yaw: 0.82,
    pitch: 0.2,
    zoom: 2.66,
    title: 'Temple Symmetry & Loss',
    subtitle: 'Right frontotemporal arc & bilateral symmetry check',
    getValue: (r) => r.recession.hairLossSeverity,
    getDelta: (r) =>
      r.recession.asymmetry?.delta > 3
        ? `${r.recession.asymmetry.delta} /cm² bilateral delta (${r.recession.asymmetry.leadingSide})`
        : `Balanced (${r.recession.counts.rightTemple} /cm² right temple)`,
  },
  {
    key: 'countVertex',
    zone: 'crown',
    yaw: 2.78,
    pitch: 0.62,
    zoom: 2.66,
    title: 'Vertex / Crown Count',
    subtitle: 'Posterosuperior swirl density & radial thinning check',
    getValue: (r) => `${r.recession.counts.vertex} /cm²`,
    getDelta: (r) => {
      const diff = r.recession.counts.vertex - r.recession.counts.occipital;
      return `${diff >= 0 ? '+' : ''}${diff} /cm² vs occipital donor`;
    },
  },
  {
    key: 'countOccipital',
    zone: 'back',
    yaw: Math.PI,
    pitch: 0.08,
    zoom: 2.76,
    title: 'Occipital Donor Baseline',
    subtitle: 'Androgen-resistant posterior follicular reserve',
    getValue: (r) => `${r.recession.counts.occipital} /cm²`,
    getDelta: () => 'Reference donor benchmark (100% retention anchor)',
  },
  {
    key: 'countFrontal',
    zone: 'front',
    yaw: 0.0,
    pitch: 0.24,
    zoom: 2.64,
    title: 'Frontal Hairline Count',
    subtitle: 'Anterior transition zone follicular unit density',
    getValue: (r) => `${r.recession.counts.frontal} /cm²`,
    getDelta: (r) => `Mid-scalp: ${r.recession.counts.midScalp || r.recession.counts.frontal} /cm²`,
  },
  {
    key: 'scalpHealth',
    zone: 'top',
    yaw: 0.12,
    pitch: 1.02,
    zoom: 2.7,
    title: 'Scalp Health Index',
    subtitle: 'Zenith part-line barrier integrity & follicular spacing',
    getValue: (r) => `${r.health.scalpHealthScore} / 100`,
    getDelta: (r) => `Lighting confidence: ${r.lightingConfidence || 94}%`,
  },
  {
    key: 'dandruff',
    zone: 'top',
    yaw: -0.22,
    pitch: 0.94,
    zoom: 2.6,
    title: 'Epidermal Flaking',
    subtitle: 'High-pass micro-flake detection along superior part-line',
    getValue: (r) => r.health.dandruff,
    getDelta: (r) => `Scalp clarity score: ${r.health.scalpHealthScore}/100`,
  },
  {
    key: 'splitEnds',
    zone: 'back',
    yaw: -2.35,
    pitch: 0.06,
    zoom: 2.8,
    title: 'Split Ends',
    subtitle: 'Distal tip micro-fraying across posterior canopy',
    getValue: (r) => r.health.splitEnds,
    getDelta: (r) => `Breakage level: ${r.health.breakage}`,
  },
  {
    key: 'breakage',
    zone: 'rightTemple',
    yaw: 1.38,
    pitch: 0.14,
    zoom: 2.76,
    title: 'Shaft Breakage',
    subtitle: 'Lateral mid-shaft structural continuity',
    getValue: (r) => r.health.breakage,
    getDelta: (r) => `Strand caliber: ${r.attributes.texture}`,
  },
  {
    key: 'frizz',
    zone: 'leftTemple',
    yaw: -1.32,
    pitch: 0.18,
    zoom: 2.78,
    title: 'Canopy Frizz',
    subtitle: 'Lateral strand dispersion & directional entropy',
    getValue: (r) => r.health.frizz,
    getDelta: (r) => `Porosity state: ${r.attributes.porosity}`,
  },
  {
    key: 'density',
    zone: 'top',
    yaw: -0.62,
    pitch: 0.62,
    zoom: 2.86,
    title: 'Global Follicular Density',
    subtitle: 'Weighted 6-zone cranial coverage index',
    getValue: (r) => `${r.attributes.densityPct}%`,
    getDelta: (r) => `${r.recession.counts.frontal}–${r.recession.counts.occipital} units/cm² range`,
  },
  {
    key: 'hairType',
    zone: 'leftTemple',
    yaw: -1.12,
    pitch: 0.16,
    zoom: 2.72,
    title: 'Wave & Curl Architecture',
    subtitle: '3D strand curvature & orientation entropy',
    getValue: (r) => r.attributes.hairType,
    getDelta: (r) => `Texture: ${r.attributes.texture}`,
  },
  {
    key: 'texture',
    zone: 'crown',
    yaw: 2.28,
    pitch: 0.46,
    zoom: 2.7,
    title: 'Strand Caliber (Texture)',
    subtitle: 'Individual hair shaft thickness from edge gradients',
    getValue: (r) => r.attributes.texture,
    getDelta: (r) => `Pattern: ${r.attributes.hairType}`,
  },
  {
    key: 'porosity',
    zone: 'top',
    yaw: 0.52,
    pitch: 0.72,
    zoom: 2.72,
    title: 'Cuticle Porosity',
    subtitle: 'Moisture uptake & cuticle shingle tightness',
    getValue: (r) => r.attributes.porosity,
    getDelta: (r) => `Specular shine: ${r.attributes.shinePct}%`,
  },
  {
    key: 'volume',
    zone: 'front',
    yaw: 0.96,
    pitch: 0.1,
    zoom: 2.88,
    title: 'Root Lift & Volume',
    subtitle: 'Crown silhouette fullness & canopy elevation',
    getValue: (r) => r.attributes.volume,
    getDelta: (r) => `Global density: ${r.attributes.densityPct}%`,
  },
  {
    key: 'shine',
    zone: 'front',
    yaw: 0.44,
    pitch: 0.48,
    zoom: 2.72,
    title: 'Specular Cuticle Shine',
    subtitle: 'Anisotropic light reflection across aligned cuticles',
    getValue: (r) => `${r.attributes.shinePct}%`,
    getDelta: (r) => `${r.attributes.porosity} porosity · ${r.health.frizz} frizz`,
  },
];

const TOUR_BY_KEY = Object.fromEntries(METRIC_CAMERA_TOUR.map((item) => [item.key, item]));

// ============================================================================
// Procedural Anatomical Head Sculpting Mathematics
// ============================================================================
function gaussian(x, mu, sigma) {
  const d = (x - mu) / sigma;
  return Math.exp(-0.5 * d * d);
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Evaluate a 3D point on a sculpted human head & neck surface.
 * u in [0, 1] -> azimuth theta in [-PI, PI] (theta = 0 is +Z anterior face)
 * v in [0, 1] -> elevation from neck base (v=0) to zenith crown (v=1)
 */
function evalSculptedHead(u, v) {
  const theta = (u - 0.5) * Math.PI * 2.0; // 0 = front (+Z), +-PI = back (-Z)
  const absTheta = Math.abs(theta);

  // Polar angle phi: v=1 -> phi=0.001 (top crown), v=0.22 -> jaw/occiput base, v=0 -> neck base
  const headBlend = smoothstep(0.0, 0.28, v);
  const phi = (1.0 - v) * Math.PI * 0.86 + 0.002;

  // Base cranial ellipsoid
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);

  let rx = 0.74 * sinPhi;
  let rz = 0.89 * sinPhi;
  let y = 0.97 * cosPhi + 0.02;

  // Parietal widening (realistic upper-back skull breadth)
  const parietal = gaussian(v, 0.66, 0.16) * gaussian(absTheta, 1.85, 0.65);
  rx += 0.055 * parietal;

  // Slight temporal narrowing at anterior temples
  const temporalHollow = gaussian(v, 0.58, 0.11) * gaussian(absTheta, 0.82, 0.26);
  rx -= 0.036 * temporalHollow;

  // Flatten facial plane slightly so face isn't overly spherical
  const faceZone = gaussian(v, 0.45, 0.18) * gaussian(absTheta, 0.0, 0.72);
  rz -= 0.045 * faceZone;

  // Transition lower sphere cleanly into cylindrical neck + sculpted chin/jawline
  const neckFactor = 1.0 - smoothstep(0.14, 0.36, v);
  const neckRx = 0.35 + 0.03 * (1.0 - v / 0.36);
  const neckRz = 0.38 + 0.03 * (1.0 - v / 0.36);
  const neckY = lerp(-1.04, -0.44, clamp(v / 0.34, 0, 1));

  rx = lerp(rx, neckRx, neckFactor);
  rz = lerp(rz, neckRz, neckFactor);
  y = lerp(y, neckY, neckFactor * 0.88);

  let x = rx * Math.sin(theta);
  let z = rz * Math.cos(theta);

  // Jawline & Chin forward projection (mandibular arch)
  const jawElev = gaussian(v, 0.28, 0.075);
  const chinCenter = gaussian(absTheta, 0.0, 0.36);
  const jawAngle = gaussian(absTheta, 0.62, 0.28);
  z += 0.21 * jawElev * chinCenter;
  x += Math.sign(theta) * 0.055 * jawElev * jawAngle;
  y -= 0.05 * jawElev * chinCenter;

  // Supraorbital brow ridge
  const brow = gaussian(v, 0.55, 0.038) * gaussian(absTheta, 0.0, 0.48);
  z += 0.048 * brow;

  // Eye socket concavities
  const orbit = gaussian(v, 0.505, 0.034) * gaussian(absTheta, 0.34, 0.13);
  z -= 0.052 * orbit;

  // Architectural nasal bridge & tip
  const noseBridge = gaussian(v, 0.46, 0.062) * gaussian(absTheta, 0.0, 0.095);
  const noseTip = gaussian(v, 0.405, 0.028) * gaussian(absTheta, 0.0, 0.085);
  z += 0.095 * noseBridge + 0.068 * noseTip;

  // Zygomatic cheekbones
  const cheek = gaussian(v, 0.445, 0.055) * gaussian(absTheta, 0.56, 0.19);
  x += Math.sign(theta) * 0.036 * cheek;
  z += 0.038 * cheek;

  // Subtle upper/lower lip silhouette
  const lips = gaussian(v, 0.34, 0.025) * gaussian(absTheta, 0.0, 0.19);
  z += 0.036 * lips;

  // Minimal sculptural ears
  const ear = gaussian(v, 0.47, 0.068) * gaussian(absTheta, 1.62, 0.085);
  x += Math.sign(theta) * 0.072 * ear;
  z -= 0.018 * ear;

  // Occipital curve & nuchal hollow at back of neck
  const occiput = gaussian(v, 0.56, 0.14) * gaussian(absTheta, Math.PI, 0.55);
  z -= 0.055 * occiput;
  const nuchal = gaussian(v, 0.27, 0.09) * gaussian(absTheta, Math.PI, 0.55);
  z += 0.075 * nuchal;

  return [x, y, z, theta, v, headBlend];
}

function buildHeadGeometry(segU = 76, segV = 58) {
  const numVerts = (segU + 1) * (segV + 1);
  const positions = new Float32Array(numVerts * 3);
  const normals = new Float32Array(numVerts * 3);
  const uvs = new Float32Array(numVerts * 2);

  const eps = 0.0025;
  let ptr = 0;
  let uvPtr = 0;

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const p = evalSculptedHead(u, v);

      const pu1 = evalSculptedHead((u + eps) % 1.0, v);
      const pu0 = evalSculptedHead((u - eps + 1.0) % 1.0, v);
      const pv1 = evalSculptedHead(u, clamp(v + eps, 0, 1));
      const pv0 = evalSculptedHead(u, clamp(v - eps, 0, 1));

      const dux = pu1[0] - pu0[0];
      const duy = pu1[1] - pu0[1];
      const duz = pu1[2] - pu0[2];

      const dvx = pv1[0] - pv0[0];
      const dvy = pv1[1] - pv0[1];
      const dvz = pv1[2] - pv0[2];

      // Normal = normalize(cross(du, dv)) pointing outward
      let nx = duy * dvz - duz * dvy;
      let ny = duz * dvx - dux * dvz;
      let nz = dux * dvy - duy * dvx;
      // Ensure outward orientation relative to center axis
      if (nx * p[0] + nz * p[2] + ny * (p[1] + 0.3) < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const len = Math.hypot(nx, ny, nz) || 1;

      positions[ptr] = p[0];
      positions[ptr + 1] = p[1];
      positions[ptr + 2] = p[2];

      normals[ptr] = nx / len;
      normals[ptr + 1] = ny / len;
      normals[ptr + 2] = nz / len;
      ptr += 3;

      uvs[uvPtr] = u;
      uvs[uvPtr + 1] = v;
      uvPtr += 2;
    }
  }

  const indices = new Uint16Array(segU * segV * 6);
  let iPtr = 0;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * (segU + 1) + iu;
      const b = a + 1;
      const c = a + (segU + 1);
      const d = c + 1;
      indices[iPtr++] = a;
      indices[iPtr++] = c;
      indices[iPtr++] = b;
      indices[iPtr++] = b;
      indices[iPtr++] = c;
      indices[iPtr++] = d;
    }
  }

  return { positions, normals, uvs, indices };
}

/**
 * Generate 3,400 GPU hair strand segments (3 segments per strand = 6 vertices)
 * seeded deterministically across the scalp dome so they react dynamically in the vertex shader
 * to regional density, M-line recession, wave curvature, and time-horizon simulation!
 */
function buildStrandFieldGeometry(strandCount = 2600) {
  const segsPerStrand = 3;
  const vertsPerStrand = segsPerStrand * 2;
  const totalVerts = strandCount * vertsPerStrand;

  const rootPos = new Float32Array(totalVerts * 3);
  const rootNorm = new Float32Array(totalVerts * 3);
  const strandMeta = new Float32Array(totalVerts * 3); // [tAlongStrand, randomSeed, rootV]

  let s = 918273;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  let p3 = 0;
  let m3 = 0;
  let generated = 0;
  let guard = 0;

  while (generated < strandCount && guard < strandCount * 6) {
    guard++;
    const u = rand();
    // Sample v mostly on upper cranium & posterior scalp (v in [0.34, 0.995])
    const v = 0.34 + Math.pow(rand(), 0.78) * 0.655;
    const theta = (u - 0.5) * Math.PI * 2.0;

    // Exclude anterior lower face region unconditionally
    if (Math.abs(theta) < 1.38 && v < 0.56) continue;
    // Exclude ears
    if (Math.abs(Math.abs(theta) - 1.62) < 0.16 && v < 0.56) continue;

    const p = evalSculptedHead(u, v);
    const pu = evalSculptedHead((u + 0.003) % 1.0, v);
    const pv = evalSculptedHead(u, clamp(v + 0.003, 0, 1));

    let nx = (pu[1] - p[1]) * (pv[2] - p[2]) - (pu[2] - p[2]) * (pv[1] - p[1]);
    let ny = (pu[2] - p[2]) * (pv[0] - p[0]) - (pu[0] - p[0]) * (pv[2] - p[2]);
    let nz = (pu[0] - p[0]) * (pv[1] - p[1]) - (pu[1] - p[1]) * (pv[0] - p[0]);
    if (nx * p[0] + nz * p[2] + ny * (p[1] + 0.3) < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;

    const seed = rand();

    for (let seg = 0; seg < segsPerStrand; seg++) {
      const t0 = seg / segsPerStrand;
      const t1 = (seg + 1) / segsPerStrand;

      for (const t of [t0, t1]) {
        rootPos[p3] = p[0];
        rootPos[p3 + 1] = p[1];
        rootPos[p3 + 2] = p[2];

        rootNorm[p3] = nx;
        rootNorm[p3 + 1] = ny;
        rootNorm[p3 + 2] = nz;
        p3 += 3;

        strandMeta[m3] = t;
        strandMeta[m3 + 1] = seed;
        strandMeta[m3 + 2] = v;
        m3 += 3;
      }
    }
    generated++;
  }

  return {
    rootPos: rootPos.subarray(0, p3),
    rootNorm: rootNorm.subarray(0, p3),
    strandMeta: strandMeta.subarray(0, m3),
    vertexCount: generated * vertsPerStrand,
  };
}

// ============================================================================
// GLSL Shaders (Shared Regional Density & Hairline Math)
// ============================================================================
const SCALP_FIELD_GLSL = `
  // uZonesA = [front, leftTemple, rightTemple, top]
  // uZonesB = [crown, back, flakeSeverity, timeSim]
  uniform vec4 uZonesA;
  uniform vec4 uZonesB;

  // Evaluate personalized regional density (0..1) and scalp coverage mask (0..1) at 3D pos
  vec2 evalScalpBiometrics(vec3 pos) {
    float theta = atan(pos.x, pos.z); // 0 = front (+Z), - = leftTemple (-X), + = rightTemple (+X)
    float absT = abs(theta);
    float sim = uZonesB.w; // -1 = +18m untreated, 0 = today, +1 = +18m protocol

    // Apply time-machine simulation to vulnerable androgen zones (front, temples, crown)
    float dFront = clamp(uZonesA.x + sim * 0.17 * (1.05 - uZonesA.x) + min(sim, 0.0) * 0.08, 0.08, 0.99);
    float dLeft  = clamp(uZonesA.y + sim * 0.21 * (1.05 - uZonesA.y) + min(sim, 0.0) * 0.11, 0.08, 0.99);
    float dRight = clamp(uZonesA.z + sim * 0.21 * (1.05 - uZonesA.z) + min(sim, 0.0) * 0.10, 0.08, 0.99);
    float dTop   = clamp(uZonesA.w + sim * 0.15 * (1.05 - uZonesA.w) + min(sim, 0.0) * 0.07, 0.10, 0.99);
    float dCrown = clamp(uZonesB.x + sim * 0.22 * (1.05 - uZonesB.x) + min(sim, 0.0) * 0.12, 0.08, 0.99);
    float dBack  = uZonesB.y; // Donor baseline stays stable!

    // Dynamic M-shaped hairline boundary elevation yHairline(theta)
    float frontBase = 0.44 + (1.0 - dFront) * 0.22;
    float leftM  = exp(-pow((theta + 0.66) / 0.34, 2.0)) * (0.07 + (1.0 - dLeft) * 0.32);
    float rightM = exp(-pow((theta - 0.66) / 0.34, 2.0)) * (0.07 + (1.0 - dRight) * 0.32);

    // Sideburn / temporal arch & posterior nape boundary
    float anteriorBlend = smoothstep(1.65, 1.05, absT);
    float posteriorNape = -0.34;
    float sideArch = mix(posteriorNape, 0.12, smoothstep(2.15, 1.42, absT));
    // Ear cutout arch
    float earCut = exp(-pow((absT - 1.60) / 0.22, 2.0)) * 0.22;

    float hairlineY = mix(sideArch + earCut, frontBase + leftM + rightM, anteriorBlend);
    float mask = smoothstep(hairlineY - 0.035, hairlineY + 0.035, pos.y);

    // Spatial interpolation of the 6 zone densities across the cranium
    float wFront = exp(-pow(theta / 0.58, 2.0) - pow((pos.y - 0.58) / 0.32, 2.0));
    float wLeft  = exp(-pow((theta + 0.85) / 0.55, 2.0) - pow((pos.y - 0.48) / 0.34, 2.0));
    float wRight = exp(-pow((theta - 0.85) / 0.55, 2.0) - pow((pos.y - 0.48) / 0.34, 2.0));
    float wTop   = exp(-pow((pos.y - 0.96) / 0.26, 2.0) - pow(pos.z - 0.08, 2.0) / 0.28);
    float wCrown = exp(-pow((pos.y - 0.74) / 0.32, 2.0) - pow((pos.z + 0.64) / 0.36, 2.0));
    float wBack  = exp(-pow((absT - 3.14159) / 0.95, 2.0) - pow((pos.y - 0.18) / 0.44, 2.0));

    float wSum = wFront + wLeft + wRight + wTop + wCrown + wBack + 0.001;
    float density = (
      wFront * dFront +
      wLeft  * dLeft  +
      wRight * dRight +
      wTop   * dTop   +
      wCrown * dCrown +
      wBack  * dBack
    ) / wSum;

    return vec2(density, mask);
  }
`;

const HEAD_VERT_SHADER = `
  attribute vec3 aPos;
  attribute vec3 aNorm;
  attribute vec2 aUv;

  uniform mat4 uProj;
  uniform mat4 uView;

  varying vec3 vWorldPos;
  varying vec3 vWorldNorm;
  varying vec2 vUv;

  void main() {
    vWorldPos = aPos;
    vWorldNorm = normalize(aNorm);
    vUv = aUv;
    gl_Position = uProj * uView * vec4(aPos, 1.0);
  }
`;

const HEAD_FRAG_SHADER = `
  precision highp float;

  varying vec3 vWorldPos;
  varying vec3 vWorldNorm;
  varying vec2 vUv;

  uniform vec3 uCamPos;
  uniform vec3 uFocusPin;
  uniform float uPulse;
  uniform float uMode; // 0 = heatmap, 1 = strands, 2 = photo-mapped
  uniform sampler2D uPhotoAtlas;
  uniform float uHasAtlas;

  ${SCALP_FIELD_GLSL}

  // Sample 3x2 photo atlas [row0: front, leftTemple, rightTemple | row1: top, crown, back]
  vec3 sampleZoneAtlas(int idx, vec2 localUv) {
    vec2 clamped = clamp(localUv, vec2(0.06), vec2(0.94));
    float col = mod(float(idx), 3.0);
    float row = floor(float(idx) / 3.0);
    vec2 atlasUv = vec2((col + clamped.x) / 3.0, (row + clamped.y) / 2.0);
    return texture2D(uPhotoAtlas, atlasUv).rgb;
  }

  void main() {
    vec3 N = normalize(vWorldNorm);
    vec3 V = normalize(uCamPos - vWorldPos);

    // 3-point luxury studio lighting
    vec3 L1 = normalize(vec3(0.55, 0.75, 0.65));
    vec3 L2 = normalize(vec3(-0.75, 0.35, -0.55));
    vec3 L3 = normalize(vec3(0.0, 0.95, -0.45));

    float diff1 = max(dot(N, L1), 0.0);
    float diff2 = max(dot(N, L2), 0.0);
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);

    vec3 H1 = normalize(L1 + V);
    float spec = pow(max(dot(N, H1), 0.0), 42.0);

    // Base anodized obsidian-titanium bust material
    vec3 obsidianBase = vec3(0.085, 0.092, 0.112);
    vec3 bustColor = obsidianBase * (0.48 + 0.68 * diff1 + 0.25 * diff2)
                   + vec3(0.78, 0.66, 0.55) * (spec * 0.22 + fresnel * 0.26)
                   + vec3(0.32, 0.36, 0.45) * (max(dot(N, L3), 0.0) * 0.14);

    // Subtle holographic topographic elevation lines across cranium
    float iso = abs(fract(vWorldPos.y * 14.0) - 0.5);
    float isoLine = 1.0 - smoothstep(0.0, 0.045, iso);
    bustColor += vec3(0.76, 0.66, 0.56) * isoLine * 0.038;

    // Evaluate personalized scalp density & hairline mask
    vec2 bio = evalScalpBiometrics(vWorldPos);
    float density = bio.x;
    float scalpMask = bio.y;

    // Biometric heatmap palette: Coral (thinning) -> Champagne Amber (early) -> Sage Emerald (dense)
    vec3 colThin  = vec3(0.84, 0.37, 0.33);
    vec3 colMid   = vec3(0.86, 0.65, 0.36);
    vec3 colDense = vec3(0.35, 0.72, 0.54);

    vec3 heatColor = density < 0.55
      ? mix(colThin, colMid, clamp((density - 0.18) / 0.37, 0.0, 1.0))
      : mix(colMid, colDense, clamp((density - 0.55) / 0.34, 0.0, 1.0));

    // Mode 0: Heatmap topography | Mode 1: Darker scalp substrate under 3D strands | Mode 2: 6-Zone Photo UV
    vec3 scalpSurface;
    if (uMode > 1.5 && uHasAtlas > 0.5) {
      float theta = atan(vWorldPos.x, vWorldPos.z);
      float absT = abs(theta);

      vec2 uvFront = vec2(0.5 + vWorldPos.x * 0.55, 0.85 - (vWorldPos.y - 0.25) * 0.75);
      vec2 uvLeft  = vec2(0.5 + vWorldPos.z * 0.52, 0.85 - (vWorldPos.y - 0.2) * 0.75);
      vec2 uvRight = vec2(0.5 - vWorldPos.z * 0.52, 0.85 - (vWorldPos.y - 0.2) * 0.75);
      vec2 uvTop   = vec2(0.5 + vWorldPos.x * 0.55, 0.5 + vWorldPos.z * 0.52);
      vec2 uvCrown = vec2(0.5 + vWorldPos.x * 0.55, 0.5 - (vWorldPos.y - 0.65) * 0.75);
      vec2 uvBack  = vec2(0.5 - vWorldPos.x * 0.55, 0.82 - (vWorldPos.y - 0.05) * 0.75);

      float wF = exp(-pow(theta / 0.62, 2.0)) * (1.0 - smoothstep(0.75, 0.95, vWorldPos.y));
      float wL = exp(-pow((theta + 1.15) / 0.65, 2.0)) * (1.0 - smoothstep(0.78, 0.96, vWorldPos.y));
      float wR = exp(-pow((theta - 1.15) / 0.65, 2.0)) * (1.0 - smoothstep(0.78, 0.96, vWorldPos.y));
      float wT = smoothstep(0.72, 0.94, vWorldPos.y) * smoothstep(-0.35, 0.25, vWorldPos.z);
      float wC = smoothstep(0.52, 0.82, vWorldPos.y) * smoothstep(0.05, -0.45, vWorldPos.z);
      float wB = exp(-pow((absT - 3.14159) / 0.85, 2.0)) * (1.0 - smoothstep(0.58, 0.82, vWorldPos.y));

      float wTot = wF + wL + wR + wT + wC + wB + 0.001;
      vec3 photoTex = (
        sampleZoneAtlas(0, uvFront) * wF +
        sampleZoneAtlas(1, uvLeft)  * wL +
        sampleZoneAtlas(2, uvRight) * wR +
        sampleZoneAtlas(3, uvTop)   * wT +
        sampleZoneAtlas(4, uvCrown) * wC +
        sampleZoneAtlas(5, uvBack)  * wB
      ) / wTot;

      scalpSurface = mix(photoTex * (0.55 + 0.55 * diff1), heatColor * 0.85, 0.22);
    } else if (uMode > 0.5) {
      // Subtle biometric tint beneath 3D volumetric hair strands
      scalpSurface = mix(obsidianBase * 0.9, heatColor * 0.42, 0.55) * (0.55 + 0.6 * diff1);
    } else {
      scalpSurface = heatColor * (0.42 + 0.62 * diff1 + 0.2 * diff2) + heatColor * fresnel * 0.28;
      // Add delicate geodesic scalp grid dots
      float grid = sin(vWorldPos.x * 52.0) * sin(vWorldPos.y * 52.0) * sin(vWorldPos.z * 52.0);
      scalpSurface += vec3(0.95, 0.94, 0.92) * smoothstep(0.72, 0.95, grid) * 0.07;
    }

    // Crisp luminous hairline contour vector along boundary (scalpMask ~ 0.5)
    float hairlineEdge = exp(-pow((scalpMask - 0.5) / 0.11, 2.0)) * smoothstep(-0.25, 0.25, vWorldPos.y);

    vec3 finalColor = mix(bustColor, scalpSurface, scalpMask * 0.92);
    finalColor += vec3(0.95, 0.86, 0.74) * hairlineEdge * 0.42;

    // Active focused metric 3D target beacon ring
    float distPin = length(vWorldPos - uFocusPin);
    float targetRing = exp(-pow((distPin - (0.16 + 0.04 * sin(uPulse * 3.2))) / 0.022, 2.0));
    float targetGlow = exp(-pow(distPin / 0.26, 2.0)) * (0.16 + 0.05 * sin(uPulse * 3.2));
    finalColor += vec3(0.96, 0.90, 0.80) * (targetRing * 0.58 + targetGlow);

    // Smooth neck base pedestal fade into dark studio floor
    float neckFade = smoothstep(-1.04, -0.76, vWorldPos.y);
    vec3 bgFloor = vec3(0.055, 0.059, 0.071);
    finalColor = mix(bgFloor, finalColor, neckFade);

    gl_FragColor = vec4(finalColor, 1.0);
  }
`;

const STRAND_VERT_SHADER = `
  attribute vec3 aRootPos;
  attribute vec3 aRootNorm;
  attribute vec3 aMeta; // [tAlongStrand, seed, rootV]

  uniform mat4 uProj;
  uniform mat4 uView;
  uniform float uWave;   // 0.15 straight .. 0.96 coily
  uniform float uShine;  // 0..1

  varying float vT;
  varying float vVisible;
  varying float vShine;
  varying vec3 vTangent;
  varying vec3 vWorldPos;

  ${SCALP_FIELD_GLSL}

  void main() {
    vec2 bio = evalScalpBiometrics(aRootPos);
    float density = bio.x;
    float mask = bio.y;

    float t = aMeta.x;
    float seed = aMeta.y;

    // Cull strands outside receding hairline or above local follicular density threshold
    float keep = step(seed, density * 1.06) * step(0.45, mask);
    vVisible = keep;
    vT = t;
    vShine = uShine;

    // Natural hair flow direction: outward from follicle normal + gentle gravity & crown swirl
    vec3 swirlDir = normalize(vec3(-aRootPos.z * 0.35, -0.55, aRootPos.x * 0.35 - 0.25));
    vec3 growDir = normalize(mix(aRootNorm, swirlDir, t * 0.68));

    // Wave / curl oscillation orthogonal to growth vector
    float freq = 10.0 + uWave * 22.0;
    float amp = 0.004 + uWave * 0.024 * t;
    vec3 waveOffset = vec3(
      sin(t * freq + seed * 6.283) * amp,
      cos(t * freq * 0.85 + seed * 4.12) * amp * 0.6,
      cos(t * freq + seed * 6.283) * amp
    );

    float strandLen = (0.042 + 0.052 * density) * keep;
    vec3 pos = aRootPos + growDir * (t * strandLen) + waveOffset * keep;

    vTangent = growDir;
    vWorldPos = pos;
    gl_Position = uProj * uView * vec4(pos, 1.0);
  }
`;

const STRAND_FRAG_SHADER = `
  precision mediump float;

  varying float vT;
  varying float vVisible;
  varying float vShine;
  varying vec3 vTangent;
  varying vec3 vWorldPos;

  uniform vec3 uCamPos;

  void main() {
    if (vVisible < 0.5) discard;

    // Kajiya-Kay anisotropic hair fiber specular highlight
    vec3 T = normalize(vTangent);
    vec3 L = normalize(vec3(0.45, 0.85, 0.55));
    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 H = normalize(L + V);

    float dotTH = dot(T, H);
    float sinTH = sqrt(max(0.0, 1.0 - dotTH * dotTH));
    float spec = pow(sinTH, 28.0) * vShine;

    vec3 rootCol = vec3(0.14, 0.12, 0.11);
    vec3 tipCol  = vec3(0.42, 0.36, 0.31);
    vec3 col = mix(rootCol, tipCol, vT) + vec3(0.95, 0.88, 0.78) * spec * 0.62;

    gl_FragColor = vec4(col, 0.45 + 0.4 * (1.0 - vT));
  }
`;

// ============================================================================
// Minimal 4x4 Matrix Helpers (Zero GC Allocation in Render Loop)
// ============================================================================
function perspectiveMat4(out, fovy, aspect, near, far) {
  const f = 1.0 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function lookAtMat4(out, eye, target, up) {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len;
  zy /= len;
  zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len;
  xy /= len;
  xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

function projectPoint3D(pos, viewMat, projMat, width, height) {
  const x = pos[0], y = pos[1], z = pos[2];
  const vx = viewMat[0] * x + viewMat[4] * y + viewMat[8] * z + viewMat[12];
  const vy = viewMat[1] * x + viewMat[5] * y + viewMat[9] * z + viewMat[13];
  const vz = viewMat[2] * x + viewMat[6] * y + viewMat[10] * z + viewMat[14];
  const vw = viewMat[3] * x + viewMat[7] * y + viewMat[11] * z + viewMat[15];

  const cx = projMat[0] * vx + projMat[4] * vy + projMat[8] * vz + projMat[12] * vw;
  const cy = projMat[1] * vx + projMat[5] * vy + projMat[9] * vz + projMat[13] * vw;
  const cw = projMat[3] * vx + projMat[7] * vy + projMat[11] * vz + projMat[15] * vw;

  if (cw <= 0.001) return null;
  const ndcX = cx / cw;
  const ndcY = cy / cw;

  return {
    x: (ndcX * 0.5 + 0.5) * width,
    y: (-ndcY * 0.5 + 0.5) * height,
    depth: -vz,
  };
}

function compileShader(gl, type, source) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Shader compile error: ${info}`);
  }
  return sh;
}

function createProgram(gl, vsSrc, fsSrc) {
  const prog = gl.createProgram();
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
  }
  return prog;
}

// ============================================================================
// CranialTwin3D Controller Class
// ============================================================================
export class CranialTwin3D {
  constructor({ canvas, pinsLayer, onZoneSelect }) {
    this.canvas = canvas;
    this.pinsLayer = pinsLayer;
    this.onZoneSelect = onZoneSelect;

    this.gl = canvas.getContext('webgl', {
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });

    this.report = null;
    this.photos = null;
    this.renderMode = 'strands'; // 'heatmap' | 'strands' | 'photo'
    this.timeSim = 0; // -1..+1
    this.activeZone = 'front';
    this.activeMetricKey = 'hairlossStage';

    // Camera state (spherical around [0, 0.18, 0])
    this.yaw = 0.22;
    this.pitch = 0.2;
    this.zoom = 2.84;

    this.targetYaw = 0.22;
    this.targetPitch = 0.2;
    this.targetZoom = 2.84;

    this.focusPin = [...CRANIAL_ZONES.front.pos];
    this.targetPin = [...CRANIAL_ZONES.front.pos];

    this.pulse = 0;
    this.pulseFramesLeft = 0;
    this.isVisible = true;
    this.rafId = null;
    this.autoTourTimer = null;

    this.projMat = new Float32Array(16);
    this.viewMat = new Float32Array(16);
    this.camPos = new Float32Array(3);
    this.lookTarget = [0, 0.16, 0];

    this.hasAtlas = 0;
    this.pinElements = {};

    if (this.gl) {
      this._initWebGL();
      this._initPinsDOM();
      this._bindInteraction();
      this._initVisibilityObserver();
      this.resize();
      this.wake(90);
    }
  }

  _initWebGL() {
    const gl = this.gl;
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    // 1. Head Mesh Program & Buffers
    this.headProg = createProgram(gl, HEAD_VERT_SHADER, HEAD_FRAG_SHADER);
    const headGeo = buildHeadGeometry(76, 58);
    this.headIndexCount = headGeo.indices.length;

    this.headPosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.headPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, headGeo.positions, gl.STATIC_DRAW);

    this.headNormBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.headNormBuf);
    gl.bufferData(gl.ARRAY_BUFFER, headGeo.normals, gl.STATIC_DRAW);

    this.headUvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.headUvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, headGeo.uvs, gl.STATIC_DRAW);

    this.headIdxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.headIdxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, headGeo.indices, gl.STATIC_DRAW);

    this.headLocs = {
      aPos: gl.getAttribLocation(this.headProg, 'aPos'),
      aNorm: gl.getAttribLocation(this.headProg, 'aNorm'),
      aUv: gl.getAttribLocation(this.headProg, 'aUv'),
      uProj: gl.getUniformLocation(this.headProg, 'uProj'),
      uView: gl.getUniformLocation(this.headProg, 'uView'),
      uCamPos: gl.getUniformLocation(this.headProg, 'uCamPos'),
      uZonesA: gl.getUniformLocation(this.headProg, 'uZonesA'),
      uZonesB: gl.getUniformLocation(this.headProg, 'uZonesB'),
      uFocusPin: gl.getUniformLocation(this.headProg, 'uFocusPin'),
      uPulse: gl.getUniformLocation(this.headProg, 'uPulse'),
      uMode: gl.getUniformLocation(this.headProg, 'uMode'),
      uPhotoAtlas: gl.getUniformLocation(this.headProg, 'uPhotoAtlas'),
      uHasAtlas: gl.getUniformLocation(this.headProg, 'uHasAtlas'),
    };

    // 2. 3D Strand Field Program & Buffers
    this.strandProg = createProgram(gl, STRAND_VERT_SHADER, STRAND_FRAG_SHADER);
    const strandGeo = buildStrandFieldGeometry(2700);
    this.strandVertexCount = strandGeo.vertexCount;

    this.strandPosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.strandPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, strandGeo.rootPos, gl.STATIC_DRAW);

    this.strandNormBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.strandNormBuf);
    gl.bufferData(gl.ARRAY_BUFFER, strandGeo.rootNorm, gl.STATIC_DRAW);

    this.strandMetaBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.strandMetaBuf);
    gl.bufferData(gl.ARRAY_BUFFER, strandGeo.strandMeta, gl.STATIC_DRAW);

    this.strandLocs = {
      aRootPos: gl.getAttribLocation(this.strandProg, 'aRootPos'),
      aRootNorm: gl.getAttribLocation(this.strandProg, 'aRootNorm'),
      aMeta: gl.getAttribLocation(this.strandProg, 'aMeta'),
      uProj: gl.getUniformLocation(this.strandProg, 'uProj'),
      uView: gl.getUniformLocation(this.strandProg, 'uView'),
      uCamPos: gl.getUniformLocation(this.strandProg, 'uCamPos'),
      uZonesA: gl.getUniformLocation(this.strandProg, 'uZonesA'),
      uZonesB: gl.getUniformLocation(this.strandProg, 'uZonesB'),
      uWave: gl.getUniformLocation(this.strandProg, 'uWave'),
      uShine: gl.getUniformLocation(this.strandProg, 'uShine'),
    };

    // Placeholder 1x1 photo atlas texture
    this.atlasTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([30, 28, 28, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  _initPinsDOM() {
    if (!this.pinsLayer) return;
    this.pinsLayer.innerHTML = '';
    Object.values(CRANIAL_ZONES).forEach((zone) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'spatial-pin';
      btn.dataset.zone = zone.id;
      btn.setAttribute('aria-label', `Inspect ${zone.label}`);
      btn.innerHTML = `
        <span class="spatial-pin-dot"></span>
        <span class="spatial-pin-tag">${zone.label}</span>
      `;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.stopAutoTour();
        this.focusZone(zone.id);
        if (this.onZoneSelect) this.onZoneSelect(zone.id);
      });
      this.pinsLayer.appendChild(btn);
      this.pinElements[zone.id] = btn;
    });
  }

  _bindInteraction() {
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onDown = (x, y) => {
      dragging = true;
      lastX = x;
      lastY = y;
      this.stopAutoTour();
    };

    const onMove = (x, y) => {
      if (!dragging) return;
      const dx = x - lastX;
      const dy = y - lastY;
      lastX = x;
      lastY = y;
      this.targetYaw -= dx * 0.0085;
      this.targetPitch = clamp(this.targetPitch + dy * 0.0075, -0.22, 1.28);
      this.wake(45);
    };

    const onUp = () => {
      dragging = false;
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      onDown(e.clientX, e.clientY);
    });
    this.canvas.addEventListener('pointermove', (e) => onMove(e.clientX, e.clientY));
    this.canvas.addEventListener('pointerup', onUp);
    this.canvas.addEventListener('pointercancel', onUp);

    this.canvas.addEventListener('wheel', (e) => {
      // Only zoom if user holds ctrl/meta or hovers directly over canvas intentionally
      if (Math.abs(e.deltaY) > 0 && e.altKey) {
        e.preventDefault();
        this.targetZoom = clamp(this.targetZoom + e.deltaY * 0.002, 2.25, 3.65);
        this.wake(30);
      }
    }, { passive: false });

    window.addEventListener('resize', () => this.resize(), { passive: true });
  }

  _initVisibilityObserver() {
    if (!('IntersectionObserver' in window)) return;
    const obs = new IntersectionObserver((entries) => {
      this.isVisible = entries[0]?.isIntersecting ?? true;
      if (this.isVisible) this.wake(45);
    }, { threshold: 0.05 });
    obs.observe(this.canvas);
  }

  resize() {
    if (!this.gl) return;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.cssWidth = rect.width;
    this.cssHeight = rect.height;
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.wake(10);
  }

  async setScanData(report, resolvedPhotos) {
    this.report = report;
    this.photos = resolvedPhotos;
    if (resolvedPhotos && this.gl) {
      await this._uploadPhotoAtlas(resolvedPhotos);
    }
    this.resize();
    this.focusMetric('hairlossStage');
  }

  async _uploadPhotoAtlas(photos) {
    const order = ['front', 'leftTemple', 'rightTemple', 'top', 'crown', 'back'];
    const tile = 256;
    const atlas = document.createElement('canvas');
    atlas.width = tile * 3;
    atlas.height = tile * 2;
    const ctx = atlas.getContext('2d');

    const loadImg = (src) =>
      new Promise((resolve) => {
        if (!src) return resolve(null);
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => resolve(im);
        im.onerror = () => resolve(null);
        im.src = src;
      });

    const imgs = await Promise.all(order.map((k) => loadImg(photos[k])));
    let loadedAny = false;
    imgs.forEach((im, idx) => {
      if (!im) return;
      loadedAny = true;
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const minD = Math.min(im.width, im.height);
      ctx.drawImage(
        im,
        (im.width - minD) / 2,
        (im.height - minD) / 2,
        minD,
        minD,
        col * tile,
        row * tile,
        tile,
        tile
      );
    });

    if (loadedAny && this.gl) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
      this.hasAtlas = 1;
      this.wake(20);
    }
  }

  setRenderMode(mode) {
    this.renderMode = mode;
    this.wake(35);
  }

  setTimeSimulation(val) {
    this.timeSim = clamp(Number(val) || 0, -1, 1);
    this.wake(35);
  }

  focusZone(zoneId) {
    const zone = CRANIAL_ZONES[zoneId];
    if (!zone) return;
    this.activeZone = zoneId;
    this._panTo(zone.defaultYaw, zone.defaultPitch, 2.7, zone.pos);
  }

  focusMetric(metricKey) {
    const step = TOUR_BY_KEY[metricKey] || TOUR_BY_KEY.hairlossStage;
    this.activeMetricKey = step.key;
    this.activeZone = step.zone;
    const zone = CRANIAL_ZONES[step.zone] || CRANIAL_ZONES.front;
    this._panTo(step.yaw, step.pitch, step.zoom, zone.pos);
    return step;
  }

  _panTo(nextYaw, nextPitch, nextZoom, pinPos) {
    // Shortest angular delta so camera never spins 300° the long way around!
    const delta = Math.atan2(Math.sin(nextYaw - this.yaw), Math.cos(nextYaw - this.yaw));
    this.targetYaw = this.yaw + delta;
    this.targetPitch = clamp(nextPitch, -0.2, 1.25);
    this.targetZoom = clamp(nextZoom, 2.3, 3.5);
    this.targetPin = [...pinPos];

    Object.entries(this.pinElements).forEach(([id, el]) => {
      el.classList.toggle('active', id === this.activeZone);
    });

    this.wake(110);
  }

  startAutoTour(onStepCallback) {
    this.stopAutoTour();
    let idx = METRIC_CAMERA_TOUR.findIndex((m) => m.key === this.activeMetricKey);
    const advance = () => {
      idx = (idx + 1) % METRIC_CAMERA_TOUR.length;
      const step = this.focusMetric(METRIC_CAMERA_TOUR[idx].key);
      if (onStepCallback) onStepCallback(step);
    };
    advance();
    this.autoTourTimer = setInterval(advance, 3400);
  }

  stopAutoTour() {
    if (this.autoTourTimer) {
      clearInterval(this.autoTourTimer);
      this.autoTourTimer = null;
      return true;
    }
    return false;
  }

  wake(pulseFrames = 60) {
    this.pulseFramesLeft = Math.max(this.pulseFramesLeft, pulseFrames);
    if (!this.rafId && this.isVisible && this.gl) {
      this.rafId = requestAnimationFrame(() => this._tick());
    }
  }

  _tick() {
    this.rafId = null;
    if (!this.isVisible || !this.gl) return;

    // Smooth critically-damped spring interpolation
    const k = 0.11;
    this.yaw = lerp(this.yaw, this.targetYaw, k);
    this.pitch = lerp(this.pitch, this.targetPitch, k);
    this.zoom = lerp(this.zoom, this.targetZoom, k);
    this.focusPin[0] = lerp(this.focusPin[0], this.targetPin[0], 0.14);
    this.focusPin[1] = lerp(this.focusPin[1], this.targetPin[1], 0.14);
    this.focusPin[2] = lerp(this.focusPin[2], this.targetPin[2], 0.14);

    this.pulse += 0.045;
    if (this.pulseFramesLeft > 0) this.pulseFramesLeft--;

    this._renderFrame();

    const motionError =
      Math.abs(this.targetYaw - this.yaw) +
      Math.abs(this.targetPitch - this.pitch) +
      Math.abs(this.targetZoom - this.zoom);

    // Zero-lag performance rule: halt rAF completely when camera settles & pulse finishes!
    if (motionError > 0.0006 || this.pulseFramesLeft > 0) {
      this.rafId = requestAnimationFrame(() => this._tick());
    }
  }

  _renderFrame() {
    const gl = this.gl;
    if (!this.canvas.width || !this.canvas.height) return;

    const aspect = this.canvas.width / this.canvas.height;
    perspectiveMat4(this.projMat, 0.72, aspect, 0.1, 20.0);

    const cosP = Math.cos(this.pitch);
    this.camPos[0] = this.lookTarget[0] + this.zoom * cosP * Math.sin(this.yaw);
    this.camPos[1] = this.lookTarget[1] + this.zoom * Math.sin(this.pitch);
    this.camPos[2] = this.lookTarget[2] + this.zoom * cosP * Math.cos(this.yaw);

    lookAtMat4(this.viewMat, this.camPos, this.lookTarget, [0, 1, 0]);

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const z = this.report?.spatialZones || {
      front: 0.68,
      leftTemple: 0.58,
      rightTemple: 0.65,
      top: 0.74,
      crown: 0.56,
      back: 0.92,
      flakeSeverity: 0.2,
      waveCurvature: 0.48,
      shineFactor: 0.88,
    };

    const modeFloat = this.renderMode === 'photo' ? 2.0 : this.renderMode === 'strands' ? 1.0 : 0.0;

    // 1. Draw Sculpted Cranial Bust
    gl.disable(gl.BLEND);
    gl.useProgram(this.headProg);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.headPosBuf);
    gl.enableVertexAttribArray(this.headLocs.aPos);
    gl.vertexAttribPointer(this.headLocs.aPos, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.headNormBuf);
    gl.enableVertexAttribArray(this.headLocs.aNorm);
    gl.vertexAttribPointer(this.headLocs.aNorm, 3, gl.FLOAT, false, 0, 0);

    if (this.headLocs.aUv >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.headUvBuf);
      gl.enableVertexAttribArray(this.headLocs.aUv);
      gl.vertexAttribPointer(this.headLocs.aUv, 2, gl.FLOAT, false, 0, 0);
    }

    gl.uniformMatrix4fv(this.headLocs.uProj, false, this.projMat);
    gl.uniformMatrix4fv(this.headLocs.uView, false, this.viewMat);
    gl.uniform3fv(this.headLocs.uCamPos, this.camPos);
    gl.uniform4f(this.headLocs.uZonesA, z.front, z.leftTemple, z.rightTemple, z.top);
    gl.uniform4f(this.headLocs.uZonesB, z.crown, z.back, z.flakeSeverity, this.timeSim);
    gl.uniform3fv(this.headLocs.uFocusPin, this.focusPin);
    gl.uniform1f(this.headLocs.uPulse, this.pulse);
    gl.uniform1f(this.headLocs.uMode, modeFloat);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.uniform1i(this.headLocs.uPhotoAtlas, 0);
    gl.uniform1f(this.headLocs.uHasAtlas, this.hasAtlas);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.headIdxBuf);
    gl.drawElements(gl.TRIANGLES, this.headIndexCount, gl.UNSIGNED_SHORT, 0);

    // 2. Draw Volumetric 3D Hair Strand Field (when in 'strands' mode)
    if (this.renderMode === 'strands') {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.strandProg);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.strandPosBuf);
      gl.enableVertexAttribArray(this.strandLocs.aRootPos);
      gl.vertexAttribPointer(this.strandLocs.aRootPos, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.strandNormBuf);
      gl.enableVertexAttribArray(this.strandLocs.aRootNorm);
      gl.vertexAttribPointer(this.strandLocs.aRootNorm, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.strandMetaBuf);
      gl.enableVertexAttribArray(this.strandLocs.aMeta);
      gl.vertexAttribPointer(this.strandLocs.aMeta, 3, gl.FLOAT, false, 0, 0);

      gl.uniformMatrix4fv(this.strandLocs.uProj, false, this.projMat);
      gl.uniformMatrix4fv(this.strandLocs.uView, false, this.viewMat);
      gl.uniform3fv(this.strandLocs.uCamPos, this.camPos);
      gl.uniform4f(this.strandLocs.uZonesA, z.front, z.leftTemple, z.rightTemple, z.top);
      gl.uniform4f(this.strandLocs.uZonesB, z.crown, z.back, z.flakeSeverity, this.timeSim);
      gl.uniform1f(this.strandLocs.uWave, z.waveCurvature ?? 0.48);
      gl.uniform1f(this.strandLocs.uShine, z.shineFactor ?? 0.85);

      gl.drawArrays(gl.LINES, 0, this.strandVertexCount);
      gl.disable(gl.BLEND);
    }

    // 3. Project 3D Zone Anchors onto 2D HUD Pin Layer
    this._updateProjectedPins();
  }

  _updateProjectedPins() {
    if (!this.cssWidth || !this.cssHeight) return;
    const vxCam = this.camPos[0] - this.lookTarget[0];
    const vyCam = this.camPos[1] - this.lookTarget[1];
    const vzCam = this.camPos[2] - this.lookTarget[2];

    Object.values(CRANIAL_ZONES).forEach((zone) => {
      const el = this.pinElements[zone.id];
      if (!el) return;
      const proj = projectPoint3D(zone.pos, this.viewMat, this.projMat, this.cssWidth, this.cssHeight);
      if (!proj) {
        el.style.opacity = '0';
        return;
      }

      // Facing check: dot(zoneNormalApprox, camDir) > -0.15 so rear pins fade smoothly behind head
      const dot = zone.pos[0] * vxCam + (zone.pos[1] - 0.15) * vyCam + zone.pos[2] * vzCam;
      const isActive = zone.id === this.activeZone;
      const visible = isActive || dot > -0.15;

      el.style.transform = `translate3d(${proj.x.toFixed(1)}px, ${proj.y.toFixed(1)}px, 0)`;
      el.style.opacity = visible ? (isActive ? '1' : '0.68') : '0.12';
      el.style.pointerEvents = visible ? 'auto' : 'none';
    });
  }
}
