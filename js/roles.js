const ROLES = {
  asesino: {
    nombre: 'El Asesino',
    desc: 'Cada noche elegís a quién eliminar. No podés elegir a tu Secuaz. Ganás cuando quede un solo inocente con vida.',
    villano: true
  },
  secuaz: {
    nombre: 'El Secuaz',
    desc: 'Conocés al Asesino y ganás con él. No matás, pero cada noche descubrís el rol de un jugador. Usá esa información para protegerlo.',
    villano: true
  },
  testigo: {
    nombre: 'El Testigo',
    desc: 'Cada noche elegís a quién espiar y descubrís si es un villano. Qué hacés con esa información es cosa tuya.',
    villano: false
  },
  cobarde: {
    nombre: 'El Cobarde',
    desc: 'Huiste a tiempo. Esta noche no te pueden matar, pero mañana no podés votar.',
    villano: false
  },
  sacrificio: {
    nombre: 'El Sacrificio',
    desc: 'Elegís a alguien para proteger. Si el Asesino elige a esa persona esta noche, morís vos en su lugar.',
    villano: false
  },
  medium: {
    nombre: 'El Médium',
    desc: 'Cada noche podés elegir a un muerto. Su voto va a contar en la votación de mañana.',
    villano: false
  },
  vengador: {
    nombre: 'El Vengador',
    desc: 'Si morís esta ronda, de noche o por votación, te llevás al Secuaz con vos.',
    villano: false
  },
  extra: {
    nombre: 'El Extra',
    desc: 'Sin habilidades esta ronda. Sobrevivir ya es bastante.',
    villano: false
  }
};

// Roles que un villano puede fingir (se filtran según la ronda y el modo)
const ROLES_FALSOS = ['testigo', 'cobarde', 'sacrificio', 'medium', 'vengador', 'extra'];

// Visibles también cuando el archivo se usa como módulo (servidor de salas)
globalThis.ROLES = ROLES;
globalThis.ROLES_FALSOS = ROLES_FALSOS;
