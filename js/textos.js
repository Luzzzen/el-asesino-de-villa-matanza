// Textos de muerte. Se elige uno al azar en cada muerte.
// Podés agregar, sacar o reescribir libremente: son solo strings.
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
