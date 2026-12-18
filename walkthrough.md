# Security Summary

Resumen consolidado de las correcciones de seguridad y lógica de AutoSubastas tras la tercera ronda de auditoría técnica, manteniendo íntegramente el plan gratuito **Firebase Spark** (sin Blaze, sin Cloud Functions, sin Firebase Storage y sin servicios de pago):

| Área | Estado actual en `firestore.rules` y aplicación |
| :--- | :--- |
| **Inmutabilidad de fotografías (`/auctionMedia`)** | `create` y `delete` permitidos únicamente al vendedor propietario verificado y activo cuando la subasta no existe aún o está en `draft`. `update` siempre prohibido (`false`). Eliminada la excepción `isAdmin()` en `delete` y eliminado el estado `rejected`: ni vendedores ni administradores pueden crear, modificar o borrar fotografías en `pending_review`, `active`, `ended_sold`, `ended_no_sale`, `rejected` o `cancelled`. |
| **Bloqueo de vehículos ficticios en producción** | Eliminada la ruta `house_autosubastas` y las rutas locales `/src/assets/images/...` de `/auctions`. El catálogo de demostración queda aislado en `/demoAuctions/{demoId}`, bloqueado en producción (`demoModeEnabled` ausente o `false` por defecto) y sin pujas ni datos privados (`bids` y `private` en `false`). Defensa en profundidad en `HomePage`, `AuctionDetailPage`, `AdminPage` y `auctionService` (bloqueado en builds de producción y sin pujas ni notificaciones reales). |
| **Jerarquía de administradores y configuración global** | `isAdmin()` exige para delegados correo verificado, existencia en `/admins/{uid}`, existencia en `/users/{uid}` y `status == 'active'`. `/platformSettings/config` es editable exclusivamente por `isOwnerAdmin()` con auditoría vinculada. |
| **Inmutabilidad de anuncios e instantáneas** | Ciclo `draft` (editable) -> `pending_review` (congelado) -> `active` (inmutable con `/snapshots/approved` obligatorio) -> estados terminales (`ended_sold`, `ended_no_sale`, `rejected`, `cancelled`). Reenvíos tras rechazo mediante nueva versión (`v2+`) conservando historial. |
| **Reserva automática, anti-sniping y auditoría** | Cálculo y validación atómica de `reserveMet` contra `/private/details`, extensión anti-sniping verificada con `request.time`, y auditoría bidireccional obligatoria en `/auditLogs`. |
| **Fotografías sin dependencias externas** | Firestore Spark (`/auctionMedia`) es el proveedor por defecto 100 % operativo. La integración opcional con Cloudinary Free Tier no añade dependencias npm, está desactivada por defecto y no es obligatoria. |
| **Limpieza de dependencias y artefactos** | Eliminadas referencias innecesarias de SDKs no utilizados (`package.json` y `metadata.json`), eliminado el archivo ZIP que se encontraba dentro de `public/` y añadido `*.zip` a `.gitignore`. |

## PoC Verification

### 1. Intento de borrado o alteración de fotografías en estados congelados / terminales (vendedor y administrador)
- **Vector**: Un vendedor, un administrador delegado o el administrador propietario intentan ejecutar `deleteDoc` o `updateDoc` o `setDoc` sobre `/auctionMedia/{mediaId}` vinculado a una subasta en `pending_review`, `active`, `ended_sold`, `ended_no_sale`, `rejected` o `cancelled`.
- **Validación en `firestore.rules`**:
  - `allow update: if false;` rechaza cualquier modificación en todos los estados.
  - `allow create` y `allow delete` exigen `ownerId == request.auth.uid` y `(!exists(/auctions/$(auctionId)) || (sellerId == request.auth.uid && status == 'draft'))`, sin excepción `isAdmin()` ni estado `rejected`.
- **Resultado esperado en reglas**: `PERMISSION_DENIED` en todos los estados congelados y terminales tanto para vendedor como para administradores; `ALLOW` únicamente al propietario cuando la subasta aún no existe o está en `draft`.

### 2. Intento de insertar vehículos ficticios en producción o pujar sobre catálogo de demostración
- **Vector A**: El propietario intenta insertar un anuncio ficticio con `sellerId: 'house_autosubastas'` o con `coverImage: '/src/assets/images/...'` en `/auctions/{id}`.
  - **Resultado en reglas**: `/auctions.create` exige `sellerId == request.auth.uid` y `isValidImageUrl()` solo admite `https://` o `media://` -> `PERMISSION_DENIED`.
- **Vector B**: El propietario intenta escribir en `/demoAuctions/{demoId}` con la configuración por defecto de producción (`demoModeEnabled` ausente o `false`).
  - **Resultado en reglas**: `isDemoModeEnabled()` evalúa `false` -> `PERMISSION_DENIED`.
- **Vector C**: Un usuario autenticado intenta registrar una puja en `/demoAuctions/{demoId}/bids/{bidId}` o sobre una subasta heredada con `sellerId == 'house_autosubastas'`, o emitir una notificación referenciándola.
  - **Resultado en reglas**: `/demoAuctions/*/bids` tiene `allow read, write: if false;`, y `/auctions.update`, `/auctions/*/bids.create` y `/users/*/notifications.create` exigen `sellerId != 'house_autosubastas'` -> `PERMISSION_DENIED`.

### 3. Modo de pruebas / desarrollo controlado para catálogo demo
- **Vector**: En un entorno de desarrollo/pruebas, `ownerAdmin` activa explícitamente `demoModeEnabled: true` en `/platformSettings/config` (con auditoría vinculada) y escribe un documento válido en `/demoAuctions/{demoId}`.
- **Resultado en reglas**: Lectura y escritura administrativa en `/demoAuctions/{demoId}` permitidas mientras `demoModeEnabled == true`, manteniendo `/demoAuctions/{demoId}/bids` y `/demoAuctions/{demoId}/private` cerrados permanentemente (`false`).

### 4. Estado honesto de verificación de pruebas
- Las pruebas automatizadas de reglas residen en `firestore.rules.test.ts` y requieren Firebase Firestore Emulator (`npm run test:rules`, que precisa Node.js 20+ y Java 21+ en el entorno de ejecución).
- La validación sintáctica y semántica estática de reglas (`npm run lint:rules`), los tests unitarios de Vitest (`src/lib/youtube.test.ts`), la verificación de tipos (`npm run lint`) y el compilado de producción (`npm run build`) se ejecutan directamente en Node.js; si el entorno de ejecución carece de Java (JRE/JDK), el emulador de Firestore no puede arrancarse y dicha limitación debe reportarse explícitamente sin dar la suite de emulador por aprobada.
