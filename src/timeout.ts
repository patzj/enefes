export function checkTimeout(milliseconds: number): void {
  // Larger delays can overflow a signed 32-bit timer and expire immediately.
  if (!Number.isInteger(milliseconds) || milliseconds < 1 || milliseconds > 0x7fffffff) {
    throw new RangeError("RPC timeout invalid");
  }
}

/** Timing out does not cancel the underlying work. */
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
