/**
 * An error whose code maps to a translated message in the UI (renderer i18n key `errors.<code>`).
 */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly params?: Record<string, string | number>
  ) {
    super(code)
    this.name = 'AppError'
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError
}
