/**
 * Queries the app can do without, for fields a server may not have yet.
 *
 * Such a server refuses the whole query with HTTP 400, which Apollo reports as
 * a network error: the retry link would send it five times and the global
 * handler would show a toast. For an operation listed here that answer is final
 * and stays with the screen that asked. Any other failure is treated as usual.
 */
export const optionalOperations = ["BridgeKycRejectionReasons"]

export const isFieldMissingOnServer = (operationName: string, error: unknown): boolean =>
  optionalOperations.includes(operationName) &&
  (error as { statusCode?: number } | undefined)?.statusCode === 400
