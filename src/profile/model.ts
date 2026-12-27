import type { AvatarColor, ProfileFields } from '../contracts/session-features'

export const avatarPalette = {
  violet: { light: ['#e3dcff', '#60489f'], dark: ['#403655', '#d7c6ff'] },
  mint: { light: ['#c6f5e2', '#106341'], dark: ['#193f34', '#80dfba'] },
  blue: { light: ['#d5e9ff', '#245287'], dark: ['#223d58', '#9fceff'] },
  amber: { light: ['#ffebce', '#88501c'], dark: ['#50381e', '#fac481'] },
  rose: { light: ['#ffdce5', '#8a3150'], dark: ['#512f3e', '#ffb2ca'] },
  gray: { light: ['#e4e6eb', '#41434b'], dark: ['#434348', '#f0f0f1'] },
} as const satisfies Record<AvatarColor, Record<'light' | 'dark', readonly [string, string]>>

export interface ProfileDraft {
  displayName: string | null
  avatarColor: AvatarColor | null
}
export type ProfileChanges = { display_name: string | null; avatar_color?: AvatarColor | null }
  | { display_name?: string | null; avatar_color: AvatarColor | null }

export function profileView(user: ProfileFields & { username: string }, theme: 'light' | 'dark') {
  const name = user.display_name ?? user.username
  const color = user.avatar_color ?? 'violet'
  const [background, foreground] = avatarPalette[color][theme]
  const initial = (Array.from(name.trim())[0] ?? 'V').toUpperCase()
  return { name, color, initial, background, foreground }
}
export function profileDraft(user: ProfileFields): ProfileDraft {
  return { displayName: user.display_name ?? null, avatarColor: user.avatar_color ?? null }
}
export function displayNameError(value: string | null): string | undefined {
  if (value === null) return undefined
  const name = value.trim()
  if (!name || name.length > 40 || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(name)) {
    return 'Enter a single-line name of up to 40 characters, or reset to the username.'
  }
}
export function profileChanges(base: ProfileDraft, draft: ProfileDraft): ProfileChanges | null {
  const name = draft.displayName?.trim() ?? null
  const color = draft.avatarColor
  if (name !== base.displayName) return { display_name: name, ...(color !== base.avatarColor ? { avatar_color: color } : {}) }
  return color !== base.avatarColor ? { avatar_color: color } : null
}
/** A read after an uncertain write confirms only the requested fields. */
export function profileMatches(user: ProfileFields, changes: ProfileChanges): boolean {
  return (changes.display_name === undefined || (user.display_name ?? null) === changes.display_name) &&
    (changes.avatar_color === undefined || (user.avatar_color ?? null) === changes.avatar_color)
}
/** Rebase untouched fields on the latest server session before an explicit retry. */
export function rebaseProfileDraft(user: ProfileFields, changes: ProfileChanges): ProfileDraft {
  return {
    displayName: changes.display_name === undefined ? user.display_name ?? null : changes.display_name,
    avatarColor: changes.avatar_color === undefined ? user.avatar_color ?? null : changes.avatar_color,
  }
}
