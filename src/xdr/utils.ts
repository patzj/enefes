export function paddingSize(length: number): number {
  return (4 - (length % 4)) % 4;
}
