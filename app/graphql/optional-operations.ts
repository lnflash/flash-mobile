/**
 * Queries the app can do without, for fields a server may not have yet.
 *
 * Such a server refuses the whole query with HTTP 400, which Apollo reports as
 * a network error: the retry link would send it five times and the global
 * handler would show a toast. An operation listed here is sent once, and its
 * failure stays with the screen that asked.
 */
export const optionalOperations = ["BridgeKycRejectionReasons"]
