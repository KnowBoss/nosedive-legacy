import type { Args, Ctx } from "nosedive-core";
import { i5f74ee87748f528b9fd9b00a48c2275b as pack } from "./i5f74ee87748f528b9fd9b00a48c2275b.ts";

/** pack [<dive>] --sure: pack, past refs of the dive its record did not see, each left on origin as it is (unseen-ref-recovery). */
export async function i72fa8c4f567b5cac8a085a7e9ff48d55(args: Args, ctx: Ctx): Promise<void> {
	return pack({ ...args, sure: true }, ctx);
}
