export const TRANSFER_CANCELLED_MESSAGE = "传输已中断";

export function createAbortError(message = TRANSFER_CANCELLED_MESSAGE) {
  const error = new Error(message);
  error.name = "AbortError";
  error.code = "ABORT_ERR";
  return error;
}

export function isAbortError(error) {
  return error?.name === "AbortError"
    || error?.code === "ABORT_ERR"
    || String(error?.message || "").includes(TRANSFER_CANCELLED_MESSAGE);
}

export function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

export function addAbortListener(signal, onAbort) {
  if (!signal) {
    return () => {};
  }
  if (signal.aborted) {
    onAbort();
    return () => {};
  }
  signal.addEventListener("abort", onAbort, { once: true });
  return () => signal.removeEventListener("abort", onAbort);
}
