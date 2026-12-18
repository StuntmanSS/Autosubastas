# Security Summary

Resumen consolidado tras la cuarta ronda de auditoría de AutoSubastas, manteniendo íntegramente el plan gratuito **Firebase Spark** (sin Blaze, sin Cloud Functions, sin Firebase Storage y sin servicios de pago):

| Área | Estado definitivo en reglas y aplicación |
| :--- | :--- |
| **Aislamiento real de `/demoAuctions` (Producción vs Desarrollo)** | En producción (`firestore.rules`), `/demoAuctions/{demoId}` y todas sus subcolecciones tienen `allow read, write: if false;` incondicional: ningún usuario ni administrador (incluido el propietario) puede leer, crear, modificar o eliminar documentos demo. Eliminado `demoModeEnabled` de `/platformSettings/config`. El catálogo demo solo existe en un segundo proyecto Firebase Spark independiente de desarrollo desplegado con `firestore.dev.rules` (`firebase.dev.json` + `VITE_FIREBASE_DEV_*`). |
| **Bloqueo de vehículos ficticios en colecciones reales** | `/auctions` exige vendedor real autenticado y URLs `https://` o `media://` (sin `house_autosubastas`, sin `demo_catalog_dev`, sin `/src/assets/images/...`). Pujas y notificaciones bloquean en servidor cualquier subasta con `sellerId in ['house_autosubastas', 'demo_catalog_dev']`. |
| **Inmutabilidad de fotografías (`/auctionMedia`)** | `create` y `delete` permitidos únicamente al vendedor propietario verificado y activo antes de crear la subasta o en `draft`. `update` siempre `false`. Prohibido crear, editar o borrar fotografías en `pending_review`, `active`, `ended_sold`, `ended_no_sale`, `rejected` y `cancelled` para todos los roles (incluidos administradores). |
| **Jerarquía de administradores y configuración global** | `isAdmin()` exige para delegados correo verificado, registro en `/admins/{uid}`, cuenta en `/users/{uid}` y `status == 'active'`. `/platformSettings/config` es editable solo por `isOwnerAdmin()` con auditoría vinculada y rechaza cualquier campo no autorizado (`hasOnly`). |
| **Inmutabilidad de anuncios, reservas, anti-sniping y auditoría** | Ciclo `draft -> pending_review -> active` con `/snapshots/approved` inmutable, reserva automática verificada contra `/private/details`, anti-sniping exacto por `request.time` y auditoría bidireccional en `/auditLogs`. |

## PoC Verification

### 1. Denegación incondicional de `/demoAuctions` en producción (incluyendo al propietario)
- **Vector**: Un visitante anónimo, un usuario verificado, un administrador delegado y el administrador propietario intentan `get`, `list`, `create`, `update` o `delete` sobre `/demoAuctions/{demoId}` contra las reglas de producción (`firestore.rules`).
- **Resultado en `firestore.rules`**: `match /demoAuctions/{demoId} { allow read, write: if false; match /{subcollection=**} { allow read, write: if false; } }` -> `PERMISSION_DENIED` en todas las operaciones y roles sin excepción.

### 2. Imposibilidad de activar `demoModeEnabled` en producción
- **Vector**: El administrador propietario intenta escribir `demoModeEnabled: true` (o `false`) en `/platformSettings/config` mediante un batch con registro de auditoría `settings_updated`.
- **Resultado en `firestore.rules`**: `isValidPlatformSettings()` utiliza `data.keys().hasOnly([...])` sin `demoModeEnabled` -> `PERMISSION_DENIED`.

### 3. Separación real en dos proyectos Firebase Spark independientes
- **Vector**: En un proyecto Firebase Spark independiente de desarrollo configurado con `firestore.dev.rules` y `VITE_FIREBASE_DEV_*` (con `projectId` distinto al de producción), el propietario crea/edita/borra documentos válidos en `/demoAuctions` y los visitantes los leen, mientras `/demoAuctions/*/bids` y `/demoAuctions/*/private` siguen bloqueados (`false`). En builds de producción (`import.meta.env.PROD`), `resolveFirebaseRuntimeSelection()` ignora siempre `VITE_FIREBASE_DEV_*` y conecta exclusivamente al proyecto de producción.
