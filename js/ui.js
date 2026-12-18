// ═══════════════════════════════════════════════════════
//  PIEZAS VISUALES COMPARTIDAS (modo local y modo sala)
//  Todo texto que entra al HTML pasa por escapeHtml.
// ═══════════════════════════════════════════════════════

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

const avatarUrl = id => `img/avatares/${encodeURIComponent(id)}.webp`;

// Silueta rayada para quien no eligió cara
const SILUETA_SVG = `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><pattern id="sil-h" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><line x1="0" y1="0" x2="0" y2="5" stroke="#0b0b0a" stroke-width="1.5"/></pattern></defs><path d="M12 100 C14 77 31 67 50 67 C69 67 86 77 88 100 Z" fill="url(#sil-h)"/><ellipse cx="50" cy="41" rx="19" ry="24" fill="url(#sil-h)" stroke="#0b0b0a" stroke-width="1.4"/></svg>`;

function avatarHtml(id, cls = '') {
  if (id && typeof isAvatarId === 'function' && isAvatarId(id)) {
    return `<img class="avatar ${cls}" src="${avatarUrl(id)}" alt="" loading="lazy">`;
  }
  return `<span class="avatar avatar-vacio ${cls}">${SILUETA_SVG}</span>`;
}

// Íconos provisorios de cada rol (trazo simple). Se reemplazan por imágenes en ICONOS_ROL.
const ICONOS_SVG = {
  asesino: '<path d="M20 4c4 4 5 11 4 19h-6c-1-8 0-15 2-19z"/><path d="M15 23h12"/><path d="M21 23v9"/>',
  secuaz: '<circle cx="12" cy="12" r="6"/><path d="M16 16l12 12M24 24l3-3M21 27l3-3"/>',
  testigo: '<path d="M3 18s6-9 15-9 15 9 15 9-6 9-15 9S3 18 3 18z"/><circle cx="18" cy="18" r="4"/>',
  cobarde: '<path d="M4 16c4 6 10 8 14 8s10-2 14-8"/><path d="M9 21l-2 4M18 24v4M27 21l2 4"/>',
  sacrificio: '<rect x="14" y="14" width="8" height="18" rx="1"/><path d="M18 4c3 4 3 7 0 9-3-2-3-5 0-9z"/>',
  medium: '<path d="M24 5a13 13 0 1 0 0 26 10 10 0 1 1 0-26z"/>',
  vengador: '<circle cx="18" cy="21" r="7"/><path d="M18 14V3"/>',
  extra: '<path d="M5 17L18 6l13 11"/><path d="M9 15v15h18V15"/>',
};

function rolBadgeHtml(role, cls = '') {
  const nombre = (ROLES[role] || ROLES.extra).nombre;
  const img = typeof ICONOS_ROL !== 'undefined' && ICONOS_ROL[role];
  const inner = img
    ? `<img src="img/roles/${encodeURIComponent(img)}" alt="">`
    : `<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONOS_SVG[role] || ICONOS_SVG.extra}</svg>`;
  return `<span class="rol-badge ${cls}" role="img" aria-label="${escapeHtml(nombre)}">${inner}</span>`;
}

// Carta de rol: el avatar del jugador con la insignia del rol de esta ronda
function cartaHtml({ name, avatar, role, nombreRol, desc }) {
  return `
    <div class="carta">
      <div class="carta-foto">
        ${avatarHtml(avatar, 'carta-img')}
        <span class="carta-caption">${escapeHtml(name)}</span>
      </div>
      <div class="carta-badge-wrap">${rolBadgeHtml(role)}</div>
      <div class="carta-body">
        <h2 class="carta-rol">${escapeHtml(nombreRol)}</h2>
        <p class="narrativa">${escapeHtml(desc)}</p>
      </div>
    </div>`;
}

// Una muerte: retrato, texto, nombre y rol que tenía
function muerteHtml(d) {
  return `
    <div class="muerte">
      <div class="muerte-foto">${avatarHtml(d.avatar, 'muerte-img')}</div>
      <p class="narrativa">${escapeHtml(d.text)}</p>
      <h2 class="muerte-nombre">${escapeHtml(String(d.name).toUpperCase())}</h2>
      <p class="tag">Era ${escapeHtml(d.rol)}</p>
    </div>`;
}

function muertesHtml(deaths) {
  return deaths.map(muerteHtml).join('<div class="sep"></div>');
}

function nadieMurioHtml() {
  return `<div class="muerte"><h2 class="muerte-nombre">${escapeHtml(t('nadieMurioTitulo'))}</h2><p class="narrativa">${escapeHtml(t('nadieMurioDesc'))}</p></div>`;
}

// Chip de jugador vivo (debate, listas)
function chipHtml(name, avatar) {
  return `<span class="chip">${avatarHtml(avatar, 'chip-img')}<span>${escapeHtml(name)}</span></span>`;
}

// Botón de elección con avatar: el único texto es el nombre
function crearBotonJugador(name, avatar, selected) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'picker-btn' + (selected ? ' selected' : '');
  btn.innerHTML = avatarHtml(avatar, 'picker-img');
  const span = document.createElement('span');
  span.textContent = name;
  btn.appendChild(span);
  return btn;
}

// Filas de villanos al final
function villanosHtml(villains) {
  return villains.map(v => `
    <div class="villano-row">${avatarHtml(v.avatar, 'chip-img')}<span class="villano-nombre">${escapeHtml(v.name)}</span><span class="villain-tag">${escapeHtml(v.rol)}</span></div>`).join('');
}
