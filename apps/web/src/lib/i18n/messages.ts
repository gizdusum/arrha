import { msg } from "./translate.ts";

/**
 * Sentences a person can read that are written outside this app's source (the relay and the SDK
 * in `packages/`). Listed here so the coverage test asks for their Turkish; the screens show them
 * through `t.message(...)`.
 */
export const OUTSIDE_MESSAGES: readonly string[] = [msg("Skip to content")];
