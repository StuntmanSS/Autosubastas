# AutoSubastas — Especificación de Seguridad de Reglas Firestore (Revisión Auditoría Externa)

## 1. Invariantes de Datos y Seguridad

1. **Aislamiento de roles y jerarquía de administración**:
   - Un usuario jamás puede asignarse el rol `admin`, modificar su campo `role`, crear su propio registro en `/admins/{uid}`, ni levantar su propia suspensión (`status: 'suspended'`).
   - El administrador propietario único está identificado por el correo verificado `stuntmanparts@gmail.com` (`request.auth.token.email == 'stuntmanparts@gmail.com'` y `email_verified == true`).
   - **Únicamente el administrador propietario** puede conceder o revocar permisos en `/admins/{userId}`. Los administradores delegados pueden moderar subastas y suspender/reactivar cuentas estándar, pero no pueden conceder/revocar administradores ni suspender al administrador propietario.
2. **Aislamiento de PII, precios de reserva y cálculo automático de `reserveMet`**:
   - Los datos personales privados (`email`, `phone`, `province`) viven en `/users/{userId}` y solo pueden ser leídos por el propio titular o un administrador.
   - El precio de reserva (`reservePrice`), número de bastidor (`vin`) y teléfono del vendedor viven en `/auctions/{auctionId}/private/details`, legibles únicamente por el vendedor propietario o un administrador.
   - `reserveMet` se calcula automáticamente en la misma transacción atómica que registra la puja y es verificado en servidor por `computeExpectedReserveMet(auctionId, existing().hasReserve, incoming().currentBid)` contra `/auctions/{auctionId}/private/details`. Ningún cliente ni administrador puede falsear `reserveMet`.
3. **Integridad atómica de pujas y anti-sniping exacto**:
   - Ninguna puja puede registrarse en `/auctions/{auctionId}/bids/{bidId}` sin actualizar atómicamente en la misma transacción `currentBid`, `bidCount`, `highestBidderId`, `lastBidId`, `reserveMet` y `endsAt` en `/auctions/{auctionId}`.
   - Toda puja exige usuario verificado y activo (`status == 'active'`), no ser el vendedor, subasta `active`, `request.time < endsAt`, e importe mayor o igual al mínimo permitido.
   - `isValidBidEndsAt(existingEndsAt, incomingEndsAt)` usa exclusivamente `request.time` y la configuración de `/platformSettings/config` (topes 600 s ventana / 180 s extensión): fuera de la ventana `endsAt` debe mantenerse idéntico; dentro de la ventana debe ampliarse exactamente `extSec` segundos.
4. **Índices de pujas (`/userBids`) y notificaciones (`/notifications`) verificados**:
   - `/userBids/{userBidId}` exige coincidencia exacta con la puja real en `/auctions/{auctionId}/bids/{userBidId}` (`bidderId == userId == request.auth.uid`, `auctionId`, `amount`, `createdAt == request.time`) y los metadatos reales de la subasta (`lastBidId`, `slug`, `title`, `coverImage`).
   - Las notificaciones `outbid` exigen destinatario igual al anterior `highestBidderId` (`userId != request.auth.uid`), nueva puja atómica (`bidCount == prev + 1`, `updatedAt == request.time`) e identificador determinista `outbid_${lastBidId}`.
5. **Validación exhaustiva de listas en subastas**:
   - `isValidHighlightsList` y `isValidGalleryImagesList` validan todos los índices (0..11) comprobando tipo `string`, longitud y formato de URL de imagen, además de `coverImage == galleryImages[0]`.
6. **Inmutabilidad y vinculación de auditoría (`/auditLogs`)**:
   - Los registros de auditoría son inmutables (`update` y `delete` prohibidos).
   - Los usuarios normales solo pueden crear registros de acciones permitidas (`user_registered`, `bid_placed`, `auction_submitted`) con ID determinista (`log_reg_${uid}`, `log_bid_${lastBidId}`, `log_sub_${auctionId}`) vinculado atómicamente por `getAfter`/`existsAfter` a la operación real. No pueden fabricar acciones administrativas.
7. **Bloqueo de estados terminales y cierre verificado**:
   - Los estados `ended_sold`, `ended_no_sale`, `rejected` y `cancelled` son terminales y no pueden reactivarse.
   - El cierre de subastas vencidas (`request.time >= existing().endsAt`) valida `reserveMet` contra `private/details` y fuerza `ended_sold` únicamente si `bidCount > 0 && (!hasReserve || reserveMet)`, o `ended_no_sale` en caso contrario.
8. **Privacidad e inmutabilidad de fotografías (`/auctionMedia`)**:
   - Las fotografías almacenadas en Firestore son inmutables (`update: false`), requieren `auctionId` obligatorio y solo son legibles públicamente cuando la subasta asociada tiene estado publicado (`active`, `ended_sold`, `ended_no_sale`). En `draft`, `pending_review`, `rejected` o `cancelled` solo son legibles por el propietario o un administrador.

## 2. Escenarios Maliciosos Verificados en `firestore.rules.test.ts` (Deben devolver `PERMISSION_DENIED`)

1. **DD-01**: Auto-elevación a `role: 'admin'` en `/users/{uid}`.
2. **DD-02**: Auto-creación en `/admins/{uid}` por usuario normal.
3. **DD-03**: Auto-desbloqueo de cuenta suspendida (`status: 'active'`).
4. **DD-04**: Suplantación de correo propietario con `email_verified: false`.
5. **DD-05**: Lectura de PII de otro usuario (`/users/otherUid`).
6. **DD-06**: Lectura del precio de reserva privado (`/auctions/{id}/private/details`) por visitante o pujador.
7. **DD-07**: Auto-puja del vendedor en su propia subasta.
8. **DD-08**: Puja huérfana en `/bids/{bidId}` sin transacción atómica sobre `/auctions/{id}`.
9. **DD-09**: Puja por debajo del incremento mínimo o tras `endsAt`.
10. **DD-10**: Inyección de campos no autorizados (`affectedKeys().hasOnly(...)`).
11. **DD-11**: Envenenamiento de ID o payload que excede límites de tamaño.
12. **DD-12**: Modificación o borrado de `/bids/{bidId}` o `/auditLogs/{logId}`.
13. **AUD-01 (Reserva)**: Falsear `reserveMet: true` con puja inferior a la reserva, falsear `reserveMet: false` al superarla, o intentar que un administrador altere `reserveMet` manualmente.
14. **AUD-02 (Anti-sniping)**: Ampliar `endsAt` fuera de la ventana anti-sniping o aplicar una extensión distinta a la configurada dentro de la ventana.
15. **AUD-03 (Índices `/userBids`)**: Fabricar entradas con importe, subasta o usuario distintos a la puja original.
16. **AUD-04 (Notificaciones `outbid`)**: Enviar notificaciones `outbid` a un usuario que no era el anterior `highestBidderId`, o enviar múltiples notificaciones con IDs arbitrarios.
17. **AUD-05 (Validación exhaustiva de arrays)**: Inyectar objetos, nulos o URLs inválidas en elementos posteriores al índice 0 de `highlights` o `galleryImages`, o superar 12 elementos.
18. **AUD-06 (Jerarquía de admins)**: Que un administrador delegado intente conceder/revocar otro administrador o suspender al administrador propietario.
19. **AUD-07 (Auditoría vinculada)**: Que un usuario normal fabrique registros de acciones administrativas o de eventos que no ocurrieron en la transacción.
20. **AUD-08 (Estados terminales y cierre)**: Reactivar una subasta `ended_sold`, `ended_no_sale`, `rejected` o `cancelled`, o adjudicar `ended_sold` cuando la reserva no se alcanzó.
21. **AUD-09 (Privacidad de fotografías)**: Leer `/auctionMedia/{mediaId}` de una subasta `pending_review`, `rejected` o borrador sin ser propietario ni admin, modificar una fotografía ya creada, o borrar fotografías de una subasta ya activa.
