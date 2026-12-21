# Catán Online — Navegantes + Ciudades y Caballeros

Aplicación web para jugar **Catán** online con amigos en el navegador, con soporte para combinar las expansiones **⚓ Navegantes** y **⚔️ Ciudades y Caballeros** en la misma partida.

## Qué incluye
- **Juego Base**: poblados, ciudades, carreteras, puertos 3:1 y 2:1, ladrón (descarte >7 y robo), ruta comercial más larga, cartas de desarrollo.
- **⚓ Navegantes (Seafarers)**:
  - Barcos (Madera + Lana) construibles en costa/mar y **movibles** 1 vez por turno si el extremo está abierto.
  - Pirata (bloquea construcción/movimiento de barcos adyacentes y permite robar).
  - Ríos de Oro (recurso a elección).
  - Niebla de guerra en el escenario *Islas de la Niebla*.
  - Escenarios: *Las Cuatro Islas*, *Hacia Nuevas Orillas*, *Islas de la Niebla*, *A Través del Desierto*, *Isla Clásica*.
  - Bono de PV al colonizar una nueva isla y ruta comercial combinada (carreteras + barcos).
- **⚔️ Ciudades y Caballeros (Cities & Knights)**:
  - 2.º asentamiento inicial como **Ciudad**.
  - **Mercancías**: Papel (Bosque), Tela (Pasto), Moneda (Montaña).
  - **Dado de Evento** y **Flota Bárbara (0–7)** con ataque bárbaro automático.
  - **Caballeros** (Nv. 1, 2 y 3 con Fortaleza): reclutar, activar, promover y mover/desplazar.
  - **Murallas de Ciudad** (+2 al límite de cartas al salir 7).
  - **Mejoras de Ciudad** (Comercio, Política, Ciencia, niveles 1–5) con **Metrópolis** (+2 PV, inmune a bárbaros).
  - **Cartas de Progreso** de los 3 mazos.
- **Online P2P (sin backend)**: crea una sala y comparte el código (`CTN-XXXX`) o el enlace directo con tus amigos (PeerJS / WebRTC).
- **Modo Local / Bots IA**: prueba o rellena puestos con bots.

## Cómo ejecutarla
Como usa módulos ES (`type="module"`), debes abrirla mediante un servidor HTTP (no con doble clic directo en `file://`):

- **Opción recomendada para jugar online**: súbela gratis a **GitHub Pages**, **Netlify** o **Vercel** y comparte la URL con tus amigos.
- **Opción local rápida (VS Code)**: instala la extensión *Live Server* y haz clic en *Go Live* sobre [index.html](index.html).
- **Opción local (Node / Python)**:
  - Con Node: `npx serve .`
  - Con Python: `python -m http.server 8080`
