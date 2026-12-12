/** Apply a UI-safe deadline to any thenable without leaving a late rejection unhandled. */
export function withRequestDeadline<T>(
  request: PromiseLike<T>,
  timeoutMs: number,
  timeoutMessage: string,
  failureMessage: string,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(timeoutMessage));
    }, timeoutMs);

    Promise.resolve(request).then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(failureMessage));
      },
    );
  });
}
