/** Navigation glyphs from the approved design's shared 24px icon paths.
 * The workflow arrow and diagonal pin differ from the installed Lucide variants. */
const paths = {
  workflows: 'M3 3h7v7H3z M14 14h7v7h-7z M6.5 10v4a3.5 3.5 0 003.5 3.5h4 M13.5 6.5H20 M17 3.5l3 3-3 3',
  research: 'M4 20v-6m7.5 6V4M19 20V9',
  pinned: 'M14 3l7 7-3 1-4 4-1 5-9-9 5-1 4-4z M8.5 15.5 3 21',
} as const

export function NavigationIcon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
}
