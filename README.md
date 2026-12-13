# Nimbo

Un documento de texto y una pizarra en el mismo sitio. Tus notas son archivos de tu ordenador.

<p align="center">
  <a href="https://github.com/diegogomez-ia/nimbo/releases/latest"><img alt="Descargar para Mac" src="https://img.shields.io/badge/Descargar_para-Mac-111111?style=for-the-badge&logo=apple&logoColor=white"></a>
  &nbsp;
  <a href="https://github.com/diegogomez-ia/nimbo/releases/latest"><img alt="Descargar para Windows" src="https://img.shields.io/badge/Descargar_para-Windows-0078D4?style=for-the-badge&logo=data:image/svg%2bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNiAxNiIgZmlsbD0id2hpdGUiPjxyZWN0IHg9IjAiIHk9IjAiIHdpZHRoPSI3LjUiIGhlaWdodD0iNy41Ii8+PHJlY3QgeD0iOC41IiB5PSIwIiB3aWR0aD0iNy41IiBoZWlnaHQ9IjcuNSIvPjxyZWN0IHg9IjAiIHk9IjguNSIgd2lkdGg9IjcuNSIgaGVpZ2h0PSI3LjUiLz48cmVjdCB4PSI4LjUiIHk9IjguNSIgd2lkdGg9IjcuNSIgaGVpZ2h0PSI3LjUiLz48L3N2Zz4="></a>
  <br>
  <a href="https://github.com/diegogomez-ia/nimbo/releases/latest"><img alt="Última versión" src="https://img.shields.io/github/v/release/diegogomez-ia/nimbo?label=%C3%BAltima%20versi%C3%B3n"></a>
  <img alt="Licencia MIT" src="https://img.shields.io/github/license/diegogomez-ia/nimbo?label=licencia">
</p>

![Nimbo](docs/captura.png)

## Descargar
Pulsa el botón de tu sistema de arriba: te lleva a la página de la última versión, en la sección
**Releases** de este repositorio. No uses el botón verde «Code»: ese baja el código fuente, no la app.

Si prefieres llegar tú:

1. En esta página, en la columna de la derecha (en el móvil, al final de la página), busca **Releases** y
   pulsa la versión marcada como **Latest**:

   ![Sección Releases](docs/releases.png)

2. En la página de la versión, baja hasta **Assets** y descarga el archivo de tu sistema:

   ![Archivos de la versión](docs/assets.png)

| Sistema | Archivo que tienes que descargar |
|---|---|
| **Mac** (Apple Silicon: M1, M2, M3, M4…) | `Nimbo-Mac.dmg` |
| **Windows** (64 bits) | `Nimbo-win.zip` (dentro va `Nimbo.exe`) |

`Nimbo-arm64-mac.zip` es el que usa la app para actualizarse sola; no lo necesitas. «Source code» es el
código fuente. Al lado de cada archivo verás su suma SHA-256, por si quieres comprobar que la descarga es
la original.

Después, sigue los pasos de [Instalación](#instalación).

## Por qué existe
La hice porque no me convence ninguna herramienta de texto actual. Los editores de documentos se quedan cortos
en cuanto quieres dibujar un flujo o un mapa mental, y las pizarras tipo Miro no sirven para escribir apuntes de
verdad. Nimbo junta las dos cosas: escribes como en un documento normal y, donde lo necesitas, metes una pizarra
con tarjetas, formas y flechas para hacer flujos, esquemas y mapas mentales sin salir de la nota.

## Qué hace
- **Documento:** títulos, negrita, colores, subrayador, listas (también de casillas), enlaces, imágenes, símbolos
  y comandos con «/».
- **Pizarra dentro de la nota:** tarjetas, pósits, círculos, rombos y texto suelto; flechas rectas o curvas que
  se enganchan a un punto concreto de cada forma; zoom, pantalla completa, copiar y pegar.
- **PDF:** los que guardes en tus carpetas salen en el árbol y se leen dentro de la app. Cada tipo de archivo tiene su icono.
- **Dictado:** hablas y se escribe en la nota, transcrito en tu propio ordenador.
- **Tus archivos:** cada nota es un `.html` normal en una carpeta tuya, como en Obsidian. Sin cuenta y sin nube.
- **Carpetas dentro de carpetas** y una papelera: lo que borras va a `.papelera/` dentro de tu carpeta de notas, no se elimina de verdad.
- **Atajos de teclado** para casi todo.

## Instalación
Descarga el archivo de tu sistema como se explica en [Descargar](#descargar). La app no está firmada, así que el primer arranque pide un paso extra.

### Mac (Apple Silicon)
1. Descarga `Nimbo-Mac.dmg` de la última versión en [Releases](https://github.com/diegogomez-ia/nimbo/releases/latest).
2. Ábrelo y arrastra Nimbo a Aplicaciones.
3. Abre Nimbo desde Aplicaciones. macOS lo bloqueará la primera vez.
4. Ve a Ajustes del Sistema → Privacidad y seguridad, baja hasta el aviso sobre Nimbo y pulsa **Abrir igualmente**.
   En macOS recientes, clic derecho → Abrir ya no basta.
5. Si macOS dice que la app «está dañada», abre Terminal y ejecuta:
   ```
   xattr -cr /Applications/Nimbo.app
   ```

No hay versión para Mac con procesador Intel.

### Windows (x64)
1. Descarga `Nimbo-win.zip` de la última versión en [Releases](https://github.com/diegogomez-ia/nimbo/releases/latest). No hay instalador `.exe`: `Nimbo.exe` va dentro del zip.
2. Descomprímelo en una carpeta tuya, por ejemplo dentro de Documentos. No lo pongas en Archivos de programa:
   el actualizador necesita poder escribir en esa carpeta.
3. Abre `Nimbo.exe`.
4. Si SmartScreen avisa, pulsa **Más información** y luego **Ejecutar de todas formas**.

Es una versión portable: no instala nada, solo es una carpeta.

## Primeros pasos
Al abrir Nimbo por primera vez eliges la carpeta donde guardar tus notas. Cada nota es un archivo `.html`
normal dentro de ella. Para cambiarla más adelante: Archivo → Cambiar carpeta de apuntes…

## Actualizaciones
Al arrancar, Nimbo pregunta a GitHub cuál es la última release. Si es más nueva que la que tienes, muestra un
aviso con las notas de la versión y los botones Actualizar y Más tarde. También puedes comprobarlo a mano en
Archivo → Buscar actualizaciones…

Si aceptas, la app descarga el `.zip` de la release, comprueba su tamaño y su suma SHA-256, guarda lo que tengas
pendiente y reemplaza la app. Si algo falla, tu versión actual queda intacta. En la versión de desarrollo
(`npm start`) no se comprueba nada.

## Dictado
Dicta notas con el micrófono; se transcribe en tu ordenador con [whisper.cpp](https://github.com/ggml-org/whisper.cpp).
- **Mac:** `brew install whisper.cpp`
- **Windows:** descarga `whisper-cli.exe` de las releases de whisper.cpp y ponlo en la carpeta de modelos de la app.
- El modelo (~550 MB) se descarga la primera vez. El audio no sale de tu ordenador.

## Atajos
Dentro de la app, ⌘' (Ctrl+' en Windows) muestra la lista completa. Los principales:

| Mac | Windows | Qué hace |
|---|---|---|
| ⌘B / ⌘I / ⌘U | Ctrl+B / I / U | Negrita, cursiva, subrayado |
| ⇧⌘X | Ctrl+Mayús+X | Tachado |
| ⌘K | Ctrl+K | Enlace |
| ⌥⌘1 / 2 / 3 | Ctrl+Alt+1 / 2 / 3 | Título 1, 2 y 3 |
| ⇧⌘8 / ⇧⌘7 / ⇧⌘9 | Ctrl+Mayús+8 / 7 / 9 | Viñetas, lista numerada, casillas |
| / | / | Comandos (títulos, listas, esquema…) |
| ⌘Z / ⇧⌘Z | Ctrl+Z / Ctrl+Mayús+Z | Deshacer y rehacer |
| ⌘O | Ctrl+O | Ir a una nota |
| ⌘N | Ctrl+N | Nota nueva |
| ⌘F | Ctrl+F | Buscar en la nota |
| ⌃⌘S | Ctrl+Alt+S | Mostrar u ocultar la barra lateral |

En la pizarra: doble clic crea una tarjeta, Tab crea una hija, Mayús+Intro una hermana, Intro o F2 edita la
seleccionada, Esc termina de escribir, y ⌘ + rueda (o pellizco) hace zoom.

## Privacidad
Tus notas y tu voz no se envían a ningún sitio. Lo único que sale a internet:
- La consulta de la última versión a `api.github.com` al abrir la app, y la descarga de la actualización desde GitHub si la aceptas.
- La descarga del modelo de dictado desde Hugging Face, la primera vez que usas el dictado.

El servidor interno solo escucha en `127.0.0.1`.

## Compilar desde el código
Necesitas Node 22.

```
npm ci
npm start                 # app de escritorio (Electron)
node server.mjs           # solo el servidor: http://127.0.0.1:4747
npm test
npm run dist:mac          # dist/*.dmg y *.zip (Apple Silicon)
npm run dist:win          # dist/*.zip (Windows x64)
```

El servidor no tiene dependencias (solo Node). No uses la app y el servidor a la vez sobre la misma carpeta:
dos ventanas con la misma nota se pisarían al guardar.

**Publicar una versión:** sube la versión en `package.json`, crea la etiqueta `vX.Y.Z` y súbela; GitHub Actions
compila Mac y Windows y los adjunta a una release en borrador que publicas tú.

## Licencia
MIT. Ver [LICENSE](LICENSE).

La pizarra usa el editor de código abierto Excalidraw (MIT); ver [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Para compilarla: `npm run build:pizarra` (los instaladores lo hacen solos).
