// ═══════════════════════════════════════════════════════
//  TEXTOS DEL JUEGO
//  Todo lo que se lee en pantalla durante la partida está acá.
//  Podés reescribirlo libremente: son solo strings.
//  {nombre}, {rol}, etc. se reemplazan solos.
// ═══════════════════════════════════════════════════════

const TEXTOS = {
  // ── Noche ──
  asesinoTitulo: 'ELEGÍ TU VÍCTIMA',
  asesinoDesc: 'Alguien no va a ver el amanecer. Vos decidís quién.',
  asesinoSugerencia: 'El Secuaz sugiere: {nombre}',
  asesinoSinSugerencia: 'El Secuaz todavía no dejó sugerencia.',
  asesinoSinElegir: 'La noche no termina hasta que elijas.',

  secuazTitulo: 'LO QUE SABÉS',
  secuazTituloYaActuo: 'EL ASESINO YA ACTUÓ',
  secuazVio: 'Esta noche descubriste que {nombre} es {rol}.',
  secuazSugerir: 'Si querés, dejale una sugerencia al Asesino:',
  secuazPensando: 'El Asesino está pensando en: {nombre}',
  secuazEligio: 'El Asesino eligió a: {nombre}',

  testigoTitulo: 'ELEGÍ A QUIÉN ESPIAR',
  testigoDesc: 'Esta noche espiás a una persona. ¿Será el villano?',
  testigoVillano: 'Viste a {nombre} salir de noche.\nEs un villano.',
  testigoInocente: '{nombre} no salió de su casa.\nNo es un villano.',

  cobardeTitulo: 'TE ESCONDISTE',
  cobardeDesc: 'Nadie te va a encontrar esta noche. Pero mañana no vas a poder votar.',

  sacrificioTitulo: 'ELEGÍ A QUIÉN PROTEGER',
  sacrificioDesc: 'Si el Asesino elige a esa persona, vas a dar tu vida a cambio.',

  mediumTitulo: 'EL MÉDIUM',
  mediumDesc: 'Los muertos todavía tienen algo para decir. Elegí a quién escuchar.',
  mediumSinMuertos: 'Todavía no hay muertos. Tu poder no tiene efecto esta noche.',

  vengadorTitulo: 'EL VENGADOR',
  vengadorDesc: 'Si morís esta ronda, de noche o por votación, te llevás al Secuaz con vos.',

  extraTitulo: 'DESCANSÁS',
  extraDesc: 'Esta noche descansás. Cerrá los ojos y rezá para despertarte.',

  rolFalso: 'Si te preguntan tu rol, decí: {rol}',

  // ── Día ──
  nadieMurioTitulo: 'Nadie murió esta noche',
  nadieMurioDesc: 'Villa Matanza amaneció en paz... Por ahora.',

  // ── Votación ──
  votarPregunta: '¿Quién es el culpable?',
  votarDesempate: 'Desempate: solo se puede votar entre los empatados.',
  votoInvocadoLabel: 'Voto de {nombre} (invocado)',
  votoInvocadoInstr: 'El Médium invocó tu voto.\nVotá en nombre de los muertos.',
  cobardeNoVota: 'Esta ronda no podés votar',
  cobardeNoVotaDesc: 'Seguís escondido desde anoche, te perdiste la votación.',
  empateTitulo: 'Empate',
  empateDesc: 'Empataron: {nombres}.\nSe vota de nuevo, solo entre ellos.',
  empateDobleTitulo: 'Empate otra vez',
  empateDobleDesc: 'El pueblo no se puso de acuerdo. Nadie fue eliminado.',

  // ── Final ──
  ganaPuebloTitulo: 'VILLA MATANZA SALVADA',
  ganaPuebloDesc: 'El pueblo descubrió a {nombre}.',
  ganaAsesinoTitulo: 'EL ASESINO GANÓ',
  ganaVillanosTitulo: 'GANARON LOS VILLANOS',
  ganaVillanosDesc: 'Villa Matanza ya no tiene quién la defienda.',
};

// Textos de muerte. Se elige uno al azar en cada muerte.
const TEXTOS_MUERTE = {
  // Asesinado de noche
  asesino: [
    'Encontraron su cuerpo al amanecer, con los ojos todavía abiertos mirando hacia la puerta.',
    'Su cama estaba vacía. Lo que quedaba en el piso de la cocina, no.',
    'Los perros ladraron toda la noche frente a su casa. Ahora todos saben por qué.',
    'Durmió con la luz prendida. No sirvió de nada.',
    'La puerta estaba cerrada por dentro. Nadie entiende cómo entró el Asesino.',
    'El lechero vio la sangre en el umbral antes de que saliera el sol.',
    'Su reloj se detuvo a las 3:17. Su corazón, también.',
  ],
  // El Sacrificio murió en lugar de otro
  sacrificio: [
    'Se interpuso entre el cuchillo y otra persona. El cuchillo ganó.',
    'Esta noche alguien estuvo a punto de morir. Otra persona pagó el precio.',
    'Dio su vida por un vecino. Villa Matanza no olvida, pero tampoco perdona.',
  ],
  // Eliminado por votación
  voto: [
    'El pueblo habló. Nadie miró para otro lado.',
    'Las manos que señalaron temblaban. Las que ataron la soga, no.',
    'Villa Matanza eligió. Ahora va a tener que vivir con eso.',
    'Juró su inocencia hasta el último segundo.',
    'La horca crujió una sola vez.',
  ],
  // El Secuaz arrastrado por el Vengador
  vengador: [
    'El Vengador no se fue solo: su maldición alcanzó al Secuaz.',
    'Al caer el Vengador, alguien más cayó con él. Era el Secuaz.',
  ],
};

// Reemplaza {clave} por valores: t('secuazVio', { nombre: 'Ana', rol: 'El Testigo' })
function t(clave, vars = {}) {
  return String(TEXTOS[clave] ?? clave).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

globalThis.TEXTOS = TEXTOS;
globalThis.TEXTOS_MUERTE = TEXTOS_MUERTE;
globalThis.t = t;
