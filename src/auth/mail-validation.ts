export const mailPauseSeconds = 60

export function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

/** The API counts Unicode code points for the minimum, UTF-16 units for maximum. */
export function passwordValidation(password: string): string | undefined {
  if ([...password].length < 15) return 'Use at least 15 characters.'
  if (password.length > 1024) return 'Use no more than 1024 UTF-16 code units.'
}

export function retryAfterSeconds(value?: string) {
  if (!value) return null
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000)
  return Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : null
}
