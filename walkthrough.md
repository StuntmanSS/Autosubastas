# Security Summary

Se han aplicado las correcciones de la segunda auditoría externa de AutoSubastas manteniendo íntegramente el plan gratuito **Firebase Spark** (sin Blaze, sin Cloud Functions, sin Firebase Storage y sin Gemini API):

1. **Jerarquía de administradores con verificación de cuenta activa (`isAdmin`)**: Un administrador delegado requiere correo verificado, existencia en `/admins/{uid}`, existencia en `/users/{uid}` y `status == 'active'`. Si el propietario suspende al delegado, pierde sus privilegios de forma inmediata y no puede auto-reactivarse ni suspender a otros administradores.
2. **Configuración global exclusiva del propietario (`/platformSettings/config`)**: Restringida estrictamente a `isOwnerAdmin()` en `firestore.rules`, `auctionService.ts` y `AdminPage.tsx` (modo solo lectura para delegados).
3. **Auditoría obligatoria y verificación bidireccional (`/auditLogs`)**: Todas las operaciones críticas (registro, publicación, puja, aprobación, rechazo, cancelación, suspensión/reactivación de usuario, cambios de configuración, concesión y revocación de administradores) exigen en la misma transacción o batch su registro en `/auditLogs` mediante `hasMatchingAfterAuditLog()`, y las reglas de `/auditLogs` comprueban el cambio real comparando el estado anterior y el posterior.
4. **Creación protegida de fotografías y correspondencia MIME (`/auctionMedia`)**: Solo se permiten altas antes de existir la subasta o mientras está en `pending_review` (por su vendedor), bloqueando altas en `active`, `ended_sold`, `ended_no_sale`, `rejected` y `cancelled`. `isMatchingDataUrlMime()` fuerza correspondencia exacta entre `data:image/(jpeg|png|webp);base64,...` y `mimeType`.
5. **Cierre verificado por `request.time` y bloqueo de estados terminales**: Se impide cerrar antes de `endsAt`, adjudicar sin pujas o sin reserva alcanzada, reactivar estados terminales o producir adjudicaciones contradictorias en cierres concurrentes.
6. **Reproducibilidad de pruebas**: Se ha incorporado `firebase-tools` en `devDependencies` de `package.json` junto con `@firebase/rules-unit-testing` y `vitest`.

## PoC Verification

### 1. Suspensión inmediata de administrador delegado
- **Vector**: El propietario suspende `delegatedAdmin` (`status: 'suspended'`); a continuación `delegatedAdmin` intenta leer `/users/seller1`, leer `/auctions/lot_active/private/details`, aprobar `lot_pending` o auto-reactivarse.
- **Resultado en reglas**: `isAdmin()` comprueba `get(/users/$(uid)).data.status == 'active'` -> evalúa `false` inmediatamente; todas las operaciones devuelven `PERMISSION_DENIED`.

### 2. Intento de modificación de `/platformSettings/config` por administrador delegado
- **Vector**: `delegatedAdmin` activo intenta modificar `requireAdminApproval`, `antiSnipingWindowSeconds` o `commissionsEnabled` en `/platformSettings/config` con un batch incluyendo auditoría.
- **Resultado en reglas**: `/platformSettings/config` exige `isOwnerAdmin()` -> `PERMISSION_DENIED`.

### 3. Operaciones críticas sin auditoría o registros administrativos fabricados
- **Vector**: Un usuario intenta registrarse, publicar o pujar sin crear el documento en `/auditLogs`; o un administrador intenta aprobar/cancelar/conceder/revocar sin auditoría, o crear un log `auction_approve` / `settings_updated` sin cambiar el documento objetivo.
- **Resultado en reglas**: `hasMatchingAfterAuditLog()` rechaza la operación principal sin log, y las reglas de `/auditLogs` rechazan cualquier log que no demuestre el cambio exacto entre `get`/`exists` y `getAfter`/`existsAfter` -> `PERMISSION_DENIED`.

### 4. Fotografía en subasta activa/finalizada y MIME incompatible
- **Vector**: Un vendedor intenta crear un documento en `/auctionMedia` apuntando a `lot_active` o `lot_sold`, o sube `data:image/jpeg;base64,...` declarando `mimeType: 'image/png'`.
- **Resultado en reglas**: La regla de `create` exige `!exists(/auctions/$(auctionId))` o `status == 'pending_review'` y `isMatchingDataUrlMime()` exige coincidencia exacta -> `PERMISSION_DENIED`.
