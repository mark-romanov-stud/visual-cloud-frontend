import type { ThemeMode } from '../shared/ui/theme-mode'

/** FVA-01: design foundations, shared by MUI and application CSS. Operation
 * hues are distinct from semantic status colors (e.g. transform != warning).
 * Decorative panel borders follow Figma; the stronger field borders preserve
 * the contrast of interactive boundaries. Text-specific operation colors may
 * be darker than the reference icon color on a tinted light background. */
export const foundationTokens = {
  dark: {
    '--canvas': '#171717', '--panel': '#202020', '--raised': '#262627', '--hover': '#222223', '--selected': '#29292b',
    '--menu-hover': '#2c2c2c', '--menu-selected': '#323232',
    '--view-hover': '#292929', '--view-selected': '#393939',
    '--line': '#373737', '--text': '#f4f4f4', '--muted': '#aeaeae',
    '--primary': '#50d99a', '--on-primary': '#0c251b', '--primary-hover': '#72e6b5',
    '--success': '#57dba3', '--success-bg': '#24372d', '--info': '#a8c9ee', '--info-bg': '#233347',
    '--warning': '#e7c485', '--warning-bg': '#392f20', '--danger': '#ff9994', '--danger-bg': '#442d30',
    '--field-border': '#77777e', '--field-bg': '#202020',
    '--state-surface': '#262627', '--skeleton-fill': '#373737',
    '--op-validate': '#57dba3', '--op-filter': '#b49bfc', '--op-transform': '#f1b668', '--op-export': '#77b5fa',
    '--op-validate-text': '#57dba3', '--op-filter-text': '#b49bfc', '--op-transform-text': '#f1b668', '--op-export-text': '#77b5fa',
  },
  light: {
    '--canvas': '#ffffff', '--panel': '#fcfcfc', '--raised': '#f5f5f6', '--hover': '#f7f7f7', '--selected': '#e7e7e9',
    '--menu-hover': '#f7f7f7', '--menu-selected': '#f0f0f0',
    '--view-hover': '#fafafa', '--view-selected': '#ffffff',
    '--line': '#e2e2e2', '--text': '#1c1c1c', '--muted': '#676767',
    '--primary': '#08774c', '--on-primary': '#ffffff', '--primary-hover': '#05613f',
    '--success': '#08774c', '--success-bg': '#e2f5e9', '--info': '#245a9a', '--info-bg': '#e7f0ff',
    '--warning': '#805500', '--warning-bg': '#fff2d6', '--danger': '#b32931', '--danger-bg': '#ffe8e6',
    '--field-border': '#858589', '--field-bg': '#ffffff',
    '--state-surface': '#f5f5f6', '--skeleton-fill': '#e2e2e2',
    '--op-validate': '#08774c', '--op-filter': '#704bcd', '--op-transform': '#ac671b', '--op-export': '#256ab8',
    '--op-validate-text': '#076841', '--op-filter-text': '#704bcd', '--op-transform-text': '#8a5010', '--op-export-text': '#1c5798',
  },
} as const satisfies Record<ThemeMode, Record<`--${string}`, string>>

export const foundationFontFamily = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'

export function applyFoundationTokens(element: HTMLElement, mode: ThemeMode) {
  for (const [name, value] of Object.entries(foundationTokens[mode])) {
    element.style.setProperty(name, value)
  }
  element.style.setProperty('--font-family', foundationFontFamily)
}
