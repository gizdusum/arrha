/** The guest wallet's "Remove closed holds" run, apart from React so it can be tested. */
import { HoldError } from "./types.ts";

/**
 * Removes each hold in `ids` in turn and reports progress. A hold already gone (removed in
 * another tab or on another device, `NOT_FOUND`) counts as removed. Any other error stops
 * the run; it is thrown with how many were removed before it.
 */
export async function removeEach(
  ids: readonly string[],
  removeOne: (id: string) => Promise<unknown>,
  progress: (removed: number) => void,
): Promise<number> {
  let removed = 0;
  for (const id of ids) {
    try {
      await removeOne(id);
    } catch (e) {
      if (!(e instanceof HoldError && e.code === "NOT_FOUND")) {
        throw new RemoveRunError(removed, e);
      }
    }
    removed++;
    progress(removed);
  }
  return removed;
}

/** A run that stopped: `removed` holds went before `cause`. */
export class RemoveRunError extends Error {
  readonly removed: number;
  constructor(removed: number, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "RemoveRunError";
    this.removed = removed;
  }
}
