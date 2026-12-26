# DevilCards para escritorio

Fichas analógicas de hasta 666 caracteres, ahora como app nativa para Windows, macOS y Linux.
Hecha con **Rust + Tauri 2**; todo se guarda en una base **SQLite** local.

**[Descargar la última versión](https://github.com/benabhi/devilcards/releases/latest)**: el `.exe` para Windows o el `.deb` para Linux. Para macOS hay que compilarla.

## Qué trae

- Todo lo de la versión web: la lista completa está en el [README principal](../README.md#características).
- **Se actualiza sola**: avisa cuando hay una versión nueva y, con un clic, guarda un respaldo, la instala y se vuelve a abrir.
  Solo acepta versiones firmadas.
- Base de datos propia, con exportar, importar y respaldos diarios.
- Sincronización opcional con un repo privado de GitHub, el mismo de la versión online.
- Ctrl+P guarda, donde elijas, fichas en PDF a tamaño real, el corcho como imagen, o una pizarra como página web que se abre sin internet.
- Ventana propia: la barra de madera es la barra de título (se arrastra, doble clic maximiza) con controles
  grabados en la madera. En macOS quedan los semáforos nativos.
- Las fuentes vienen adentro: funciona sin internet.
- Pantalla completa real (F).
- Se recuerdan el tamaño y la posición de la ventana, y la última vista abierta.
- Una sola instancia: si se abre otra vez, trae al frente la ventana que ya estaba.

## La base de datos

- Archivo: `devilcards.sqlite` en la carpeta de datos de la app
  (Windows: `%APPDATA%\ar.benabhi.devilcards`, macOS: `~/Library/Application Support/ar.benabhi.devilcards`,
  Linux: `~/.local/share/ar.benabhi.devilcards`). **Ajustes → Base de datos → Abrir carpeta** la muestra.
- Cada cambio se guarda solo, en lotes de una transacción (WAL), cada ~¼ s. Al cerrar se guarda lo pendiente.
- Fotos, PDF y audios van dentro de la misma base (tabla `assets`), así un solo archivo lo lleva todo.
- **Exportar base…** (Ctrl+Mayús+E): copia compacta y consistente (`VACUUM INTO`) a un `.sqlite`.
- **Importar base…** (Ctrl+Mayús+O): revisa el archivo (que sea de DevilCards y no esté dañado), muestra qué trae y deja elegir:
  - **Combinar**: suma lo que falta; si una ficha está en las dos bases queda la versión más reciente.
  - **Reemplazar todo**: la base queda igual al archivo.
  En los dos casos, antes se guarda un respaldo `…-antes-de-importar.sqlite`.
- **Respaldos automáticos**: uno por día en la carpeta `respaldos/`, se guardan los últimos 14.
  Para volver a uno: Importar base… → elegirlo → Reemplazar todo.
- **Sincronizar con GitHub** (opcional, Ajustes → GitHub): copia las fichas a un repo privado, el mismo que usa la versión online.
  La base local sigue siendo la principal y todo funciona sin internet. La clave va en el almacén de credenciales del sistema,
  nunca en la base, los respaldos ni las exportaciones.
- Se puede abrir con cualquier visor de SQLite: tiene vistas legibles `fichas`, `pilas`, `ficheros` y `papelera`.
- Para traer lo que tenías en la versión web, con fotos y PDF: allá Ajustes → *Guardar respaldo…*; acá Ajustes → *Pasar fichas entre la web y la app* → *Traer de la web…* y elegís el .zip. También se puede armar un .zip para llevar a la web.

## Compilar

Todos los comandos se corren dentro de `desktop/`.

Requisitos: [Rust](https://rustup.rs), Node 18+ y lo que pide Tauri para cada sistema
([guía](https://v2.tauri.app/start/prerequisites/); en Windows alcanza con *Microsoft C++ Build Tools*, WebView2 ya viene con Windows 10/11).

```bash
npm install
npm run dev      # abrir en modo desarrollo
npm run build    # instaladores en src-tauri/target/release/bundle/
```

En Windows salen un instalador `.exe` (NSIS, en español, sin pedir permisos de administrador) y un `.msi`;
en macOS un `.dmg`; en Linux `.deb`, `.rpm` y `.AppImage`.

También se puede armar el instalador de Windows desde Linux (`apt install mingw-w64 nsis`):

```bash
rustup target add x86_64-pc-windows-gnu
npx tauri build --target x86_64-pc-windows-gnu --bundles nsis
```

## Publicar una actualización

La app busca versiones nuevas en el último release del repo (`latest.json`) y solo instala lo que esté firmado con la clave
cuya parte pública está en `tauri.conf.json`. La clave privada no está en el repo.

```bash
export TAURI_SIGNING_PRIVATE_KEY=ruta/a/devilcards.key TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
npx tauri build --config src-tauri/tauri.release.json …   # deja un .sig al lado de cada instalador
python3 tools/latest.py v1.2.3 "Primera novedad" "Segunda" -- instalador.exe paquete.deb > latest.json
```

Los instaladores y `latest.json` van a la rama `instaladores`, junto con `notas.md`, `commit.txt` (el commit que se compiló) y
`sumas.txt` (`sha256sum`). Después, en GitHub: **Actions → Publicar DevilCards → Run workflow**, que arma el release con eso.

## Compilar en GitHub

El flujo [`.github/workflows/build.yml`](../.github/workflows/build.yml) del repositorio compila los tres sistemas solo
(pestaña **Actions → Compilar DevilCards → Run workflow**) y deja los instaladores en un borrador de release.

## Mantenerla al día con la versión web

La interfaz sale de la versión web ([`../web/index.html`](../web)). Para traer los últimos cambios, desde esta carpeta:

```bash
python3 tools/sync-web.py
```

El script parte el archivo en `ui/`, copia `img/` y `lib/`, y aplica lo propio del escritorio
(SQLite en vez de localStorage, archivos servidos desde la base, ventana, sección Base de datos).
Si la web cambió en un punto que el script toca, avisa cuál y no escribe nada. También revisa que el JS compile.

## Estructura

```
desktop/        lo propio del escritorio (se suma a la interfaz al sincronizar)
  platform.js     puente con Rust: base, archivos, ventana, diálogos
  store.js        guardado en lotes
  status.js       estado de guardado de la barra inferior
  sync.js         sincronización opcional: dónde guarda el motor (../sync/github.js) y lo que se ve
  update.js       aviso y descarga de versiones nuevas
  desktop.js      Base de datos, exportar/importar, controles de ventana, arranque
  desktop.css     estilos de la ventana y los diálogos de madera
ui/             interfaz generada (no editar a mano: se pisa al sincronizar)
test/sync.js    prueba la sincronización contra un GitHub de mentira y la versión online
src-tauri/
  src/db.rs       esquema SQLite, guardado, exportar/importar, respaldos (con pruebas)
  src/lib.rs      comandos, protocolo foto:// (con Range para audio/PDF), ventana
tools/sync-web.py
```
