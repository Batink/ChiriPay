# ChiriPay — Contexto del Proyecto

> Estado al 29-nov-2026. Describe lo que hay **en el código** (fases 1 a 5), no solo lo planeado.
> Donde algo está pendiente o no se pudo verificar, se dice explícitamente.

## Resumen
Sistema de pago digital con QR (Mercado Pago) para buses interurbanos/periurbanos sin efectivo. Cada bus tiene su propio dispositivo (genera los QR) y su propia pantalla (los muestra). Tres interfaces:

| Interfaz | Ruta | Qué hace |
|---|---|---|
| **Conductor** | `/?bus=PATENTE` | Genera órdenes de pago (pasaje escolar / adulto) y ve los pagos recientes |
| **Pasajero** | `/qr?bus=PATENTE` | Ve el QR, el monto y el estado del pago (esperando, pagado, expirado) |
| **Admin** | `/admin` | Resumen y reportes, boletos (con filtros y CSV), buses, choferes, vinculación bus↔chofer y división de ingresos |

El bus se identifica por su **patente en la URL**. Cada bus activo del panel (Ajustes → Buses) trae los enlaces de su dispositivo y su pantalla.

## Alcance de esta entrega
- **Sin hardware.** No se contempla Raspberry Pi 4 en modo kiosco ni lector NFC. La lectura/validación de credencial (TNE/TAM) queda fuera: se descarta la lectura física y la vista del Pasajero se limita a QR y estado de pago.
- **Todo local.** No se publica (sin Cloudflare ni dominio): backend, base de datos y frontend corren en la misma máquina.
- **Webhooks por ngrok.** Mercado Pago no puede llamar a un servidor local, así que los webhooks llegan por un **túnel ngrok** que apunta al backend (`/webhook`). Ver *Desarrollo local* y el riesgo 1: el túnel deja el backend accesible desde internet.

## Stack y Arquitectura
- **Arquitectura:** cliente-servidor, API REST, monolito modular; backend en patrón MVC (`modelos/`, `controladores/`, `rutas/`).
- **Backend:** Node.js, Express 5, prefijo `/api`, CORS abierto, JSON y urlencoded, `validator.js`, `dotenv`.
- **Base de datos:** MongoDB con Mongoose 9.
- **Pagos:** Mercado Pago por **API REST** (Orders API para el QR dinámico y POS por bus), con `fetch`. Los paquetes `mercadopago`, `multer` y `emvqr-parser` figuran en `backend/package.json` pero **no se usan**.
- **Frontend:** React 19 (hooks), React Router DOM 7, Context API (solo en el panel), CSS propio. Creado con Create React App (`react-scripts` 5).
- **Dev:** `nodemon` (`npm start` en `backend/`) y `ngrok` para recibir los webhooks. Pruebas automatizadas en `backend/test` y junto a los componentes (ver *Pruebas*).

## Estructura del repositorio
```
backend/
  index.js                 arranque, CORS, /webhook y montaje de rutas bajo /api
  scripts/simularPago.js   envía un webhook firmado (npm run simular-pago)
  scripts/crearClaveAdmin.js  genera la contraseña del panel para el .env (npm run crear-clave-admin)
  basedatos/conexion.js    conexión a Mongo (MONGO_URI o 127.0.0.1/TestMPChiripay)
  modelos/                 Bus, Chofer, Asignacion, Orden, OrdenActual, Pago, Reparto
  controladores/           bus, chofer, asignacion, pago, reparto, boleto, tipoPasaje, webhook, sesion, liquidacion
  rutas/                   bus, chofer, pago, reparto, boleto, tipoPasaje, sesion, liquidacion
  util/                    validar.js (validaciones), asignaciones.js, reparto.js,
                           tiposPasaje.js (tipos por defecto al arrancar),
                           estadoOrdenes.js (último estado de cada orden: boletos y liquidaciones),
                           bancos.js (bancos y tipos de cuenta de Chile),
                           firmaWebhook.js (firma de Mercado Pago),
                           sesionAdmin.js (contraseña, token de sesión y requiereAdmin)
  test/                    pruebas con node:test (npm test)
frontend/public/
  index.html               título "ChiriPay" e ícono chiri.svg (ya no hay favicon.ico)
  chiri.svg, logo192/512   ícono de la pestaña y del manifest
frontend/src/
  my_routes/Rutas.js       /, /qr, /admin/*
  components/              pantallas públicas: SeleccionPasaje (Conductor), QR (Pasajero),
                           TablaBoletos, MarcoPublico (cabecera/tema/aviso compartidos),
                           avisoPago (detecta pagos nuevos y los anuncia: sonido, voz y vibración)
  styles/publico.css       estilos propios de las pantallas públicas
  admin/                   panel: pages/, components/, components/settings/, context/,
                           services/ (api.js + mock.js), styles/admin.css, utils.js
```

## Modelos de datos (Mongo)
| Modelo (colección) | Para qué | Campos clave |
|---|---|---|
| `Bus` (`buses`) | Un bus = un POS de Mercado Pago | `patente` (única, 6 alfanuméricos), `nombre`, `external_id` (único), `mp_pos_id`, `choferId` (chofer vigente o null), `activo`, `fecha_baja` |
| `Chofer` (`choferes`) | Conductor | `nombre`, `rut` (único, `12345678-5`), `correo`, `banco`, `tipo_cuenta`, `numero_cuenta` (dónde se le paga; obligatorios al registrar, los choferes antiguos los completan al editar), `cuenta` (ID de Mercado Pago, opcional), `activo`, `baja`, `fecha_baja` |
| `Asignacion` (`asignaciones`) | Historial bus↔chofer | `busId`, `choferId`, `desde`, `hasta`, `vigente` (índice único parcial: una vigente por bus) |
| `Orden` (`ordenes`) | Una por QR generado; **fija** bus, chofer, porcentaje, tipo, nombre y precio de esa venta | `externalReference` (único, `<PE/PA/TP>-<uuid>`), `busId`, `choferId`, `porcentaje_chofer`, `tipoPasajeId` (null en las anteriores a los tipos configurables), `titulo` y `monto` (texto, ej. `"1500"`: valores históricos) |
| `TipoPasaje` (`tipos_pasaje`) | Tipos de pasaje que se venden (configuración global, igual para todos los buses) | `nombre` (único sin distinguir mayúsculas ni tildes, 2–40 caracteres), `precio` (pesos enteros, 1–50.000), `activo`, `orden` (posición en la pantalla del conductor), `codigo` (solo los por defecto: `PE`, `PA`) |
| `OrdenActual` (`orden_actual`) | Última orden de cada bus, para su pantalla `/qr` | `busId` (único), `externalReference`, `qrData`, `titulo`, `monto` |
| `Pago` (`pagos`) | Espejo de cada webhook de Mercado Pago (una fila por notificación) | campos de MP + `busId`, `choferId`, `porcentaje_chofer`, `monto_chofer`, `monto_empresa` (los pone el backend) |
| `Liquidacion` (`liquidaciones`) | Nómina de pagos a choferes hasta una fecha de corte | `hasta`, `estado` (`generada` → `pagada` o `anulada`), `items` (por chofer: datos bancarios copiados, `boletos`, `monto_vendido`, `monto_ganado`, `ajustes`, `monto_a_pagar`), `pendientes` (choferes que no entran y por qué), `total`, `cantidad_boletos`, `fecha_pago` |
| `BoletoLiquidado` (`boletos_liquidados`) | Qué boletos ya entraron en una nómina (impide pagar dos veces) | `ordenId` (data.id de MP), `tipo` (`pago` o `ajuste`), `liquidacionId`, `choferId`, `monto`; índice único `{ordenId, tipo}` |
| `Reparto` (`reparto`) | Configuración de la división de ingresos (documento único) | `porcentajeChofer` (entero 0–100, por defecto 20) |

**Tipos de pasaje:** se administran en el panel (Ajustes) y se guardan en `tipos_pasaje`. **No se borran**: se desactivan, porque las órdenes antiguas los referencian. Al arrancar, el backend crea "Pasaje Escolar" ($500, `PE`) y "Pasaje Adulto" ($1.500, `PA`) si faltan (ver *Inicialización de tipos de pasaje*).

## API REST (`/api`)
Formato de respuesta del repo: `{ status: "éxito" | "error", mensaje, <clave> }`. Códigos: 400 validación, 401 sin sesión, 404 no existe, 409 conflicto, 429 demasiados intentos, 500 error interno, 503 falta configuración.

**Sesión:** las rutas del panel llevan `requiereAdmin` y piden `Authorization: Bearer <token>` (401 sin sesión válida, 503 si falta la configuración). **Públicas** (las usan los dispositivos del bus): `GET /pasajes`, `POST /pasaje`, `POST /pasaje-escolar`, `POST /pasaje-adulto`, `GET /orden-actual`, `GET /pago-estado/:referencia`, `GET /pagos-bus`, `POST /sesion` y `POST /webhook` (firmado). Todo lo demás pide sesión.

| Recurso | Endpoints |
|---|---|
| Sesión | `POST /sesion {clave}` → `{token, expira}` (8 horas; 5 intentos fallidos por IP en 15 minutos → 429) · `GET /sesion` (confirma la sesión) |
| Buses | `POST /buses` · `GET /buses` · `GET/PUT/DELETE /buses/:id` (DELETE = baja lógica; `PUT {activo:true}` reactiva) |
| Vinculación | `PUT /buses/:id/chofer {choferId}` (reemplaza al anterior) · `DELETE /buses/:id/chofer` · `GET /buses/:id/asignaciones` |
| Pagos a choferes | `POST /liquidaciones/vista-previa {hasta}` (calcula sin guardar) · `POST /liquidaciones {hasta}` (genera y reserva los boletos; 409 si otra los tomó a la vez) · `GET /liquidaciones` · `GET /liquidaciones/:id` · `PUT /liquidaciones/:id/pagada` · `DELETE /liquidaciones/:id` (anula; no si está pagada) · `GET /bancos`. Todo con sesión |
| Choferes | `POST /choferes` · `GET /choferes` · `GET/PUT/DELETE /choferes/:id` (DELETE = baja lógica + desvincula sus buses; `PUT {baja:false}` reactiva) |
| Reparto | `GET /reparto` · `PUT /reparto {porcentajeChofer}` |
| Boletos (dashboard) | `GET /boletos?desde&hasta&busId&choferId` — una fila por orden cobrada, filtrada en el servidor, con su `tipoPasajeId` |
| Tipos de pasaje (panel) | `GET /tipos-pasaje` (todos) · `POST /tipos-pasaje {nombre, precio}` (queda activo y al final) · `PUT /tipos-pasaje/:id {nombre?, precio?, activo?}` · `PUT /tipos-pasaje/orden {ids}` (todos los IDs, en el orden nuevo). Sin DELETE |
| Tipos de pasaje (conductor) | `GET /pasajes` — solo activos, en orden, con `_id`, `nombre` y `precio` |
| Ventas | `POST /pasaje {patente, tipoPasajeId}` · `POST /pasaje-escolar` y `POST /pasaje-adulto` (body `{patente}`; alias de los tipos `PE` y `PA`) · `GET /orden-actual?patente=` · `GET /pago-estado/:referencia` |
| Pagos (crudo) | `GET /pagos` (todas las notificaciones, de todos los buses; con sesión) · `GET /pagos-bus?patente=` (público: los últimos 20 pagos de ese bus, solo fecha, id, estado y monto; para la tabla del dispositivo) |
| Otros | `POST /webhook` (en la raíz; **solo con firma válida de Mercado Pago**, si no 401) · `GET /ver-pos` (diagnóstico del POS) |

## Flujos principales
1. **Venta:** la pantalla del Conductor lee `GET /pasajes` al abrirse y muestra un botón por tipo activo → al tocarlo, `POST /pasaje {patente, tipoPasajeId}` → el backend valida los formatos (400), el bus (404/409) y el tipo (404 si no existe, 409 si está desactivado); toma **nombre y precio de la base** (ignora cualquier monto del body), **guarda la `Orden`** (bus, chofer vigente, porcentaje vigente, tipo, nombre y precio) y recién entonces pide el QR a Mercado Pago (expira en 5 minutos) usando el POS del bus → guarda la `OrdenActual` del bus. Si algo de lo anterior falla, no se crea la orden ni se pide el QR. Si Mercado Pago no genera el QR, la orden se borra y se responde **200 con el cuerpo de error de Mercado Pago** (el frontend lo detecta porque falta `type_response`).
2. **Pantalla del Pasajero:** consulta cada 2,5 s `/orden-actual` y `/pago-estado`, así funciona aunque esté en otro dispositivo.
3. **Aviso al conductor:** su tabla consulta `/pagos-bus` cada 2,5 s; cuando aparece una orden `processed` que no estaba al abrir la pantalla, muestra arriba un aviso grande "Pago recibido $700" (6 s o hasta tocarlo), suena una campanilla, una voz dice "Pago recibido, 700 pesos" y el equipo vibra si puede. El navegador solo deja sonar audio después del primer toque en la página (el conductor siempre toca un botón para vender).
4. **Pago:** Mercado Pago notifica el webhook → se verifica su firma (`x-signature` con `MP_WEBHOOK_SECRET`; si no es válida, 401 y no se guarda nada) → `registrarPago` busca la `Orden` por `external_reference` y estampa el bus, el chofer y el reparto (`monto_chofer` + `monto_empresa` = monto cobrado). Ignora cualquier bus/chofer/reparto que venga en el body.
5. **Dashboard:** `GET /boletos` se queda con el último webhook de cada orden, solo las cobradas (`processed`), y aplica los filtros. Un reembolso posterior la excluye. Los pagos anteriores a la Fase 3B (cuando se empezó a guardar el bus en cada venta) quedan **sin atribuir** (sin bus ni chofer, todo el monto para la empresa). El tipo de cada boleto sale de su `Orden`; para las ventas anteriores a los tipos configurables se reconoce por el prefijo de la referencia (`PE`/`PA`). El panel muestra el **nombre actual** del tipo (el histórico queda en `Orden.titulo`).

6. **Pagos a choferes:** el dueño elige una fecha de corte → vista previa por chofer: su parte (`monto_chofer`) de cada boleto cobrado hasta esa fecha que no esté en otra liquidación, menos lo que se le pagó por boletos que después se reembolsaron (ajuste) → genera la liquidación (se guardan las marcas en `boletos_liquidados`) y descarga el CSV → lo carga en su banco y paga allí → la marca como pagada. Un chofer sin datos bancarios o con saldo cero o negativo no entra: sus boletos quedan para la próxima. Anular (solo si no está pagada) libera sus boletos. **El dinero nunca se mueve desde ChiriPay.**

**CSV de la nómina (plantilla genérica):** `RUT;Nombre;Banco;Tipo de cuenta;Número de cuenta;Monto;Correo;Glosa`, separado por `;`, con BOM UTF-8, monto en pesos enteros y celdas a salvo de fórmulas de Excel. Cada liquidación tiene un código corto (`L-` + últimos 6 caracteres de su ID) que va en el nombre del archivo (`nomina_choferes_L-XXXXXX_AAAA-MM-DD.csv`), en la glosa de cada pago (`Pago ChiriPay L-XXXXXX hasta DD/MM/AAAA`) y en la lista del panel: si aparece dos veces en la cartola, el archivo se pagó dos veces. Volver a descargar el CSV de una liquidación entrega el mismo archivo (no crea pagos nuevos). No está atada a un banco: cuando se sepa el banco del dueño se arma su plantilla.

## Frontend: pantallas y diseño
- **Sistema de diseño = el del panel** (`admin/styles/admin.css`): tipografía Bricolage Grotesque, neutros cálidos, amarillo de marca `#ffd60a`, tarjetas, botones, píldoras y tablas. Todo bajo `.cp-admin`; las pantallas públicas usan `cp-admin cp-public` y comparten los tokens.
- **Tema:** claro/oscuro con `data-theme`, guardado en `localStorage` con la clave `cp-theme` (oscuro por defecto), compartido entre el panel y las pantallas públicas.
- **QR:** siempre negro sobre blanco con zona de silencio, en cualquier tema.
- **Panel:** Resumen, Boletos (filtros por fecha, bus y chofer; exportar CSV en el cliente) Pagos a choferes (nómina con fecha de corte, vista previa, CSV para el banco, marcar pagada o anular) y Ajustes (tipos de pasaje, división de ingresos, choferes con sus datos bancarios y buses). **Pide contraseña** (un solo administrador): sin sesión muestra la pantalla de inicio; el token se guarda en `localStorage` (`cp-sesion`) hasta que vence; si el backend responde 401 vuelve al inicio con aviso; botón "Cerrar sesión" en la cabecera.
- **Conductor:** un botón por tipo de pasaje activo (nombre y precio), con estados de carga, lista vacía ("No hay tipos de pasaje configurados") y error con Reintentar.

## Reglas de Negocio y Seguridad
| Regla | Estado |
|---|---|
| No almacenar datos de tarjetas/medios de pago | **Cumple.** Solo se guarda lo que Mercado Pago notifica por webhook (`modelos/Pago.js`) |
| La división conductor/empresa suma 100 % y usa la configuración vigente | **Cumple.** Empresa = monto − parte del chofer; el porcentaje se fija al crear el QR, así que cambiarlo solo afecta ventas futuras |
| Rechazar webhooks con firma inválida (401) sin alterar órdenes | **Cumple.** `/webhook` verifica `x-signature` (HMAC-SHA256 con `MP_WEBHOOK_SECRET`) y responde 401 sin guardar nada; sin la clave configurada rechaza todo. Ya no existe `/api/guardar-pago`. A un aviso válido se le responde 200 aunque falle el guardado (queda en la consola). No se revisa la antigüedad de `ts` |
| Fallos de red: alertas claras y respaldo sin perder trazabilidad | **Parcial.** Hay mensajes de error en pantalla; no hay cola ni reintentos |
| Datos personales de choferes (RUT, correo, cuentas bancaria y de MP) | Se almacenan en claro en Mongo; la API solo los entrega con sesión de administrador |

**Reglas implementadas**
- Baja lógica en buses y choferes (el historial se conserva; patente, `external_id` y RUT quedan reservados). Reactivar no devuelve las asignaciones.
- Un chofer puede manejar varios buses; cada bus tiene un solo chofer vigente (el historial queda en `asignaciones`).
- Asignar un chofer inactivo lo activa; uno dado de baja no se puede asignar. Dar de baja un bus o un chofer cierra sus asignaciones.
- El POS de Mercado Pago de un bus **no se borra** al darlo de baja.
- Un bus sin chofer puede vender: 0 % para el chofer, todo para la empresa.
- Tipos de pasaje: el precio lo decide el backend; un tipo desactivado no aparece en el bus ni se puede vender (tampoco por los alias); editar un tipo no cambia las órdenes ya generadas.

## Fuera de Alcance (no implementar por defecto)
- App móvil nativa iOS/Android propia (el usuario paga desde la app de Mercado Pago).
- Pasarelas distintas a Mercado Pago o emisión de tarjeta física propia.
- Gestión GPS/flotas avanzada o integración ERP/contable externa.
- **Para esta entrega:** hardware (Raspberry Pi, kiosco, lector NFC), lectura/validación TNE/TAM y despliegue público (Cloudflare u otro); el único acceso desde internet es el túnel ngrok de los webhooks.

## Estado Actual
**Hecho**
- Buses: CRUD con baja lógica, sincronizado con el POS de Mercado Pago.
- Choferes: CRUD con RUT validado (dígito verificador), cuenta de Mercado Pago y baja lógica.
- Vinculación bus↔chofer con historial (`asignaciones`) y reemplazo automático.
- Ventas por bus: dispositivo y pantalla de QR por patente; POS propio por bus.
- Tipos de pasaje configurables desde el panel (crear, editar, activar/desactivar, ordenar), persistidos en Mongo y vendidos desde la pantalla del conductor.
- Reparto automático guardado en cada venta (`monto_chofer` / `monto_empresa`).
- Dashboard con filtros resueltos en el servidor (`/boletos`), pagos antiguos "sin atribuir" y exportación CSV.
- Pantallas del Conductor y del Pasajero con el diseño del panel, en tema claro y oscuro y en móvil.
- Webhook de Mercado Pago con firma verificada.
- Inicio de sesión del panel (un administrador) y rutas de administración protegidas.
- Nómina de pagos a choferes: liquidaciones por fecha de corte, sin pagar dos veces un boleto, con descuento de reembolsos posteriores y CSV genérico para el banco.

**Pendiente**
- Identificar a cada dispositivo de bus (hoy sus rutas son públicas: cualquiera con la URL puede generar QR en un bus).
- Resiliencia de red (reintentos/cola) y trazabilidad ante cortes.
- Más pruebas automatizadas: hoy cubren tipos de pasaje, venta, boletos y sus pantallas; faltan buses, choferes y asignaciones.
- Varios administradores o roles (hoy hay una sola contraseña).
- Plantilla de nómina específica para el banco del dueño (hoy el CSV es genérico, separado por ";").
- Split de pagos con Mercado Pago (Split 1:1 con OAuth; analizado, no implementado).

**Fuera de esta entrega:** lectura NFC (TNE/TAM), kiosco en Raspberry Pi, despliegue público.

## Desarrollo local
**Arranque**
```
backend/   npm install && npm start      # nodemon, puerto 3600 (PORT)
frontend/  npm install && npm start      # puerto 3000
```
La primera vez, generar la contraseña del panel: en `backend/`, `npm run crear-clave-admin`, pegar las dos líneas que muestra en `backend/.env` y reiniciar el backend.

Abrir `http://localhost:3000/admin`, iniciar sesión, registrar un bus y usar los enlaces "Dispositivo" y "Pantalla QR" de su fila.

**Inicialización de tipos de pasaje**
- Es automática: cada vez que arranca el backend y logra conectarse a Mongo, `util/tiposPasaje.js` crea los tipos por defecto que falten ("Pasaje Escolar" $500 `PE`, "Pasaje Adulto" $1.500 `PA`). No hay que ejecutar nada.
- Es idempotente: busca por `codigo` y solo inserta (`$setOnInsert`). Nunca duplica ni cambia nombre, precio, estado u orden de un tipo existente, así que respeta lo que haya modificado el administrador.
- Si no puede crear uno (por ejemplo, ya existe otro tipo con ese nombre y sin código) lo avisa en la consola y el servidor arranca igual. Sin los tipos `PE`/`PA`, los alias `/pasaje-escolar` y `/pasaje-adulto` responden 404.
- En la consola aparece `Tipos de pasaje creados por defecto: ...` solo cuando crea alguno.

**Variables de entorno (`backend/.env`)**
| Variable | Uso |
|---|---|
| `MONGO_URI` | Opcional. Por defecto `mongodb://127.0.0.1:27017/TestMPChiripay` |
| `PORT` | Opcional. Por defecto 3600 |
| `MP_ACCESS_TOKEN` | Obligatoria para crear buses (POS) y generar QR |
| `MP_STORE_ID` o `MP_EXTERNAL_STORE_ID` | Obligatoria para crear buses (la sucursal donde se crean los POS) |
| `MP_POS_ID` | Solo para `GET /ver-pos` |
| `ADMIN_CLAVE_HASH` | Obligatoria para el panel: hash scrypt de la contraseña (`npm run crear-clave-admin`; nunca la contraseña en texto plano). Sin ella el panel responde 503 |
| `ADMIN_SESION_SECRETO` | Obligatoria para el panel: clave aleatoria que firma las sesiones (la genera el mismo comando). Cambiarla cierra todas las sesiones |
| `MP_WEBHOOK_SECRET` | Obligatoria para registrar pagos: clave secreta de webhooks (panel de Mercado Pago → Tus integraciones → tu aplicación → Webhooks). Sin ella `/webhook` rechaza todo con 401 y se avisa al arrancar |

Frontend: `REACT_APP_API_URL` (opcional, solo lo usa el panel; por defecto `http://localhost:3600/api`). Las pantallas públicas tienen `http://localhost:3600/api` escrito en el código.

**Webhooks con ngrok**
1. Con el backend corriendo: `ngrok http 3600` (o el puerto de `PORT`).
2. En el panel de Mercado Pago, configurar como URL de notificaciones `https://<tu-url-ngrok>/webhook` (el código no envía `notification_url` en cada orden: se usa la URL configurada en la aplicación).
3. Comprobar en la consola del backend que aparece `=== WEBHOOK RECIBIDO ===` y `Pago registrado: ...` al pagar un QR. Si aparece `Webhook rechazado (401)`, revisar `MP_WEBHOOK_SECRET`.
4. Si no se usa un dominio fijo de ngrok, la URL cambia al reiniciar el túnel y hay que actualizarla en Mercado Pago.
5. Con el túnel abierto, `http://<tu-url-ngrok>/api/...` queda accesible desde internet (ver riesgo 1): apagarlo cuando no se use.

**Simular un pago sin túnel** (útil para probar sin Mercado Pago pagando de verdad). El webhook va firmado con tu `MP_WEBHOOK_SECRET`, como lo haría Mercado Pago
```bash
# 1) Crear el QR (llama a la API real de Mercado Pago; requiere token y bus con POS).
#    El ID del tipo sale de GET /api/pasajes; /api/pasaje-escolar {"patente":"AB1234"} también sirve.
curl -X POST http://localhost:3600/api/pasaje -H "Content-Type: application/json" -d '{"patente":"AB1234","tipoPasajeId":"<id del tipo>"}'
#    de la respuesta, copiar "id" y "external_reference"

# 2) Simular que Mercado Pago avisa que se cobró (desde backend/, con el backend corriendo)
npm run simular-pago -- <external_reference> <monto> [estado] [id]
#    estado: processed (por defecto), refunded, expired...; id: el "id" de la orden de MP (opcional)
```
La pantalla `/qr` pasa a "Pago recibido" y el boleto aparece en el panel con su reparto.

## Convenciones del código
- Backend en español (carpetas, funciones, campos), CommonJS, 4 espacios, comillas dobles. Frontend con 2 espacios y comillas simples en el panel.
- Validación en `util/validar.js` (funciones que lanzan `Error` con el detalle y el controlador responde 400).
- Sin transacciones de Mongo: los pasos de escritura van en un orden que permite repetir la petición si algo falla a la mitad.
- El panel tiene `services/api.js` con flags `LIVE` por recurso (hoy todos en `true`); `mock.js` replica la misma forma de datos.
- Formato de respuesta: algunas respuestas de `controladores/pago.js` no siguen la convención (`listarPagos` responde `status: "Pagos obtenidos"`, los errores 500 de venta responden solo `{mensaje}` y un fallo de Mercado Pago responde 200 con su cuerpo). Se mantienen por compatibilidad.

## Riesgos conocidos
1. **Backend expuesto por ngrok.** El túnel publica todo `/api/*`, con CORS abierto. Ya están protegidos el webhook (firma) y el panel (contraseña, con límite de intentos), pero las rutas de los dispositivos siguen públicas: cualquiera con la URL puede generar QR en cualquier bus o ver los pagos recientes de un bus (`/pagos-bus`). Por el túnel todas las peticiones llegan desde 127.0.0.1, así que el límite de intentos de inicio de sesión es común para todos los que entran por internet. No dejar el túnel abierto cuando no se necesita.
2. **La URL de ngrok cambia** al reiniciar el túnel si no hay un dominio fijo: hay que actualizarla en Mercado Pago o los pagos dejan de actualizarse.
3. **Token de Mercado Pago en el historial de git.** El código actual ya no lo tiene (tampoco `backend/PrimerasPruebas.js`), pero sigue en commits antiguos (`first commit`, `Obscure ACCESS_TOKEN in pago.js`, entre otros) y el repositorio es público. Es la credencial de **pruebas**, que no se puede rotar: no mueve dinero real, pero cualquiera podría crear órdenes, POS o pagos de prueba en esa cuenta. Si el repositorio no necesita ser público, conviene hacerlo privado; no se reescribe el historial (exigiría un push forzado a `main`). Las credenciales de producción deben ir **solo** en `backend/.env` (ignorado por git), nunca en el código.
4. **URLs fijas a `localhost:3600`:** en las tres pantallas públicas (ignoran `REACT_APP_API_URL`).
5. **Sesión en `localStorage`:** el token del panel queda en el navegador hasta que vence (8 horas) o se cierra la sesión; un script malicioso en la página podría leerlo. No se puede revocar una sesión puntual: cambiar `ADMIN_SESION_SECRETO` cierra todas.
6. **`node-fetch`** lo importa `controladores/pago.js` pero no está declarado en `package.json` (llega como dependencia transitiva; no verificado).
7. **Código muerto:** `backend/controladores/pagotest.js` (nada lo importa), `backend/PrimerasPruebas.js`, las rutas de ejemplo `/` y `/probando` de `index.js`, `frontend/src/components/PruebaComponent.js` (ninguna ruta lo carga) y `frontend/src/contexto/QRContexto.js` (solo lo usa `PruebaComponent`). También las dependencias `mercadopago`, `multer` y `emvqr-parser` del backend.
8. **`App.css` centra todo el texto de la app:** en el panel las celdas de las tablas quedan centradas bajo encabezados alineados a la izquierda. No es lo que define `admin.css`.
9. **Escala del dashboard:** `GET /boletos` elimina duplicados en memoria; para decenas de miles de pagos conviene una agregación en Mongo con índice.
10. **Verificación con servicios reales:** los tipos de pasaje, la venta, el webhook simulado y `/boletos` se probaron contra un MongoDB local real (base aparte). Las órdenes de Mercado Pago solo se probaron con un token inválido (error y borrado de la orden): no se generó un QR real. Los índices de fases anteriores siguen sin verificar contra Mercado Pago.
11. **Tipo MIME del ícono:** `index.html` declara `type="image/svg"`; el correcto es `image/svg+xml` (los navegadores habituales lo muestran igual).

## Pruebas
- `backend`: `npm test` ejecuta `node --test` sobre `test/*.test.js` (sin dependencias nuevas): validaciones, API de tipos de pasaje, sesión y rutas protegidas, firma del webhook, liquidaciones y datos bancarios del chofer, inicialización, venta (Mercado Pago y modelos simulados; `node-fetch` se reemplaza en `require.cache`) y `/boletos`.
- `frontend`: `CI=true npx react-scripts test --watchAll=false` ejecuta las pruebas de `SeleccionPasajeComponent`, el aviso de pago al conductor, `TarifasCard`, `AdminApp` (inicio y cierre de sesión), la página de liquidaciones, el CSV de la nómina, el registro del chofer, `services/api.js` y `services/sesion.js`. Jest 27 (react-scripts 5) **no resuelve `react-router-dom` 7** (campo `exports`): las pruebas lo simulan. Por eso `App.test.js` (el de ejemplo de CRA, desactualizado) falla al cargar.
- Pendiente: pruebas de integración con Mongo en memoria y de las demás pantallas.
