/* Arma web/lib/adhesivos.js: el álbum de adhesivos, con nombres y parecidos en español para el buscador.

     npm i @iconify-json/twemoji        (en cualquier carpeta; NODE_PATH apuntando a su node_modules)
     node online/tools/adhesivos.js

   Los dibujos vienen de Twemoji (https://github.com/jdecked/twemoji, CC BY 4.0), salvo los de PROPIOS.
   Cada renglón: nombre-en-twemoji=Nombre/parecidos. Con «id<nombre», el adhesivo se llama id: son los seis que ya existían
   y se dibujan en la app, así las fichas que los usan no cambian. */
const fs = require('fs'), path = require('path'), T = require('@iconify-json/twemoji/icons.json');
const TEMAS = {
'Historia y fantasía|scroll':`castle=Castillo/fortaleza torre medieval reino palacio
crown=Corona/rey reina realeza principe
crossed-swords=Espadas cruzadas/batalla guerra duelo pelea combate
shield=Escudo/defensa proteccion armadura
dagger=Espada/daga puñal arma filo
bow-and-arrow=Arco y flecha/arquero caza elfo
axe=Hacha/arma leñador enano
scroll=Pergamino/papiro carta documento antiguo
old-key=Llave antigua/secreto abrir cerradura
key=Llave/abrir cerradura puerta
locked-with-key=Candado con llave/cerrado seguro secreto
coin=Moneda/oro plata dinero tesoro
gem-stone=Gema/diamante joya piedra preciosa tesoro
trophy=Trofeo/copa premio ganador
military-medal=Medalla/honor premio condecoracion
crystal-ball=Bola de cristal/magia futuro vidente adivina
magic-wand=Varita mágica/magia hechizo mago
dragon-face=Dragón/monstruo criatura fuego
unicorn=Unicornio/caballo criatura magia
t-rex=Dinosaurio/tiranosaurio prehistoria reptil
top-hat=Galera/sombrero mago elegante
performing-arts=Máscaras/teatro actor drama comedia
moai=Moái/estatua isla de pascua cabeza piedra
amphora=Ánfora/jarron vasija grecia antiguo
classical-building=Templo/grecia roma museo banco columnas
circus-tent=Circo/carpa funcion espectaculo`,
'Misterio y terror|ghost':`calavera<skull=Calavera/muerte craneo peligro hueso terror
ghost=Fantasma/espiritu susto aparicion halloween
skull-and-crossbones=Calavera y huesos/pirata veneno muerte peligro
coffin=Ataúd/cajon muerte vampiro entierro
headstone=Lápida/tumba cementerio muerte
jack-o-lantern=Calabaza/halloween noche de brujas
bat=Murciélago/vampiro noche animal
spider=Araña/insecto bicho
spider-web=Telaraña/araña tela red
candle=Vela/luz fuego llama
mirar<eye=Ojo/para mirar ver revisar vista
drop-of-blood=Gota de sangre/herida crimen vampiro
footprints=Huellas/pisadas pasos rastro pista
kitchen-knife=Cuchillo/filo crimen cocina arma
bomb=Bomba/explosion peligro
hole=Agujero/pozo hueco vacio
black-cat=Gato negro/animal mala suerte bruja
black-bird=Cuervo/pajaro ave mirlo
wolf=Lobo/animal aullido luna
snake=Serpiente/vibora reptil veneno
scorpion=Escorpión/alacran veneno bicho
full-moon=Luna llena/noche cielo lobo
fog=Niebla/bruma neblina clima
fingerprint=Huella digital/identidad crimen pista dedo
chains=Cadenas/preso atar metal
mirror=Espejo/reflejo`,
'Naturaleza|tulip':`evergreen-tree=Pino/arbol bosque navidad
deciduous-tree=Árbol/bosque planta roble
palm-tree=Palmera/arbol playa tropical isla
cactus=Cactus/desierto planta espinas
herb=Hierba/planta hoja rama
four-leaf-clover=Trébol/suerte planta hoja
fallen-leaf=Hojas secas/otoño hoja caida
maple-leaf=Hoja de arce/otoño canada
mushroom=Hongo/seta bosque
rose=Rosa/flor amor planta
tulip=Tulipán/flor primavera
sunflower=Girasol/flor sol verano
cherry-blossom=Flor de cerezo/flor primavera japon
hibiscus=Hibisco/flor tropical
bouquet=Ramo de flores/flor regalo
sheaf-of-rice=Espiga/trigo arroz campo cosecha
mountain=Montaña/cerro cima
snow-capped-mountain=Montaña nevada/nieve cumbre cerro
volcano=Volcán/lava erupcion montaña
desert-island=Isla/playa palmera mar
rock=Roca/piedra
wood=Troncos/madera leña
fire=Fuego/llama incendio calor
droplet=Gota/agua lluvia
water-wave=Ola/agua mar oceano
seedling=Brote/planta semilla crecer nuevo`,
'Cielo y clima|cloud':`sun=Sol/dia verano calor luz
sun-behind-cloud=Sol con nube/clima parcialmente nublado
cloud=Nube/cielo nublado clima
cloud-with-rain=Lluvia/nube agua tormenta clima
cloud-with-lightning=Tormenta/nube rayo trueno clima
cloud-with-snow=Nevada/nube nieve frio invierno
tornado=Tornado/viento huracan remolino
snowflake=Copo de nieve/frio invierno hielo
umbrella-with-rain-drops=Paraguas con lluvia/agua lluvia clima
high-voltage=Rayo/electricidad energia trueno rapido
rainbow=Arcoíris/colores lluvia
crescent-moon=Luna/noche cielo creciente
first-quarter-moon=Cuarto creciente/luna noche fase
star=Estrella/favorito noche cielo
glowing-star=Estrella brillante/noche brillo
shooting-star=Estrella fugaz/deseo noche
comet=Cometa/espacio astro
ringed-planet=Planeta/saturno espacio
globe-showing-americas=Mundo/tierra planeta globo america
milky-way=Vía Láctea/galaxia espacio estrellas noche
sunrise-over-mountains=Amanecer/sol montaña mañana
thermometer=Termómetro/temperatura fiebre calor frio`,
'Animales|fox':`cat=Gato/mascota felino
dog-face=Perro/mascota cachorro
fox=Zorro/bosque
lion=León/felino selva rey
tiger=Tigre/felino selva
horse=Caballo/yegua campo
deer=Ciervo/venado bosque
bear=Oso/bosque
rabbit=Conejo/liebre
elephant=Elefante/selva
monkey=Mono/simio selva
mouse=Ratón/laucha roedor
owl=Búho/lechuza noche ave sabiduria
eagle=Águila/ave pajaro
parrot=Loro/ave pajaro pirata
dove=Paloma/ave paz pajaro
duck=Pato/ave agua
swan=Cisne/ave lago
penguin=Pingüino/ave frio hielo
turtle=Tortuga/lento reptil
frog=Rana/sapo anfibio
fish=Pez/agua mar pescado
shark=Tiburón/pez agua mar peligro
whale=Ballena/agua mar oceano
octopus=Pulpo/agua mar tentaculos
crab=Cangrejo/mar playa
butterfly=Mariposa/insecto
honeybee=Abeja/insecto miel
lady-beetle=Vaquita de San Antonio/mariquita insecto suerte
snail=Caracol/lento bicho`,
'Casa y cosas|teapot':`house=Casa/hogar vivienda
door=Puerta/entrada salida
window=Ventana/casa vidrio
bed=Cama/dormir descanso sueño
couch-and-lamp=Sillón/living lampara casa sofa
chair=Silla/asiento mueble
teapot=Tetera/te cocina infusion
mantelpiece-clock=Reloj de mesa/hora tiempo antiguo
hourglass-done=Reloj de arena/tiempo espera
hourglass-not-done=Reloj de arena andando/tiempo espera pendiente
alarm-clock=Despertador/reloj hora alarma tiempo
watch=Reloj pulsera/hora tiempo
idea<light-bulb=Idea/lamparita foco luz bombilla ocurrencia
flashlight=Linterna/luz buscar
broom=Escoba/limpiar bruja barrer
basket=Canasta/cesta mimbre
sewing-needle=Aguja/coser hilo costura
thread=Carretel/hilo coser costura
yarn=Ovillo/lana tejer
scissors=Tijera/cortar recortar
umbrella=Paraguas/lluvia agua
glasses=Anteojos/lentes gafas leer ver
backpack=Mochila/escuela viaje
handbag=Cartera/bolso
wrapped-gift=Regalo/cumpleaños sorpresa paquete
balloon=Globo/fiesta cumpleaños
teddy-bear=Osito/peluche juguete infancia
package=Paquete/caja envio`,
'Comida|pizza':`hot-beverage=Café/taza te bebida caliente desayuno
teacup-without-handle=Taza de té/bebida japon infusion
wine-glass=Vino/copa bebida alcohol
beer-mug=Cerveza/bebida bar alcohol
bread=Pan/panaderia
cheese-wedge=Queso/lacteo
egg=Huevo/gallina desayuno
cooking=Huevo frito/sarten cocina cocinar
pizza=Pizza/comida porcion
hamburger=Hamburguesa/comida rapida
spaghetti=Fideos/pasta tallarines tuco
pot-of-food=Olla/guiso sopa cocina receta
salt=Sal/salero condimento
birthday-cake=Torta/cumpleaños pastel fiesta
cookie=Galletita/dulce
chocolate-bar=Chocolate/dulce
ice-cream=Helado/dulce postre verano
honey-pot=Miel/dulce abeja
red-apple=Manzana/fruta
lemon=Limón/fruta acido
grapes=Uvas/fruta vino
strawberry=Frutilla/fresa fruta
banana=Banana/fruta platano
watermelon=Sandía/fruta verano
carrot=Zanahoria/verdura
tomato=Tomate/verdura
garlic=Ajo/condimento vampiro
hot-pepper=Ají picante/chile condimento
avocado=Palta/aguacate
fork-and-knife=Cubiertos/tenedor cuchillo comer restaurante`,
'Trabajo y estudio|books':`briefcase=Maletín/trabajo oficina negocio
laptop=Notebook/computadora portatil trabajo
desktop-computer=Computadora/pc monitor pantalla
printer=Impresora/imprimir papel
telephone=Teléfono/llamar llamada
mobile-phone=Celular/telefono movil llamada
envelope=Sobre/carta correo mail mensaje
closed-mailbox-with-raised-flag=Buzón/correo carta
calendar=Calendario/fecha dia mes agenda
bar-chart=Gráfico de barras/datos estadistica
chart-increasing=Gráfico en alza/crecer suba datos
clipboard=Portapapeles/lista tareas
file-folder=Carpeta/archivo documentos
card-index-dividers=Fichero/fichas separadores archivo
paperclip=Clip/adjunto sujetar
pushpin=Chinche/fijar pin
pencil=Lápiz/escribir dibujar borrador
fountain-pen=Pluma/lapicera escribir tinta firma
crayon=Crayón/dibujar color infancia
paintbrush=Pincel/pintar arte
books=Libros/leer biblioteca estudio
open-book=Libro abierto/leer lectura estudio
notebook=Cuaderno/notas apuntes
newspaper=Diario/noticias periodico
graduation-cap=Birrete/graduacion estudio universidad titulo
school=Escuela/colegio estudio
microscope=Microscopio/ciencia laboratorio
telescope=Telescopio/ciencia estrellas espacio
test-tube=Tubo de ensayo/ciencia quimica laboratorio
magnet=Imán/atraer fisica
abacus=Ábaco/contar cuentas matematica
triangular-ruler=Escuadra/regla medir geometria`,
'Herramientas|hammer':`hammer=Martillo/clavar construir arreglar
wrench=Llave inglesa/arreglar mecanico
screwdriver=Destornillador/arreglar tornillo
nut-and-bolt=Tuerca y tornillo/bulon mecanica
gear=Engranaje/ajustes configuracion mecanismo
hammer-and-pick=Martillo y pico/mina minero
carpentry-saw=Serrucho/sierra cortar madera
toolbox=Caja de herramientas/arreglar
ladder=Escalera/subir
brick=Ladrillo/construir pared
bucket=Balde/agua cubo
link=Eslabón/enlace vinculo cadena union
plunger=Sopapa/baño agua
electric-plug=Enchufe/electricidad
battery=Pila/bateria energia
satellite-antenna=Antena/señal satelite
construction=Obra/en construccion valla pendiente
hook=Gancho/anzuelo colgar
balance-scale=Balanza/justicia peso equilibrio ley`,
'Viajes y lugares|compass':`airplane=Avión/viaje volar vuelo
helicopter=Helicóptero/volar
rocket=Cohete/espacio lanzamiento despegar
sailboat=Velero/barco agua mar navegar
ship=Barco/agua mar crucero navegar
canoe=Canoa/barco agua rio remo bote
anchor=Ancla/barco agua mar puerto
train=Tren/viaje estacion
locomotive=Locomotora/tren vapor
bus=Colectivo/micro autobus transporte
automobile=Auto/coche viaje
bicycle=Bicicleta/bici
motorcycle=Moto/motocicleta
fuel-pump=Nafta/surtidor combustible estacion
world-map=Mapa/mundo viaje planisferio
compass=Brújula/norte rumbo direccion
round-pushpin=Lugar/chinche ubicacion marcador
luggage=Valija/viaje maleta equipaje
tent=Carpa/acampar camping
camping=Campamento/carpa acampar bosque
beach-with-umbrella=Playa/mar agua sombrilla verano vacaciones
house-with-garden=Casa con jardín/hogar arbol
office-building=Edificio/oficina ciudad
factory=Fábrica/industria humo
hospital=Hospital/salud medico
church=Iglesia/religion templo capilla
mosque=Mezquita/religion templo
japanese-castle=Castillo japonés/japon palacio
bridge-at-night=Puente/ciudad noche rio
ferris-wheel=Vuelta al mundo/parque feria noria
fountain=Fuente/agua plaza
statue-of-liberty=Estatua de la Libertad/nueva york`,
'Música, arte y juegos|guitar':`musical-note=Nota musical/musica cancion corchea
musical-notes=Notas musicales/musica cancion melodia
guitar=Guitarra/musica instrumento
violin=Violín/musica instrumento
trumpet=Trompeta/musica instrumento
drum=Tambor/musica bateria instrumento
musical-keyboard=Piano/musica teclado instrumento
microphone=Micrófono/cantar musica voz
headphone=Auriculares/musica escuchar
radio=Radio/musica escuchar
television=Televisor/tele serie pantalla
camera=Cámara/foto fotografia
movie-camera=Filmadora/cine pelicula camara
film-frames=Película/cine cinta fotogramas
clapper-board=Claqueta/cine pelicula escena accion
artist-palette=Paleta/pintar arte colores
framed-picture=Cuadro/arte pintura museo
ticket=Entrada/boleto cine teatro
game-die=Dado/juego azar suerte
joker=Comodín/carta naipe juego
chess-pawn=Peón/ajedrez juego estrategia
puzzle-piece=Rompecabezas/pieza juego encajar
video-game=Videojuego/joystick juego
bullseye=Diana/blanco objetivo meta tiro
soccer-ball=Pelota de fútbol/deporte
basketball=Pelota de básquet/deporte
tennis=Tenis/raqueta pelota deporte
boxing-glove=Guante de boxeo/pelea deporte
kite=Barrilete/cometa viento juego`,
'Señales|bell':`favorito<red-heart=Corazón/favorito amor rojo me gusta
broken-heart=Corazón roto/desamor tristeza
check-mark-button=Hecho/tilde listo bien verificado ok
cross-mark=Cruz/mal no error cancelado
duda<question-mark=Duda/pregunta interrogacion consultar
exclamation-mark=Exclamación/importante urgente
atencion<warning=Atención/cuidado peligro advertencia alerta
prohibited=Prohibido/no negado
no-entry=No entrar/prohibido contramano
stop-sign=Pare/alto detener
red-circle=Círculo rojo/punto
blue-circle=Círculo azul/punto
green-circle=Círculo verde/punto
hundred-points=Cien puntos/diez perfecto nota
speech-balloon=Globo de diálogo/hablar comentario mensaje
thought-balloon=Globo de pensamiento/pensar idea
bell=Campana/aviso recordatorio alarma
megaphone=Megáfono/anuncio aviso
magnifying-glass-tilted-left=Lupa/buscar investigar detective
locked=Candado/cerrado seguro privado
unlocked=Candado abierto/abierto libre
chequered-flag=Bandera a cuadros/meta final carrera
triangular-flag=Banderín/bandera marca
flag-in-hole=Bandera de golf/meta hito
white-flag=Bandera blanca/paz rendirse
recycling-symbol=Reciclar/ecologia reusar
infinity=Infinito/siempre
sparkles=Brillos/nuevo magia limpio destacado
money-bag=Bolsa de plata/dinero tesoro
dollar-banknote=Billete/dinero plata dolar`};
/* dibujos propios, de 64 × 64 */
const K = '#2a211b', PROPIOS = {
crown:`<path d="M10 46L6 20l14 11 12-19 12 19 14-11-4 26z" fill="#f2c230"/><path d="M10 46h44v7H10z" fill="#d79a1a"/><circle cx="32" cy="40" r="4" fill="#c8261b"/><circle cx="18" cy="41" r="2.500" fill="#2f63b8"/><circle cx="46" cy="41" r="2.500" fill="#2f63b8"/>`,
shield:`<path d="M32 5l23 7v18c0 15-10 24-23 29C19 54 9 45 9 30V12z" fill="#c8261b"/><path d="M32 5l23 7v18c0 15-10 24-23 29z" fill="#a01c13"/><path d="M28 14h8v12h12v8H36v16h-8V34H16v-8h12z" fill="#f6e7c0"/>`,
castle:`<path d="M8 24h48v34H8z" fill="#9a9187"/><path d="M8 12h8v6h6v-6h8v6h4v-6h8v6h6v-6h8v14H8z" fill="#b5aca1"/><path d="M26 58V44a6 6 0 0112 0v14z" fill="#4a2c18"/><path d="M15 32h5v9h-5zM44 32h5v9h-5z" fill="#4a453f"/>`,
'old-key':`<circle cx="21" cy="21" r="13" fill="none" stroke="#d79a1a" stroke-width="8"/><path d="M30 30l24 24" stroke="#d79a1a" stroke-width="8"/><path d="M45 45l8-8M51 51l7-7" stroke="#b67c0e" stroke-width="6"/>`,
'open-book':`<path d="M6 14c10-4 19-3 26 3 7-6 16-7 26-3v38c-10-4-19-3-26 3-7-6-16-7-26-3z" fill="#2f63b8"/><path d="M10 14c9-3 16-1 22 4v32c-6-4-13-6-22-3zM54 14c-9-3-16-1-22 4v32c6-4 13-6 22-3z" fill="#fbf6e6"/><path d="M15 24c5-1 9 0 13 2M15 31c5-1 9 0 13 2M49 24c-5-1-9 0-13 2M49 31c-5-1-9 0-13 2" stroke="#9c9484" stroke-width="2" fill="none"/>`,
'performing-arts':`<path d="M9 12c14 5 32 5 46 0 3 26-8 46-23 46S6 38 9 12z" fill="#f6e7c0"/><path d="M32 15.500c8 0 16-1 23-3.500 3 26-8 46-23 46z" fill="#e2cb94"/><path d="M16 27q6-6 12 0-6 5-12 0M36 27q6-6 12 0-6 5-12 0M20 40q12 12 24 0-3 11-12 11t-12-11z" fill="${K}"/>`,
mountain:`<path d="M3 55L25 14l12 22 7-10 17 29z" fill="#6d8296"/><path d="M25 14l9 16-6 4-4-4-5 5-3-4zM44 26l7 12-5-1-4-3-3-1z" fill="#fff"/>`,
'evergreen-tree':`<path d="M28 42h8v17h-8z" fill="#7a4a27"/><path d="M32 4l19 24H41l14 18H9l14-18H13z" fill="#3d7f43"/><path d="M32 4l19 24H41l14 18H32z" fill="#2f6635"/>`,
'crescent-moon':`<path d="M42 6A27 27 0 1058 42 22 22 0 0142 6z" fill="#e9d27a"/><circle cx="24" cy="34" r="3.500" fill="#cfb455"/><circle cx="33" cy="47" r="2.500" fill="#cfb455"/>`,
fire:`<path d="M34 3c3 13 18 19 18 37a20 20 0 01-40 0c0-9 5-13 8-20 3 3 4 6 4 9 7-7 10-15 10-26z" fill="#e5521f"/><path d="M33 29c1 7 9 10 9 19a10 10 0 01-20 0c0-7 8-10 11-19z" fill="#f8c33a"/>`,
sun:`<path d="M32 3l6 10 11-5-1 12 12 3-8 9 8 9-12 3 1 12-11-5-6 10-6-10-11 5 1-12-12-3 8-9-8-9 12-3-1-12 11 5z" fill="#f29a1f"/><circle cx="32" cy="32" r="14" fill="#f9cf3d"/>`,
droplet:`<path d="M32 4c10 15 18 24 18 36a18 18 0 01-36 0C14 28 22 19 32 4z" fill="#3b8fd1"/><path d="M22 40a10 10 0 008 10" stroke="#cfe7f8" stroke-width="4" fill="none" stroke-linecap="round"/>`,
house:`<path d="M12 30h40v28H12z" fill="#f3e2b8"/><path d="M4 33L32 7l28 26-4 4L32 15 8 37z" fill="#c8261b"/><path d="M27 58V42h10v16z" fill="#6b3d1e"/><path d="M41 36h7v7h-7zM16 36h7v7h-7z" fill="#5aa3d8"/>`,
'hot-beverage':`<path d="M10 24h36v20a12 12 0 01-12 12H22a12 12 0 01-12-12z" fill="#2f63b8"/><path d="M46 28h4a8 8 0 010 17h-4" fill="none" stroke="#2f63b8" stroke-width="5"/><path d="M21 17c-4-5 4-7 0-12M33 17c-4-5 4-7 0-12" stroke="#a79c8e" stroke-width="3.500" fill="none" stroke-linecap="round"/>`,
'musical-note':`<path d="M22 48V12l32-7v36" fill="none" stroke="${K}" stroke-width="5"/><path d="M22 12l32-7v10l-32 7z" fill="${K}"/><ellipse cx="15" cy="49" rx="9" ry="7" fill="${K}"/><ellipse cx="47" cy="42" rx="9" ry="7" fill="${K}"/>`,
camera:`<path d="M6 18h13l5-7h16l5 7h13v36H6z" fill="#4b4640"/><path d="M6 27h52v9H6z" fill="#8d6b4a"/><circle cx="32" cy="35" r="13" fill="#e9e3d6"/><circle cx="32" cy="35" r="9" fill="#24384c"/><circle cx="29" cy="32" r="3" fill="#a9cdea"/>`,
'wrapped-gift':`<path d="M10 28h44v30H10z" fill="#3d7f43"/><path d="M6 19h52v11H6z" fill="#58a045"/><path d="M28 19h8v39h-8z" fill="#f2c230"/><path d="M32 19C18 19 16 5 24 5c5 0 8 7 8 14 0-7 3-14 8-14 8 0 6 14-8 14z" fill="none" stroke="#f2c230" stroke-width="4.500"/>`,
coin:`<circle cx="32" cy="32" r="27" fill="#d79a1a"/><circle cx="32" cy="32" r="21" fill="#f2c230"/><path d="M39 23c-2-4-14-5-14 2 0 8 15 4 15 12 0 7-14 7-16 1M32 15v34" stroke="#9b6a0c" stroke-width="4" fill="none"/>`,
bullseye:`<circle cx="32" cy="32" r="27" fill="#c8261b"/><circle cx="32" cy="32" r="20" fill="#fff"/><circle cx="32" cy="32" r="13" fill="#c8261b"/><circle cx="32" cy="32" r="6" fill="#fff"/>`,
'alarm-clock':`<circle cx="32" cy="34" r="25" fill="#c8261b"/><circle cx="32" cy="34" r="19" fill="#fbf6e6"/><path d="M32 21v13l9 6" stroke="${K}" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M26 3h12v6H26z" fill="#8d1a12"/>`,
herb:`<path d="M54 8C22 8 8 24 14 48c24 6 40-8 40-40z" fill="#58a045"/><path d="M8 57C18 38 30 26 46 16" stroke="#2d6321" stroke-width="3" fill="none"/>`,
'cherry-blossom':`<g fill="#e87ba0"><circle cx="32" cy="15" r="11"/><circle cx="48" cy="27" r="11"/><circle cx="42" cy="46" r="11"/><circle cx="22" cy="46" r="11"/><circle cx="16" cy="27" r="11"/></g><circle cx="32" cy="32" r="9" fill="#f5c93a"/>`,
'fountain-pen':`<path d="M54 6C32 8 16 22 14 44l-4 12 4 1 4-10C36 46 50 34 54 6z" fill="#3a8f7a"/><path d="M48 13C34 22 24 32 16 48" stroke="#e8f3ee" stroke-width="2.200" fill="none"/>`,
dagger:`<path d="M32 4l6 9v27H26V13z" fill="#d5dade"/><path d="M32 4l6 9v27h-6z" fill="#a9b1b8"/><path d="M17 40h30v6H17z" fill="#c9962b"/><path d="M29 46h6v10h-6z" fill="#6b3d1e"/><circle cx="32" cy="58" r="4" fill="#c9962b"/>`};
const get = k => { const a = T.aliases?.[k], i = T.icons[k] || (a && T.icons[a.parent]); if (!i) throw new Error('no está ' + k); return i; };
const c = [], a = {}, vistos = new Set();
for (const [t, l] of Object.entries(TEMAS)){ const [nombre, icono] = t.split('|'); c.push([nombre, icono, l.split('\n').map(r=>{
  const [, id, tw, n, w] = r.match(/^(?:([\w-]+)<)?([\w-]+)=([^/]+)(?:\/(.*))?$/), k = id || tw; if (vistos.has(k)) throw new Error('repetido ' + k); vistos.add(k);
  if (!id){ const g = PROPIOS[tw], i = g || get(tw); a[k] = g ? [64, 64, g] : [i.width || T.width || 36, i.height || T.height || 36, i.body.replace(/\sid="[^"]*"/g, m=>m)]; } return [k, n, w || '']; })]); }
const out = path.join(__dirname, '../../web/lib/adhesivos.js');
fs.writeFileSync(out, `/* Álbum de adhesivos de DevilCards. Lo arma online/tools/adhesivos.js.\n   La mayoría de los dibujos son de Twemoji (https://github.com/jdecked/twemoji), © Twitter, Inc. y colaboradores, CC BY 4.0\n   (https://creativecommons.org/licenses/by/4.0/). La app les agrega un borde blanco y una sombra. */\nwindow.DC_STK = ${JSON.stringify({c, a})};\n`);
console.log(vistos.size, 'adhesivos en', c.length, 'temas,', Math.round(fs.statSync(out).size/1024), 'KB');
