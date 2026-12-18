# AutoSubastas — Especificación de Seguridad de Reglas Firestore

## 1. Arquitectura y Plan Gratuito (Firebase Spark)

- **100 % compatible con Firebase Spark gratuito**: no requiere plan Blaze, ni Cloud Functions, ni Firebase Storage, ni APIs de inteligencia artificial de pago.
- **Almacenamiento de fotografías**: el modo por defecto almacena fotografías comprimidas en Firestore (`/auctionMedia`) sin dependencias externas. Existe una integración opcional con Cloudinary Free Tier, desactivada por defecto y sin paquetes npm adicionales, que solo se activa si se configuran explícitamente `VITE_CLOUDINARY_CLOUD_NAME` y `VITE_CLOUDINARY_UPLOAD_PRESET`. AutoSubastas funciona al 100 % sin Cloudinary.
- **Autoridad de seguridad**: toda validación crítica se aplica en `firestore.rules` (Firestore Security Rules), independientemente de la interfaz React.

## 2. Invariantes de Seguridad Aplicadas en `firestore.rules`

1. **Jerarquía de administradores con verificación de cuenta activa**:
   - `isOwnerAdmin()`: únicamente el propietario (`request.auth.token.email == 'stuntmanparts@gmail.com'` con `email_verified == true`).
   - `isAdmin()`: `isOwnerAdmin()` o administrador delegado con `email_verified == true`, `exists(/admins/{uid})`, `exists(/users/{uid})` y `get(/users/{uid}).data.status == 'active'`.
   - Si el propietario suspende a un administrador delegado (`status: 'suspended'`), este pierde inmediatamente todos sus privilegios y no puede auto-reactivarse ni gestionar a otros administradores.
2. **Configuración global exclusiva del propietario (`/platformSettings/config`)**:
   - `create` y `update` requieren estrictamente `isOwnerAdmin()` y registro atómico obligatorio en `/auditLogs/{lastAuditLogId}`.
   - Los administradores delegados solo tienen lectura y reciben `PERMISSION_DENIED` al intentar alterar cualquier parámetro global (`requireAdminApproval`, anti-sniping, comisiones, etc.).
   - No existe ningún campo ni interruptor `demoModeEnabled` en `/platformSettings/config`: cualquier escritura que incluya ese campo (incluso desde el propietario) es rechazada por `hasOnly(...)` con `PERMISSION_DENIED`.
3. **Inmutabilidad completa del ciclo de vida de los anuncios (`/auctions/{auctionId}`)**:
   - `draft` (borrador): únicamente visible para el vendedor y administración; el vendedor puede editar datos del vehículo, estado mecánico, ITV, condiciones de recogida, vídeo de YouTube, fotografías y reserva privada.
   - `pending_review` (pendiente de revisión): el anuncio, `/auctions/{auctionId}/private/details` y `/auctionMedia` quedan completamente congelados. El envío a revisión exige `sellerDeclarationAccepted == true`, `sellerDeclarationUserId == sellerId`, `sellerDeclarationAt == request.time` y auditoría `log_sub_${auctionId}`.
   - `active` (aprobado y activo): completamente inmutable respecto a datos del vehículo, estado, ITV, recogida, reserva, fotografías y vídeo — incluso para administradores. Solo se permiten pujas atómicas, extensión anti-sniping exacta, cierre por vencimiento, cancelación justificada y marca destacado/promocionado.
   - **Instantánea de aprobación inmutable (`/auctions/{auctionId}/snapshots/approved`)**: creada atómicamente durante la aprobación (`pending_review -> active`) o publicación directa y verificada campo a campo mediante `snapshotMatchesAuction()`. `update` y `delete` están siempre prohibidos (`false`).
   - `rejected`, `ended_sold`, `ended_no_sale` y `cancelled`: estados terminales inmutables. Un anuncio rechazado solo puede corregirse creando una nueva versión (`version == prev.version + 1`, `previousVersionId == rejectedId`) validada por `isValidVersionLink()`.
4. **Inmutabilidad estricta de fotografías (`/auctionMedia/{mediaId}`)**:
   - **Creación (`create`)**: permitida únicamente al vendedor verificado y activo (`ownerId == request.auth.uid`) cuando la subasta aún no existe (`!exists(/auctions/{auctionId})`) o existe en estado `draft` perteneciente al mismo vendedor (`sellerId == request.auth.uid && status == 'draft'`). Exige correspondencia exacta entre `dataUrl` y `mimeType` (`image/jpeg`, `image/png`, `image/webp`) vía `isMatchingDataUrlMime()`.
   - **Actualización (`update`)**: prohibida siempre (`allow update: if false;`) para cualquier usuario o administrador.
   - **Borrado (`delete`)**: permitido únicamente al vendedor verificado y activo propietario (`ownerId == request.auth.uid`) cuando la subasta aún no existe (`!exists(/auctions/{auctionId})`) o sigue en estado `draft` perteneciente al mismo vendedor. **Prohibido en `pending_review`, `active`, `ended_sold`, `ended_no_sale`, `rejected` y `cancelled`, tanto para vendedores como para administradores (delegados y propietario).**
   - **Lectura (`get`)**: pública solo si la subasta está en `active`, `ended_sold` o `ended_no_sale`; restringida al propietario o admin en el resto de estados. `list` siempre denegado (`false`).
5. **Separación estructural entre producción y desarrollo para vehículos ficticios (`/demoAuctions`)**:
   - **Proyecto Firebase Spark de Producción (`firestore.rules`)**:
     - `match /demoAuctions/{demoId}` y todas sus subcolecciones tienen `allow read, write: if false;` incondicional. Ningún usuario ni administrador (incluido el propietario) puede leer, crear, modificar o eliminar `/demoAuctions`.
     - Eliminado `demoModeEnabled` de `/platformSettings/config`: ningún administrador puede habilitar el modo demo en producción.
     - La colección real `/auctions` prohíbe vendedores ficticios (`house_autosubastas`, `demo_catalog_dev`) y rutas locales `/src/assets/images/...`, aceptando únicamente vendedores reales autenticados y URLs `https://` o `media://`. Además, `/auctions.update` (pujas), `/auctions/{id}/bids.create` y `/users/{uid}/notifications.create` bloquean cualquier operación sobre subastas con `sellerId in ['house_autosubastas', 'demo_catalog_dev']`.
   - **Proyecto Firebase Spark de Desarrollo independiente (`firestore.dev.rules` + `firebase.dev.json`)**:
     - Mantiene exactamente las mismas reglas endurecidas en todas las colecciones reales.
     - Habilita `/demoAuctions/{demoId}` únicamente en ese proyecto independiente (lectura del catálogo demo y escritura restringida a `isOwnerAdmin()` con `isValidDemoAuction()`), manteniendo `/demoAuctions/{demoId}/bids` y `/demoAuctions/{demoId}/private` siempre en `allow read, write: if false;`.
6. **Reserva automática (`reserveMet`), anti-sniping exacto y cierre bajo demanda**:
   - `computeExpectedReserveMet()` verifica `reserveMet` frente a `/auctions/{id}/private/details` dentro de la transacción atómica de puja y en el cierre.
   - `isValidBidEndsAt()` verifica la extensión anti-sniping exacta basada exclusivamente en `request.time`.
   - El cierre de subastas exige `request.time >= existing().endsAt`, impide adjudicar sin pujas o sin reserva alcanzada y bloquea cualquier reactivación de estados terminales.
7. **Auditoría obligatoria y vinculación bidireccional (`/auditLogs`)**:
   - Las operaciones críticas (registro, envío de subasta, puja, aprobación, rechazo, cancelación, gestión de cuentas de usuario, cambios en `platformSettings/config`, concesión y revocación de administradores) exigen en la misma transacción o batch su registro en `/auditLogs` mediante `hasMatchingAfterAuditLog(...)`, y `/auditLogs` valida a su vez el cambio efectivo comparando `get`/`exists` con `getAfter`/`existsAfter`.
8. **Estado estructurado del vehículo y vídeo de YouTube**:
   - Campos enumerados obligatorios (`itvStatus`, `mechanicalStatus`, `engineStartStatus`, `drivableStatus`, `pickupCondition`) y `conditionNotes` (<= 2000 caracteres).
   - `youtubeVideoId` opcional validado con `^[a-zA-Z0-9_-]{11}$` (o vacío), bloqueando HTML, `<iframe>` y dominios ajenos.

## 3. Configuración de Alias de Firebase (`.firebaserc`) y Despliegue de Reglas

El repositorio incluye la plantilla `.firebaserc.example` sin identificadores reales ni credenciales. El archivo real `.firebaserc` no se sube al repositorio (`.gitignore`) y debe crearse localmente para vincular cada alias a su proyecto Firebase Spark independiente:

1. Copia la plantilla y sustituye cada marcador por el `projectId` real de tus dos proyectos Firebase Spark gratuitos:
   ```bash
   cp .firebaserc.example .firebaserc
   ```
   Alternativamente, puedes asociar los alias de forma interactiva con Firebase CLI:
   ```bash
   firebase use --add   # selecciona tu proyecto de producción y asigna el alias "production"
   firebase use --add   # selecciona tu proyecto de desarrollo y asigna el alias "development"
   ```
2. Verificación de archivos de configuración y comandos de despliegue (`package.json`):
   - **Producción (`firebase.json` -> `firestore.rules`)**:
     ```bash
     npm run deploy:rules:prod
     # Ejecuta: firebase deploy --only firestore:rules --config firebase.json --project production
     ```
   - **Desarrollo (`firebase.dev.json` -> `firestore.dev.rules`)**:
     ```bash
     npm run deploy:rules:dev
     # Ejecuta: firebase deploy --only firestore:rules --config firebase.dev.json --project development
     ```
3. Variables de entorno locales (`.env.local` a partir de `.env.example`):
   - `npm run dev` exige las variables `VITE_FIREBASE_DEV_*` apuntando a un `projectId` distinto del de producción; si faltan o coinciden con producción, la inicialización de Firebase se detiene de forma segura sin conectarse nunca a producción.
   - `npm run build` utiliza exclusivamente la configuración de producción e ignora `VITE_FIREBASE_DEV_*`.

## 4. Suite de Pruebas (`firestore.rules.test.ts` y pruebas unitarias)

La suite de Firestore Rules cubre 8 bloques en `firestore.rules.test.ts` evaluando tanto `firestore.rules` (producción) como `firestore.dev.rules` (desarrollo):
1. Ataques críticos base (`DD-01` a `DD-12`).
2. Jerarquía de administradores y configuración global exclusiva del propietario (`S2-01` a `S2-05`).
3. Auditoría obligatoria y bloqueo de registros fabricados (`S2-06` a `S2-09`).
4. Reserva automática, anti-sniping, índices de pujas, notificaciones y límites de arrays (`AUD-01` a `AUD-04`).
5. Fotografías `/auctionMedia`, correspondencia MIME e inmutabilidad estricta en creación, edición y borrado (`S2-10`, `S2-11`, `AUD3-01`, `AUD3-02`).
6. Cierre de subastas, concurrencia y estados terminales (`S2-12`).
7. Inmutabilidad completa de anuncios, instantánea `/snapshots/approved`, versionado tras rechazo y validación de YouTube (`IMM-01` a `IMM-05`).
8. Separación real entre producción y desarrollo para `/demoAuctions`: denegación total en producción (lectura, alta, edición, borrado e intento del propietario de habilitar `demoModeEnabled`), bloqueo en colecciones reales y funcionamiento aislado en el proyecto de desarrollo (`AUD3-03`, `AUD3-04`, `AUD3-05`, `AUD4-01`).

Ejecución reproducible (Node.js 20+ y Java 21+ para el emulador):
```bash
npm run lint:rules
npx vitest run src/lib/youtube.test.ts src/lib/firebaseEnv.test.ts src/lib/vehicleConditions.test.ts
npm run test:rules
```

