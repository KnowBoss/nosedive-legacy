import type { Args, Ctx } from "nosedive-core";
import { i01a1335485c67c95b7efdf2f0e03cfd6 as findBridge } from "nosedive-core";
import { i01a204ebcf5f70688426370343467752 as refuseOwnScopes } from "./i01a204ebcf5f70688426370343467752.ts";
import { i01a1c72ba0a67a64836f167c23ffa097 as diveOnDeck, dropRenderSentinels, emailOf, putDown, readOnlyRefusals, scopesWith } from "./i01a1c72ba0a67a64836f167c23ffa097.ts";

export async function i5f74ee87748f528b9fd9b00a48c2275b(args: Args, ctx: Ctx): Promise<void> {
	const hero = findBridge(ctx.cwd);
	if (!hero?.workspace) throw new Error("pack works in a hero repo, and this is not one");
	const dive = diveOnDeck(hero, ctx, typeof args.dive === "string" ? args.dive : undefined);
	refuseOwnScopes(hero, dive.doc);
	const me = emailOf(hero);
	// Before any push is planned: a checkout legacy nosedive left can block every push to origin (render-sentinels-dropped).
	dropRenderSentinels(dive.scopes.filter((scope) => scope.ours), ctx.err);
	const refused = readOnlyRefusals(dive);
	if (refused.length > 0) throw new Error(`read-only scopes hold work with nowhere to go, so nothing was packed:\n  ${refused.join("\n  ")}`);

	let lines: string[] = [];
	// --sure goes past refs of the dive its record did not see, leaving each on origin as it is (unseen-ref-recovery).
	const done = await putDown(
		dive,
		ctx.capes[0]!.version,
		"pack",
		({ puts, refs, passed }) => {
			lines = [
				...puts.map((put) => (put.sha ? `- ${put.name}: ${put.commits.length} commit${put.commits.length === 1 ? "" : "s"} kept on ${put.ref} at ${put.sha.slice(0, 7)}` : `- ${put.name}: no work`)),
				...passed.map((line) => `- ${line}; put down past it`),
			];
			return { action: "pack", label: "packed", state: "packed", summary: `${me} put it down`, meta: { diver: null, packer: me }, scopes: scopesWith(hero, dive.doc, refs), lines: [`${me} put it down.`, "", ...lines] };
		},
		{ sure: args.sure === true },
	);
	ctx.out(`packed ${String(dive.doc.fm.name)}${lines.length > 0 ? `\n${lines.join("\n")}` : ""}`);
	for (const warning of done.warnings) ctx.err(warning);
}
