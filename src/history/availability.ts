/** Existing backend auth capability; never infer or probe unsupported routes. */
export const historyAvailable = (capabilities: {history:boolean}) => capabilities.history === true
