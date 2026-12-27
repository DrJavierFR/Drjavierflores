/* =====================================================================
   Dr. Javier Flores — Lógica del sitio (agenda, panel médico, IA)
   No necesitas editar este archivo. La configuración está en config.js
   ===================================================================== */
(function () {
'use strict';

const C = Object.assign({
  API_URL: '', WHATSAPP: '525640100596', TELEFONO_VISIBLE: '56 4010 0596', AGENDA_EN_LINEA: true,
  DIAS_LABORALES: [1, 2, 3, 4, 5, 6], HORA_INICIO: 9, HORA_FIN: 16, MINUTOS_POR_CITA: 60, DIAS_ADELANTE: 90
}, window.JF_CONFIG || {});
/* El servidor solo puede ser tu Google Apps Script (https) — evita que la página hable con otro sitio. */
const API_URL = (() => {
  const u = String(C.API_URL || '').trim(); if (!u) return '';
  if (/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(u)) return u;
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && u.charAt(0) === '/') return u;   // solo pruebas locales
  console.warn('API_URL no es una dirección válida de Google Apps Script; se ignora.'); return '';
})();
const SERVER = !!API_URL;
const TZ = 'America/Mexico_City';

/* ---------- utilidades ---------- */
const $ = id => document.getElementById(id);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const arr = v => Array.isArray(v) ? v : (v ? [v] : []);
const on = (el, ev, fn) => { if (el) el.addEventListener(ev, e => { try { const r = fn(e); if (r && r.catch) r.catch(err => { console.error(err); toast(err.message || 'Ocurrió un problema', true); }); } catch (err) { console.error(err); toast(err.message || 'Ocurrió un problema', true); } }); };

let toastTimer;
function toast(msg, bad) {
  const t = $('toast'); if (!t) return;
  t.textContent = msg; t.classList.toggle('bad', !!bad); t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), bad ? 6500 : 4000);
}
window.addEventListener('unhandledrejection', e => { console.error(e.reason); });

function mxNow() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const g = t => (p.find(x => x.type === t) || {}).value;
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}` };
}
function addDays(ds, n) { const [y, m, d] = ds.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; }
function dow(ds) { const [y, m, d] = ds.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }
function longDate(ds) { const [y, m, d] = ds.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); }
function shortDate(ds) { const [y, m, d] = ds.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); }
const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
function hourShort(t) { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${pad(m)} ${h >= 12 ? 'pm' : 'am'}`; }
function hour12(t) { const [h, m] = t.split(':').map(Number); const s = h >= 12 ? 'p. m.' : 'a. m.'; return `${((h + 11) % 12) + 1}:${pad(m)} ${s}`; }
function toMin(t) { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; }
function waLink(text, phone) { return `https://wa.me/${phone || C.WHATSAPP}?text=${encodeURIComponent(text)}`; }

/* ---------- servidor (Google Apps Script) ---------- */
/* La sesión es una llave temporal que entrega el servidor al iniciar sesión.
   La contraseña NUNCA se guarda en el navegador ni viaja de nuevo después de entrar. */
const TOKEN_KEY = 'jf_session';
const getToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } };
const setToken = t => { try { t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY); } catch (e) {} };
function apiError(msg, code) { const e = new Error(msg); e.code = code; return e; }
async function api(action, data, auth, timeoutMs) {
  if (!SERVER) throw apiError('El servidor aún no está conectado.', 'NOSERVER');
  const body = Object.assign({ action }, data || {});
  if (auth) { body.token = getToken(); if (!body.token) { setTimeout(() => logout(true), 0); throw apiError('Tu sesión terminó. Vuelve a iniciar sesión.', 'AUTH'); } }
  const ctl = 'AbortController' in window ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs || 45000) : null;
  let r;
  try { r = await fetch(API_URL, { method: 'POST', body: JSON.stringify(body), credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined }); }
  catch (e) { throw apiError('Sin conexión con el servidor. Revisa tu internet e intenta de nuevo.', 'NET'); }
  finally { if (timer) clearTimeout(timer); }
  const txt = await r.text(); let j;
  try { j = JSON.parse(txt); } catch (e) { throw apiError('El servidor no respondió bien. Revisa que la implementación esté en "Cualquier persona" (guía de instalación).', 'NET'); }
  if (!j.ok) { const er = apiError(j.error || 'Error del servidor', j.code || 'ERROR'); if (auth && er.code === 'AUTH') setTimeout(() => logout(true), 50); throw er; }
  return j;
}

/* ---------- catálogo de tratamientos (edita aquí) ---------- */
const CATALOG = [
 {cat:"Neuro",group:"Neuromodulación Facial",sub:"Expresión suavizada, mirada descansada y natural",items:[
  {id:"neuro1",n:"Zona Única",d:"Frente, entreceño o patas de gallo",m:1},
  {id:"neuro2",n:"Combinado — 2 Zonas",d:"Dos áreas de tu elección en una sola sesión",m:1},
  {id:"neurofull",n:"Full Face",d:"Frente + entreceño + patas de gallo",r:1,m:1},
  {id:"neurocuello",n:"Full Face & Cuello",d:"Incluye bandas platismales",m:1},
  {id:"hiper",n:"Anti-sudoración (Hiperhidrosis)",d:"Axilas, manos o pies"},
  {id:"bruxismo",n:"Bruxismo & Slim Face",d:"Reducción de maséteros, efecto adelgazante",m:1}]},
 {cat:"Neuro",group:"Bioestimuladores de Colágeno",sub:"Regeneración profunda, firmeza y volumen progresivo",items:[
  {id:"sculptra",n:"Sculptra®",d:"Ácido poli-L-láctico; resultados graduales hasta 2 años",m:1},
  {id:"radiesse",n:"Radiesse®",d:"Hidroxiapatita cálcica; efecto inmediato + bioestimulación",r:1,m:1}]},
 {cat:"Fillers",group:"Fillers & Voluminización Facial",sub:"Ácido hialurónico para contornos equilibrados",items:[
  {id:"labios",n:"Volumen & Definición de Labios",d:"Contorno y proyección natural, desde 1 ml",m:1},
  {id:"nariz",n:"Perfilado Nasal sin Cirugía",d:"Corrección de irregularidades del perfil",m:1},
  {id:"perfil",n:"Perfil Armónico Completo",d:"Nariz + labios en la misma sesión",r:1,m:1},
  {id:"menton",n:"Proyección de Mentón",d:"Definición y balance del tercio inferior",m:1},
  {id:"pomulos",n:"Proyección de Pómulos",d:"Volumen y estructura del tercio medio",m:1},
  {id:"mandibula",n:"Perfilado Mandibular",d:"Definición de ángulos y contorno de jawline",m:1},
  {id:"femin",n:"Feminización Facial",d:"Labios + pómulos + mentón",tag:"PLAN",m:1},
  {id:"mascu",n:"Masculinización Facial",d:"Mandíbula + mentón + pómulos",tag:"PLAN",m:1},
  {id:"retoque",n:"Retoque de Mantenimiento",d:"A los 6-9 meses, pacientes previos"}]},
 {cat:"Fillers",group:"Hilos & Recolagenizantes",sub:"Lifting no quirúrgico y estímulo de colágeno",items:[
  {id:"hilos",n:"Hilos Tensores",d:"Reposicionamiento de tejidos, efecto lifting inmediato",r:1,m:1},
  {id:"hilosrc",n:"Hilos Recolagenizantes",d:"Mejora de textura y firmeza",m:1}]},
 {cat:"Piel",group:"Rejuvenecimiento & Luminosidad",sub:"Bioestimulación con activos de alta tecnología",items:[
  {id:"rejuv",n:"Sesión de Rejuvenecimiento Facial",d:"Protocolo de bioestimulación y nutrición profunda",m:1},
  {id:"renov3",n:"Plan Renovación Total",d:"Serie de 3 sesiones — resultado acumulativo",r:1,m:1},
  {id:"renov4",n:"Plan Renovación Intensiva",d:"4 sesiones — daño solar o flacidez incipiente",m:1},
  {id:"limpieza",n:"Limpieza Facial Profunda",d:"Facial de limpieza",m:1}]},
 {cat:"Cuerpo",group:"Remodelación Corporal",sub:"Estimulación corporal",items:[
  {id:"gluteos",n:"Glúteos con Peptonas",d:"Volumen, firmeza y reafirmación progresiva",r:1,m:1}]},
 {cat:"Peso",group:"Plan Mensual Pérdida de Peso",sub:"Programa médico supervisado",items:[
  {id:"evalpeso",n:"Consulta de Evaluación",d:"Valoración, metas, laboratorios y plan"},
  {id:"mounjaro",n:"Mounjaro® (Tirzepatide)",d:"Plan mensual con aplicación y seguimiento",r:1,m:1},
  {id:"wegovy",n:"Wegovy® (Semaglutide)",d:"Plan mensual con aplicación y seguimiento",m:1}]}
];
const ALL = CATALOG.flatMap(g => g.items);
const VALORACION = { id: 'valoracion', n: 'Valoración / consulta inicial', d: 'Primera visita y plan personalizado' };
const byId = id => id === 'valoracion' ? VALORACION : ALL.find(i => i.id === id);
/* Instrucciones clínicas para la modelación de imagen (qué cambia y qué NO debe cambiar) */
const MODEL = {
 neuro1:"Botulinum toxin to ONE upper-face zone (forehead OR glabella OR crow's feet; choose the zone with the most visible dynamic lines). Soften those lines by about 60-80%. Keep natural skin texture and natural eyebrow position (no frozen look, no brow ptosis). No volume or shape changes.",
 neuro2:"Botulinum toxin to TWO upper-face zones (the two with most visible lines among forehead, glabella, crow's feet). Smooth those lines, natural relaxed look, slight eyebrow-tail lift allowed. No volume, shape or skin color changes.",
 neurofull:"Full upper-face botulinum toxin: horizontal forehead lines, glabellar '11' lines and crow's feet softened about 70%. Eyes look more rested, subtle lateral brow lift of 1-2 mm. Keep pores and texture. No volume or contour changes.",
 neurocuello:"Full upper-face botulinum toxin (forehead, glabella, crow's feet softened) plus Nefertiti neck lift: platysmal bands softened and the jaw border slightly more defined. No filler effect.",
 bruxismo:"Masseter botulinum toxin (slim face): reduce masseter bulk at the lower lateral face near the jaw angle by about 20-30%, producing a softer, more oval V-shaped lower face. Do NOT change cheekbones, chin, lips or skin.",
 sculptra:"Poly-L-lactic acid biostimulator (result at 3-6 months): gradual restoration of lost volume in temples, lateral cheeks and pre-jowl area, firmer and thicker skin, subtle reduction of sagging and crepey texture. Natural, global, never 'filled'. Features unchanged.",
 radiesse:"Calcium hydroxylapatite: structural support at cheekbones and jaw contour plus collagen stimulation. Slightly lifted lower face, softer nasolabial folds, firmer skin, better jawline definition. Natural, not overfilled.",
 labios:"Hyaluronic acid lip filler (about 1 ml): lip volume +15-25%, defined vermilion border, slightly everted upper lip, defined Cupid's bow, upper:lower ratio about 1:1.6, hydrated lip surface. Keep natural lip shape and philtrum. No duck lips. Nothing else changes.",
 nariz:"Non-surgical rhinoplasty with hyaluronic acid: camouflage the dorsal hump by filling above and below it for a straighter dorsum, subtle tip projection and slight tip lift, nasolabial angle about 95-105°. Nose width must NOT be reduced (filler cannot narrow). Everything else unchanged.",
 perfil:"Profile harmonization: non-surgical rhinoplasty (straighter dorsum, slight tip projection; nose not narrower) PLUS lip filler (about 1 ml, defined border, natural proportion). Balanced profile, everything else unchanged.",
 menton:"Hyaluronic acid chin projection: increase forward chin projection 2-4 mm toward the Ricketts E-line, better-defined chin, balanced lower third, slightly improved neck-chin angle. Do not over-widen. Rest unchanged.",
 pomulos:"Hyaluronic acid cheek augmentation at the zygomatic eminence: restore mid-face volume and Ogee curve, subtle mid-face lift, softer nasolabial folds and tear-trough transition. Natural highlights. Rest unchanged.",
 mandibula:"Hyaluronic acid jawline contouring: sharper mandibular border from angle to chin, defined jaw angle, reduced jowls, clearer face-neck separation. Natural result. Rest unchanged.",
 femin:"Facial feminization with hyaluronic acid: fuller defined lips, higher apple-cheek projection, softer, narrower tapered chin, heart-shaped face. Soft harmonious features, same identity.",
 mascu:"Facial masculinization with hyaluronic acid: wider, squarer, more projected chin, angular defined jawline and jaw angle, flatter lateral cheek projection. Strong lower face, same identity.",
 hilos:"PDO/PLLA tension threads: non-surgical lift — mid-face and jowls repositioned upward 3-5 mm, sharper jawline, reduced marionette lines and nasolabial depth, slight lateral brow lift. Natural skin, no puckering.",
 hilosrc:"Collagen-stimulating mesh threads: firmer, thicker skin with finer texture, reduced fine lines and mild laxity on cheeks and neck. No structural lift. Subtle overall rejuvenation.",
 rejuv:"One facial biostimulation session (skin boosters and nutrients): more hydrated, luminous, even-toned skin, slightly finer texture, less dullness. No structural changes.",
 renov3:"Three-session biostimulation: clearly more luminous, hydrated and firm skin, more even tone, fewer fine lines, less visible pores, healthy glow. No structural changes.",
 renov4:"Four-session intensive protocol for sun damage and early laxity: reduced sun spots and hyperpigmentation, uniform tone, firmer skin, softened fine lines, improved texture. No structural changes.",
 limpieza:"Deep facial cleansing: fewer blackheads, clearer pores, less oiliness and redness, fresh clean skin. No other changes.",
 gluteos:"Gluteal peptone injections (several sessions): firmer, more lifted, slightly rounder buttocks, improved skin tone, reduced cellulite dimpling. Moderate natural change; keep body proportions and pose.",
 mounjaro:"Supervised tirzepatide weight-loss plan after about 4-6 months: about 10-15% less body weight, reduced abdominal and facial fat, slimmer waist, more defined jawline. Same person, same pose, realistic.",
 wegovy:"Supervised semaglutide weight-loss plan after about 4-6 months: about 8-12% less body weight, reduced abdominal and facial fat, slimmer silhouette. Same person, same pose, realistic."
};
const INT = {sutil:"Make the change SUBTLE (about 50% of a typical result).",moderado:"Make the change MODERATE (typical expected clinical result).",marcado:"Make the change PRONOUNCED but still medically realistic (upper range of expected results)."};

/* Sugerencias complementarias de respaldo (si la IA no responde) */
const COMBO = {
 neuro1:["neurofull","rejuv","radiesse"],neuro2:["neurofull","renov3","pomulos"],neurofull:["pomulos","renov3","labios"],neurocuello:["mandibula","hilos","renov3"],
 bruxismo:["menton","mandibula","pomulos"],sculptra:["neurofull","hilos","renov3"],radiesse:["neurofull","pomulos","renov3"],
 labios:["perfil","menton","neuro1"],nariz:["labios","menton","perfil"],perfil:["menton","pomulos","neurofull"],menton:["mandibula","labios","nariz"],
 pomulos:["neurofull","labios","radiesse"],mandibula:["menton","bruxismo","hilos"],femin:["neurofull","renov3","nariz"],mascu:["neurofull","bruxismo","renov3"],
 hilos:["radiesse","neurofull","renov3"],hilosrc:["renov3","neurofull","sculptra"],rejuv:["renov3","neuro1","limpieza"],renov3:["neurofull","radiesse","limpieza"],
 renov4:["sculptra","neurofull","hilosrc"],limpieza:["renov3","rejuv","neuro1"],gluteos:["evalpeso","mounjaro","sculptra"],mounjaro:["sculptra","gluteos","radiesse"],wegovy:["sculptra","gluteos","radiesse"]
};

const CANONES = [
  'La cara se divide en 2 partes iguales (línea media).',
  'La cara se divide en 3 partes iguales (tercios faciales).',
  'La cara se divide en 5 partes iguales (quintos faciales).',
  'Los ángulos faciales son de lo más importante en el perfilamiento facial.',
  'La longitud de la oreja es igual a la longitud de la nariz.',
  'La distancia entre los ojos es igual a la anchura de cada ojo.',
  'La línea vertical del canto interno de ambos ojos es ideal a la anchura de la base nasal.',
  'Lo ancho de la base nasal es ideal al diámetro del mentón en la mujer.',
  'Lo ancho de las comisuras de la boca es ideal al diámetro del mentón en el hombre.',
  'La proyección ideal del mentón de perfil lateral debe ser a la altura del labio inferior.',
  'El cigomático, el mentón y el ángulo mandibular es lo primero que debemos tratar en pacientes jóvenes.',
  'Siempre que se haga rinomodelación debe considerarse la proyección del mentón.',
  'Siempre que se haga proyección de cigomáticos se debe considerar la proyección de mentón.',
  'Lo ideal es tratar de inicio el tercio superior, seguido del tercio medio, tercio inferior y al final el cuello.'
];

/* ---------- asistente de citas sin IA (respaldo que nunca falla) ---------- */
const KEYWORDS = [
  [/arrug|linea|frente|entrecej|patas de gallo|expresi|botox|toxina/, 'neurofull', 'Suaviza líneas de expresión de frente, entrecejo y patas de gallo.'],
  [/labio|boca/, 'labios', 'Volumen y definición natural de labios.'],
  [/nariz|giba|perfil nasal/, 'nariz', 'Corrige irregularidades del perfil nasal sin cirugía.'],
  [/menton|barbilla|papada/, 'menton', 'Da proyección y balance al tercio inferior.'],
  [/pomulo|ojera|mejilla|cachete/, 'pomulos', 'Restaura volumen del tercio medio.'],
  [/mandibul|quijada|jawline|contorno/, 'mandibula', 'Define el contorno mandibular.'],
  [/flacid|colgad|caid|lifting|papada|cuello/, 'hilos', 'Efecto lifting sin cirugía.'],
  [/volumen|hundid|demacrad|colageno|firmeza/, 'sculptra', 'Bioestimula colágeno y recupera firmeza.'],
  [/mancha|sol|opaca|luminos|textura|rejuvene/, 'renov3', 'Mejora luminosidad, tono y textura de la piel.'],
  [/acne|espinilla|punto negro|poro|limpieza/, 'limpieza', 'Limpieza profunda de poros.'],
  [/sud(o|a)r|hiperhidrosis/, 'hiper', 'Controla la sudoración excesiva.'],
  [/brux|rechin|apret|cara cuadrada|masetero/, 'bruxismo', 'Relaja maseteros y afina el rostro.'],
  [/peso|kilos|bajar|adelgaz|obesi|ozempic|mounjaro/, 'evalpeso', 'Programa médico supervisado de pérdida de peso.'],
  [/glute|pompi|nalga/, 'gluteos', 'Volumen y firmeza en glúteos.']
];
function keywordAssistant(text) {
  const t = norm(text), out = [];
  KEYWORDS.forEach(([re, id, why]) => { if (re.test(t) && !out.some(o => o.id === id)) out.push({ id, por_que: why }); });
  if (!out.length) out.push({ id: 'valoracion', por_que: 'En la valoración el doctor revisará tu caso y te dirá el mejor tratamiento.' });
  return { ok: true, respuesta: 'Estas opciones podrían ayudarte. El Dr. Javier Flores confirmará el tratamiento ideal en tu valoración.', sugerencias: out.slice(0, 3), local: true };
}
const catalogStr = () => ['valoracion=Valoración / consulta inicial'].concat(ALL.map(i => `${i.id}=${i.n}`)).join('; ');

/* ---------- capa de datos (todo vive en el servidor; el navegador no guarda nada) ---------- */
function localAgendaCfg() {
  const slots = []; const step = Number(C.MINUTOS_POR_CITA) || 60;
  for (let m = C.HORA_INICIO * 60; m + step <= C.HORA_FIN * 60; m += step) slots.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
  return { slots, openDays: C.DIAS_LABORALES, maxDaysAhead: C.DIAS_ADELANTE, minHoursNotice: 1, holdHours: 24 };
}
const D = {
  async slots() {
    if (SERVER) return api('slots');
    const n = mxNow();
    return { ok: true, server: false, config: localAgendaCfg(), today: n.date, now: n.time, busy: {}, blockedDays: [] };
  },
  book(d, asDoctor) { return asDoctor ? api('addAppointment', d, true) : api('book', d); },
  async assistant(text) {
    if (SERVER) { try { const r = await api('assistant', { text, catalog: catalogStr() }); if (r.sugerencias && r.sugerencias.length) return r; } catch (e) { /* respaldo local silencioso */ } }
    return keywordAssistant(text);
  },
  async listAppointments(from, to) { return (await api('listAppointments', { from, to }, true)).items; },
  setAppointment(folio, estado) { return api('setAppointment', { folio, estado }, true); },
  async listBlocks() { return (await api('listBlocks', {}, true)).items; },
  block(fecha, hora, motivo) { return api('block', { fecha, hora, motivo }, true); },
  unblock(id) { return api('unblock', { id }, true); }
};

/* =================== SITIO PÚBLICO =================== */
const cats = [...new Set(CATALOG.map(g => g.cat))];
const catLabels = { Neuro: 'Neuromodulación & Bioestimulación', Fillers: 'Fillers & Hilos', Piel: 'Piel & Luminosidad', Cuerpo: 'Cuerpo', Peso: 'Pérdida de peso' };
$('tabs').innerHTML = cats.map((c, i) => `<button class="tab ${i ? '' : 'active'}" data-c="${c}" type="button">${catLabels[c] || c}</button>`).join('');
$('cats').innerHTML = cats.map((c, i) => `<div class="cat ${i ? '' : 'active'}" data-c="${c}">${CATALOG.filter(g => g.cat === c).map(g => `
 <div class="group"><h3>${esc(g.group)}</h3><p>${esc(g.sub)}</p><div class="items">${g.items.map(it => `
  <div class="item ${it.r ? 'rec' : ''}">${it.r || it.tag ? `<span class="tag">${it.tag || 'RECOMENDADO'}</span>` : ''}<b>${esc(it.n)}</b><span class="d">${esc(it.d)}</span></div>`).join('')}</div></div>`).join('')}</div>`).join('');
$$('.tab').forEach(t => on(t, 'click', () => $$('.tab,.cat').forEach(e => e.classList.toggle('active', e.dataset.c === t.dataset.c))));

$$('.js-wa').forEach(a => a.href = waLink('Hola Dr. Javier Flores, me gustaría recibir información.'));
$$('.js-tel-txt').forEach(a => { a.textContent = C.TELEFONO_VISIBLE; });
if (C.AGENDA_EN_LINEA === false) { const ag = $('agenda'); if (ag) ag.style.display = 'none'; $$('.js-agenda').forEach(a => a.style.display = 'none'); }

/* Video principal: se reproduce solo al aparecer en pantalla y se detiene al salir. */
(() => {
  const v = $('heroVideo'), b = $('heroSound'); if (!v) return;
  v.muted = true;
  const play = () => { if (v.ended) v.currentTime = 0; const p = v.play(); if (p && p.catch) p.catch(() => {}); };
  if ('IntersectionObserver' in window) new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && e.intersectionRatio >= .5) play(); else v.pause(); }), { threshold: [0, .5, 1] }).observe(v);
  else play();
  document.addEventListener('visibilitychange', () => { if (document.hidden) v.pause(); });
  const label = () => { if (b) b.textContent = v.muted ? '🔊 Activar sonido' : '🔇 Silenciar'; };
  on(b, 'click', () => { v.muted = !v.muted; if (!v.muted) play(); label(); });
  v.addEventListener('volumechange', label);
})();
$('yr').textContent = new Date().getFullYear();
addEventListener('scroll', () => $('nav').classList.toggle('scrolled', scrollY > 30), { passive: true });
if ('IntersectionObserver' in window) { const io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && e.target.classList.add('in')), { threshold: .08 }); $$('.reveal').forEach(e => io.observe(e)); }
else $$('.reveal').forEach(e => e.classList.add('in'));
on($('menuBtn'), 'click', () => $('links').classList.toggle('open'));
$$('.links a').forEach(a => on(a, 'click', () => $('links').classList.remove('open')));
const openM = id => $(id).classList.add('on'), closeM = id => $(id).classList.remove('on');

/* ---------- selector de tratamientos ---------- */
function treatOptions(includeVal, onlyModel) {
  return (includeVal ? `<option value="valoracion">Valoración / consulta inicial</option>` : '') +
    CATALOG.map(g => `<optgroup label="${esc(g.group)}">${g.items.filter(i => !onlyModel || i.m).map(i => `<option value="${i.id}">${esc(i.n)}</option>`).join('')}</optgroup>`).join('');
}
$('bkTreat').innerHTML = `<option value="">Selecciona…</option>` + treatOptions(true);
$('maTreat').innerHTML = treatOptions(true);
$('treat').innerHTML = treatOptions(false, true);

/* =================== AGENDA PÚBLICA =================== */
const BK = { step: 1, treat: '', date: '', time: '', month: '', avail: null, loading: null };
function bkGo(s) {
  BK.step = s;
  $$('#booking .bk-step').forEach(e => e.classList.toggle('on', Number(e.dataset.s) === s));
  $$('#bkStepper span').forEach((e, i) => { e.classList.toggle('on', i + 1 === s); e.classList.toggle('done', i + 1 < s); });
  $('bkStepper').style.display = s === 5 ? 'none' : '';
  if (window.innerWidth < 900) $('booking').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function loadAvail(force) {
  if (BK.avail && !force) return BK.avail;
  if (BK.loading && !force) return BK.loading;
  BK.loading = D.slots().then(r => { BK.avail = r; return r; }).catch(e => {
    console.warn(e);
    const n = mxNow();
    BK.avail = { ok: true, server: false, offline: true, config: localAgendaCfg(), today: n.date, now: n.time, busy: {}, blockedDays: [] };
    return BK.avail;
  }).finally(() => { BK.loading = null; });
  return BK.loading;
}
function freeSlots(ds) {
  const a = BK.avail; if (!a) return [];
  const cfg = a.config, busy = a.busy[ds] || [];
  if (cfg.openDays.indexOf(dow(ds)) < 0 || a.blockedDays.indexOf(ds) >= 0) return [];
  const minNow = ds === a.today ? toMin(a.now) + (cfg.minHoursNotice || 1) * 60 : -1;
  return cfg.slots.filter(t => busy.indexOf(t) < 0 && toMin(t) >= minNow);
}
function dayState(ds) {
  const a = BK.avail, cfg = a.config;
  if (ds < a.today || ds > addDays(a.today, cfg.maxDaysAhead)) return 'out';
  if (cfg.openDays.indexOf(dow(ds)) < 0) return 'closed';
  return freeSlots(ds).length ? 'open' : 'full';
}
function renderCal() {
  const a = BK.avail; if (!a) return;
  if (!BK.month) BK.month = a.today.slice(0, 7);
  const [y, m] = BK.month.split('-').map(Number);
  $('calTitle').textContent = cap(new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }));
  const first = `${y}-${pad(m)}-01`, days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const offset = (dow(first) + 6) % 7;
  let h = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<div class="dow">${d}</div>`).join('');
  for (let i = 0; i < offset; i++) h += `<div class="empty-cell"></div>`;
  for (let d = 1; d <= days; d++) {
    const ds = `${y}-${pad(m)}-${pad(d)}`, st = dayState(ds);
    const title = st === 'full' ? 'Fecha no disponible (sin espacio)' : st === 'closed' ? 'No laborable' : st === 'out' ? 'Fuera de rango' : 'Disponible';
    h += `<button type="button" data-d="${ds}" class="${st === 'full' ? 'full' : ''} ${BK.date === ds ? 'sel' : ''}" ${st === 'open' ? '' : 'disabled'} title="${title}" aria-label="${d} — ${title}">${d}</button>`;
  }
  $('cal').innerHTML = h;
  const minMonth = a.today.slice(0, 7), maxMonth = addDays(a.today, a.config.maxDaysAhead).slice(0, 7);
  $('calPrev').disabled = BK.month <= minMonth; $('calNext').disabled = BK.month >= maxMonth;
  $('calMsg').textContent = a.offline ? 'Sin conexión con la agenda en este momento: tu horario se confirmará por WhatsApp.' : '';
}
function shiftMonth(n) { const [y, m] = BK.month.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); BK.month = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; renderCal(); }
function renderSlots() {
  const a = BK.avail, free = freeSlots(BK.date);
  $('slotDay').textContent = longDate(BK.date) + ' · ' + (free.length ? `${free.length} horario(s) disponible(s)` : 'sin horarios disponibles');
  $('slots').innerHTML = a.config.slots.map(t => `<button type="button" data-t="${t}" class="${BK.time === t ? 'sel' : ''}" ${free.indexOf(t) >= 0 ? '' : 'disabled'}>${hourShort(t)}</button>`).join('');
}
function bkSummaryHtml(folio) {
  const t = byId(BK.treat);
  return `<div>Procedimiento: <b>${esc(t ? t.n : '')}</b></div><div>Fecha: <b>${esc(longDate(BK.date))}</b></div><div>Hora: <b>${esc(hour12(BK.time))}</b></div>` +
    ($('bkName').value.trim() ? `<div>Paciente: <b>${esc($('bkName').value.trim())}</b></div>` : '') + (folio ? `<div>Folio: <b>${esc(folio)}</b></div>` : '');
}
function waBookingText(folio, note) {
  const t = byId(BK.treat), name = $('bkName').value.trim(), notes = $('bkNotes').value.trim();
  return `Hola Dr. Javier Flores, quiero confirmar mi cita.\n\n` +
    `📋 *CITA DEL PACIENTE*\n👤 Paciente: ${name}\n💉 Procedimiento: ${t ? t.n : ''}\n📅 Fecha: ${longDate(BK.date)}\n⏰ Hora: ${hour12(BK.time)}\n📱 Teléfono: ${$('bkPhone').value.replace(/\D/g, '')}` +
    (folio ? `\n🔖 Folio: ${folio}` : '') + (notes ? `\n📝 Comentario: ${notes}` : '') + (note ? `\n\n${note}` : '');
}

on($('bkNext1'), 'click', async () => {
  BK.treat = $('bkTreat').value;
  if (!BK.treat) { toast('Elige un procedimiento (o "Valoración" si no estás seguro).', true); $('bkTreat').focus(); return; }
  bkGo(2); $('cal').innerHTML = '<p class="hint" style="grid-column:1/-1">Cargando disponibilidad…</p>';
  await loadAvail(true); renderCal();
});
on($('calPrev'), 'click', () => shiftMonth(-1));
on($('calNext'), 'click', () => shiftMonth(1));
on($('cal'), 'click', e => { const b = e.target.closest('button[data-d]'); if (!b || b.disabled) return; BK.date = b.dataset.d; BK.time = ''; renderCal(); renderSlots(); bkGo(3); });
on($('slots'), 'click', e => { const b = e.target.closest('button[data-t]'); if (!b || b.disabled) return; BK.time = b.dataset.t; renderSlots(); $('bkSummary').innerHTML = bkSummaryHtml(); $('bkErr').textContent = ''; bkGo(4); });
$$('#booking [data-back]').forEach(b => on(b, 'click', () => { const s = Number(b.dataset.back); if (s === 2) renderCal(); if (s === 3) renderSlots(); bkGo(s); }));
on($('bkName'), 'input', () => { $('bkSummary').innerHTML = bkSummaryHtml(); });

on($('bkSend'), 'click', async () => {
  const name = $('bkName').value.trim(), phone = $('bkPhone').value.replace(/\D/g, '');
  const err = m => { $('bkErr').textContent = m; };
  if (name.length < 3 || !/\s/.test(name)) return err('Escribe tu nombre y apellido.');
  if (phone.length < 10 || phone.length > 13) return err('Escribe tu WhatsApp a 10 dígitos.');
  if (!$('bkOk').checked) return err('Marca la casilla de aceptación para continuar.');
  err(''); const btn = $('bkSend'); btn.disabled = true; btn.textContent = 'Apartando tu horario…';
  let folio = '', note = '';
  try {
    const t = byId(BK.treat);
    const r = await D.book({ nombre: name, telefono: phone, tratamiento: t ? t.n : BK.treat, fecha: BK.date, hora: BK.time, notas: $('bkNotes').value.trim() });
    folio = r.folio || '';
  } catch (e) {
    if (['TAKEN', 'PAST', 'CLOSED', 'BAD_DATE', 'BAD_TIME'].indexOf(e.code) >= 0) {
      toast(e.message, true); await loadAvail(true); BK.time = ''; renderCal(); renderSlots(); bkGo(3);
      btn.disabled = false; btn.textContent = 'Apartar y enviar por WhatsApp'; return;
    }
    if (['BAD_NAME', 'BAD_PHONE', 'BAD_TREAT', 'LIMIT'].indexOf(e.code) >= 0) { err(e.message); btn.disabled = false; btn.textContent = 'Apartar y enviar por WhatsApp'; return; }
    note = '(No se pudo apartar en línea; por favor confirmen disponibilidad.)';
    console.warn('Reserva sin servidor:', e.message);
  }
  btn.disabled = false; btn.textContent = 'Apartar y enviar por WhatsApp';
  const url = waLink(waBookingText(folio, note));
  $('bkDone').innerHTML = bkSummaryHtml(folio);
  $('bkWaLink').href = url; bkGo(5);
  loadAvail(true);
  if (window.top === window) setTimeout(() => { if (BK.step === 5) location.href = url; }, 1400);
});
on($('bkAgain'), 'click', () => { BK.date = ''; BK.time = ''; $('bkOk').checked = false; bkGo(1); });

on($('bkAiBtn'), 'click', async () => {
  const txt = $('bkAiText').value.trim();
  if (txt.length < 3) { toast('Describe brevemente lo que te gustaría mejorar.', true); return; }
  const b = $('bkAiBtn'); b.disabled = true; b.textContent = 'Pensando…'; $('bkAiChips').innerHTML = ''; $('bkAiReply').textContent = '';
  try {
    const r = await D.assistant(txt);
    const sug = arr(r.sugerencias).filter(s => byId(s.id));
    const list = sug.length ? sug : keywordAssistant(txt).sugerencias;
    $('bkAiReply').textContent = (r.respuesta || 'Te sugerimos:') + ' Toca una opción para seleccionarla.';
    $('bkAiChips').innerHTML = list.map(s => `<button type="button" class="chip" data-id="${esc(s.id)}"><b>${esc(byId(s.id).n)}</b>${s.por_que ? ' — ' + esc(s.por_que) : ''}</button>`).join('');
  } finally { b.disabled = false; b.textContent = 'Sugerir tratamiento'; }
});
on($('bkAiChips'), 'click', e => { const c = e.target.closest('.chip'); if (!c) return; $('bkTreat').value = c.dataset.id; $$('#bkAiChips .chip').forEach(x => x.classList.toggle('on', x === c)); toast('Seleccionado: ' + byId(c.dataset.id).n); });

/* =================== ACCESO MÉDICO =================== */
/* El usuario y la contraseña se verifican en el servidor. Aquí no hay nada que comparar ni copiar. */
function openLogin() {
  if (!SERVER) return toast('El acceso médico se activa al conectar el servidor (ver guía de instalación).', true);
  if (getToken()) { api('session', {}, true).then(openPanel).catch(() => { setToken(''); showLogin(); }); return; }
  showLogin();
}
function showLogin() { openM('mLogin'); $('pwErr').textContent = ''; $('pw').value = ''; setTimeout(() => $($('us').value ? 'pw' : 'us').focus(), 60); }
async function doLogin() {
  const user = $('us').value.trim(), password = $('pw').value;
  if (!user || !password) { $('pwErr').textContent = 'Escribe tu usuario y tu contraseña.'; return; }
  $('pwGo').disabled = true; $('pwErr').textContent = '';
  try {
    const r = await api('login', { user, password });
    if (!r.token) throw new Error('El servidor no respondió bien.');
    setToken(r.token); closeM('mLogin'); openPanel();
  } catch (e) { $('pwErr').textContent = e.message || 'No se pudo iniciar sesión.'; }
  finally { $('pw').value = ''; $('pwGo').disabled = false; }
}
function logout(silent) {
  const t = getToken();
  if (t && SERVER) fetch(API_URL, { method: 'POST', body: JSON.stringify({ action: 'logout', token: t }), credentials: 'omit', keepalive: true }).catch(() => {});
  setToken(''); document.body.classList.remove('doctor'); resetModel(); wzGo(2);
  ['cpCur', 'cpNew', 'cpNew2'].forEach(i => { if ($(i)) $(i).value = ''; });
  if (silent === true && panelReady) toast('La sesión terminó. Vuelve a iniciar sesión.', true);
}
on($('docLink'), 'click', openLogin);
on($('pwGo'), 'click', doLogin);
on($('pw'), 'keydown', e => { if (e.key === 'Enter') doLogin(); });
on($('us'), 'keydown', e => { if (e.key === 'Enter') $('pw').focus(); });
on($('pwCancel'), 'click', () => { $('pw').value = ''; closeM('mLogin'); });
on($('pLogout'), 'click', () => { logout(); toast('Sesión cerrada'); });
on($('pClose'), 'click', () => document.body.classList.remove('doctor'));

/* Cierre automático tras 30 minutos sin actividad en el panel. */
let idleT;
const idleReset = () => { clearTimeout(idleT); if (getToken()) idleT = setTimeout(() => logout(true), 30 * 60 * 1000); };
['pointerdown', 'keydown', 'scroll'].forEach(ev => addEventListener(ev, idleReset, { passive: true, capture: true }));

let panelReady = false;
function openPanel() {
  document.body.classList.add('doctor'); idleReset();
  if (!panelReady) { panelReady = true; initPanel(); }
  showView(document.querySelector('#pTabs button.on').dataset.v);
}
function showView(v) {
  $$('#pTabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  $$('.p-view').forEach(e => e.classList.toggle('on', e.id === v));
  $('panel').scrollTop = 0;
  if (v === 'vAgenda') loadAgenda();
  if (v === 'vAjustes') renderStatus();
}
on($('pTabs'), 'click', e => { const b = e.target.closest('button[data-v]'); if (b) showView(b.dataset.v); });

function initPanel() {
  const slotOpts = localAgendaCfg().slots.map(t => `<option value="${t}">${hour12(t)}</option>`).join('');
  $('maTime').innerHTML = slotOpts; $('blTime').innerHTML = `<option value="">Todo el día</option>` + slotOpts;
  $('maDate').value = mxNow().date; $('blDate').value = mxNow().date;
  if (window.JF_LOCAL) JF_LOCAL.preload();
}

/* ---------- Agenda del médico ---------- */
async function loadAgenda() {
  $('agList').innerHTML = '<p class="hint">Cargando…</p>';
  const t = mxNow().date;
  let items = [], blocks = [];
  try { [items, blocks] = await Promise.all([D.listAppointments(addDays(t, -1), addDays(t, 120)), D.listBlocks()]); }
  catch (e) { $('agList').innerHTML = `<div class="banner bad">No se pudo cargar la agenda: ${esc(e.message)}</div>`; return; }
  if (!items.length) $('agList').innerHTML = '<p class="hint">No hay citas próximas.</p>';
  else {
    let h = '', last = '';
    items.forEach(c => {
      if (c.fecha !== last) { last = c.fecha; h += `<div class="day-h">${esc(cap(shortDate(c.fecha)))}${c.fecha === t ? ' · hoy' : ''}</div>`; }
      const st = String(c.estado || ''), cls = 'b-' + st.split(' ')[0];
      const msg = `Hola ${c.nombre}, le escribe el consultorio del Dr. Javier Flores para confirmar su cita de ${c.tratamiento} el ${longDate(c.fecha)} a las ${hour12(c.hora)}.`;
      h += `<div class="appt"><div class="t">${esc(c.hora)}</div><div><b>${esc(c.nombre)}<span class="badge ${cls}">${esc(st)}</span></b><small>${esc(c.tratamiento)} · ${esc(c.telefono)} · ${esc(c.folio)}${c.notas ? ' · ' + esc(c.notas) : ''}</small></div>
        <div class="acts">${st !== 'CONFIRMADA' && st !== 'ASISTIÓ' ? `<button class="btn btn-gold btn-sm" data-f="${esc(c.folio)}" data-e="CONFIRMADA" type="button">Confirmar</button>` : ''}
        ${st === 'CONFIRMADA' ? `<button class="btn btn-ghost btn-sm" data-f="${esc(c.folio)}" data-e="ASISTIÓ" type="button">Asistió</button>` : ''}
        ${st !== 'CANCELADA' ? `<button class="btn btn-ghost btn-sm" data-f="${esc(c.folio)}" data-e="CANCELADA" type="button">Cancelar</button>` : ''}
        <a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="${waLink(msg, (String(c.telefono).length === 10 ? '52' : '') + c.telefono)}">WhatsApp</a></div></div>`;
    });
    $('agList').innerHTML = h;
  }
  $('blList').innerHTML = blocks.length ? blocks.map(b => `<div class="list-item" style="cursor:default"><span>${esc(shortDate(b.fecha))} · ${b.hora ? esc(hour12(b.hora)) : 'todo el día'}<br><small>${esc(b.motivo || '')}</small></span><button class="btn btn-ghost btn-sm" data-ub="${esc(b.id)}" type="button">Quitar</button></div>`).join('') : '<p class="hint">Sin bloqueos.</p>';
}
on($('agRefresh'), 'click', loadAgenda);
on($('agList'), 'click', async e => {
  const b = e.target.closest('button[data-f]'); if (!b) return;
  b.disabled = true; await D.setAppointment(b.dataset.f, b.dataset.e); toast('Cita actualizada ✓'); loadAgenda();
});
on($('blList'), 'click', async e => { const b = e.target.closest('button[data-ub]'); if (!b) return; b.disabled = true; await D.unblock(b.dataset.ub); toast('Bloqueo eliminado'); loadAgenda(); });
on($('blSave'), 'click', async () => {
  const f = $('blDate').value; if (!f) return toast('Elige una fecha', true);
  await D.block(f, $('blTime').value, $('blWhy').value.trim()); $('blWhy').value = ''; toast('Horario bloqueado ✓'); loadAgenda();
});
on($('maSave'), 'click', async () => {
  const name = $('maName').value.trim(), phone = $('maPhone').value.replace(/\D/g, '');
  if (name.length < 2) return toast('Escribe el nombre del paciente', true);
  if (phone.length < 10) return toast('Teléfono a 10 dígitos', true);
  const t = byId($('maTreat').value);
  await D.book({ nombre: name, telefono: phone, tratamiento: t.n, fecha: $('maDate').value, hora: $('maTime').value, notas: '' }, true);
  $('maName').value = ''; $('maPhone').value = ''; toast('Cita guardada ✓'); loadAgenda();
});

/* =================== MODELACIÓN IA =================== */
/* Nada de esto se guarda: las fotos viven solo en la memoria de esta pestaña. */
const M = { photos: {}, slot: 'frontal', before: '', after: '', analysis: null, det: null, detP: null, L: null, view: 'frontal' };
function wzGo(n) {
  if (n >= 3 && !M.photos.frontal) { n = 2; toast('Sube al menos la foto frontal.', true); }
  if (n === 4 && !M.before) { n = 3; toast('Primero genera el análisis.', true); }
  $$('#wzSteps button').forEach(b => b.classList.toggle('on', Number(b.dataset.w) === n));
  $$('.wz').forEach(e => e.classList.toggle('on', e.id === 'wz' + n));
  $('panel').scrollTop = 0;
}
on($('wzSteps'), 'click', e => { const b = e.target.closest('button[data-w]'); if (b) wzGo(Number(b.dataset.w)); });
on($('vModel'), 'click', e => { const b = e.target.closest('[data-wgo]'); if (b) wzGo(Number(b.dataset.wgo)); });
function resetModel() {
  M.photos = {}; M.before = ''; M.after = ''; M.analysis = null; M.det = null; M.detP = null; M.L = null; M.medidas = null; srcCache = {};
  $$('#wz2 .prev').forEach(p => p.innerHTML = '⬆ Subir foto o video');
  ['imgBefore', 'imgAfter', 'vwImg'].forEach(i => $(i).removeAttribute('src'));
  $('imgBefore').style.display = 'none'; $('afterWrap').style.display = 'none'; $('empty').style.display = '';
  ['handle', 'lb1', 'lb2', 'slider'].forEach(i => $(i).style.display = 'none');
  $('ov').innerHTML = ''; $('ratios').innerHTML = '';
  $('report').innerHTML = '<p class="hint">Aparecerá después del análisis.</p>'; $('sugs').innerHTML = '<p class="hint">Aparecerá después del análisis.</p>';
  ['brand', 'qty', 'zones', 'notes'].forEach(i => $(i).value = '');
}
on($('wzReset'), 'click', () => { resetModel(); $$('#wzSteps button').forEach(b => b.classList.toggle('on', b.dataset.w === '2')); $$('.wz').forEach(e => e.classList.toggle('on', e.id === 'wz2')); toast('Listo: fotos anteriores descartadas.'); });

/* ---------- fotos y video ---------- */
function resizeData(src, max, q) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => { const s = Math.min(1, max / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res({ data: c.toDataURL('image/jpeg', q || .9), w: c.width, h: c.height }); }; im.onerror = () => rej(new Error('No se pudo leer la imagen. Usa JPG o PNG (en iPhone: Ajustes › Cámara › Formatos › Más compatible).')); im.src = src; });
}
function setPhoto(slot, data) {
  M.photos[slot] = data;
  if (slot === 'frontal') { M.det = null; M.detP = window.JF_LOCAL ? JF_LOCAL.detect(data, 1280).catch(() => null) : Promise.resolve(null); }
  const p = document.querySelector(`#wz2 .prev[data-ph="${slot}"]`); p.innerHTML = `<img src="${data}" alt="${slot}">`;
  toast(`Foto ${slot} lista ✓`);
}
$$('#wz2 .prev').forEach(p => on(p, 'click', () => { M.slot = p.dataset.ph; $('phFile').value = ''; $('phFile').click(); }));
on($('phFile'), 'change', async e => {
  const f = e.target.files[0]; if (!f) return;
  if (f.type.indexOf('video') === 0) { $('vidbox').style.display = ''; $('vsrc').src = URL.createObjectURL(f); toast('Pausa el video en el mejor cuadro y presiona “Usar este cuadro”.'); return; }
  const url = URL.createObjectURL(f);
  try { setPhoto(M.slot, (await resizeData(url, 1280, .9)).data); } finally { URL.revokeObjectURL(url); }
});
on($('grab'), 'click', async () => {
  const v = $('vsrc'); if (!v.videoWidth) return toast('Reproduce el video y pausa en el mejor cuadro.', true);
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
  setPhoto(M.slot, (await resizeData(c.toDataURL('image/jpeg', .92), 1280, .9)).data); $('vidbox').style.display = 'none'; v.pause();
});
on($('grabCancel'), 'click', () => { $('vidbox').style.display = 'none'; $('vsrc').pause(); });
on($('wz2Next'), 'click', () => wzGo(3));

/* ---------- procedimiento ---------- */
$$('#intensity button').forEach(b => on(b, 'click', () => { $$('#intensity button').forEach(x => x.classList.remove('on')); b.classList.add('on'); }));
function opts() { return { id: $('treat').value, lvl: (document.querySelector('#intensity .on') || {}).dataset.v || 'moderado', brand: $('brand').value.trim(), qty: $('qty').value.trim(), unit: $('unit').value, zones: $('zones').value.trim(), notes: $('notes').value.trim() }; }

/* ---------- IA EN CASCADA ----------
   Orden: motores en la nube (los elige y encadena el servidor) → motor local del navegador.
   Si uno falla se usa el siguiente sin mostrar avisos; el motor local siempre responde. */
const AI_TIMEOUT = 150000;
function parseJSON(t) { const s = String(t || '').replace(/```json|```/g, '').trim(); try { return JSON.parse(s); } catch (e) { const a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1)); throw new Error('formato'); } }

function analysisPrompt(t, o, photoList) {
  return `Actúa como mi DERMATÓLOGO EXPERTO y MÉDICO ESTÉTICO EXPERTO. Soy el Dr. Javier Flores (médico cirujano, medicina estética). Ayúdame a identificar TODO, desde lo más simple hasta lo que se le podría escapar a un experto. Sé objetivo, técnico, prudente y realista.

FOTOS ADJUNTAS (en este orden): ${photoList.join(', ')}.
PROCEDIMIENTO PLANEADO: ${t.n} (${t.d}). Expectativa elegida: ${o.lvl}.
PRODUCTO: ${o.brand || 'NO INDICADO'} · CANTIDAD: ${o.qty ? o.qty + ' ' + o.unit : 'NO INDICADA'}${o.zones ? ' · Zonas/técnica: ' + o.zones : ''}${o.notes ? '\nINDICACIONES DEL MÉDICO: ' + o.notes : ''}

LINEAMIENTOS OBLIGATORIOS:
1. Mide la estructura facial: divide la cara en TERCIOS (trichion–glabela–subnasal–mentón) para simetría vertical; evalúa la LÍNEA MEDIA. Para la simetría HORIZONTAL aplica los QUINTOS FACIALES sobre la foto FRONTAL: el ancho de la cara (de borde lateral a borde lateral a la altura de los ojos) se divide en 5 anchos de ~20% cada uno: 1º lateral derecho (borde de la cara a exocanto), 2º ocular derecho (exocanto a endocanto), 3º central (endocanto a endocanto, comparado con el ancho nasal en las alas), 4º ocular izquierdo y 5º lateral izquierdo. Reporta cada quinto en %, la simetría horizontal (hemicara menor / mayor respecto a la línea media, en %), qué hemicara es dominante, si el ancho nasal coincide con la distancia intercantal, y qué implica para el tratamiento (p. ej. asimetría de volumen malar o mandibular, mentón desviado). Derecha e izquierda son del PACIENTE (el lado derecho del paciente queda a la izquierda de la imagen). Si la foto no es frontal neutra, dilo en lugar de inventar valores.
2. Si hay foto de PERFIL: evalúa ángulos faciales (nasofrontal, nasolabial, mentocervical, cervicomental), línea E de Ricketts y proyección de mentón respecto al labio inferior. Si no hay perfil, indícalo y no inventes valores.
3. Marca ZONAS DE PELIGRO para TOXINA BOTULÍNICA (p. ej. 1 cm sobre el reborde orbitario por ptosis palpebral, porción lateral de frente baja por ptosis de ceja, cigomático mayor, depresor del ángulo de la boca/orbicular, risorio/masetero anterior, platisma profundo) y para ÁCIDO HIALURÓNICO (arteria supratroclear/supraorbitaria en glabela, dorsal nasal y angular en nariz, angular/facial en surco nasogeniano, infraorbitaria, temporal superficial, labiales superior/inferior, mentoniana). Da coordenadas aproximadas sobre la foto FRONTAL.
4. Evalúa la piel: fototipo FITZPATRICK (I–VI) con justificación; grado de DAÑO SOLAR con escala de GLOGAU (I–IV); textura, pigmentación, componente vascular, poros, arrugas (dinámicas/estáticas y grado 0–3 por zona).
5. Si existe algún DIAGNÓSTICO DERMATOLÓGICO agrégalo (p. ej. melasma, rosácea, queratosis actínica, lentigos, dermatitis seborreica, acné, cicatrices, xantelasma, nevos atípicos); si solo lo sospechas, indícalo y sugiere INTERROGATORIO DIRIGIDO con preguntas concretas. Si hay lesiones sospechosas de malignidad, recomiéndalo explícitamente.
6. Si hay PÉRDIDA DE VOLUMEN sugiérelo, o sugiere BIOESTIMULADOR (Sculptra/Radiesse) si fuera el caso.
7. Genera ADVERTENCIAS y SUGERENCIAS de tratamiento de acuerdo a la impresión diagnóstica.
8. Genera una EXPECTATIVA ESTÉTICA RAZONABLE Y ALCANZABLE para el procedimiento elegido con ese producto y cantidad. Evalúa si la marca/cantidad es adecuada y sugiere el rango típico (ml o U). Si falta marca o cantidad, pregúntamelo en "preguntas_al_medico".
9. Si crees que hay otro procedimiento que podemos agregar a ese protocolo, sugiérelo.
10. Aplica estos CÁNONES DE BELLEZA y reporta cuáles cumple: ${CANONES.map((c, i) => (i + 1) + ') ' + c).join(' ')}

Sugerencias SOLO de este catálogo (usa el id exacto): ${ALL.filter(i => i.m).map(i => i.id + '=' + i.n).join('; ')}. NO incluyas precios ni costos en ninguna parte.

Coordenadas: x e y de 0 a 1000 relativos a la foto FRONTAL (x=0 borde izquierdo de la imagen, y=0 borde superior).
Responde SOLO un JSON válido en español con esta forma exacta:
{"resumen":"impresión diagnóstica global (4-6 líneas)","calidad_foto":"adecuada o qué falta",
"tercios":{"superior":"% aprox","medio":"% aprox","inferior":"% aprox","interpretacion":""},
"quintos":{"q1_lateral_der":"% aprox","q2_ocular_der":"% aprox","q3_central":"% aprox","q4_ocular_izq":"% aprox","q5_lateral_izq":"% aprox","simetria_horizontal":"% aprox (hemicara menor/mayor)","hemicara_dominante":"derecha|izquierda|simétrica","ancho_nasal_vs_intercantal":"","descripcion":"","interpretacion":"","implicaciones_tratamiento":""},"linea_media":"",
"perfil":{"evaluado":false,"nasofrontal":"","nasolabial":"","mentocervical":"","linea_e":"","proyeccion_menton":"","interpretacion":""},
"canones":[{"canon":"","resultado":"cumple|no cumple|no evaluable","comentario":""}],
"piel":{"fitzpatrick":"","fitzpatrick_justificacion":"","glogau":"","glogau_justificacion":"","dano_solar":"","textura":"","pigmentacion":"","vascular":"","arrugas":[{"zona":"","tipo":"dinámica|estática","grado":"0-3"}]},
"diagnosticos":[{"dx":"","certeza":"probable|sospecha","sugerencia":""}],
"interrogatorio_dirigido":[""],
"volumen":{"perdida":false,"zonas":[""],"recomendacion":""},
"zonas_peligro":[{"nombre":"","tipo":"toxina|ah","x":0,"y":0,"precaucion":""}],
"landmarks":{"trichion":{"x":0,"y":0},"glabela":{"x":0,"y":0},"subnasal":{"x":0,"y":0},"menton":{"x":0,"y":0},"cara_der":{"x":0,"y":0},"exocanto_der":{"x":0,"y":0},"endocanto_der":{"x":0,"y":0},"endocanto_izq":{"x":0,"y":0},"exocanto_izq":{"x":0,"y":0},"cara_izq":{"x":0,"y":0},"ala_der":{"x":0,"y":0},"ala_izq":{"x":0,"y":0}},
"advertencias":[""],"expectativa":"","producto_evaluacion":"",
"protocolo":[{"orden":1,"tercio":"superior|medio|inferior|cuello|piel","procedimiento":"","detalle":""}],
"sugerencias":[{"id":"","why":""}],"sesiones":"","preguntas_al_medico":[""]}`;
}
async function cloudAnalysis(t, o) {
  const images = [], list = [];
  for (const [k, lab] of [['frontal', 'FRONTAL'], ['perfil', 'PERFIL LATERAL'], ['oblicua', 'OBLICUA 3/4']]) { if (M.photos[k]) { images.push((await resizeData(M.photos[k], 1024, .85)).data); list.push(lab); } }
  const r = await api('aiText', { prompt: analysisPrompt(t, o, list), images, json: true }, true, AI_TIMEOUT);
  const a = parseJSON(r.text); if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Error('formato');
  return a;
}
function emptyAnalysis(t) {
  return { _local: true, resumen: `No se detectó un rostro de frente en la foto frontal, por lo que las medidas automáticas no están disponibles. Usa una foto de frente, con buena luz y el rostro completo, o coloca las líneas manualmente en el visor. Procedimiento planeado: ${t.n}.`, calidad_foto: 'Se requiere una foto frontal con el rostro completo.', perfil: { evaluado: false } };
}
async function analyze(t, o) {
  let a = null;
  if (SERVER) { try { a = await cloudAnalysis(t, o); } catch (e) { console.info('Análisis: se usa el motor local.'); } }
  if (M.det && window.JF_LOCAL) {
    if (!a) a = JF_LOCAL.report(M.det, t, o);
    a.landmarks = JF_LOCAL.landmarks(M.det);          // medidas reales sobre el rostro detectado
    a.zonas_peligro = JF_LOCAL.dangerZones(M.det);
    a._medido = true;
  }
  return a || emptyAnalysis(t);
}

function imagePrompt(t, o) {
  return `Edit this clinical facial photograph to show the realistic expected result AFTER this aesthetic-medicine treatment: ${t.n}.
CLINICAL INSTRUCTIONS: ${MODEL[t.id] || 'Subtle natural improvement of the treated area only.'}
INTENSITY: ${INT[o.lvl]}${o.brand || o.qty ? `\nPRODUCT: ${o.brand} ${o.qty ? o.qty + ' ' + o.unit : ''} (scale the change to this amount).` : ''}${o.zones ? '\nZONES: ' + o.zones : ''}${o.notes ? '\nDOCTOR NOTES: ' + o.notes : ''}
STRICT RULES: same person and identity, same pose, angle, framing, lighting, background, hair, clothing and camera. Photorealistic skin with natural pores. Only modify the anatomical areas affected by this treatment. No makeup, no beauty filter, no text, no watermark.`;
}
function checkImage(src) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => (im.width > 64 && im.height > 64 ? res(src) : rej(new Error('imagen vacía'))); im.onerror = () => rej(new Error('imagen ilegible')); im.src = src; }); }
async function cloudImage(prompt) {
  const small = await resizeData(M.photos.frontal, 511, .9);     // entrada < 512 px: mantiene el uso dentro de la cuota gratuita
  const s = 1024 / Math.max(small.w, small.h);
  const r = await api('aiImage', { prompt, image: small.data, width: Math.round(small.w * s / 16) * 16, height: Math.round(small.h * s / 16) * 16 }, true, AI_TIMEOUT);
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(String(r.image || ''))) throw new Error('imagen inválida');
  return checkImage(r.image);
}
async function modelImage(t, o) {
  if (SERVER) { try { return { src: await cloudImage(imagePrompt(t, o)) }; } catch (e) { console.info('Imagen: se usa el motor local.'); } }
  return { src: await JF_LOCAL.simulate(M.photos.frontal, t.id, o.lvl, M.det) };
}

/* ---------- ejecutar ---------- */
function setStatus(t) { $('status').textContent = t; }
function showBefore(src) { $('imgBefore').src = src; $('imgBefore').style.display = 'block'; $('empty').style.display = 'none'; $('lb1').style.display = 'block'; ['handle', 'lb2', 'slider'].forEach(i => $(i).style.display = 'none'); $('afterWrap').style.display = 'none'; }
function showAfter(src) { $('imgAfter').src = src; $('afterWrap').style.display = 'block'; ['handle', 'lb2', 'slider'].forEach(i => $(i).style.display = 'block'); $('slider').value = 50; setSlider(50); }
function setSlider(v) { $('afterWrap').style.clipPath = `inset(0 0 0 ${v}%)`; $('handle').style.left = v + '%'; }
on($('slider'), 'input', e => setSlider(e.target.value));

let running = false;
function busy(b) { $('run').disabled = $('runAna').disabled = $('regen').disabled = b; $('loader').classList.toggle('on', b); }
async function run(withImage) {
  if (running) return; if (!M.photos.frontal) return toast('Sube la foto frontal.', true);
  running = true; const o = opts(), t = byId(o.id);
  M.before = M.photos.frontal; if (withImage) M.after = '';
  wzGo(4); showBefore(M.before); busy(true); $('loadtxt').textContent = withImage ? 'Analizando y generando modelación…' : 'Analizando rostro…';
  $('report').innerHTML = '<p class="hint">Analizando… (puede tardar hasta 1 minuto)</p>';
  initViewer();
  try {
    try { M.det = await M.detP; } catch (e) { M.det = null; }
    const tasks = [analyze(t, o)]; if (withImage) tasks.push(modelImage(t, o));
    const [ana, img] = await Promise.allSettled(tasks);
    if (img && img.status === 'fulfilled') { M.after = img.value.src; showAfter(M.after); } else if (M.after) showAfter(M.after);
    M.analysis = ana.status === 'fulfilled' ? ana.value : emptyAnalysis(t);
    renderReport(); applyLandmarks(); renderPlan(); renderViewerOptions(); renderViewer();
  } finally { running = false; busy(false); }
}
on($('run'), 'click', () => run(true));
on($('runAna'), 'click', () => run(false));
on($('regen'), 'click', async () => {
  if (!M.photos.frontal || running) return; const o = opts(), t = byId(o.id); running = true; busy(true); $('loadtxt').textContent = 'Generando otra modelación…';
  try { const r = await modelImage(t, o); M.after = r.src; showAfter(r.src); renderViewerOptions(); }
  finally { running = false; busy(false); }
});

/* ---------- reporte ---------- */
function li(list) { const a = arr(list).filter(x => x && (typeof x === 'string' ? x.trim() : true)); return a.length ? `<ul>${a.map(x => `<li>${esc(typeof x === 'string' ? x : JSON.stringify(x))}</li>`).join('')}</ul>` : '<p class="hint">—</p>'; }
function renderReport() {
  const a = M.analysis || {}, p = a.piel || {}, pf = a.perfil || {}, te = a.tercios || {}, qu = a.quintos || {}, v = a.volumen || {};
  const kv = [['Fitzpatrick', p.fitzpatrick], ['Glogau', p.glogau], ['Daño solar', p.dano_solar], ['T. superior', te.superior], ['T. medio', te.medio], ['T. inferior', te.inferior]].filter(x => x[1]);
  $('report').innerHTML = `${a.resumen ? `<p>${esc(a.resumen)}</p>` : ''}${a.calidad_foto ? `<p class="hint">Foto: ${esc(a.calidad_foto)}</p>` : ''}
   ${kv.length ? `<div class="kv" style="margin-top:.8rem">${kv.map(([k, x]) => `<div><small>${esc(k)}</small><b>${esc(x)}</b></div>`).join('')}</div>` : ''}
   <h5>Tercios · simetría vertical</h5><p>${esc(te.interpretacion || '—')}</p>
   <h5>Quintos faciales · simetría horizontal</h5><div id="quintosBox">${quintosBlock()}</div>
   <h5>Línea media</h5><p>${esc(a.linea_media || '—')}</p>
   <h5>Perfil y ángulos faciales</h5>${pf.evaluado === false && !pf.nasolabial ? `<p class="hint">${esc(pf.interpretacion || 'Sin foto de perfil: no evaluable.')}</p>` : `<table><tr><th>Nasofrontal</th><th>Nasolabial</th><th>Mentocervical</th></tr><tr><td>${esc(pf.nasofrontal || '—')}</td><td>${esc(pf.nasolabial || '—')}</td><td>${esc(pf.mentocervical || '—')}</td></tr></table><p>Línea E: ${esc(pf.linea_e || '—')} · Mentón: ${esc(pf.proyeccion_menton || '—')}</p><p>${esc(pf.interpretacion || '')}</p>`}
   <h5>Cánones de belleza</h5>${arr(a.canones).length ? `<table>${arr(a.canones).map(c => `<tr><td>${esc(c.canon)}</td><td style="white-space:nowrap;color:${/no cumple/i.test(c.resultado) ? '#ff9aa6' : /cumple/i.test(c.resultado) ? '#7ef0a8' : 'var(--muted)'}">${esc(c.resultado)}</td><td class="hint">${esc(c.comentario || '')}</td></tr>`).join('')}</table>` : '<p class="hint">—</p>'}
   ${a._local ? '' : `<h5>Piel</h5><p>${esc([p.fitzpatrick_justificacion, p.glogau_justificacion, p.textura, p.pigmentacion, p.vascular].filter(Boolean).join(' · ') || '—')}</p>
   ${arr(p.arrugas).length ? `<table><tr><th>Zona</th><th>Tipo</th><th>Grado</th></tr>${arr(p.arrugas).map(w => `<tr><td>${esc(w.zona)}</td><td>${esc(w.tipo)}</td><td>${esc(w.grado)}</td></tr>`).join('')}</table>` : ''}
   <h5>Diagnósticos dermatológicos</h5>${arr(a.diagnosticos).length ? `<ul>${arr(a.diagnosticos).map(d => `<li><b>${esc(d.dx)}</b> (${esc(d.certeza || '')}) — ${esc(d.sugerencia || '')}</li>`).join('')}</ul>` : '<p class="hint">Sin hallazgos relevantes.</p>'}
   <h5>Interrogatorio dirigido sugerido</h5>${li(a.interrogatorio_dirigido)}
   <h5>Volumen / bioestimulación</h5><p>${v.perdida ? '<b style="color:var(--gold-2)">Pérdida de volumen detectada.</b> ' : ''}${esc([arr(v.zonas).join(', '), v.recomendacion].filter(Boolean).join(' — ') || '—')}</p>
`}
   <h5>Zonas de peligro</h5>${arr(a.zonas_peligro).length ? `<ul>${arr(a.zonas_peligro).map(z => `<li><b style="color:${z.tipo === 'toxina' ? '#ff9aa6' : '#ffc77a'}">${z.tipo === 'toxina' ? 'Toxina' : 'AH'} · ${esc(z.nombre)}</b> — ${esc(z.precaucion || '')}</li>`).join('')}</ul>` : '<p class="hint">—</p>'}
   <h5>Advertencias</h5>${li(a.advertencias)}
   <h5>Expectativa razonable</h5><p>${esc(a.expectativa || '—')}</p>
   <h5>Producto y cantidad</h5><p>${esc(a.producto_evaluacion || '—')}</p>
   ${arr(a.preguntas_al_medico).filter(Boolean).length ? `<h5>Preguntas para ti</h5>${li(a.preguntas_al_medico)}` : ''}
   <p class="hint" style="margin-top:1rem">Herramienta de apoyo. No sustituye el juicio clínico ni la exploración física.</p>`;
}

/* ---------- quintos faciales: simetría horizontal ---------- */
function quintosBlock() {
  const qu = (M.analysis && M.analysis.quintos) || {}, m = M.medidas;
  const names = ['1º Lateral der.', '2º Ocular der.', '3º Central', '4º Ocular izq.', '5º Lateral izq.'];
  const ai = [qu.q1_lateral_der, qu.q2_ocular_der, qu.q3_central, qu.q4_ocular_izq, qu.q5_lateral_izq];
  const col = (x, ideal) => Math.abs(x - ideal) > ideal * .12 ? '#ff9aa6' : '#7ef0a8';
  const ratio = (x, y) => (x > 0 && y > 0) ? +(Math.min(x, y) / Math.max(x, y) * 100).toFixed(0) : null;
  let rows = '', extra = '';
  if (m && m.quintos && m.quintos.length === 5) {
    rows = names.map((n, i) => `<tr><td>${n}</td><td style="color:${col(m.quintos[i], 20)}">${m.quintos[i].toFixed(1)}%</td><td>20%</td><td class="hint">${esc(ai[i] || '—')}</td></tr>`).join('');
    const q = m.quintos, lat = ratio(q[0], q[4]), ocu = ratio(q[1], q[3]);
    const ocuMed = (q[1] + q[3]) / 2, cen = ratio(q[2], ocuMed);
    const lm = (M.analysis && M.analysis.landmarks) || {}, ax = k => { const p = lm[k], n = p && Number(p.x); return n > 0 && n < 1000 ? n / 10 : null; };
    const aD = ax('ala_der'), aI = ax('ala_izq'); let nas = '';
    if (aD !== null && aI !== null && m.central > 0) { const nr = Math.abs(aI - aD) / m.central; nas = `<li>Ancho nasal / distancia intercantal: <b style="color:${Math.abs(nr - 1) > .12 ? '#ff9aa6' : '#7ef0a8'}">${nr.toFixed(2)}</b> (ideal ≈ 1.00)</li>`; }
    extra = `<ul>${m.simetria !== null ? `<li>Simetría horizontal (hemicara menor / mayor): <b>${m.simetria}%</b></li>` : ''}${lat !== null ? `<li>Quintos laterales (1º vs 5º): <b>${lat}%</b> de igualdad</li>` : ''}${ocu !== null ? `<li>Quintos oculares (2º vs 4º): <b>${ocu}%</b> de igualdad</li>` : ''}${cen !== null ? `<li>Central vs. ocular medio: <b>${cen}%</b> de igualdad</li>` : ''}${nas}</ul>`;
  } else {
    rows = names.map((n, i) => `<tr><td>${n}</td><td>—</td><td>20%</td><td class="hint">${esc(ai[i] || '—')}</td></tr>`).join('');
  }
  const txt = [qu.simetria_horizontal ? 'Simetría horizontal estimada por IA: ' + qu.simetria_horizontal + '.' : '', qu.hemicara_dominante ? 'Hemicara dominante: ' + qu.hemicara_dominante + '.' : '', qu.ancho_nasal_vs_intercantal ? 'Ancho nasal vs. intercantal: ' + qu.ancho_nasal_vs_intercantal + '.' : '', qu.descripcion, qu.interpretacion].filter(Boolean).join(' ');
  return `<table><tr><th>Quinto</th><th>Medido</th><th>Ideal</th><th>Estimación</th></tr>${rows}</table>${extra}<p>${esc(txt || '—')}</p>${qu.implicaciones_tratamiento ? `<p><b>Implicación para el tratamiento:</b> ${esc(qu.implicaciones_tratamiento)}</p>` : ''}<p class="hint">Medido = líneas del visor (arrástralas para corregirlas y las cifras se actualizan). Referencia orientativa; confirma con tu exploración.</p>`;
}
function renderPlan() {
  const o = opts(), main = byId(o.id), a = M.analysis || {};
  let list = arr(a.sugerencias).filter(s => s && byId(s.id) && s.id !== o.id && s.id !== 'valoracion').slice(0, 4);
  if (!list.length) list = (COMBO[o.id] || []).map(id => ({ id, why: '' }));
  const items = [{ n: main.n, why: 'Procedimiento seleccionado' }].concat(list.map(s => { const it = byId(s.id); return { n: it.n, why: s.why || it.d }; }));
  const proto = arr(a.protocolo).filter(x => x && x.procedimiento);
  $('sugs').innerHTML = (proto.length ? `<div class="rep"><h5 style="margin-top:0">Orden del protocolo (superior → medio → inferior → cuello)</h5><ul>${proto.map(x => `<li><b>${esc(x.orden || '')}. ${esc(x.procedimiento)}</b> <span class="hint">(${esc(x.tercio || '')})</span> — ${esc(x.detalle || '')}</li>`).join('')}</ul>${a.sesiones ? `<p class="hint">Sesiones / duración: ${esc(a.sesiones)}</p>` : ''}</div>` : '') +
    items.map((i, k) => `<div class="sug"><div><b>${esc(i.n)}${k === 0 ? ' <span style="color:var(--gold)">· seleccionado</span>' : ''}</b><span>${esc(i.why)}</span></div></div>`).join('') +
    `<p class="fine">Plan orientativo, sujeto a valoración médica.</p>`;
}

/* ---------- visor: tercios, quintos, línea media, zonas de peligro y filtros ---------- */
const OV = { mid: true, ter: true, qui: false, tox: false, ah: false };
const DEF_L = () => ({ h: [12, 37, 63, 90], v: [18, 32, 44, 56, 68, 82] });
function initViewer() { if (!M.L) M.L = DEF_L(); M.view = 'frontal'; renderViewerOptions(); renderViewer(); }
function renderViewerOptions() {
  const o = [['frontal', 'Foto frontal'], ['perfil', 'Perfil'], ['oblicua', 'Oblicua']].filter(([k]) => M.photos[k]);
  if (M.after) o.push(['after', 'Modelación']);
  $('vwPhoto').innerHTML = o.map(([k, l]) => `<option value="${k}" ${M.view === k ? 'selected' : ''}>${l}</option>`).join('');
}
function applyLandmarks() {
  const lm = (M.analysis && M.analysis.landmarks) || {};
  const g = (k, ax) => { const p = lm[k]; const n = p && Number(p[ax]); return n > 0 && n < 1000 ? n / 10 : null; };
  const h = ['trichion', 'glabela', 'subnasal', 'menton'].map(k => g(k, 'y'));
  const v = ['cara_der', 'exocanto_der', 'endocanto_der', 'endocanto_izq', 'exocanto_izq', 'cara_izq'].map(k => g(k, 'x'));
  const okH = h.every(x => x !== null), okV = v.every(x => x !== null);
  const L = M.L || DEF_L();
  if (okH) L.h = h.slice().sort((a, b) => a - b);
  if (okV) L.v = v.slice().sort((a, b) => a - b);
  M.L = L;
}
let srcCache = {};
async function viewerSrc() {
  const base = M.view === 'after' ? M.after : M.photos[M.view];
  const f = $('vwFilter').value; if (!base) return '';
  if (f === 'none') return base;
  const key = M.view + '|' + f + '|' + base.length;
  if (!srcCache[key]) srcCache[key] = await applyFilter(base, f);
  return srcCache[key];
}
async function renderViewer() {
  const img = $('vwImg'); const src = await viewerSrc(); if (!src) { img.removeAttribute('src'); $('ov').innerHTML = ''; return; }
  if (img.getAttribute('src') !== src) { img.src = src; await new Promise(r => { if (img.complete) r(); else { img.onload = r; img.onerror = r; } }); }
  drawOverlay();
}
function drawOverlay() {
  const L = M.L || DEF_L(), ov = $('ov'); let h = '';
  const canZones = M.view === 'frontal' || M.view === 'after';
  if (OV.ter) L.h.forEach((y, i) => { h += `<div class="hl" data-h="${i}" style="top:${y}%"></div><span class="tag" style="top:calc(${y}% - 16px);left:4px">${['Trichion', 'Glabela', 'Subnasal', 'Mentón'][i]}</span>`; });
  if (OV.qui) L.v.forEach((x, i) => { h += `<div class="vl" data-v="${i}" style="left:${x}%"></div>`; });
  if (OV.mid) { const mx = (L.v[2] + L.v[3]) / 2; h += `<div class="mid" style="left:${mx}%"></div><span class="tag" style="left:calc(${mx}% + 4px);bottom:6px;color:#ff9aa6">Línea media</span>`; }
  if (canZones && M.analysis) arr(M.analysis.zonas_peligro).forEach(z => {
    const t = z.tipo === 'toxina' ? 'toxina' : 'ah'; if (!OV[t === 'toxina' ? 'tox' : 'ah']) return;
    const x = Number(z.x) / 10, y = Number(z.y) / 10; if (!(x >= 0 && x <= 100 && y >= 0 && y <= 100)) return;
    h += `<div class="dz ${t}" style="left:${x}%;top:${y}%" title="${esc(z.nombre + ': ' + (z.precaucion || ''))}"><span>${esc(z.nombre)}</span></div>`;
  });
  ov.innerHTML = h; renderRatios();
}
function renderRatios() {
  const L = M.L || DEF_L(), hs = L.h.slice().sort((a, b) => a - b), vs = L.v.slice().sort((a, b) => a - b);
  const T = hs[3] - hs[0], W = vs[5] - vs[0];
  const ter = [hs[1] - hs[0], hs[2] - hs[1], hs[3] - hs[2]].map(s => T > 0 ? s / T * 100 : 0);
  const qui = [0, 1, 2, 3, 4].map(i => W > 0 ? (vs[i + 1] - vs[i]) / W * 100 : 0);
  const mid = (vs[2] + vs[3]) / 2, left = mid - vs[0], right = vs[5] - mid;
  const dev = (x, ideal) => { const d = x - ideal; return `${x.toFixed(1)}% <span style="color:${Math.abs(d) > ideal * .12 ? '#ff9aa6' : '#7ef0a8'}">(${d >= 0 ? '+' : ''}${d.toFixed(1)})</span>`; };
  M.medidas = { ancho: +W.toFixed(2), central: +(vs[3] - vs[2]).toFixed(2), tercios: ter.map(x => +x.toFixed(1)), quintos: qui.map(x => +x.toFixed(1)), simetria: left > 0 && right > 0 ? +(Math.min(left, right) / Math.max(left, right) * 100).toFixed(1) : null };
  $('ratios').innerHTML = `<div><b>Tercios</b> (ideal 33.3%): superior ${dev(ter[0], 33.3)} · medio ${dev(ter[1], 33.3)} · inferior ${dev(ter[2], 33.3)}</div>
   <div><b>Quintos</b> (ideal 20%): ${qui.map((q, i) => `${i + 1}º ${dev(q, 20)}`).join(' · ')}</div>
   <div><b>Simetría horizontal</b> (hemicara menor/mayor): ${M.medidas.simetria !== null ? M.medidas.simetria + '%' : '—'}${M.analysis && M.analysis._medido ? ' · líneas colocadas sobre el rostro detectado; ajústalas si es necesario' : M.analysis && M.analysis.landmarks ? ' · líneas estimadas; ajústalas si es necesario' : ' · coloca las líneas manualmente'}</div>`;
  const qb = $('quintosBox'); if (qb) qb.innerHTML = quintosBlock();
}
let drag = null;
on($('ov'), 'pointerdown', e => {
  const t = e.target.closest('.hl,.vl'); if (!t) return;
  drag = { el: t, h: t.dataset.h, v: t.dataset.v }; t.setPointerCapture(e.pointerId); e.preventDefault();
});
on($('ov'), 'pointermove', e => {
  if (!drag) return; const r = $('ov').getBoundingClientRect();
  if (drag.h !== undefined) { const y = Math.max(0, Math.min(100, (e.clientY - r.top) / r.height * 100)); M.L.h[drag.h] = y; drag.el.style.top = y + '%'; const tag = drag.el.nextElementSibling; if (tag) tag.style.top = `calc(${y}% - 16px)`; }
  else { const x = Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100)); M.L.v[drag.v] = x; drag.el.style.left = x + '%'; }
  renderRatios();
});
const endDrag = () => { if (drag) { drag = null; drawOverlay(); } };
on($('ov'), 'pointerup', endDrag); on($('ov'), 'pointercancel', endDrag);
$$('#viewTools [data-ov]').forEach(c => on(c, 'change', () => { OV[c.dataset.ov] = c.checked; drawOverlay(); }));
on($('vwPhoto'), 'change', () => { M.view = $('vwPhoto').value; renderViewer(); });
on($('vwFilter'), 'change', async () => { $('vwFilter').disabled = true; try { await renderViewer(); } finally { $('vwFilter').disabled = false; } });

/* Filtros de piel (procesamiento local en el navegador) */
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let x = -r; x <= r; x++) s += src[o + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { tmp[o + x] = s / (2 * r + 1); s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / (2 * r + 1); s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
  return out;
}
function stretch(a) { const s = Array.from(a).filter((_, i) => i % 7 === 0).sort((x, y) => x - y); const lo = s[Math.floor(s.length * .01)] || 0, hi = s[Math.floor(s.length * .99)] || 255; const k = hi > lo ? 255 / (hi - lo) : 1; return v => Math.max(0, Math.min(255, (v - lo) * k)); }
function applyFilter(src, f) {
  return new Promise(res => { const im = new Image(); im.onload = () => {
    const s = Math.min(1, 1000 / Math.max(im.width, im.height)), w = Math.round(im.width * s), h = Math.round(im.height * s);
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(im, 0, 0, w, h);
    const id = x.getImageData(0, 0, w, h), d = id.data, n = w * h, L = new Float32Array(n);
    for (let i = 0; i < n; i++) L[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
    if (f === 'wrinkle' || f === 'texture') {
      const r = f === 'wrinkle' ? Math.max(4, Math.round(w / 90)) : Math.max(2, Math.round(w / 300)), bl = boxBlur(L, w, h, r), amp = f === 'wrinkle' ? 4 : 6, hp = new Float32Array(n);
      for (let i = 0; i < n; i++) hp[i] = 128 + (L[i] - bl[i]) * amp;
      const st = stretch(hp); for (let i = 0; i < n; i++) { const v = st(hp[i]); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; }
    } else if (f === 'pigment') {
      const B = new Float32Array(n); for (let i = 0; i < n; i++) B[i] = d[i * 4 + 2]; const st = stretch(B);
      for (let i = 0; i < n; i++) { const v = st(B[i]); d[i * 4] = v * .62; d[i * 4 + 1] = v * .58; d[i * 4 + 2] = Math.min(255, v * 1.05 + 10); }
    } else if (f === 'vascular') {
      const E = new Float32Array(n); for (let i = 0; i < n; i++) E[i] = d[i * 4] - (d[i * 4 + 1] + d[i * 4 + 2]) / 2; const st = stretch(E);
      for (let i = 0; i < n; i++) { const v = st(E[i]) / 255, g = L[i] * .55; d[i * 4] = Math.min(255, g + v * 200); d[i * 4 + 1] = g * (1 - v * .6); d[i * 4 + 2] = g * (1 - v * .6); }
    } else if (f === 'equalize') {
      const hist = new Array(256).fill(0); for (let i = 0; i < n; i++) hist[L[i] | 0]++; let acc = 0; const cdf = hist.map(v => (acc += v)); const m = cdf.find(v => v > 0);
      for (let i = 0; i < n; i++) { const k = ((cdf[L[i] | 0] - m) / (n - m || 1)) * 255, ratio = L[i] > 0 ? k / L[i] : 1; d[i * 4] = Math.min(255, d[i * 4] * ratio); d[i * 4 + 1] = Math.min(255, d[i * 4 + 1] * ratio); d[i * 4 + 2] = Math.min(255, d[i * 4 + 2] * ratio); }
    }
    x.putImageData(id, 0, 0); res(c.toDataURL('image/jpeg', .9));
  }; im.onerror = () => res(src); im.src = src; });
}

/* ---------- descargar comparativo ---------- */
on($('dl'), 'click', () => {
  if (!M.after) return toast('Aún no hay modelación.', true);
  const a = new Image(), b = new Image(); let n = 0;
  const go = () => { if (++n < 2) return; const h = 900, wa = a.width * h / a.height, wb = b.width * h / b.height; const c = document.createElement('canvas'); c.width = wa + wb; c.height = h + 70; const x = c.getContext('2d');
    x.fillStyle = '#0d0b0c'; x.fillRect(0, 0, c.width, c.height); x.drawImage(a, 0, 0, wa, h); x.drawImage(b, wa, 0, wb, h); x.fillStyle = '#e8d6aa'; x.font = '22px sans-serif';
    x.fillText('ANTES', 20, h + 30); x.fillText('MODELACIÓN IA — ' + byId(opts().id).n, wa + 20, h + 30); x.font = '14px sans-serif'; x.fillStyle = '#a69a8c'; x.fillText('Dr. Javier Flores · La modelación es ilustrativa y no asegura el resultado exacto.', 20, h + 56);
    const l = document.createElement('a'); l.download = 'modelacion-' + mxNow().date + '.jpg'; l.href = c.toDataURL('image/jpeg', .9); document.body.appendChild(l); l.click(); l.remove(); };
  a.onload = go; b.onload = go; a.src = M.before; b.src = M.after;
});

/* ---------- ajustes ---------- */
async function renderStatus(ev) {
  const test = !!(ev && ev.type === 'click'), box = $('sysStatus');
  const ok = t => `<span style="color:#7ef0a8">${t}</span>`, off = t => `<span style="color:var(--muted)">${t}</span>`, bad = t => `<span style="color:#ff9aa6">${t}</span>`;
  box.innerHTML = `<div>${test ? 'Probando los motores de IA… (hasta 1 minuto)' : 'Comprobando servidor…'}</div>`;
  if (test) $('sysCheck').disabled = true;
  const lines = [];
  try {
    const s = await api('status', test ? { test: true } : {}, true, AI_TIMEOUT);
    const eng = (lab, on) => `${lab} ${on ? ok('✓ conectado') : off('— sin conectar')}`;
    lines.push(`<div><b>Servidor:</b> ${ok('✓ conectado')} · hoja “${esc(s.hoja)}”</div>`,
      `<div><b>Horario de agenda:</b> ${esc(s.config.slots[0])} a ${esc(String(C.HORA_FIN))}:00 · ${s.config.slots.length} citas por día</div>`,
      `<div><b>Motores en la nube:</b> ${eng('Gemini', s.gemini)} · ${eng('Cloudflare', s.cloudflare)} · ${eng('Groq', s.groq)} · ${eng('OpenRouter', s.openrouter)}</div>`,
      `<div><b>Motor local (este dispositivo):</b> ${ok('✓ siempre disponible')}</div>`);
    if (s.lastText) lines.push(`<div><b>Último análisis en la nube:</b> ${esc(s.lastText)}</div>`);
    if (s.lastImage) lines.push(`<div><b>Última imagen en la nube:</b> ${esc(s.lastImage)}</div>`);
    if (s.tests) lines.push(`<div style="margin-top:.5rem"><b>Prueba de motores:</b></div>` + (s.tests.length ? s.tests.map(x => `<div>${esc(x.engine)}: ${x.ok ? ok('✓ responde') : bad('✗ ' + esc(x.error || 'no respondió'))}</div>`).join('') : `<div>${off('No hay motores en la nube conectados; la modelación usa el motor local.')}</div>`));
    if (arr(s.log).length) lines.push(`<details style="margin-top:.5rem"><summary style="cursor:pointer">Registro técnico (${s.log.length})</summary>${s.log.map(l => `<div>${esc(l)}</div>`).join('')}</details>`);
  } catch (e) { lines.push(`<div>${bad('✗ ' + esc(e.message))}</div>`); }
  finally { $('sysCheck').disabled = false; }
  box.innerHTML = lines.join('');
}
on($('sysCheck'), 'click', renderStatus);
on($('cpSave'), 'click', async () => {
  const cur = $('cpCur').value, n1 = $('cpNew').value, n2 = $('cpNew2').value, err = m => { $('cpErr').textContent = m; };
  if (!cur || !n1) return err('Completa los tres campos.');
  if (n1.length < 10) return err('La nueva contraseña debe tener al menos 10 caracteres.');
  if (n1 !== n2) return err('Las dos contraseñas nuevas no coinciden.');
  err(''); $('cpSave').disabled = true;
  try { const r = await api('changePassword', { current: cur, next: n1 }, true); setToken(r.token); toast('Contraseña actualizada ✓'); }
  catch (e) { err(e.message); }
  finally { $('cpCur').value = $('cpNew').value = $('cpNew2').value = ''; $('cpSave').disabled = false; }
});

/* ---------- inicio ---------- */
try { ['jf_pw', 'jf_doc'].forEach(k => sessionStorage.removeItem(k)); ['jf_key', 'jf_txt', 'jf_img'].forEach(k => localStorage.removeItem(k)); if (window.indexedDB) indexedDB.deleteDatabase('jf_db'); } catch (e) {}   // limpia restos de versiones anteriores
if (getToken() && SERVER) api('session', {}, true).then(openPanel).catch(() => setToken(''));
if (location.hash === '#medico') openLogin();
addEventListener('hashchange', () => { if (location.hash === '#medico') openLogin(); });
window.JF = { version: '5.0' };
})();
