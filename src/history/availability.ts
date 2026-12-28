/** PR12 deploys the corrected Auth capability on backend 5f9a972.
 * Never infer History support from unrelated management capabilities. */
export const historyAvailable = (capabilities: {history?: boolean}) => capabilities.history === true
