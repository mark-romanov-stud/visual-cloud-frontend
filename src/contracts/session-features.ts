export const avatarColors = ['violet', 'mint', 'blue', 'amber', 'rose', 'gray'] as const
export type AvatarColor = (typeof avatarColors)[number]

export interface ProfileFields {
  display_name?: string
  avatar_color?: AvatarColor
}

export interface SessionFeatures {
  workflowManagement: boolean
  profileEditing: boolean
  cancellation: boolean
  history: boolean
}

/** Missing or malformed optional capabilities stay disabled on legacy servers. */
export function decodeSessionFeatures(value: Record<string, unknown>): SessionFeatures {
  return {
    workflowManagement: value.workflow_management === true,
    profileEditing: value.profile_editing === true,
    cancellation: value.cancellation === true,
    history: value.history === true,
  }
}

/** Optional fields are not synthesized; omitted or null fields reset to the defaults. */
export function decodeProfileFields(value: Record<string, unknown>): ProfileFields {
  const displayName = value.display_name
  const avatarColor = avatarColors.find(color => color === value.avatar_color)
  return {
    ...(typeof displayName === 'string' && displayName.trim() && displayName.length <= 40 &&
      !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(displayName) ? { display_name: displayName } : {}),
    ...(avatarColor ? { avatar_color: avatarColor } : {}),
  }
}
