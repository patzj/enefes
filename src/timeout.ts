/**
 * Waits for a promise, failing if it does not settle in time.
 *
 * @param promise - Work to wait for.
 * @param milliseconds - How long to wait.
 * @param message - Error message on timeout.
 * @returns The promise's value.
 * @throws Error if the time runs out first.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  milliseconds: number,
  message: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), milliseconds);
  });

  try {
    return await Promise.race([promise, expired]);
  } finally {
    clearTimeout(timer);
  }
}
