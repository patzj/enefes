/**
 * Returns the padding needed to align a byte count to four bytes.
 *
 * @param length - Nonnegative integer byte count.
 * @returns The number of padding bytes, from zero to three.
 */
export function paddingSize(length: number): number {
  return (4 - (length % 4)) % 4;
}
