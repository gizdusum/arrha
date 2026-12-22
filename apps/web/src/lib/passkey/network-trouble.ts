/**
 * Reads that failed on the way, told apart from answers. The Stellar SDK throws an RPC server's
 * error as a plain object (`{ code, message }`, not an `Error`), and Safari and Chrome word a
 * dropped request differently. Neither says anything about the person's passkey.
 */
export function isNetworkTrouble(e: unknown): boolean {
  if (e instanceof Error)
    return /^load failed|failed to fetch|network ?error|network request failed|status code (429|5\d\d)/i.test(
      e.message,
    );
  return typeof e === "object" && e !== null && "code" in e && "message" in e;
}

/** Runs a read again once when the network, not the answer, failed. Never for a transaction. */
export async function readTwice<T>(read: () => Promise<T>, waitMs = 700): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (!isNetworkTrouble(e)) throw e;
    await new Promise((r) => setTimeout(r, waitMs));
    return read();
  }
}
