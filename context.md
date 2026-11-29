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
  basedatos/conexion.js    conexión a Mongo (MONGO_URI o 127.0.0.1/TestMPChiripay)
  modelos/                 Bus, Chofer, Asignacion, Orden, OrdenActual, Pago, Reparto
  controladores/           bus, chofer, asignacion, pago, reparto, boleto, tipoPasaje, webhook
  rutas/                   bus, chofer, pago, reparto, boleto, tipoPasaje
  util/                    validar.js (validaciones), asignaciones.js, reparto.js,
                           tiposPasaje.js (tipos por defecto al arrancar),
                           firmaWebhook.js (firma de Mercado Pago)
  test/                    pruebas con node:test (npm test)
frontend/public/
  index.html               título "ChiriPay" e ícono chiri.svg (ya no hay favicon.ico)
  chiri.svg, logo192/512   ícono de la pestaña y del manifest
frontend/src/
  my_routes/Rutas.js       /, /qr, /admin/*
  components/              pantallas públicas: SeleccionPasaje (Conductor), QR (Pasajero),
                           TablaBoletos, MarcoPublico (cabecera/tema/aviso compartidos)
  styles/publico.css       estilos propios de las pantallas públicas
  admin/                   panel: pages/, components/, components/settings/, context/,
                           services/ (api.js + mock.js), styles/admin.css, utils.js
```

## Modelos de datos (Mongo)
| Modelo (colección) | Para qué | Campos clave |
|---|---|---|
| `Bus` (`buses`) | Un bus = un POS de Mercado Pago | `patente` (única, 6 alfanuméricos), `nombre`, `external_id` (único), `mp_pos_id`, `choferId` (chofer vigente o null), `activo`, `fecha_baja` |
| `Chofer` (`choferes`) | Conductor | `nombre`, `rut` (único, `12345678-5`), `correo`, `cuenta` (ID cuenta Mercado Pago, para transferirle), `activo`, `baja`, `fecha_baja` |
| `Asignacion` (`asignaciones`) | Historial bus↔chofer | `busId`, `choferId`, `desde`, `hasta`, `vigente` (índice único parcial: una vigente por bus) |
| `Orden` (`ordenes`) | Una por QR generado; **fija** bus, chofer, porcentaje, tipo, nombre y precio de esa venta | `externalReference` (único, `<PE/PA/TP>-<uuid>`), `busId`, `choferId`, `porcentaje_chofer`, `tipoPasajeId` (null en las anteriores a los tipos configurables), `titulo` y `monto` (texto, ej. `"1500"`: valores históricos) |
| `TipoPasaje` (`tipos_pasaje`) | Tipos de pasaje que se venden (configuración global, igual para todos los buses) | `nombre` (único sin distinguir mayúsculas ni tildes, 2–40 caracteres), `precio` (pesos enteros, 1–50.000), `activo`, `orden` (posición en la pantalla del conductor), `codigo` (solo los por defecto: `PE`, `PA`) |
| `OrdenActual` (`orden_actual`) | Última orden de cada bus, para su pantalla `/qr` | `busId` (único), `externalReference`, `qrData`, `titulo`, `monto` |
| `Pago` (`pagos`) | Espejo de cada webhook de Mercado Pago (una fila por notificación) | campos de MP + `busId`, `choferId`, `porcentaje_chofer`, `monto_chofer`, `monto_empresa` (los pone el backend) |
| `Reparto` (`reparto`) | Configuración de la división de ingresos (documento único) | `porcentajeChofer` (entero 0–100, por defecto 20) |

**Tipos de pasaje:** se administran en el panel (Ajustes) y se guardan en `tipos_pasaje`. **No se borran**: se desactivan, porque las órdenes antiguas los referencian. Al arrancar, el backend crea "Pasaje Escolar" ($500, `PE`) y "Pasaje Adulto" ($1.500, `PA`) si faltan (ver *Inicialización de tipos de pasaje*).

## API REST (`/api`)
Formato de respuesta del repo: `{ status: "éxito" | "error", mensaje, <clave> }`. Códigos: 400 validación, 404 no existe, 409 conflicto, 500 error interno.

| Recurso | Endpoints |
|---|---|
| Buses | `POST /buses` · `GET /buses` · `GET/PUT/DELETE /buses/:id` (DELETE = baja lógica; `PUT {activo:true}` reactiva) |
| Vinculación | `PUT /buses/:id/chofer {choferId}` (reemplaza al anterior) · `DELETE /buses/:id/chofer` · `GET /buses/:id/asignaciones` |
| Choferes | `POST /choferes` · `GET /choferes` · `GET/PUT/DELETE /choferes/:id` (DELETE = baja lógica + desvincula sus buses; `PUT {baja:false}` reactiva) |
| Reparto | `GET /reparto` · `PUT /reparto {porcentajeChofer}` |
| Boletos (dashboard) | `GET /boletos?desde&hasta&busId&choferId` — una fila por orden cobrada, filtrada en el servidor, con su `tipoPasajeId` |
| Tipos de pasaje (panel) | `GET /tipos-pasaje` (todos) · `POST /tipos-pasaje {nombre, precio}` (queda activo y al final) · `PUT /tipos-pasaje/:id {nombre?, precio?, activo?}` · `PUT /tipos-pasaje/orden {ids}` (todos los IDs, en el orden nuevo). Sin DELETE |
| Tipos de pasaje (conductor) | `GET /pasajes` — solo activos, en orden, con `_id`, `nombre` y `precio` |
| Ventas | `POST /pasaje {patente, tipoPasajeId}` · `POST /pasaje-escolar` y `POST /pasaje-adulto` (body `{patente}`; alias de los tipos `PE` y `PA`) · `GET /orden-actual?patente=` · `GET /pago-estado/:referencia` |
| Pagos (crudo) | `GET /pagos` (todas las notificaciones, de todos los buses) |
| Otros | `POST /webhook` (en la raíz; **solo con firma válida de Mercado Pago**, si no 401) · `GET /ver-pos` (diagnóstico del POS) |

## Flujos principales
1. **Venta:** la pantalla del Conductor lee `GET /pasajes` al abrirse y muestra un botón por tipo activo → al tocarlo, `POST /pasaje {patente, tipoPasajeId}` → el backend valida los formatos (400), el bus (404/409) y el tipo (404 si no existe, 409 si está desactivado); toma **nombre y precio de la base** (ignora cualquier monto del body), **guarda la `Orden`** (bus, chofer vigente, porcentaje vigente, tipo, nombre y precio) y recién entonces pide el QR a Mercado Pago (expira en 5 minutos) usando el POS del bus → guarda la `OrdenActual` del bus. Si algo de lo anterior falla, no se crea la orden ni se pide el QR. Si Mercado Pago no genera el QR, la orden se borra y se responde **200 con el cuerpo de error de Mercado Pago** (el frontend lo detecta porque falta `type_response`).
2. **Pantalla del Pasajero:** consulta cada 2,5 s `/orden-actual` y `/pago-estado`, así funciona aunque esté en otro dispositivo.
3. **Pago:** Mercado Pago notifica el webhook → se verifica su firma (`x-signature` con `MP_WEBHOOK_SECRET`; si no es válida, 401 y no se guarda nada) → `registrarPago` busca la `Orden` por `external_reference` y estampa el bus, el chofer y el reparto (`monto_chofer` + `monto_empresa` = monto cobrado). Ignora cualquier bus/chofer/reparto que venga en el body.
4. **Dashboard:** `GET /boletos` se queda con el último webhook de cada orden, solo las cobradas (`processed`), y aplica los filtros. Un reembolso posterior la excluye. Los pagos anteriores a la Fase 3B (cuando se empezó a guardar el bus en cada venta) quedan **sin atribuir** (sin bus ni chofer, todo el monto para la empresa). El tipo de cada boleto sale de su `Orden`; para las ventas anteriores a los tipos configurables se reconoce por el prefijo de la referencia (`PE`/`PA`). El panel muestra el **nombre actual** del tipo (el histórico queda en `Orden.titulo`).

## Frontend: pantallas y diseño
- **Sistema de diseño = el del panel** (`admin/styles/admin.css`): tipografía Bricolage Grotesque, neutros cálidos, amarillo de marca `#ffd60a`, tarjetas, botones, píldoras y tablas. Todo bajo `.cp-admin`; las pantallas públicas usan `cp-admin cp-public` y comparten los tokens.
- **Tema:** claro/oscuro con `data-theme`, guardado en `localStorage` con la clave `cp-theme` (oscuro por defecto), compartido entre el panel y las pantallas públicas.
- **QR:** siempre negro sobre blanco con zona de silencio, en cualquier tema.
- **Panel:** Resumen, Boletos (filtros por fecha, bus y chofer; exportar CSV en el cliente) y Ajustes (tipos de pasaje, división de ingresos, choferes y buses). **Sin autenticación.**
- **Conductor:** un botón por tipo de pasaje activo (nombre y precio), con estados de carga, lista vacía ("No hay tipos de pasaje configurados") y error con Reintentar.

## Reglas de Negocio y Seguridad
| Regla | Estado |
|---|---|
| No almacenar datos de tarjetas/medios de pago | **Cumple.** Solo se guarda lo que Mercado Pago notifica por webhook (`modelos/Pago.js`) |
| La división conductor/empresa suma 100 % y usa la configuración vigente | **Cumple.** Empresa = monto − parte del chofer; el porcentaje se fija al crear el QR, así que cambiarlo solo afecta ventas futuras |
| Rechazar webhooks con firma inválida (401) sin alterar órdenes | **Cumple.** `/webhook` verifica `x-signature` (HMAC-SHA256 con `MP_WEBHOOK_SECRET`) y responde 401 sin guardar nada; sin la clave configurada rechaza todo. Ya no existe `/api/guardar-pago`. A un aviso válido se le responde 200 aunque falle el guardado (queda en la consola). No se revisa la antigüedad de `ts` |
| Fallos de red: alertas claras y respaldo sin perder trazabilidad | **Parcial.** Hay mensajes de error en pantalla; no hay cola ni reintentos |
| Datos personales de choferes (RUT, correo, cuenta MP) | Se almacenan en claro; el panel no tiene autenticación |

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

**Pendiente**
- Autenticación del panel admin.
- Resiliencia de red (reintentos/cola) y trazabilidad ante cortes.
- Más pruebas automatizadas: hoy cubren tipos de pasaje, venta, boletos y sus pantallas; faltan buses, choferes y asignaciones.
- Transferencias a los choferes (la cuenta de Mercado Pago ya se guarda; falta el proceso).

**Fuera de esta entrega:** lectura NFC (TNE/TAM), kiosco en Raspberry Pi, despliegue público.

## Desarrollo local
**Arranque**
```
backend/   npm install && npm start      # nodemon, puerto 3600 (PORT)
frontend/  npm install && npm start      # puerto 3000
```
Abrir `http://localhost:3000/admin`, registrar un bus y usar los enlaces "Dispositivo" y "Pantalla QR" de su fila.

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
1. **Backend expuesto por ngrok, sin autenticación.** Si el túnel apunta al puerto del backend (lo habitual), todo `/api/*` es accesible desde internet con CORS abierto: crear o dar de baja buses y choferes, cambiar la división de ingresos o los precios y tipos de pasaje, leer los boletos y los datos de los choferes (RUT, correo, cuenta), y generar QR en cualquier bus. La firma del webhook ya está validada (no se pueden registrar pagos falsos); falta la autenticación del panel. No dejar el túnel abierto cuando no se necesita. Resolver antes de transferir dinero a choferes.
2. **La URL de ngrok cambia** al reiniciar el túnel si no hay un dominio fijo: hay que actualizarla en Mercado Pago o los pagos dejan de actualizarse.
3. **Token de Mercado Pago comentado en `backend/PrimerasPruebas.js`** (queda en el historial de git): conviene revocarlo y generar uno nuevo.
4. **URLs fijas a `localhost:3600`:** en las tres pantallas públicas (ignoran `REACT_APP_API_URL`).
5. **`/api/pagos` devuelve los pagos de todos los buses**, y la tabla del Conductor los muestra sin filtrar por bus.
6. **`node-fetch`** lo importa `controladores/pago.js` pero no está declarado en `package.json` (llega como dependencia transitiva; no verificado).
7. **Código muerto:** `backend/controladores/pagotest.js` (nada lo importa), `backend/PrimerasPruebas.js`, las rutas de ejemplo `/` y `/probando` de `index.js`, `frontend/src/components/PruebaComponent.js` (ninguna ruta lo carga) y `frontend/src/contexto/QRContexto.js` (solo lo usa `PruebaComponent`). También las dependencias `mercadopago`, `multer` y `emvqr-parser` del backend.
8. **`App.css` centra todo el texto de la app:** en el panel las celdas de las tablas quedan centradas bajo encabezados alineados a la izquierda. No es lo que define `admin.css`.
9. **Escala del dashboard:** `GET /boletos` elimina duplicados en memoria; para decenas de miles de pagos conviene una agregación en Mongo con índice.
10. **Verificación con servicios reales:** los tipos de pasaje, la venta, el webhook simulado y `/boletos` se probaron contra un MongoDB local real (base aparte). Las órdenes de Mercado Pago solo se probaron con un token inválido (error y borrado de la orden): no se generó un QR real. Los índices de fases anteriores siguen sin verificar contra Mercado Pago.
11. **Tipo MIME del ícono:** `index.html` declara `type="image/svg"`; el correcto es `image/svg+xml` (los navegadores habituales lo muestran igual).

## Pruebas
- `backend`: `npm test` ejecuta `node --test` sobre `test/*.test.js` (sin dependencias nuevas): validaciones, API de tipos de pasaje, inicialización, venta (Mercado Pago y modelos simulados; `node-fetch` se reemplaza en `require.cache`) y `/boletos`.
- `frontend`: `CI=true npx react-scripts test --watchAll=false` ejecuta las pruebas de `SeleccionPasajeComponent`, `TarifasCard` y `services/api.js`. Jest 27 (react-scripts 5) **no resuelve `react-router-dom` 7** (campo `exports`): las pruebas simulan `useSearchParams`. Por eso `App.test.js` (el de ejemplo de CRA, desactualizado) falla al cargar.
- Pendiente: pruebas de integración con Mongo en memoria y de las demás pantallas.
