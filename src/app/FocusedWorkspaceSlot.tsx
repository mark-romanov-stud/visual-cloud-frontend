import { createContext, useContext, type ReactNode } from 'react'

/** A focused feature places the shared accessible workspace menu in its own
 * toolbar rather than rendering a second persistent navigation rail. */
export const FocusedWorkspaceContext = createContext<ReactNode>(null)
export function FocusedWorkspaceSlot() { return useContext(FocusedWorkspaceContext) }
