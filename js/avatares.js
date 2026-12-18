// ═══════════════════════════════════════════════════════
//  AVATARES
//  Cada jugador elige una cara. La imagen va en img/avatares/<id>.webp
//  Para sumar uno nuevo: subí la imagen y agregá una línea acá.
// ═══════════════════════════════════════════════════════

const AVATARES = [
  { id: 'ailen',       nombre: 'Ailen' },
  { id: 'federico',    nombre: 'Federico' },
  { id: 'felipe',      nombre: 'Felipe' },
  { id: 'florencia',   nombre: 'Florencia' },
  { id: 'giuliana',    nombre: 'Giuliana' },
  { id: 'leonel',      nombre: 'Leonel' },
  { id: 'malena',      nombre: 'Malena' },
  { id: 'maria',       nombre: 'María' },
  { id: 'mauro',       nombre: 'Mauro' },
  { id: 'maximiliano', nombre: 'Maximiliano' },
  { id: 'nazareno',    nombre: 'Nazareno' },
  { id: 'neri',        nombre: 'Neri' },
];

// Símbolo de cada rol (insignia sobre el avatar). Cuando tengas las imágenes,
// subilas a img/roles/ y poné acá el nombre del archivo, por ej.: asesino: 'asesino.webp'
const ICONOS_ROL = {
  asesino: null, secuaz: null, testigo: null, cobarde: null,
  sacrificio: null, medium: null, vengador: null, extra: null,
};

const AVATAR_IDS = AVATARES.map(a => a.id);
const isAvatarId = id => AVATAR_IDS.includes(id);

globalThis.AVATARES = AVATARES;
globalThis.ICONOS_ROL = ICONOS_ROL;
globalThis.isAvatarId = isAvatarId;
