# DevilCards

Fichas de cartulina sobre un tablero de corcho, para tomar notas y conectar ideas. Hasta 666 caracteres por ficha.

![Un corcho con fichas, hilos, notas y un cartón](online/static/captura.webp)

**[Abrir la versión online](https://benabhi.github.io/devilcards/)** · [Cómo montar la tuya en GitHub Pages](https://github.com/benabhi/devilcards/tree/gh-pages#usar-la-tuya)

## Sincronizado con GitHub

Tus fichas viven en un repo privado tuyo y te siguen a todos lados: escribís en la compu y aparecen en el celular.

![Las mismas fichas en la compu, con cambios por subir, y en el celular, con todo en GitHub](online/static/sincronizar.webp)

- **Sin esperas.** Cada cambio queda al instante en tu equipo y se sube después, solo, en segundo plano.
- **Siempre sabés cómo estás.** La barra de abajo dice `3 cambios por subir`, `Subiendo 3 cambios…` o `Todo en GitHub`.
- **Sin conexión también.** Seguís trabajando, y lo pendiente sube cuando vuelve.
- **Sin pisarse.** Si editás la misma ficha en dos equipos queda la versión más nueva, y la otra se guarda en sus versiones anteriores.
- **Con historial.** Cada guardado es un commit, con los datos en texto que podés leer y llevarte.
- **Privado.** No hay servidor en el medio, y la app rechaza los repos públicos.

La versión online ya lo hace. La de escritorio lo va a sumar como opción, sin dejar su base local.

## Características

- **Escribir:** fichas con letra de máquina o manuscrita que se ajusta sola, dorso, historial, resaltador, vínculos, etiquetas y direcciones web.
- **Ordenar:** tableros, corchos, pilas, ficheros y papelera, en tarjetas, lista, corcho libre o mapa de vínculos.
- **Conectar:** hilos con cartelitos y flechas, cartones, cordeles para líneas de tiempo.
- **Sumar material:** fotos, PDF y audios, con dibujo, formas, texto y recortes.
- **Llevarte todo:** fichas en PDF, el corcho como imagen y un respaldo completo.
- **En cualquier pantalla:** compu, tablet o celular, con gestos pensados para el dedo.

| Línea de tiempo en un cordel | Mapa de vínculos |
| --- | --- |
| ![Fichas colgadas de un cordel con sus fechas](online/static/cordel.webp) | ![Las fichas unidas por sus vínculos](online/static/mapa.webp) |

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
node online/test/enlaces.js                 # direcciones web y reordenar, con mouse y con el dedo
online/publicar.sh                          # arma y sube la rama gh-pages
```

- `sync/github.js`: subida por tandas y combinación de cambios entre equipos. La usan la versión online y la de escritorio.
- `online/src/store.js`: copia de trabajo en el navegador.
- `online/src/sw.js`: abre sin conexión y sirve fotos, PDF y audios.
- `online/src/status.js` y `ui.js`: barra de estado y pantalla para conectar GitHub.
