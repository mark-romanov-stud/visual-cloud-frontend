import { useThemeMode } from '../shared/ui/theme-mode'
import { profileView } from './model'
import type { ProfileFields } from '../contracts/session-features'

export function ProfileAvatar({ user, className = 'avatar' }: {
  user: ProfileFields & { username: string }; className?: string
}) {
  const { mode } = useThemeMode()
  const view = profileView(user, mode)
  return <span aria-hidden="true" className={className}
    style={{ backgroundColor: view.background, color: view.foreground }}>{view.initial}</span>
}
