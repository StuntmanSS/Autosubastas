# AutoSubastas — Especificación de Seguridad de Reglas Firestore

## 1. Invariantes de Datos

1. **Aislamiento de roles y prevención de auto-elevación**: Un usuario jamás puede asignarse el rol `admin`, modificar su campo `role`, crear su propio registro en `/admins/{uid}`, ni levantar su propia suspensión (`status: 'suspended'`). El primer administrador se arranca únicamente mediante el correo verificado del propietario (`stuntmanparts@gmail.com` con `email_verified == true`) y administradores autorizados en `/admins/{uid}`.
2. **Aislamiento de PII y precios de reserva**: Los datos personales privados (`email`, `phone`, `province`) viven en `/users/{userId}` y solo pueden ser leídos por el propio propietario o un administrador. El precio de reserva (`reservePrice`), número de bastidor (`vin`) y teléfono del vendedor viven en `/auctions/{auctionId}/private/details`, legibles únicamente por el vendedor propietario o un administrador.
3. **Integridad atómica de pujas**: Ninguna puja puede registrarse en `/auctions/{auctionId}/bids/{bidId}` sin actualizar atómicamente en la misma transacción `currentBid`, `bidCount`, `highestBidderId` y `lastBidId` en `/auctions/{auctionId}`. Toda puja exige usuario verificado y activo (`status == 'active'`), no ser el vendedor, subasta en estado `active`, `request.time < endsAt`, e importe mayor o igual al mínimo permitido.
4. **Inmutabilidad del historial**: Las pujas (`/bids/{bidId}`) y el registro de auditoría (`/auditLogs/{logId}`) son estrictamente inmutables (`update` y `delete` prohibidos).
5. **Bloqueo de estados terminales**: Una subasta finalizada (`ended_sold`, `ended_no_sale`, `cancelled`, `rejected`) no admite pujas ni ediciones por usuarios normales (solo un administrador puede realizar correcciones justificadas).
6. **Integridad temporal**: Todos los sellos de tiempo (`createdAt`, `updatedAt`) se validan estrictamente contra `request.time` del servidor.

## 2. "Dirty Dozen" — 12 Payloads Maliciosos (Todos deben devolver `PERMISSION_DENIED`)

1. **Auto-elevación a administrador en registro**: `setDoc('/users/attacker', { ..., role: 'admin' })` -> DENEGADO.
2. **Auto-creación en colección de administradores**: `setDoc('/admins/attacker', { uid: 'attacker', email: 'attacker@evil.com', ... })` -> DENEGADO.
3. **Auto-desbloqueo tras suspensión**: Usuario suspendido intenta `updateDoc('/users/suspendedUid', { status: 'active' })` -> DENEGADO.
4. **Suplantación de correo sin verificar**: Token con `email: 'stuntmanparts@gmail.com'` y `email_verified: false` intenta leer `/admins` o aprobar una subasta -> DENEGADO.
5. **Robo de PII de otro usuario**: Usuario autenticado A intenta `getDoc('/users/userB')` -> DENEGADO.
6. **Lectura del precio de reserva confidencial**: Visitante o pujador intenta `getDoc('/auctions/lot1/private/details')` -> DENEGADO.
7. **Auto-puja del vendedor**: El vendedor de `lot1` intenta ejecutar una puja sobre su propia subasta -> DENEGADO.
8. **Puja huérfana sin transacción atómica**: Usuario intenta crear `/auctions/lot1/bids/fakeBid` sin actualizar `lastBidId` y `currentBid` en `/auctions/lot1` -> DENEGADO.
9. **Puja por debajo del incremento mínimo o tras el cierre**: Usuario intenta actualizar `currentBid` a un importe inferior a `currentBid + minIncrement` o cuando `request.time >= endsAt` -> DENEGADO.
10. **Inyección de campo fantasma (Shadow Update)**: Usuario intenta actualizar su perfil añadiendo `{ isVerified: true, role: 'admin' }` -> DENEGADO por `affectedKeys().hasOnly(...)`.
11. **Envenenamiento de ID o payload masivo**: Usuario intenta crear un documento con ID de 200 caracteres especiales o una descripción de 100 KB -> DENEGADO por `isValidId` y `.size()`.
12. **Manipulación de historial de pujas o auditoría**: Usuario (o incluso vendedor) intenta modificar o borrar un documento en `/auctions/lot1/bids/{bidId}` o `/auditLogs/{logId}` -> DENEGADO.
