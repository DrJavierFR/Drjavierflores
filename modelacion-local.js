/* =====================================================================
   Dr. Javier Flores — Motor LOCAL de modelación facial
   Funciona dentro del navegador: no necesita internet, claves ni servidor,
   y las fotos nunca salen del dispositivo. Es el último eslabón de la
   cascada de IA (y el que mide tercios, quintos y simetría con precisión).
   Usa MediaPipe Face Landmarker (Apache-2.0), incluido en la carpeta motor-local.
   ===================================================================== */
(function () {
'use strict';
const BASE = '';   // versión plana (sin carpetas): el motor vive en la raíz del sitio
let landmarkerP = null;

function loadLandmarker() {
  if (!landmarkerP) landmarkerP = (async () => {
    const vision = await import(new URL(BASE + 'vision_bundle.js', document.baseURI).href);
    const files = await vision.FilesetResolver.forVisionTasks(new URL('.', document.baseURI).href.replace(/\/$/, ''));
    return vision.FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: new URL(BASE + 'face_landmarker.task', document.baseURI).href, delegate: 'CPU' },
      runningMode: 'IMAGE', numFaces: 1
    });
  })().catch(e => { landmarkerP = null; throw e; });
  return landmarkerP;
}

function loadImage(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('imagen ilegible')); im.src = src; });
}
function toCanvas(im, max) {
  const s = Math.min(1, (max || 1280) / Math.max(im.width, im.height));
  const c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
  c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, c.width, c.height);
  return c;
}

/* Detecta el rostro. Devuelve { w, h, p:[{x,y} en pixeles] } o null si no hay un rostro frontal. */
async function detect(src, max) {
  try {
    const lm = await loadLandmarker();
    const c = toCanvas(await loadImage(src), max || 1280);
    const r = lm.detect(c);
    const f = r && r.faceLandmarks && r.faceLandmarks[0];
    if (!f || f.length < 468) return null;
    return { w: c.width, h: c.height, p: f.map(q => ({ x: q.x * c.width, y: q.y * c.height })) };
  } catch (e) { console.warn('Detección local no disponible:', e && e.message); return null; }
}

/* ---------- geometría ---------- */
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
const len = a => Math.hypot(a.x, a.y);
const unit = a => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };
const dot = (a, b) => a.x * b.x + a.y * b.y;

function frame(d) {
  const P = d.p, up = unit(sub(P[10], P[152])), right = unit(sub(P[263], P[33]));
  const mid = mul(add(P[168], P[152]), .5);
  const mm = len(sub(P[263], P[33])) / 90;        // distancia entre cantos externos ≈ 90 mm
  return { P, up, right, mid, mm, side: i => (dot(sub(P[i], mid), right) >= 0 ? 1 : -1) };
}

/* ---------- puntos de referencia (0–1000) para tercios y quintos ---------- */
function extremeX(P, idx, dir) { return idx.map(i => P[i]).reduce((a, b) => (dir * b.x > dir * a.x ? b : a)); }
function landmarks(d) {
  const { P, up } = frame(d), k = q => ({ x: Math.round(q.x / d.w * 1000), y: Math.round(q.y / d.h * 1000) });
  const faceH = len(sub(P[10], P[152]));
  const tri = add(P[10], mul(up, faceH * 0.12));   // línea de implantación estimada
  tri.y = Math.max(2, tri.y);
  return {
    trichion: k(tri), glabela: k(P[9]), subnasal: k(P[2]), menton: k(P[152]),
    cara_der: k(P[234]), exocanto_der: k(P[33]), endocanto_der: k(P[133]), endocanto_izq: k(P[362]), exocanto_izq: k(P[263]), cara_izq: k(P[454]),
    ala_der: k(extremeX(P, [48, 64, 129, 102], -1)), ala_izq: k(extremeX(P, [278, 294, 358, 331], 1))
  };
}

/* ---------- zonas anatómicas de precaución (orientativas, colocadas sobre el rostro detectado) ---------- */
function dangerZones(d) {
  const F = frame(d), { P, up, right, mm } = F, k = q => ({ x: Math.round(q.x / d.w * 1000), y: Math.round(q.y / d.h * 1000) });
  const z = (nombre, tipo, q, precaucion) => Object.assign({ nombre, tipo, precaucion }, k(q));
  const mix = (a, b, t) => add(mul(a, 1 - t), mul(b, t));
  return [
    z('Reborde orbitario der.', 'toxina', add(P[105], mul(up, 4 * mm)), 'Mantener ≥1 cm sobre el reborde orbitario (riesgo de ptosis palpebral).'),
    z('Reborde orbitario izq.', 'toxina', add(P[334], mul(up, 4 * mm)), 'Mantener ≥1 cm sobre el reborde orbitario (riesgo de ptosis palpebral).'),
    z('Frontal lateral bajo der.', 'toxina', add(P[70], mul(up, 9 * mm)), 'Evitar dosis baja y lateral (ptosis de ceja).'),
    z('Frontal lateral bajo izq.', 'toxina', add(P[300], mul(up, 9 * mm)), 'Evitar dosis baja y lateral (ptosis de ceja).'),
    z('Cigomático mayor der.', 'toxina', P[50], 'Difusión al cigomático mayor: sonrisa asimétrica.'),
    z('Cigomático mayor izq.', 'toxina', P[280], 'Difusión al cigomático mayor: sonrisa asimétrica.'),
    z('DAO / orbicular der.', 'toxina', add(P[61], mul(up, -8 * mm)), 'Dosis baja y lateral; evitar el orbicular de la boca.'),
    z('DAO / orbicular izq.', 'toxina', add(P[291], mul(up, -8 * mm)), 'Dosis baja y lateral; evitar el orbicular de la boca.'),
    z('Glabela (supratroclear)', 'ah', P[9], 'Zona de mayor riesgo vascular: evitar bolos, aspirar, plano adecuado.'),
    z('Dorso nasal', 'ah', P[6], 'Arteria dorsal nasal: plano supraperióstico en línea media.'),
    z('Angular der.', 'ah', add(P[129], mul(right, -3 * mm)), 'Arteria angular en surco nasogeniano alto.'),
    z('Angular izq.', 'ah', add(P[358], mul(right, 3 * mm)), 'Arteria angular en surco nasogeniano alto.'),
    z('Infraorbitaria der.', 'ah', mix(P[230], P[205], .4), 'Foramen infraorbitario: evitar bolo profundo.'),
    z('Infraorbitaria izq.', 'ah', mix(P[450], P[425], .4), 'Foramen infraorbitario: evitar bolo profundo.'),
    z('Labial sup./inf.', 'ah', P[0], 'Arterias labiales: plano superficial, bajo volumen por punto.'),
    z('Mentoniana der.', 'ah', mix(P[61], P[152], .5), 'Foramen mentoniano: evitar inyección directa.'),
    z('Mentoniana izq.', 'ah', mix(P[291], P[152], .5), 'Foramen mentoniano: evitar inyección directa.'),
    z('Temporal superficial der.', 'ah', P[21], 'Arteria temporal superficial: plano profundo o superficial bien definido.'),
    z('Temporal superficial izq.', 'ah', P[251], 'Arteria temporal superficial: plano profundo o superficial bien definido.')
  ];
}

/* ---------- informe medido (se usa cuando ningún motor en la nube responde) ---------- */
function report(d, t, o) {
  const L = landmarks(d), pct = x => x.toFixed(1) + '%';
  const hs = [L.trichion.y, L.glabela.y, L.subnasal.y, L.menton.y], T = hs[3] - hs[0];
  const ter = [hs[1] - hs[0], hs[2] - hs[1], hs[3] - hs[2]].map(v => v / T * 100);
  const vs = [L.cara_der.x, L.exocanto_der.x, L.endocanto_der.x, L.endocanto_izq.x, L.exocanto_izq.x, L.cara_izq.x], W = vs[5] - vs[0];
  const qui = [0, 1, 2, 3, 4].map(i => (vs[i + 1] - vs[i]) / W * 100);
  const mid = (vs[2] + vs[3]) / 2, izqImg = mid - vs[0], derImg = vs[5] - mid;
  const sim = Math.min(izqImg, derImg) / Math.max(izqImg, derImg) * 100;
  const dom = Math.abs(izqImg - derImg) / Math.max(izqImg, derImg) < .03 ? 'simétrica' : (izqImg > derImg ? 'derecha' : 'izquierda');
  const inter = vs[3] - vs[2], ojo = ((vs[2] - vs[1]) + (vs[4] - vs[3])) / 2, nariz = L.ala_izq.x - L.ala_der.x;
  const near = (a, b, tol) => Math.abs(a - b) <= b * (tol || .12);
  const P = d.p, boca = Math.abs(P[291].x - P[61].x) / d.w * 1000;
  const desv = (Math.abs(P[152].x / d.w * 1000 - mid) / W * 100);
  const name3 = ['superior', 'medio', 'inferior'], mx = ter.indexOf(Math.max.apply(null, ter)), mn = ter.indexOf(Math.min.apply(null, ter));
  const terOk = ter.every(v => near(v, 33.3)), quiOk = qui.every(v => near(v, 20, .15));
  const can = (canon, ok, comentario) => ({ canon, resultado: ok === null ? 'no evaluable' : ok ? 'cumple' : 'no cumple', comentario });
  return {
    _local: true,
    resumen: `Análisis de proporciones medido sobre la foto frontal. Tercios: superior ${pct(ter[0])}, medio ${pct(ter[1])}, inferior ${pct(ter[2])}` +
      (terOk ? ' (equilibrados).' : ` (predomina el tercio ${name3[mx]}; el ${name3[mn]} es el más corto).`) +
      ` Simetría horizontal ${sim.toFixed(0)}%` + (dom === 'simétrica' ? '.' : `, con hemicara ${dom} dominante.`) +
      ` Procedimiento planeado: ${t.n}. Corrobora las medidas arrastrando las líneas del visor.`,
    calidad_foto: 'Rostro frontal detectado correctamente.',
    tercios: { superior: pct(ter[0]), medio: pct(ter[1]), inferior: pct(ter[2]), interpretacion: terOk ? 'Los tres tercios están dentro del rango ideal (33% ± 4).' : `El tercio ${name3[mx]} es el más largo y el ${name3[mn]} el más corto respecto al ideal de 33.3%. El tercio superior depende de la línea de implantación del cabello (ajústala en el visor).` },
    quintos: {
      q1_lateral_der: pct(qui[0]), q2_ocular_der: pct(qui[1]), q3_central: pct(qui[2]), q4_ocular_izq: pct(qui[3]), q5_lateral_izq: pct(qui[4]),
      simetria_horizontal: sim.toFixed(0) + '%', hemicara_dominante: dom,
      ancho_nasal_vs_intercantal: (nariz / inter).toFixed(2) + ' (ideal ≈ 1.00)',
      descripcion: quiOk ? 'Los cinco quintos son proporcionales.' : 'Los quintos no son uniformes; revisa los valores en rojo de la tabla.',
      interpretacion: '', implicaciones_tratamiento: dom === 'simétrica' ? '' : `Considera la hemicara ${dom} dominante al distribuir volumen para no acentuar la asimetría.`
    },
    linea_media: desv < 1.5 ? 'Mentón alineado con la línea media.' : `El mentón se desvía ${desv.toFixed(1)}% del ancho facial respecto a la línea media.`,
    perfil: { evaluado: false, interpretacion: 'El perfil se valora en consulta con la foto lateral.' },
    canones: [
      can('La cara se divide en 3 partes iguales (tercios faciales).', terOk, ter.map(pct).join(' / ')),
      can('La cara se divide en 5 partes iguales (quintos faciales).', quiOk, qui.map(pct).join(' / ')),
      can('La cara se divide en 2 partes iguales (línea media).', sim >= 94, 'Simetría ' + sim.toFixed(0) + '%'),
      can('La distancia entre los ojos es igual a la anchura de cada ojo.', near(inter, ojo), 'Relación ' + (inter / ojo).toFixed(2)),
      can('La línea vertical del canto interno de ambos ojos es ideal a la anchura de la base nasal.', near(nariz, inter), 'Relación ' + (nariz / inter).toFixed(2)),
      can('Ancho de la boca respecto a la distancia interpupilar.', null, 'Relación boca / intercantal ' + (boca / inter).toFixed(2))
    ],
    piel: {}, diagnosticos: [], interrogatorio_dirigido: [],
    volumen: { perdida: false, zonas: [], recomendacion: '' },
    zonas_peligro: dangerZones(d), landmarks: L,
    advertencias: ['Las medidas son orientativas y dependen de la postura y la lente de la cámara.', 'La valoración de piel se realiza en consulta con exploración directa y los filtros del visor.'],
    expectativa: `Resultado ${o.lvl} esperado para ${t.n}: ${t.d}.`,
    producto_evaluacion: o.brand || o.qty ? `${o.brand || 'Producto'} ${o.qty ? o.qty + ' ' + o.unit : ''}: confirma el rango habitual para la zona antes de aplicar.` : '',
    protocolo: [], sugerencias: [], sesiones: '', preguntas_al_medico: []
  };
}

/* ---------- simulación de imagen ---------- */
const TOX = ['neuro1', 'neuro2', 'neurofull', 'neurocuello'];
const SKIN = ['rejuv', 'renov3', 'renov4', 'limpieza', 'hilosrc'];

function plan(F, id, k) {
  const { P, up, right, mm, side } = F, warps = [], blobs = [];
  const W = (i, v, r) => warps.push({ x: P[i].x, y: P[i].y, dx: v.x, dy: v.y, r: r * mm });
  const out = (i, a) => mul(right, side(i) * a * mm), U = a => mul(up, a * mm);
  const B = (q, r, s) => blobs.push({ x: q.x, y: q.y, r: r * mm, s: Math.min(.85, s) });
  const A = (i, r) => warps.push({ x: P[i].x, y: P[i].y, dx: 0, dy: 0, r: r * mm });      // ancla: ese punto no se mueve
  const lips = q => {
    /* el borde externo se desplaza; la línea entre los labios y la piel vecina quedan fijas */
    [185, 40, 39, 37, 0, 267, 269, 270, 409].forEach(i => W(i, U(1.7 * q), 3.2));
    [146, 91, 181, 84, 17, 314, 405, 321, 375].forEach(i => W(i, U(-2.1 * q), 3.4));
    [61, 291].forEach(i => W(i, out(i, .6 * q), 3));
    [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 95, 88, 178, 87, 14, 317, 402, 318, 324].forEach(i => A(i, 2.2));
    [2, 164, 18, 200].forEach(i => A(i, 3));
  };
  const chin = q => [152, 148, 377, 175].forEach(i => W(i, U(-3.4 * q), 12));
  const chinWidth = q => [149, 150, 378, 379].forEach(i => W(i, out(i, 2.2 * q), 9));
  const cheeks = q => [116, 345, 50, 280].forEach(i => W(i, add(out(i, 1.7 * q), U(1 * q)), 14));
  const jaw = q => [172, 397, 136, 365, 58, 288].forEach(i => W(i, add(out(i, 3 * q), U(-.7 * q)), 12));
  const slim = q => [58, 172, 132, 136, 288, 397, 361, 365].forEach(i => W(i, out(i, -3.6 * q), 14));
  const nose = q => { [1, 4].forEach(i => W(i, U(1.8 * q), 7)); W(2, U(1.1 * q), 6); };
  const lift = q => { [214, 135, 210, 434, 364, 430, 205, 425, 202, 422].forEach(i => W(i, add(U(4 * q), out(i, 2 * q)), 16)); [70, 300].forEach(i => W(i, U(1.4 * q), 9)); };
  const forehead = q => [10, 109, 338, 67, 297, 69, 299, 151, 108, 337, 104, 333].forEach(i => B(P[i], 13, .7 * q));
  const glabella = q => [9, 8, 107, 336].forEach(i => B(P[i], 8, .75 * q));
  const crows = q => [33, 263].forEach(i => { B(add(P[i], out(i, 8)), 9, .7 * q); B(add(P[i], add(out(i, 6), U(-6))), 7, .5 * q); });
  const browLift = q => [70, 300, 46, 276].forEach(i => W(i, U(1.5 * q), 9));
  let skin = 0;
  switch (id) {
    case 'neuro1': forehead(k); break;
    case 'neuro2': forehead(k); glabella(k); break;
    case 'neurofull': case 'neurocuello': forehead(k); glabella(k); crows(k); browLift(k); if (id === 'neurocuello') jaw(.35 * k); break;
    case 'bruxismo': slim(k); break;
    case 'labios': lips(k); break;
    case 'nariz': nose(k); break;
    case 'perfil': nose(k); lips(k); break;
    case 'menton': chin(k); break;
    case 'pomulos': cheeks(k); break;
    case 'mandibula': jaw(k); break;
    case 'femin': lips(.9 * k); cheeks(k); chinWidth(-.8 * k); break;
    case 'mascu': jaw(k); chin(.6 * k); chinWidth(.9 * k); break;
    case 'hilos': lift(k); break;
    case 'sculptra': cheeks(.5 * k); lift(.45 * k); [21, 251].forEach(i => W(i, out(i, .9 * k), 12)); skin = .3 * k; break;
    case 'radiesse': cheeks(.6 * k); jaw(.5 * k); lift(.4 * k); skin = .2 * k; break;
    case 'mounjaro': case 'wegovy': slim(1.2 * k); [150, 149, 379, 378, 205, 425].forEach(i => W(i, out(i, -2.6 * k), 13)); break;
    case 'retoque': lips(.45 * k); cheeks(.4 * k); break;
    default: skin = (SKIN.indexOf(id) >= 0 ? .45 : .3) * k;
  }
  if (SKIN.indexOf(id) >= 0) skin = ({ rejuv: .35, limpieza: .3, hilosrc: .4, renov3: .5, renov4: .6 }[id]) * k;
  return { warps, blobs, skin };
}

function blurredCopy(c, px) {
  const s = Math.max(.04, Math.min(1, 2.2 / Math.max(1, px)));
  const t = document.createElement('canvas'); t.width = Math.max(2, Math.round(c.width * s)); t.height = Math.max(2, Math.round(c.height * s));
  const tx = t.getContext('2d'); tx.imageSmoothingQuality = 'high'; tx.drawImage(c, 0, 0, t.width, t.height);
  const o = document.createElement('canvas'); o.width = c.width; o.height = c.height;
  const ox = o.getContext('2d', { willReadFrequently: true }); ox.imageSmoothingQuality = 'high'; ox.drawImage(t, 0, 0, o.width, o.height);
  return ox.getImageData(0, 0, o.width, o.height).data;
}

const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
function faceMask(F, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.beginPath();
  OVAL.forEach((i, n) => { const q = F.P[i]; n ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y); }); x.closePath(); x.fill();
  x.fillStyle = '#000';
  const hole = (i, j, ry) => { const a = F.P[i], b = F.P[j], cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2; x.beginPath(); x.ellipse(cx, cy, len(sub(a, b)) * .62, ry * F.mm, Math.atan2(b.y - a.y, b.x - a.x), 0, 7); x.fill(); };
  hole(33, 133, 9); hole(362, 263, 9); hole(61, 291, 9); hole(70, 107, 5); hole(336, 300, 5);
  const m = blurredCopy(c, 5 * F.mm), out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = m[i * 4] / 255;
  return out;
}

function applySmoothing(c, F, pl) {
  const w = c.width, h = c.height, x = c.getContext('2d', { willReadFrequently: true });
  const id = x.getImageData(0, 0, w, h), d = id.data, bl = blurredCopy(c, 2.6 * F.mm), mask = new Float32Array(w * h);
  pl.blobs.forEach(b => {
    const R = b.r * 2.4, x0 = Math.max(0, Math.floor(b.x - R)), x1 = Math.min(w - 1, Math.ceil(b.x + R)), y0 = Math.max(0, Math.floor(b.y - R)), y1 = Math.min(h - 1, Math.ceil(b.y + R)), k = 1 / (2 * b.r * b.r);
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) { const g = b.s * Math.exp(-((xx - b.x) * (xx - b.x) + (yy - b.y) * (yy - b.y)) * k), i = yy * w + xx; if (g > mask[i]) mask[i] = g; }
  });
  const fm = (pl.skin > 0 || pl.blobs.length) ? faceMask(F, w, h) : null;
  for (let i = 0; i < w * h; i++) {
    let m = mask[i]; if (fm) { m *= fm[i]; if (pl.skin > 0) m = Math.max(m, fm[i] * Math.min(.7, pl.skin)); }
    if (m < .01) continue;
    const j = i * 4, glow = pl.skin > 0 ? fm[i] * pl.skin * .09 : 0;
    for (let c2 = 0; c2 < 3; c2++) { let v = d[j + c2] + (bl[j + c2] - d[j + c2]) * m; v += (255 - v) * glow; d[j + c2] = v; }
  }
  x.putImageData(id, 0, 0);
}

function applyWarp(c, pl) {
  if (!pl.warps.some(p => p.dx || p.dy)) return;
  const w = c.width, h = c.height, x = c.getContext('2d', { willReadFrequently: true });
  const src = x.getImageData(0, 0, w, h), s = src.data, dst = x.createImageData(w, h), o = dst.data;
  const DX = new Float32Array(w * h), DY = new Float32Array(w * h), SW = new Float32Array(w * h);
  pl.warps.forEach(p => {
    const R = p.r * 2.6, x0 = Math.max(0, Math.floor(p.x - R)), x1 = Math.min(w - 1, Math.ceil(p.x + R)), y0 = Math.max(0, Math.floor(p.y - R)), y1 = Math.min(h - 1, Math.ceil(p.y + R)), k = 1 / (2 * p.r * p.r);
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) { const g = Math.exp(-((xx - p.x) * (xx - p.x) + (yy - p.y) * (yy - p.y)) * k), i = yy * w + xx; DX[i] += p.dx * g; DY[i] += p.dy * g; SW[i] += g; }
  });
  /* Promedio ponderado: donde se enciman varios puntos el movimiento no se suma (resultado natural),
     y los puntos "ancla" mantienen fijo lo que no debe cambiar. */
  for (let i = 0; i < w * h; i++) {
    const j = i * 4, n = SW[i] > 1 ? SW[i] : 1, dx = DX[i] / n, dy = DY[i] / n;
    if (dx === 0 && dy === 0) { o[j] = s[j]; o[j + 1] = s[j + 1]; o[j + 2] = s[j + 2]; o[j + 3] = 255; continue; }
    const fx = Math.min(w - 1.001, Math.max(0, (i % w) - dx)), fy = Math.min(h - 1.001, Math.max(0, ((i / w) | 0) - dy));
    const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, a = (iy * w + ix) * 4, b = a + 4, c2 = a + w * 4, e = c2 + 4;
    for (let q = 0; q < 3; q++) o[j + q] = (s[a + q] * (1 - ax) + s[b + q] * ax) * (1 - ay) + (s[c2 + q] * (1 - ax) + s[e + q] * ax) * ay;
    o[j + 3] = 255;
  }
  x.putImageData(dst, 0, 0);
}

/* Respaldo cuando no hay rostro frontal (por ejemplo, fotos corporales): mejora general suave. */
function genericSim(c, k) {
  const x = c.getContext('2d'), b = document.createElement('canvas'); b.width = Math.max(1, c.width * .25); b.height = Math.max(1, c.height * .25);
  b.getContext('2d').drawImage(c, 0, 0, b.width, b.height);
  x.globalAlpha = Math.min(.5, .3 * k); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height);
  x.globalAlpha = .05 * k; x.fillStyle = '#fff2e6'; x.fillRect(0, 0, c.width, c.height); x.globalAlpha = 1;
}

/* Siempre devuelve una imagen (nunca lanza error). */
async function simulate(src, treatId, lvl, det) {
  const k = { sutil: .6, moderado: 1, marcado: 1.45 }[lvl] || 1;
  const c = toCanvas(await loadImage(src), 1280);
  try {
    const d = det && det.w === c.width && det.h === c.height ? det : await detect(src, 1280);
    if (d) { const F = frame(d), pl = plan(F, treatId, k); applySmoothing(c, F, pl); applyWarp(c, pl); }
    else genericSim(c, k);
  } catch (e) { console.warn('Simulación local simplificada:', e && e.message); try { genericSim(c, k); } catch (e2) {} }
  return c.toDataURL('image/jpeg', .92);
}

window.JF_LOCAL = { detect, landmarks, dangerZones, report, simulate, preload: () => loadLandmarker().then(() => true, () => false) };
})();
