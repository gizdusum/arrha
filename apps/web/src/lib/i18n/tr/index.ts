import type { Dictionary } from "../translate.ts";
import { arri } from "./arri.ts";
import { app } from "./app.ts";
import { beta } from "./beta.ts";
import { demo } from "./demo.ts";
import { desk } from "./desk.ts";
import { landing } from "./landing.ts";
import { shared } from "./shared.ts";
import { site } from "./site.ts";
import { wallet } from "./wallet.ts";

/** Every part, by file. A sentence in two files must read the same in both. */
export const TR_PARTS = { shared, site, landing, beta, app, wallet, desk, demo, arri } as const;

export const TR: Dictionary = Object.assign({}, ...Object.values(TR_PARTS)) as Dictionary;
