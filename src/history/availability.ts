import { isLocalMock } from '../api'

// No published list route or session capability exists. Never probe or infer it.
export const historyPreviewAvailable = import.meta.env.DEV && isLocalMock
