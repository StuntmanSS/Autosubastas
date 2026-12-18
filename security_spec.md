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
   - Los administradores delegados solo tienen lectura y reciben `PERMISSION_DENIED` al intentar alterar cualquier parámetro global (`requireAdminApproval`, anti-sniping, comisiones, `demoModeEnabled`, etc.).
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
5. **Aislamiento total de vehículos ficticios / catálogo de demostración**:
   - La colección real `/auctions` prohíbe `sellerId == 'house_autosubastas'` y rutas locales de activos de demostración (`/src/assets/images/...`), aceptando únicamente vendedores reales autenticados y URLs `https://` o `media://`.
   - Como defensa en profundidad frente a datos heredados, `/auctions.update` (pujas), `/auctions/{id}/bids.create` y `/users/{uid}/notifications.create` rechazan operaciones sobre cualquier subasta con `sellerId == 'house_autosubastas'`.
   - El catálogo de demostración para desarrollo/pruebas se aísla en `/demoAuctions/{demoId}` y está bloqueado por defecto en producción: `isDemoModeEnabled()` exige explícitamente `platformSettings/config.demoModeEnabled == true` (por defecto `false`/ausente).
   - Solo `isOwnerAdmin()` puede escribir en `/demoAuctions/{demoId}` cuando `demoModeEnabled == true`, validado por `isValidDemoAuction()`. Las subcolecciones `/demoAuctions/{demoId}/bids/{bidId}` y `/demoAuctions/{demoId}/private/{docId}` tienen `allow read, write: if false;` de forma permanente: nunca se admiten pujas reales ni datos privados sobre vehículos demo.
6. **Reserva automática (`reserveMet`), anti-sniping exacto y cierre bajo demanda**:
   - `computeExpectedReserveMet()` verifica `reserveMet` frente a `/auctions/{id}/private/details` dentro de la transacción atómica de puja y en el cierre.
   - `isValidBidEndsAt()` verifica la extensión anti-sniping exacta basada exclusivamente en `request.time`.
   - El cierre de subastas exige `request.time >= existing().endsAt`, impide adjudicar sin pujas o sin reserva alcanzada y bloquea cualquier reactivación de estados terminales.
7. **Auditoría obligatoria y vinculación bidireccional (`/auditLogs`)**:
   - Las operaciones críticas (registro, envío de subasta, puja, aprobación, rechazo, cancelación, gestión de cuentas de usuario, cambios en `platformSettings/config`, concesión y revocación de administradores) exigen en la misma transacción o batch su registro en `/auditLogs` mediante `hasMatchingAfterAuditLog(...)`, y `/auditLogs` valida a su vez el cambio efectivo comparando `get`/`exists` con `getAfter`/`existsAfter`.
8. **Estado estructurado del vehículo y vídeo de YouTube**:
   - Campos enumerados obligatorios (`itvStatus`, `mechanicalStatus`, `engineStartStatus`, `drivableStatus`, `pickupCondition`) y `conditionNotes` (<= 2000 caracteres).
   - `youtubeVideoId` opcional validado con `^[a-zA-Z0-9_-]{11}$` (o vacío), bloqueando HTML, `<iframe>` y dominios ajenos.

## 3. Suite de Pruebas (`firestore.rules.test.ts`)

La suite cubre 8 bloques de pruebas en `firestore.rules.test.ts`:
1. Ataques críticos base (`DD-01` a `DD-12`).
2. Jerarquía de administradores y configuración global exclusiva del propietario (`S2-01` a `S2-05`).
3. Auditoría obligatoria y bloqueo de registros fabricados (`S2-06` a `S2-09`).
4. Reserva automática, anti-sniping, índices de pujas, notificaciones y límites de arrays (`AUD-01` a `AUD-04`).
5. Fotografías `/auctionMedia`, correspondencia MIME e inmutabilidad estricta en creación, edición y borrado (`S2-10`, `S2-11`, `AUD3-01`, `AUD3-02`).
6. Cierre de subastas, concurrencia y estados terminales (`S2-12`).
7. Inmutabilidad completa de anuncios, instantánea `/snapshots/approved`, versionado tras rechazo y validación de YouTube (`IMM-01` a `IMM-05`).
8. Aislamiento del catálogo de demostración y bloqueo de vehículos ficticios en producción (`AUD3-03`, `AUD3-04`, `AUD3-05`).

Ejecución reproducible con Emulador de Firestore (requiere Node.js 20+ y Java 21+):
```bash
npm run lint:rules
npm run test:rules
```
