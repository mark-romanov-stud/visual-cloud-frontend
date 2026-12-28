/** File retention is an exclusive UTC deadline, independent of the device's
 * timezone. Preserve millisecond precision rather than implying a whole day. */
export function fileDeadlineLabel(value: number | string): string {
  const utc = new Date(value).toISOString();
  return utc.replace('T', ' ').replace('Z', ' UTC');
}
