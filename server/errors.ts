export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'PAYLOAD_TOO_LARGE'
  | 'AUTH_MISSING'
  | 'AUTH_INVALID'
  | 'AUTH_REVOKED'
  | 'AUTH_USER_DISABLED'
  | 'EMAIL_NOT_VERIFIED'
  | 'APP_CHECK_FAILED'
  | 'FORBIDDEN'
  | 'ACCOUNT_SUSPENDED_OR_INVALID'
  | 'ADMIN_REQUIRED'
  | 'NOT_FOUND'
  | 'AUCTION_ALREADY_EXISTS'
  | 'PRIVATE_DETAILS_ALREADY_EXISTS'
  | 'INVALID_STATE_TRANSITION'
  | 'AUDIT_LOG_ALREADY_EXISTS'
  | 'SNAPSHOT_ALREADY_EXISTS'
  | 'NOTIFICATION_ALREADY_EXISTS'
  | 'CONCURRENT_MODIFICATION'
  | 'IDEMPOTENCY_KEY_CONFLICT'
  | 'RATE_LIMITED'
  | 'CONCURRENCY_LIMIT_EXCEEDED'
  | 'TRANSACTION_ABORTED'
  | 'SERVICE_UNAVAILABLE'
  | 'GATEWAY_TIMEOUT'
  | 'INTERNAL_ERROR';

export interface HttpErrorOptions {
  statusCode: number;
  code: ApiErrorCode;
  message: string;
  retryable?: boolean;
  retryAfterSeconds?: number;
  details?: Record<string, unknown>;
}

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode;
  public readonly retryable: boolean;
  public readonly retryAfterSeconds?: number;
  public readonly details?: Record<string, unknown>;

  constructor(options: HttpErrorOptions) {
    super(options.message);
    this.name = 'HttpError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.retryable = Boolean(options.retryable);
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.details = options.details;
  }

  toResponseBody(): Record<string, unknown> {
    const body: Record<string, unknown> = {
      error: this.message,
      code: this.code,
      retryable: this.retryable,
    };
    if (this.details && Object.keys(this.details).length > 0) {
      body.details = this.details;
    }
    return body;
  }
}

export function isHttpError(err: unknown): err is HttpError {
  return err instanceof HttpError;
}

function extractGrpcCode(err: unknown): number | string | null {
  if (!err || typeof err !== 'object') return null;
  const record = err as Record<string, unknown>;
  if (typeof record.code === 'number' || typeof record.code === 'string') {
    return record.code;
  }
  return null;
}

export function mapUnknownErrorToHttpError(err: unknown): HttpError {
  if (isHttpError(err)) {
    return err;
  }

  const code = extractGrpcCode(err);
  const rawMessage = err instanceof Error ? err.message : '';

  // gRPC 10 = ABORTED (contención agotada tras los reintentos de runTransaction)
  if (code === 10 || code === 'aborted' || code === 'ABORTED' || /\b10 ABORTED\b/i.test(rawMessage)) {
    return new HttpError({
      statusCode: 503,
      code: 'TRANSACTION_ABORTED',
      message:
        'La operación encontró demasiada contención concurrente y no pudo completarse. Puedes reintentar de forma segura.',
      retryable: true,
      retryAfterSeconds: 1,
    });
  }

  // gRPC 4 = DEADLINE_EXCEEDED
  if (
    code === 4 ||
    code === 'deadline-exceeded' ||
    code === 'DEADLINE_EXCEEDED' ||
    /\b4 DEADLINE_EXCEEDED\b/i.test(rawMessage)
  ) {
    return new HttpError({
      statusCode: 504,
      code: 'GATEWAY_TIMEOUT',
      message:
        'La operación superó el tiempo máximo de espera del servidor. Reintenta con la misma operación.',
      retryable: true,
      retryAfterSeconds: 2,
    });
  }

  // gRPC 14 = UNAVAILABLE / gRPC 8 = RESOURCE_EXHAUSTED
  if (
    code === 14 ||
    code === 8 ||
    code === 'unavailable' ||
    code === 'resource-exhausted' ||
    code === 'UNAVAILABLE' ||
    code === 'RESOURCE_EXHAUSTED'
  ) {
    return new HttpError({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'El servicio de base de datos no está disponible temporalmente. Reintenta en unos segundos.',
      retryable: true,
      retryAfterSeconds: 2,
    });
  }

  // gRPC 6 = ALREADY_EXISTS
  if (code === 6 || code === 'already-exists' || code === 'ALREADY_EXISTS') {
    return new HttpError({
      statusCode: 409,
      code: 'AUCTION_ALREADY_EXISTS',
      message: 'El documento ya existe y no puede crearse de nuevo.',
      retryable: false,
    });
  }

  // gRPC 9 = FAILED_PRECONDITION
  if (code === 9 || code === 'failed-precondition' || code === 'FAILED_PRECONDITION') {
    return new HttpError({
      statusCode: 409,
      code: 'INVALID_STATE_TRANSITION',
      message: 'La operación no cumple las precondiciones actuales del documento.',
      retryable: false,
    });
  }

  // Error de sintaxis JSON de express.json()
  if (
    err instanceof SyntaxError &&
    typeof (err as unknown as Record<string, unknown>).status === 'number' &&
    (err as unknown as Record<string, unknown>).status === 400
  ) {
    return new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'El cuerpo JSON de la petición no es válido.',
      retryable: false,
    });
  }

  // Payload demasiado grande de express.json()
  if (
    err &&
    typeof err === 'object' &&
    ((err as Record<string, unknown>).type === 'entity.too.large' ||
      (err as Record<string, unknown>).status === 413)
  ) {
    return new HttpError({
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'El tamaño de la petición supera el máximo permitido (100 KB).',
      retryable: false,
    });
  }

  return new HttpError({
    statusCode: 500,
    code: 'INTERNAL_ERROR',
    message: 'Error interno al procesar la operación solicitada.',
    retryable: false,
  });
}
