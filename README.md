# DevilCards

Fichas de cartulina sobre un tablero de corcho, para tomar notas y conectar ideas. Hasta 666 caracteres por ficha.

![Un corcho con fichas, hilos, notas y un cartón](online/static/captura.webp)

**[Abrir la versión online](https://benabhi.github.io/devilcards/)** · [Cómo montar la tuya en GitHub Pages](https://github.com/benabhi/devilcards/tree/gh-pages#usar-la-tuya)

## Las versiones

| Carpeta | Qué es | Dónde guarda |
| --- | --- | --- |
| [`web/`](web) | La app. Es la fuente de las otras dos. | En el entorno donde corre |
| [`online/`](online) | Lo que se le suma para GitHub Pages | Navegador y repo privado de GitHub |
| [`desktop/`](desktop) | App de escritorio en Rust con Tauri | Base SQLite local |

Los cambios de la app se hacen en `web/`. La versión online y la de escritorio se arman a partir de ahí y agregan solo su forma de guardar.

## Versión online

```sh
python3 online/build.py                     # arma dist/
npm i --no-save playwright && npx playwright install chromium
node online/test/run.js                     # prueba contra un GitHub de mentira
node online/test/tactil.js                  # gestos con los dedos en un celular simulado
online/publicar.sh                          # arma y sube la rama gh-pages
```

- `sync/github.js`: subida por tandas y combinación de cambios entre equipos. La usan la versión online y la de escritorio.
- `online/src/store.js`: copia de trabajo en el navegador.
- `online/src/sw.js`: abre sin conexión y sirve fotos, PDF y audios.
- `online/src/status.js` y `ui.js`: barra de estado y pantalla para conectar GitHub.
