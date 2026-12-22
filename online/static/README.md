<img src="icono-192.png" width="72" alt="">

# DevilCards

Fichas de cartulina sobre un tablero de corcho, para tomar notas y conectar ideas. Cada ficha tiene lugar para 666 caracteres, ni uno más.

**[Abrir DevilCards](https://benabhi.github.io/devilcards/)**

![Un corcho con fichas, hilos, notas y un cartón](captura.webp)

Esta rama (`gh-pages`) es la página ya armada, lista para publicar. No hace falta servidor, base de datos ni instalar nada: tus fichas se guardan en un repo privado tuyo. El código está en la rama [`main`](https://github.com/benabhi/devilcards/tree/main).

## Sincronizado con GitHub

Tus fichas viven en un repo privado tuyo y te siguen a todos lados: escribís en la compu y aparecen en el celular.

![Las mismas fichas en la compu, con cambios por subir, y en el celular, con todo en GitHub](sincronizar.webp)

- **Sin esperas.** Cada cambio queda al instante en tu equipo y se sube después, solo, en segundo plano.
- **Siempre sabés cómo estás.** La barra de abajo dice `3 cambios por subir`, `Subiendo 3 cambios…` o `Todo en GitHub`.
- **Sin conexión también.** Seguís trabajando, y lo pendiente sube cuando vuelve.
- **Sin pisarse.** Si editás la misma ficha en dos equipos queda la versión más nueva, y la otra se guarda en sus versiones anteriores.
- **Con historial.** Cada guardado es un commit, con los datos en texto que podés leer y llevarte.
- **Privado.** No hay servidor en el medio, y la app rechaza los repos públicos.

## Características

**Escribir**
- Fichas rayadas, lisas o cuadriculadas, con letra de máquina o manuscrita. La letra se achica sola a medida que la ficha se llena.
- Dorso con número, fechas y fichas relacionadas. También hay historial, para volver a una versión anterior.
- Vínculos con `[[nombre de la ficha]]`, direcciones web que se abren con un toque, etiquetas con `#`, resaltador con notas al margen.
- Un anotador con renglones para lo que no es una ficha.

**Ordenar**
- Tableros separados, varios corchos por tablero, pilas, ficheros y una papelera de 30 días.
- Vista de tarjetas, lista, corcho libre y mapa de vínculos.
- Orden a gusto: arrastrás las fichas con el mouse o con el dedo.
- Buscador de fichas, notas, carteles y archivos.

**Pinchar en el corcho**
- Hilos entre chinches, con cartelitos y flechas.
- Cartones, notas adhesivas, fotos, PDF y audios.
- Dibujo a mano alzada, formas y texto sobre cartones y fotos. También podés recortar una zona de una foto o un PDF.
- Cordeles con broches para armar líneas de tiempo.

**Llevarte todo**
- Fichas en PDF a tamaño real y el corcho como imagen.
- Respaldo completo en un solo archivo.

**En el celular**
- Se agrega a la pantalla de inicio y se abre como una app.
- Dedo apoyado para ver las opciones, dos dedos para acercar y recorrer.

## Por dentro

| Línea de tiempo en un cordel | Mapa de vínculos |
| --- | --- |
| ![Fichas colgadas con broches de un cordel, con sus fechas](cordel.webp) | ![Las fichas unidas por sus vínculos](mapa.webp) |

![Una ficha abierta para escribir](ficha.webp)

## Cómo se guarda

Los cambios se juntan y se suben en un mismo commit, unos segundos después del último. Con `Ctrl+S` se suben en el momento, y si cerrás con algo pendiente el navegador te avisa.

## Usar la tuya

### 1. Publicar la página

1. Hacé un [fork](https://github.com/benabhi/devilcards/fork) y **destildá** «Copy the `main` branch only», para que venga también `gh-pages`.
2. En tu fork, entrá a **Settings → Pages**. En «Source» dejá **Deploy from a branch**, elegí `gh-pages` y la carpeta `/ (root)`, y guardá.
3. En uno o dos minutos queda en `https://TU-USUARIO.github.io/devilcards/`.

### 2. Conectar tus fichas

La primera vez, la página te muestra estos pasos con los enlaces ya preparados:

1. **Crear el repo de datos.** Uno nuevo, **privado** y vacío, por ejemplo `devilcards-datos`. La página no acepta repos públicos, para que nadie más lea tus fichas.
2. **Crear una clave.** Es un [token de acceso «fine-grained»](https://github.com/settings/personal-access-tokens/new?name=DevilCards&expires_in=365&contents=write). En «Repository access» elegí **Only select repositories** y marcá solo el repo de datos. En «Permissions», **Contents** va en **Read and write**.
3. **Pegar** el nombre del repo y la clave en la página.

Repetí el último paso una vez en cada equipo o celular. Si dejás que el navegador guarde la clave como contraseña, la completa él. GitHub la muestra una sola vez, así que guardala en un lugar seguro. En el teléfono podés agregarla a la pantalla de inicio y se abre como una app.

### Tu clave

- Queda solo en ese navegador, y la página solo se comunica con GitHub.
- Usala con permiso sobre el repo de datos y nada más. Si la perdés, [borrala](https://github.com/settings/personal-access-tokens) y creá otra.
- Las páginas de un mismo usuario (`TU-USUARIO.github.io/…`) comparten el almacenamiento del navegador. Publicá ahí solo código en el que confíes.
- En una compu prestada, al terminar: **Ajustes → Guardar en GitHub → Desconectar y borrar la copia**.

## Límites

- Se usa en una pestaña por vez en cada navegador.
- Cada archivo puede pesar hasta 40 MB.
- Lo que borrás deja de verse, pero sigue en el historial del repo de datos.

## Actualizar

En tu fork, pasate a la rama `gh-pages` y tocá **Sync fork**. Tus fichas están en el otro repo, así que no se tocan.

## Créditos

[pdf.js](https://github.com/mozilla/pdf.js) (Apache 2.0), [html-to-image](https://github.com/bubkoo/html-to-image) (MIT) y tipografías de Google Fonts (SIL OFL y Apache 2.0).
