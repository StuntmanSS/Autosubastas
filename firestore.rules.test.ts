/**
 * Especificación de pruebas de seguridad para firestore.rules (Dirty Dozen).
 * Ejecutar con Firebase Emulator Suite (@firebase/rules-unit-testing) cuando el
 * entorno local disponga del emulador de Firestore.
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  actor: 'visitor' | 'user' | 'suspendedUser' | 'unverifiedAdminSpoof' | 'seller';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Bloquea auto-asignación de role admin al crear cuenta',
    actor: 'user',
    operation: 'create',
    path: '/users/user_1',
    payload: {
      uid: 'user_1',
      email: 'user1@example.com',
      displayName: 'Usuario Prueba',
      role: 'admin',
      accountType: 'standard',
      status: 'active',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Bloquea escritura directa en /admins por usuario no administrador',
    actor: 'user',
    operation: 'create',
    path: '/admins/user_1',
    payload: {
      uid: 'user_1',
      email: 'user1@example.com',
      grantedBy: 'user_1',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Bloquea reactivación propia de cuenta suspendida',
    actor: 'suspendedUser',
    operation: 'update',
    path: '/users/suspended_1',
    payload: { status: 'active' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Bloquea suplantación de administrador sin email_verified',
    actor: 'unverifiedAdminSpoof',
    operation: 'update',
    path: '/platformSettings/config',
    payload: { commissionsEnabled: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Bloquea lectura de PII de otro usuario en /users/{otherUid}',
    actor: 'user',
    operation: 'get',
    path: '/users/other_user_2',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Bloquea lectura del precio de reserva privado por visitante o pujador',
    actor: 'user',
    operation: 'get',
    path: '/auctions/lot_1/private/details',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Bloquea auto-puja del vendedor sobre su propio vehículo',
    actor: 'seller',
    operation: 'update',
    path: '/auctions/lot_1',
    payload: { currentBid: 55000, bidCount: 2, highestBidderId: 'seller_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Bloquea creación de puja huérfana sin actualización atómica de subasta',
    actor: 'user',
    operation: 'create',
    path: '/auctions/lot_1/bids/orphan_bid_1',
    payload: {
      id: 'orphan_bid_1',
      auctionId: 'lot_1',
      bidderId: 'user_1',
      bidderName: 'Usuario Prueba',
      amount: 60000,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Bloquea puja inferior al incremento mínimo establecido',
    actor: 'user',
    operation: 'update',
    path: '/auctions/lot_1',
    payload: { currentBid: 50001, bidCount: 2, highestBidderId: 'user_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Bloquea Shadow Update con campos fantasma en perfil de usuario',
    actor: 'user',
    operation: 'update',
    path: '/users/user_1',
    payload: { displayName: 'Nuevo Nombre', isAdmin: true, role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Bloquea envenenamiento de ID de documento o texto sobredimensionado',
    actor: 'user',
    operation: 'create',
    path: '/auctions/invalid$id$with$special$chars',
    payload: { title: 'A'.repeat(2000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Bloquea alteración o borrado de pujas y registros de auditoría',
    actor: 'seller',
    operation: 'delete',
    path: '/auctions/lot_1/bids/bid_1',
    expected: 'PERMISSION_DENIED',
  },
];
