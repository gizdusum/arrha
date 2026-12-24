/**
 * Reads that failed on the way, told apart from answers. The Stellar SDK throws an RPC server's
 * error as a plain object (`{ code, message }`, not an `Error`), and Safari and Chrome word a
 * dropped request differently. A request past its own time limit is one too. None of them says
 * anything about the person's passkey.
 */
export function isNetworkTrouble(e: unknown): boolean {
  // By name, not "timed out" in the text: a passkey sheet someone closed says that too.
  if (e instanceof Error)
    return (
      e.name === "TimeoutError" ||
      /^load failed|failed to fetch|network ?error|network request failed|status code (429|5\d\d)|^timeout of \d+ ms/i.test(
        e.message,
      )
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
