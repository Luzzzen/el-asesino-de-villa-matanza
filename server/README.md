# Servidor de salas — cómo publicarlo

El juego (la página) sigue en GitHub Pages como siempre.
Esta carpeta `server/` es el servidor de salas para jugar con varios teléfonos, y se publica en Cloudflare (plan gratis).

Se hace **una sola vez**. Después, solo si cambiás algo en las reglas o en el servidor, se repite el paso 5.

---

## 1. Instalar Node.js (si no lo tenés)

1. Entrá a https://nodejs.org y descargá la versión **LTS**.
2. Instalala con las opciones por defecto.
3. Para comprobar: abrí una terminal y escribí:
   ```
   node -v
   ```
   Tiene que mostrar un número de versión (por ejemplo `v22.x.x`).

> En Windows, la terminal puede ser "Símbolo del sistema", "PowerShell" o la terminal de VS Code.

## 2. Abrir una terminal en la carpeta `server`

En VS Code: clic derecho sobre la carpeta `server` → **Open in Integrated Terminal**.

O desde cualquier terminal:
```
cd ruta/a/el-asesino-de-villa-matanza/server
```

## 3. Instalar las dependencias

```
npm install
```

## 4. Conectar tu cuenta de Cloudflare

```
npx wrangler login
```

Se abre el navegador: iniciá sesión en Cloudflare y tocá **Allow**. Cuando diga que salió bien, volvé a la terminal.

## 5. Publicar el servidor

```
npx wrangler deploy
```

- Si es la primera vez que usás Workers, puede pedirte elegir un subdominio `workers.dev`. Elegí cualquiera (por ejemplo, tu usuario).
- Al terminar, muestra una dirección parecida a:
  ```
  https://villa-matanza-salas.TU-SUBDOMINIO.workers.dev
  ```
  **Copiala.**

Para comprobar que anda, abrí esa dirección en el navegador. Tiene que decir:
`El Asesino de Villa Matanza — servidor de salas`

## 6. Decirle al juego dónde está el servidor

Abrí `js/config.js` y pegá la dirección, **cambiando `https://` por `wss://`**:

```js
const SALA_SERVER = 'wss://villa-matanza-salas.TU-SUBDOMINIO.workers.dev';
```

## 7. Subir el juego a GitHub

Como siempre (commit + push). GitHub Pages actualiza la página en un par de minutos.

## 8. Probar

1. Abrí el juego en el celular → **Crear sala** → poné tu nombre.
2. Desde otro celular, escaneá el QR. Tiene que abrir el juego con el código ya cargado.

---

## Preguntas frecuentes

**¿Cuesta plata?**
No. El plan gratis de Cloudflare permite 100.000 pedidos por día y una partida usa una fracción mínima de eso.

**Cambié las reglas (`js/engine.js`, `js/roles.js` o `js/textos.js`). ¿Qué hago?**
Esos archivos los usan los dos modos. Subí el juego a GitHub **y** volvé a correr `npx wrangler deploy` desde `server/`, así el modo sala también tiene los cambios.

**¿Las salas se acumulan?**
No. Una sala sin uso se borra sola a las 24 horas, y el código se puede reutilizar a las 12 horas.

**¿Se puede probar en la compu sin publicar?**
Sí:
```
npx wrangler dev
```
y abrí el juego desde la compu con Live Server de VS Code (no desde GitHub Pages), agregando `?server=ws://localhost:8787` al final de la dirección.

## Tests


Con `npx wrangler dev --var DEBUG:1` corriendo, en otra terminal:
```
node test/bots.mjs 20
```
Juega 20 partidas con bots y avisa si algo falla.
