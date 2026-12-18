# AutoSubastas — Especificación de Seguridad de Reglas Firestore

## 1. Invariantes de Datos y Seguridad

1. **Jerarquía de administradores con comprobación de cuenta activa**:
   - `isOwnerAdmin()`: únicamente el propietario identificado por `request.auth.token.email == 'stuntmanparts@gmail.com'` con `email_verified == true`.
   - `isAdmin()`: `isOwnerAdmin()` o administrador delegado que cumpla simultáneamente `email_verified == true`, `exists(/admins/{uid})`, `exists(/users/{uid})` y `get(/users/{uid}).data.status == 'active'`.
   - Si el propietario suspende a un administrador delegado (`status: 'suspended'`), este pierde inmediatamente todos sus privilegios administrativos y no puede auto-reactivarse.
   - Los administradores delegados solo pueden gestionar cuentas de usuarios estándar (no al propietario ni a otros administradores delegados) y jamás pueden conceder o revocar registros en `/admins/{userId}`.
2. **Configuración global exclusiva del propietario (`/platformSettings/config`)**:
   - `create` y `update` en `/platformSettings/config` requieren estrictamente `isOwnerAdmin()` y un registro atómico obligatorio en `/auditLogs/{lastAuditLogId}`. Los administradores delegados reciben `PERMISSION_DENIED` sobre cualquier parámetro global.
3. **Inmutabilidad completa del ciclo de vida de los anuncios**:
   - `draft` (borrador): únicamente visible para el vendedor y administración; el vendedor puede editar datos del vehículo, estado mecánico, ITV, condiciones de recogida, vídeo de YouTube, fotografías y reserva privada.
   - `pending_review` (pendiente de revisión): el anuncio, sus detalles privados (`/private/details`) y sus medios (`/auctionMedia`) quedan completamente congelados. Para pasar a revisión se exige obligatoriamente `sellerDeclarationAccepted == true`, `sellerDeclarationUserId == sellerId`, `sellerDeclarationAt == request.time` y auditoría `log_sub_${auctionId}`.
   - `active` (aprobado y activo): totalmente inmutable respecto a los datos del vehículo, estado, ITV, recogida, reserva, fotografías y vídeo — incluso para administradores. Solo se permiten operaciones propias de la subasta (pujas atómicas, anti-sniping, cierre por vencimiento, cancelación justificada y marca destacado/promocionado).
   - **Instantánea de aprobación inmutable (`/auctions/{auctionId}/snapshots/approved`)**: creada atómicamente durante la aprobación (`pending_review -> active`) o publicación directa, verificada campo a campo contra el documento del anuncio mediante `snapshotMatchesAuction()`. Las operaciones `update` y `delete` están siempre prohibidas (`false`).
   - `rejected` (rechazado): estado terminal inmutable que conserva el historial. El vendedor puede presentar una nueva versión (`version == prev.version + 1`, `previousVersionId == rejectedId`) verificada por `isValidVersionLink()`.
4. **Estado estructurado del vehículo y vídeo de YouTube**:
   - Campos enumerados obligatorios validados en servidor: `itvStatus`, `mechanicalStatus`, `engineStartStatus`, `drivableStatus`, `pickupCondition`, `conditionNotes` (<= 2000 caracteres) y declaración de veracidad.
   - `youtubeVideoId`: opcional, validado mediante `^[a-zA-Z0-9_-]{11}$` (o cadena vacía). Se rechazan etiquetas HTML, `<iframe>`, scripts y dominios ajenos a YouTube. No se almacenan archivos de vídeo en Firestore.
5. **Auditoría obligatoria y vinculación bidireccional (`/auditLogs`)**:
   - Las operaciones críticas exigen en la misma transacción o batch su registro en `/auditLogs` mediante `hasMatchingAfterAuditLog(...)`, y `/auditLogs` comprueba a su vez el cambio real comparando estado anterior (`get`/`exists`) y posterior (`getAfter`/`existsAfter`):
     - Registro de usuario: `log_reg_${uid}`
     - Publicación de subasta (directa o `draft -> pending_review`/`active`): `log_sub_${auctionId}`
     - Puja atómica: `log_bid_${lastBidId}`
     - Aprobación (`pending_review -> active`): `log_approve_${auctionId}`
     - Rechazo (`pending_review -> rejected`): `log_reject_${auctionId}`
     - Cancelación (`active -> cancelled`): `log_cancel_${auctionId}`
     - Suspensión / reactivación / actualización de usuario: `log_usr_*` vinculado a `lastAdminAuditLogId`
     - Configuración global: `log_cfg_*` vinculado a `lastAuditLogId`
     - Concesión de admin: `log_adm_grant_*` vinculado a `auditLogId` en `/admins/{uid}`
     - Revocación de admin: `rev_${existing.auditLogId}` verificando `exists(/admins/{uid}) && !existsAfter(/admins/{uid})`
6. **Reserva automática (`reserveMet`) y anti-sniping exacto**:
   - `computeExpectedReserveMet` verifica `reserveMet` contra `/auctions/{id}/private/details` dentro de la transacción atómica de puja y en el cierre.
   - `isValidBidEndsAt` valida la extensión anti-sniping exacta basada exclusivamente en `request.time` y los límites unificados (`<= 600 s` ventana, `<= 180 s` extensión).
7. **Protección de fotografías y correspondencia MIME (`/auctionMedia`)**:
   - Creación y borrado permitidos únicamente mientras la subasta no existe todavía o permanece en estado `draft` perteneciente al vendedor.
   - Bloqueados en `pending_review`, `active`, `ended_sold`, `ended_no_sale`, `rejected` y `cancelled`.
   - `isMatchingDataUrlMime()` garantiza correspondencia exacta entre `data:image/(jpeg|png|webp);base64,...` y `mimeType`.
   - Documentos inmutables (`update: false`) y lectura pública únicamente para subastas publicadas (`active`, `ended_sold`, `ended_no_sale`).
8. **Cierre de subastas bajo demanda (Spark) y estados terminales**:
   - Validación absoluta por `request.time >= existing().endsAt`, bloqueo de adjudicación sin pujas o sin reserva alcanzada, bloqueo total de reactivación de estados terminales y seguridad frente a cierres concurrentes.
