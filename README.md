# Topos · Documentación visual de infraestructura de red (Smart Connection)

Plataforma web para documentar, visualizar y administrar toda la infraestructura de red de Smart Connection:
nodos y torres, **racks con equipos por U y puertos**, **fibra óptica FTTH** (OLT → PON → ODF → cable → splitter → NAP → cliente),
**radioenlaces** (PTP/PTMP), conexiones físicas y lógicas, mapa geográfico, inventario, usuarios con permisos e historial de cambios.

Los requisitos originales están en [`docs/requisitos.md`](docs/requisitos.md).

## Instalación en un contenedor LXC (Debian 12/13 o Ubuntu 22.04/24.04)

Dentro del contenedor, como root:

```bash
curl -fsSL https://raw.githubusercontent.com/techmoiot/documentacion-smart/main/install.sh | bash
```

El instalador: instala Node.js 22, crea el usuario `smartdoc`, clona el repositorio en `/opt/documentacion-smart`,
instala dependencias, crea el servicio systemd `documentacion-smart`, el comando `document`, y al final
**muestra el usuario `admin` y su contraseña generada** (anótela: no se vuelve a mostrar).
La aplicación queda en `http://IP-DEL-CONTENEDOR:3000`.

> **Repositorio privado:** el `curl` anterior no funciona sin autenticación. Use una *deploy key* de solo lectura:
> configure la clave SSH en el contenedor y ejecute `REPO_URL=git@github.com:techmoiot/documentacion-smart.git bash install.sh`
> (clonando antes el repositorio o copiando `install.sh`). Así `document update` también funciona sin pedir credenciales.
> Evite poner tokens en la URL: quedarían guardados en `.git/config`.

Requisitos del LXC: ~512 MB de RAM y 1 GB de disco para empezar (las fotografías ocupan lo que usted suba). No requiere *nesting* ni privilegios especiales.

## Actualizar: `document update`

```bash
document update
```

1. Consulta GitHub y muestra los cambios que se aplicarán.
2. **Respalda** la base de datos y los archivos subidos en `/var/backups/documentacion-smart/` (conserva los últimos 10).
3. Descarga la nueva versión (`git merge --ff-only`), instala dependencias solo si cambiaron y reinicia el servicio.
4. Si el servicio no responde tras reiniciar, **revierte automáticamente** a la versión anterior.

Los datos (`/var/lib/documentacion-smart`) nunca se tocan salvo por migraciones de esquema controladas.
Si hay cambios locales en el código, avisa y se detiene; `document update --force` los descarta.

## Comando `document`

| Comando | Qué hace |
|---|---|
| `document update [--force]` | Actualiza desde GitHub (respaldo + reinicio + reversión automática) |
| `document status` | Versión, estado del servicio y URL de acceso |
| `document start \| stop \| restart` | Controla el servicio |
| `document logs [-f]` | Registros del servicio |
| `document backup [archivo]` | Respalda base de datos y archivos (`.tar.gz`) |
| `document restore <archivo>` | Restaura un respaldo |
| `document create-admin [usuario] [clave]` | Crea un administrador o restablece su clave (si omite la clave, genera una) |
| `document passwd <usuario> [clave]` | Restablece la contraseña de un usuario |
| `document list-users` | Lista usuarios |
| `document seed-demo` | Carga datos de ejemplo (solo con la base vacía; códigos `DEMO-*`) |

## Configuración

Archivo `/etc/documentacion-smart.env` (después de editarlo: `document restart`):

| Variable | Descripción | Por defecto |
|---|---|---|
| `PORT` / `HOST` | Puerto y dirección de escucha | `3000` / `0.0.0.0` |
| `DATA_DIR` | Base de datos SQLite y archivos subidos | `/var/lib/documentacion-smart` |
| `BRANCH` | Rama que sigue `document update` | `main` |
| `TRUST_PROXY=1`, `COOKIE_SECURE=1` | Úselas detrás de un proxy inverso con HTTPS | — |
| `SESSION_TTL_HOURS` | Duración de la sesión | `12` |
| `MAX_UPLOAD_MB` | Tamaño máximo por archivo | `20` |
| `TILE_URL` | Servidor de teselas del mapa (para operar sin Internet) | OpenStreetMap |

**HTTPS:** el servicio habla HTTP. Para exponerlo fuera de la red de gestión, póngalo detrás de un proxy inverso con TLS
(nginx, Caddy, Nginx Proxy Manager…) y active `TRUST_PROXY=1` y `COOKIE_SECURE=1`.

## Uso rápido

- **Redes e IP**: registre VLAN y subredes, vea las direcciones ocupadas (equipos, antenas, puerta de enlace y reservas), la siguiente VLAN e IP libres, y use la calculadora para dividir subredes. Solo IPv4.
- **PPPoE (MikroTik)** (dentro de Redes): genera el script de VLAN, pools, perfiles (DNS: su gateway y 9.9.9.9) y servidores PPPoE, y permite registrar esas VLAN.

- **Topología del nodo**: arrastre los equipos (la posición se guarda para todos), vea sus puertos, filtre por VLAN (se toman de las conexiones lógicas) y use *Reordenar* para volver al orden automático.
- **Exportar imagen** (topología y rack): descarga un PNG, con la opción de ocultar IP, MAC y números de serie.

- **Mapa**: nodos por GPS, radioenlaces con flecha de dirección y color por estado, recorridos de fibra, filtros, medición de distancias.
- **Nodos y racks**: ficha del nodo → pestaña *Racks*. Clic en un equipo para ver su ficha; **clic en un puerto** (p. ej. `SFP+3` del MikroTik)
  resalta el cable y muestra equipo y puerto de destino con botón *Ir al destino*. Arrastre un equipo para moverlo de U; clic en una U vacía para agregar.
  Use la rueda para acercar y arrastre el fondo para desplazarse.
- **Topología**: diagrama de conexiones del nodo (físicas sólidas, lógicas punteadas); clic en una línea para ver ambos extremos.
- **Fibra FTTH**: árbol interactivo; al seleccionar un elemento se resalta la ruta hacia la OLT y todo lo que depende de él (clientes, NAP).
- **Radioenlaces**: antenas agrupadas por sitio, enlaces punteados animados en sentido origen → destino (PTP/PTMP); clic en la línea para la ficha del enlace.
- **Impacto de falla**: botón en nodos, equipos, fibra y radioenlaces: lista dependencias directas, clientes y nodos afectados.
- **Búsqueda global** (tecla `/`): equipos por nombre, IP, MAC, serie, modelo, nodo; clientes, antenas, enlaces.

### Roles

| Rol | Permisos |
|---|---|
| Administrador | Todo, incluida la gestión de usuarios |
| Ingeniero de red | Crear, editar, mover y eliminar nodos, racks, equipos, conexiones, fibra y radioenlaces |
| Técnico | Consultar y **actualizar datos** de elementos existentes y subir fotografías (no crea/elimina ni cambia la estructura) |
| Solo lectura | Visualización |

Cada cambio queda en el **historial** (quién, cuándo, qué campo cambió).

## Arquitectura

- **Backend**: Node.js 22 + Express, SQLite nativo (`node:sqlite`, sin compilar módulos), sesiones con cookie `HttpOnly`, contraseñas `scrypt`.
- **Frontend**: aplicación de una página sin paso de compilación (ES modules, SVG y Leaflet incluido en `public/vendor`).
- **Datos**: `DATA_DIR/smartdoc.db` y `DATA_DIR/uploads/`. Esquema con migraciones incrementales (`server/db.js`).
- Plantillas de equipo (MikroTik, ZTE, ODF, patch panel, UPS…) en `public/js/catalog.js`; los puertos son siempre editables.

### Desarrollo local

```bash
npm install
node server/cli.js create-admin admin 'UnaClaveLarga123'
npm run seed-demo      # opcional
npm start              # http://localhost:3000   (datos en ./data)
npm test
```

### Notas

- Las plantillas de equipo son orientativas (número de puertos y U): ajústelas al equipo real al crearlo.
- El mapa base usa OpenStreetMap; sin Internet, configure `TILE_URL` con un servidor de teselas local.
- Haga respaldos periódicos (`document backup`) y cópielos fuera del contenedor (snapshot del LXC o `rsync`).

## Planta externa FTTH (postes y cables, estilo OZmap)

Menú **Planta externa** (`#/planta`):

- **Postes**: herramienta *Poste* → clic en el mapa. Código automático (`P-0001`), material, altura, propietario, fotos e historial. Al arrastrar un poste, los cables que pasan por él lo siguen.
- **Cables**: herramienta *Cable de fibra* → clic sobre postes (se ajustan solos) o puntos libres; doble clic para terminar. Guarda trazado, longitud, número de hilos y el elemento del que nace (OLT, splitter, caja, otro cable). Se puede **editar el trazado** (arrastrar vértices, clic en la línea para añadir, doble clic para quitar).
- **Cajas y clientes**: NAP, cajas de empalme/distribución, splitters y clientes se colocan en el mapa; si caen sobre un poste quedan vinculados a él. Todo se puede arrastrar para reubicar.
- **Hilos**: cada cable muestra sus hilos con el código de colores TIA-598 (tubo y color); marque cada hilo como libre/usado/reservado/dañado y a qué PON, splitter o cliente está asignado.
- Selector de **mapa base** (arriba a la derecha): Calles, Satélite, Híbrido, Relieve, Topográfico y Oscuro; recuerda su elección y aplica también al Mapa general. Satélite configurable con `SAT_TILE_URL`. Los cables y postes aparecen también en el **Mapa** general.
- Los elementos siguen formando el árbol FTTH: *Ver en árbol* e *Impacto* funcionan igual.

## Importar desde OZmap (KMZ / KML)

En **Planta externa → Importar KMZ / KML** suba el archivo exportado de OZmap (también sirve Google Earth o QGIS). El asistente lista cada carpeta/capa con su geometría y propone qué es (poste, cable, NAP/CTO, caja de empalme, splitter, cliente); usted puede corregirlo antes de importar.

- Los postes a menos de 1 m de uno existente se reutilizan; los vértices de cable a menos de 3 m de un poste se anclan a él.
- El número de hilos se toma del nombre si aparece (p. ej. «Troncal 24F»).
- Reimportar el mismo archivo no duplica (mismo nombre y posición).
- Se importa sin jerarquía: después indique de qué elemento nace cada cable (Editar datos).
- Los polígonos (zonas) se ignoran. Requiere rol de escritura. Sin dependencias extra: el KMZ se lee con `zlib`.

## Versión

`document version` y el pie del menú muestran `versión+build.commit` (p. ej. `1.2.0+6.ab12cd3`): el número base está en `package.json` y el build es el número de commits, así que cambia con cada actualización.

## Torres y antenas

En **Radioenlaces**: *Nueva torre* (nombre, código, estructura, altura, GPS, responsable) y, en la ficha de cada torre (clic en su cabecera del diagrama), *Agregar antena* con el nodo ya seleccionado. Una torre sin antenas aparece igualmente en el diagrama con «+ Agregar antenas». Cada antena guarda altura, azimut, frecuencia, etc., y se enlaza con otras en *Nuevo radioenlace*.

## Equipos personalizados y racks por ambos lados

- **Plantillas**: al crear un equipo elija una plantilla (incluye `MikroTik CCR1036-12G-2S`: 12 × ether Gigabit, 2 × SFP, consola) o parta en blanco y defina tipo, marca, modelo, altura en U y grupos de puertos a su medida. Marque *Guardar como plantilla reutilizable* y aparecerá con ★ en la lista; se administran en **Inventario → Plantillas**.
- **Frente / Atrás**: cada equipo se monta en el *frente*, la parte *posterior* o *ambos lados* (profundidad completa). En la vista del rack, el selector **Frente | Atrás** alterna la cara; las U de cada lado son independientes (puede haber un equipo al frente y otro atrás en la misma U) salvo los de ambos lados, que ocupan las dos.

## Proyectos

Todo (nodos, racks, equipos, antenas, radioenlaces, conexiones, postes y fibra) pertenece a un **proyecto** y no se mezcla con otros.

- **Selector de proyecto** (barra superior): un proyecto o «Todos los proyectos» para verlos juntos (mapa, inventario, planta externa, búsqueda e historial respetan la selección). Al crear algo con «Todos» seleccionado, el sistema pregunta en qué proyecto.
- **Menú Proyectos**: crear, editar, **compartir** con usuarios (solo administradores), **fusionar** un proyecto dentro de otro y eliminar proyectos vacíos.
- **Acceso**: los administradores ven todo; el resto solo los proyectos con los que se compartan. Un usuario nuevo no ve nada hasta que se le comparta un proyecto.
- **Importar KMZ**: cada archivo crea su propio proyecto (o se agrega a uno existente a elección). Postes y cables solo se anclan a postes del mismo proyecto.
- Los racks, equipos y antenas heredan el proyecto de su nodo. En una instalación existente, todos los datos quedan en el proyecto «General» y los usuarios actuales conservan acceso a él.

## Seguimiento de la fibra y empalmes (Planta externa)

Seleccione cualquier elemento (cable, splitter, NAP, cliente…) y use:

- **Ruta desde el nodo**: resalta en el mapa el recorrido completo OLT → PON → ODF → cables → cajas/splitters → elemento, y lista cada tramo con longitud, pérdida y acumulado. Si el PON tiene «Potencia TX» calcula el **Rx estimado**.
- **Hasta el final**: resalta todo lo que cuelga del elemento hasta los clientes, con la pérdida acumulada por rama.
- **Diagrama de empalmes** (cajas NAP/CEO y splitters): cables que llegan y salen con sus hilos TIA-598, splitters 1:N y fusiones. Clic en un hilo y luego en otro para fusionarlos; clic en la fusión para quitarla. Los cables se asocian a la caja si empiezan/terminan sobre ella (trácelos haciendo clic en la caja) o por «Nace de».
- **Splitters dentro de la caja**: botón «Agregar splitter» (en el panel de la caja o dentro del diagrama de empalmes); eligen relación 1:2…1:64, tipo y pérdida. Se dibujan como triángulos con su entrada y N salidas, no aparecen como punto en el mapa y se pueden quitar desde el diagrama.
- **Fusiones en lote**: clic en el primer hilo, **Shift+clic** en el último del rango y clic en el hilo de destino: se fusionan en orden (hilo 2→salida 1, 3→2…). También «Fusión en lote…» (origen, destino, hilo inicial y cantidad; omite los puntos ya ocupados). Esc cancela la selección.

La pérdida usa 0,35 dB/km, la pérdida de inserción de cada splitter (o la típica de su relación) y 0,1 dB por caja/ODF.

**Fibra FTTH en lista**: la vista por defecto es ahora un listado tipo inventario (tipo, nombre, código, de quién depende, detalle, nodo, clientes aguas abajo y estado), con filtros por tipo y estado, búsqueda y exportación CSV; clic en una fila abre su ficha. El diagrama de árbol sigue disponible con el botón **Árbol** (se recuerda la última vista).

**Mover con seguridad (Planta externa)**: por defecto los postes y cajas ya **no se arrastran** al tocarlos; solo se seleccionan. Para reubicar use la herramienta **Mover elementos**. Cada movimiento (y cada edición de trazado de un cable) se puede **Deshacer / Rehacer** con los botones o con Ctrl+Z / Ctrl+Y; si se deshace el movimiento de un poste, los cables que pasan por él vuelven con él.

## ODF conectado sobre sí mismo

Un **ODF** puede unir un puerto con otro puerto **del mismo ODF** (jumper / patch cord). Se hace como cualquier conexión («Conectar este puerto…» en Rack o Nodo): al elegir el mismo ODF como destino, se excluye el puerto de origen. Ningún otro tipo de equipo puede conectarse a sí mismo, y un puerto solo admite una conexión (como origen o destino). La validación también está en el backend. En el rack y en la topología del nodo el lazo se dibuja en ámbar con línea de trazo mixto y la etiqueta «↺ lazo».

El lazo guarda el **tipo de cable** (campo «Medio físico»: patch cord, jumper, pigtail), el **motivo** (cruce, prueba, reasignación de hilos, otro) y las observaciones. En **Planta externa → seguimiento de fibra**, si un elemento ODF tiene asignado el equipo y el puerto que forman parte de un lazo, la ruta muestra un salto intermedio «↺ Lazo en ODF: F3 → F4» con una pérdida estimada de 0.2 dB.
