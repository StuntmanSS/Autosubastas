# Security Summary

Se han aplicado las correcciones de la auditoría externa de AutoSubastas manteniendo íntegramente el plan gratuito Firebase Spark (sin Blaze, sin Cloud Functions y sin servicios de pago), con autoridad de validación en `firestore.rules`:

- **Precio de reserva automático y no falseable (`reserveMet`)**: La actualización de `reserveMet` ocurre dentro de la misma transacción atómica que registra la puja y se valida en `firestore.rules` mediante `computeExpectedReserveMet(auctionId, existing().hasReserve, incoming().currentBid)` contra `/auctions/{auctionId}/private/details`. Se ha eliminado el botón administrativo manual «Marcar reserva alcanzada» y se impide que clientes o administradores alteren `reserveMet` arbitrariamente.
- **Anti-sniping unificado y basado en `request.time`**: `isValidBidEndsAt()` en `firestore.rules` y `placeAtomicBid()` en `src/services/auctionService.ts` aplican la misma fórmula y topes (`<= 600 s` ventana, `<= 180 s` extensión): fuera de la ventana `endsAt` debe permanecer idéntico; dentro de la ventana debe ampliarse exactamente los segundos configurados.
- **Índices `/userBids/{userBidId}` verificados**: Las reglas exigen coincidencia exacta campo a campo (`id`, `bidderId == userId == request.auth.uid`, `auctionId`, `amount`, `createdAt == request.time`, `lastBidId`, `slug`, `title`, `coverImage`) contra la puja atómica real.
- **Notificaciones `outbid` vinculadas al anterior máximo pujador**: Solo pueden crearse en la misma transacción de una nueva puja válida, dirigidas al `highestBidderId` anterior (`userId != request.auth.uid`) y con identificador determinista `outbid_${lastBidId}`.
- **Validación exhaustiva de listas en subastas**: `isValidHighlightsList()` y `isValidGalleryImagesList()` comprueban todos los elementos (índices 0..11), sus tipos, longitudes y formato de URL, además de `coverImage == galleryImages[0]`.
- **Jerarquía de administradores**: Únicamente el administrador propietario verificado (`stuntmanparts@gmail.com`) puede conceder o revocar registros en `/admins/{userId}`. Los administradores delegados conservan los permisos de moderación y gestión de cuentas estándar, sin poder elevar/revocar administradores ni suspender al propietario.
- **Auditoría vinculada e inmutable (`/auditLogs`)**: Los registros de usuarios normales quedan limitados a acciones permitidas con IDs deterministas (`log_reg_`, `log_bid_`, `log_sub_`) vinculados atómicamente vía `existsAfter`/`getAfter`, bloqueando la fabricación de eventos administrativos.
- **Cierre de subastas y bloqueo de estados terminales**: Se bloquea toda puja cuando `request.time >= endsAt`, se impide reactivar estados terminales (`ended_sold`, `ended_no_sale`, `rejected`, `cancelled`), se reconcilia `reserveMet` al cerrar, y la interfaz muestra las subastas vencidas como finalizadas incluso antes de persistir el cierre.
- **Privacidad e inmutabilidad de fotografías (`/auctionMedia`)**: Cada foto requiere `auctionId` inmutable, impide actualizaciones (`update: false`), mantiene lectura pública solo para subastas publicadas (`active`, `ended_sold`, `ended_no_sale`) y restringe al propietario/administrador las fotos de borradores o anuncios pendientes/rechazados.

## PoC Verification

### 1. Intento de falseo de `reserveMet` y cierre indebido
- **Vector**: Un pujador envía una transacción de puja de `21.000 €` sobre una subasta con `reservePrice: 25.000 €` estableciendo `reserveMet: true`; posteriormente un administrador intenta enviar `updateDoc` con `{ reserveMet: true }`.
- **Verificación en reglas (`firestore.rules`)**:
  - Acción 2 (`auctions/{auctionId}`): `incoming().reserveMet == computeExpectedReserveMet(auctionId, existing().hasReserve, incoming().currentBid)` evalúa `true == false` -> `PERMISSION_DENIED`.
  - Acción 1d (`auctions/{auctionId}`): `affectedKeys().hasOnly(['featured', 'promoted', 'updatedAt'])` rechaza cualquier escritura sobre `reserveMet` -> `PERMISSION_DENIED`.
  - Acción 3 (cierre vencido): `incoming().status == ((existing().bidCount > 0 && (!existing().hasReserve || incoming().reserveMet)) ? 'ended_sold' : 'ended_no_sale')` bloquea adjudicar `ended_sold` si la reserva no fue alcanzada -> `PERMISSION_DENIED`.

### 2. Intento de extensión anti-sniping fuera de ventana o con duración arbitraria
- **Vector**: Un cliente puja cuando falta 1 hora para el cierre (ventana configurada: 120 s) y solicita `endsAt + 120 s`, o puja faltando 60 s y solicita `endsAt + 60 s` en lugar de `+120 s`.
- **Verificación en reglas (`firestore.rules`)**:
  - `isValidBidEndsAt()` evalúa `existingEndsAt <= request.time + duration.value(windowSec, 's')`. Fuera de ventana exige `incomingEndsAt == existingEndsAt`; dentro de ventana exige `incomingEndsAt == existingEndsAt + duration.value(extSec, 's')`. Ambos vectores reciben `PERMISSION_DENIED`.

### 3. Intento de escalada desde administrador delegado y suplantación de auditoría/notificaciones
- **Vector**: Un administrador delegado intenta escribir `/admins/bidder1` o suspender a `stuntmanparts@gmail.com`; un usuario intenta enviar una notificación `outbid` a un tercero que no era el líder previo o crear un log con `actorRole: 'admin'`.
- **Verificación en reglas (`firestore.rules`)**:
  - `/admins/{userId}` exige `isOwnerAdmin()` para `create` y `delete` -> `PERMISSION_DENIED` para delegados.
  - `/users/{userId}` exige `existing().email != 'stuntmanparts@gmail.com'` en actualizaciones administrativas -> `PERMISSION_DENIED`.
  - `/users/{userId}/notifications/{notificationId}` exige `get(...).data.highestBidderId == userId`, `bidCount + 1`, `updatedAt == request.time` e ID `outbid_${lastBidId}` -> `PERMISSION_DENIED`.
  - `/auditLogs/{logId}` exige `isAdmin()` si `actorRole == 'admin'` y vinculación atómica por ID determinista para usuarios -> `PERMISSION_DENIED`.

### 4. Intento de lectura de fotografías de subastas no publicadas
- **Vector**: Un visitante anónimo o pujador solicita `getDoc('/auctionMedia/media_pending_1')` asociada a una subasta en estado `pending_review`.
- **Verificación en reglas (`firestore.rules`)**:
  - `/auctionMedia/{mediaId}` solo concede lectura pública si `get(/auctions/$(existing().auctionId)).data.status in ['active', 'ended_sold', 'ended_no_sale']` -> `PERMISSION_DENIED`.
