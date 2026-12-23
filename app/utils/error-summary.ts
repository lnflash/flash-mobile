import { isAxiosError } from "axios"

/**
 * One line about an error that is safe to log. Printing the error itself also
 * prints everything attached to it, and an axios error carries its request:
 * the email address, the login code and the auth token.
 */
export const errorSummary = (err: unknown): string => {
  if (!(err instanceof Error)) return "unknown error"
  const status = isAxiosError(err) ? err.response?.status : undefined
  return status ? `${err.name} ${status}` : err.name
}
