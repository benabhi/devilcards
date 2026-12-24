<img src="icono-192.png" width="72" alt="">

# DevilCards

**[Abrir DevilCards](https://benabhi.github.io/devilcards/)** · [Usar la tuya](#usar-la-tuya) · [Código](https://github.com/benabhi/devilcards/tree/main)

![Un corcho con fichas, hilos, notas y un cartón](captura.webp)

DevilCards es un fichero de cartulina para pensar: cada idea va en una ficha, y las fichas se clavan en un corcho, se unen con hilos, se cuelgan de un cordel o se guardan en pilas y cajones. Todo se ve y se maneja como si estuviera sobre la mesa. En cada ficha entran 666 caracteres, ni uno más, así que cada una dice una sola cosa.

Sirve para estudiar, planear una historia, ordenar una investigación o juntar notas sueltas. No tiene publicidad ni pide crear una cuenta.

## Un vistazo

| La lista es el índice del fichero, con la ficha elegida al costado |
| --- |
| ![El índice ordenado por título, con separadores de cartulina, una pila desplegada y una ficha abierta al lado](indice.webp) |

| Escribir una ficha | El dorso, con sus datos y vínculos |
| --- | --- |
| ![Una ficha abierta para escribir](ficha.webp) | ![El dorso de la ficha, con número, pila, etiquetas y fichas relacionadas](dorso.webp) |

| Tarjetas y pilas | Pilas dentro de pilas |
| --- | --- |
| ![Fichas de colores y pilas en la vista de tarjetas](tarjetas.webp) | ![Una pila abierta, con otras pilas adentro](pilas.webp) |

| Muchas a la vista, como íconos | Pocas y grandes, para leer |
| --- | --- |
| ![Las fichas y las pilas en miniatura, con el título abajo](iconos.webp) | ![Fichas grandes, con casi todo el texto a la vista](grandes.webp) |

| Línea de tiempo en un cordel | Mapa de vínculos |
| --- | --- |
| ![Fichas colgadas con broches de un cordel, con sus fechas](cordel.webp) | ![Las fichas unidas por sus vínculos](mapa.webp) |

| Clip, sobre y marcas | El panel de marcas |
| --- | --- |
| ![Un corcho con fichas marcadas, un clip que junta tres y un sobre abierto](marcas.webp) | ![Los adhesivos del panel de marcas: banderitas, estrellitas, stickers y letras](panel.webp) |

| Ficheros y papelera | En la compu y en el celular |
| --- | --- |
| ![Tres cajones de madera con sus rótulos y la papelera](ficheros.webp) | ![Las mismas fichas en una compu y en un celular](sincronizar.webp) |

## Características

**Escribir**
- Letra de máquina o manuscrita que se achica sola a medida que la ficha se llena. Hojas rayadas, lisas o cuadriculadas, en varios colores.
- Resaltador con notas al margen, etiquetas con `#` y direcciones web que se abren con un toque.
- Vínculos con `[[nombre de la ficha]]`, con vista previa. Una ficha puede tener alias y responder a todos sus nombres. El dorso muestra qué otras fichas la nombran.
- Versiones anteriores de cada ficha, y un anotador con renglones para lo que no es una ficha.

**Ordenar**
- Pilas dentro de pilas, sin límite. Llevás una ficha o una pila encima de otra y queda guardada.
- Traer una ficha o una pila de cualquier lugar sin salir de donde estás, como duplicado o mudándola.
- Tableros separados, varios corchos en cada uno, ficheros para archivar y una papelera de 30 días.
- Cuatro vistas de lo mismo: tarjetas, índice, corcho libre y mapa de vínculos. Al pasar de una a otra seguís en la misma ficha.
- Las tarjetas se ven en cuatro tamaños, de íconos a fichas grandes con casi todo el texto.
- El índice se recorre con las flechas y se escribe ahí mismo. Ordena por número, título, fecha o largo, filtra por color, etiqueta o marca, despliega las pilas en su lugar y tiene separadores con pestaña para saltar. Se pueden elegir varias fichas a la vez y cargar una detrás de otra.
- Buscador de fichas, pilas, notas, carteles y archivos.

**Armar el corcho**
- Hilos de colores entre chinches, que también se eligen de color, con cartelitos y flechas. La punta de un hilo se puede pasar a otra chinche sin perder nada. Al pasar el mouse se ilumina todo lo que está unido.
- Cartones para agrupar, notas adhesivas y cordeles con broches para líneas de tiempo.
- Clips para juntar fichas sin apilarlas y sobres que se abren y dejan asomar lo que guardan.
- Marcas para ver de un vistazo qué es cada ficha: sellos con tu texto, fechador, banderitas, estrellitas, stickers, letras, tildes y círculos en lápiz rojo, señaladores y hasta manchas de café. Se ponen arrastrándolas, se sacan tirándolas afuera, y el índice filtra por ellas.
- Fotos, PDF y audios. Se puede dibujar, escribir, poner flechas y figuras, y clavar chinches sobre una foto, elegir qué parte se ve en el corcho, o recortar una zona de una foto o un PDF.
- Lazo para mover varias cosas juntas, y candado para que nada se corra.

**Llevar y compartir**
- Fichas en PDF a tamaño real, el corcho como imagen y un respaldo completo en un solo archivo.
- Sincronización opcional entre equipos con un repo privado tuyo de GitHub. Guarda en segundo plano y funciona sin conexión.
- App de escritorio que guarda en tu equipo, avisa cuando hay una versión nueva y se actualiza con un clic.
- Pensada también para el celular: dedo apoyado para ver las opciones, dos dedos para acercar y recorrer.

Esta rama (`gh-pages`) es la página ya armada, lista para publicar. No hace falta servidor, base de datos ni instalar nada.

## Cómo se guarda

Tus fichas viven en un repo privado tuyo, sin servidores en el medio. Cada cambio queda al instante en tu equipo y se sube solo después, así que nunca esperás. La barra de abajo dice siempre cómo estás: `3 cambios por subir`, `Subiendo 3 cambios…` o `Todo en GitHub`.

Si editás la misma ficha en dos equipos queda la versión más nueva, y la otra se guarda en sus versiones anteriores. Los cambios se juntan y se suben en un mismo commit, unos segundos después del último. Con `Ctrl+S` se suben en el momento, y si cerrás con algo pendiente el navegador te avisa.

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
