import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";
import type { Args, Bridge, Ctx } from "nosedive-core";
import { i01a1335485c67c95b7efdf2f0e03cfd6 as findBridge } from "nosedive-core";
import { coAuthor, commitOffside, docAt, fetchExact, replay, stampRange } from "nosedive-core";
import type { LocalStep, RemoteUpdate, Sha, Step } from "nosedive-core";
import { executeGates, heroDocs, linksOf, scriptOf, type GateResult, type Selected } from "./i01a1b131e31f7b329bc1c4389343491a.ts";
import { reachedFeats } from "./iffb5aa30b4e659e68b40ad7dee378a62.ts";
import { i01a204ebcf5f70688426370343467752 as refuseOwnScopes } from "./i01a204ebcf5f70688426370343467752.ts";
import { i01a1c72ba0a67a64836f167c23ffa097 as diveOnDeck, type Dive, assertHeld, carry, diveRefs, dropRenderSentinels, heroRef, durableFeat, emailOf, fetchHome, heroDoc, homeUpdate, homeTarget, keyOf, packIgnored, planHome, readOnlyRefusals, recordOn, recordedGeneration, replanning, scopesWith, superseded } from "./i01a1c72ba0a67a64836f167c23ffa097.ts";
import { sectionChange } from "./i01a1c72ba0b57a0c80e3fdd641d001a8.ts";
import { i01a1c72ba0c37d27a058e908481307c3 as runGit } from "./i01a1c72ba0c37d27a058e908481307c3.ts";

/** How a land refused on a ref of the dive its record did not see is got past, which deletes no ref (unseen-ref-recovery). */
const LAND_UNSEEN_RECOVERY = "take it in by merging it into the dive's branch, or pack the dive --sure, which puts it down past it and leaves it on origin, then jump it again and land it; no ref need be deleted";

export async function i3b8461aa9eac5f10837c2515b5231e78(args: Args, ctx: Ctx): Promise<void> {
	const hero = findBridge(ctx.cwd);
	if (!hero?.workspace) throw new Error("land works in a hero repo, and this is not one");
	// The hero's tip before the dive is read: the doc, scopes and gates come from it, so the run must still be there when it plans.
	const heroStart = runGit(hero.dir, "rev-parse", "HEAD").text;
	const dive = diveOnDeck(hero, ctx, typeof args.dive === "string" ? args.dive : undefined);
	refuseOwnScopes(hero, dive.doc);
	const me = emailOf(hero);
	const id = String(dive.doc.fm.id);
	const writable = dive.scopes.filter((scope) => scope.branch && scope.ours);
	// Before any push is planned: a checkout legacy nosedive left can block every push to origin (render-sentinels-dropped).
	dropRenderSentinels(dive.scopes.filter((scope) => scope.ours), ctx.err);
	const version = ctx.capes[0]!.version;

	let gated = false;
	let gateRun: { results: GateResult[]; heading: string; blocking: GateResult[]; tested: string } | undefined;
	// The tips the gates see and land publishes, which must be the same ones.
	const tipsNow = () => [hero.dir, ...dive.scopes.filter((scope) => scope.ours).map((scope) => scope.dir)].map((dir) => `${dir}=${runGit(dir, "rev-parse", "HEAD").text}`).join("\n");
	let report: { parent: Sha; tip: Sha; made: Set<Sha> } | undefined;
	// Every push of this run is pinned to the commits it planned: a checkout that gained commits since is not planned again, it stops.
	const pinned = new Map<string, Set<string>>();
	const pin = (dir: string, head: string, planned: string[]) => {
		const known = pinned.get(dir);
		if (known && !known.has(head)) throw new Error(`${dir} gained commits while this run was publishing, so it stopped: run land again to land them`);
		const set = known ?? new Set<string>();
		set.add(head);
		for (const sha of planned) set.add(sha);
		pinned.set(dir, set);
	};
	// Every checkout's tip, taken once as this invocation found it: it is what the gates, the comparison with the failed run and the plan all
	// work from, so a commit made after it is never published by this run, whatever it passes or skips.
	const snapshot = new Map<string, string>();
	for (const dir of [hero.dir, ...dive.scopes.filter((scope) => scope.ours).map((scope) => scope.dir)]) {
		const head = dir === hero.dir ? heroStart : runGit(dir, "rev-parse", "HEAD").text;
		snapshot.set(dir, head);
		pinned.set(dir, new Set([head]));
	}
	const checkTips = () => {
		for (const dir of snapshot.keys()) pin(dir, runGit(dir, "rev-parse", "HEAD").text, []);
	};
	// A commit between reading the dive and taking the tips is refused here, not published under the older read.
	checkTips();
	const lines = await replanning(async () => {
		checkTips();
		// Every refusal is found before anything is pushed, and so is every conflict.
		const refused = readOnlyRefusals(dive);
		if (runGit(hero.dir, "status", "--porcelain").text) refused.push("the hero has uncommitted changes: commit them first");
		// The hero's work goes home, the branch the dive was jumped from, and on to its record target (records-on-jumped-branch).
		const { home } = dive;
		const up = homeTarget(hero, home);
		let homeTip = "";
		try {
			const upstream = fetchHome(hero, up);
			homeTip = upstream;
		} catch (error) {
			refused.push((error as Error).message);
		}
		const found = new Map<string, Sha | null>();
		for (const scope of writable) {
			const shown = relative(hero.dir, scope.dir).replace(/\\/g, "/");
			if (runGit(scope.dir, "status", "--porcelain").text) refused.push(`${shown} has uncommitted changes: commit them first`);
			// Exact: what the work branch holds now, which the push is leased on and the stamps start from.
			let work: Sha | null = null;
			try {
				work = fetchExact(scope.dir, "origin", [`refs/heads/${scope.branch}`])[`refs/heads/${scope.branch}`] ?? null;
			} catch (error) {
				refused.push((error as Error).message);
			}
			found.set(scope.repoId, work);
			if (work && !runGit(scope.dir, "merge-base", "--is-ancestor", work, "HEAD").ok) {
				refused.push(`${scope.branch} in ${scope.name} has moved to ${work.slice(0, 7)}, which this dive's work does not contain: pack, then jump ${id}, which rebases the work onto it`);
			}
		}
		// The home's commits nosedive made go first, replayed, so the dive's hero work is replayed onto what is published.
		let homePlan: ReturnType<typeof planHome> | undefined;
		if (homeTip) {
			try {
				homePlan = planHome(hero, home, up, homeTip);
			} catch (error) {
				refused.push((error as Error).message);
			}
		}
		const gates = selectGates(hero, dive, refused);
		if (refused.length > 0 || !homePlan) throw new Error(`nothing was landed:\n  ${refused.join("\n  ")}`);
		// Written down before the record is pushed, so a retry can tell a record this land published from anyone else's.
		const markerRef = `refs/nosedive-landed/${hero.id}/${id}`;
		const marker = runGit(hero.dir, "rev-parse", "--verify", "-q", markerRef).text || undefined;
		// The record this land wrote down is on the published home, though others may have pushed on top of it.
		const already = marker !== undefined && runGit(hero.dir, "merge-base", "--is-ancestor", marker, homePlan.upstream).ok;
		assertHeld(hero, dive, homePlan.tip, already ? homePlan.tip : undefined);

		// Gates see the checkouts as they are about to be pushed, and one blocking failure pushes nothing; they run once, whatever is planned again.
		// Results bind to the tips tested: a retry whose tips differ runs them again.
		// A rerun whose tips are all what the failed run published has nothing new for the gates; any other tip is gated before it is published.
		const heroSrcNow = runGit(hero.dir, "rev-parse", "--verify", "-q", `refs/nosedive-landed-src/${hero.id}/${id}`).text;
		const nothingNew = already && heroSrcNow !== "" && heroSrcNow === snapshot.get(hero.dir) && writable.every((scope) => {
			const published = runGit(scope.dir, "rev-parse", "--verify", "-q", `refs/nosedive-landed-scope/${hero.id}/${id}/${scope.repoId}`).text;
			return published !== "" && published === snapshot.get(scope.dir);
		});
		if (gates.length > 0 && !nothingNew && (!gated || gateRun?.tested !== tipsNow())) {
			gated = true;
			checkTips();
			const tested = tipsNow();
			const live = Object.fromEntries(dive.scopes.filter((scope) => scope.ours).map((scope) => [scope.name, { id: scope.repoId, root: relative(hero.dir, scope.dir).replace(/\\/g, "/") }]));
			const results = await executeGates(hero, gates, { id, doc: dive.doc, featId: dive.featId, scopes: [] }, ctx, live);
			const blocking = results.filter((result) => !result.ok && !result.flaky);
			if (tipsNow() !== tested) throw new Error("a checkout changed while its gates ran, so their results do not cover what would be landed and nothing was landed: land again");
			gateRun = { results, heading: `## Land report ${new Date().toISOString()}`, blocking, tested };
		}
		const head0 = runGit(hero.dir, "rev-parse", "HEAD").text;
		if (gateRun && report?.parent !== head0) report = recordReport(hero, head0, keyOf(hero, dive.doc), gateRun.heading, gateRun.results, version);
		if (gateRun && gateRun.blocking.length > 0) {
			const branch = `refs/heads/${dive.branch}`;
			carry({ steps: [{ repo: "hero", dir: hero.dir, local: { moves: [{ ref: branch, old: head0, new: report!.tip }], files: { from: head0, to: report!.tip } } }] }, "land");
			throw new Error(`nothing was landed: ${gateRun.blocking.length} gate${gateRun.blocking.length === 1 ? "" : "s"} failed: ${gateRun.blocking.map((gate) => gate.name).join(", ")}; the report is on the dive`);
		}

		// The feat the work was for, and the durable feat it serves when that is another, which outlives a dropped goal.
		const durable = durableFeat(hero, dive, ctx.capes);
		const trailers = [`Nosedive-Dive: ${id}`, `Nosedive-Feat: ${dive.featId}`, ...(durable !== dive.featId ? [`Nosedive-Durable-Feat: ${durable}`] : []), coAuthor(version)];
		const notes: string[] = [];
		// What a rerun lands that the failed run had not published.
		const later: string[] = [];
		const steps: Step[] = [];
		const after: LocalStep[] = [];
		const branch = `refs/heads/${dive.branch}`;
		for (const scope of writable) {
			const work = found.get(scope.repoId) ?? null;
			const trunk = work ? null : fetchExact(scope.dir, "origin", [`refs/heads/${scope.trunk}`])[`refs/heads/${scope.trunk}`] ?? null;
			const base = work ?? trunk;
			const head = runGit(scope.dir, "rev-parse", "HEAD").text;
			const seen = diveRefs(scope.dir, hero.id, id);
			const sourceRef = `refs/nosedive-source/${hero.id}/${id}/${scope.repoId}`;
			// What this checkout held before it stamped, written down so a retry still knows the unstamped tips the dive's refs may hold.
			const source = runGit(scope.dir, "rev-parse", "--verify", "-q", sourceRef).text;
			// The tip this land published, written down before it pushed: in recovery it is the only thing the dive's refs may be judged against.
			const landedRef = `refs/nosedive-landed-scope/${hero.id}/${id}/${scope.repoId}`;
			const landedTip = runGit(scope.dir, "rev-parse", "--verify", "-q", landedRef).text;
			const kept = (sha: Sha) => sha === scope.ref || (landedTip !== "" && runGit(scope.dir, "merge-base", "--is-ancestor", sha, landedTip).ok) || (source !== "" && runGit(scope.dir, "merge-base", "--is-ancestor", sha, source).ok) || (scope.ref !== undefined && runGit(scope.dir, "merge-base", "--is-ancestor", sha, scope.ref).ok) || runGit(scope.dir, "merge-base", "--is-ancestor", sha, head).ok;
			// A ref of the generation the record names, or an older one, is a pack the dive took up since (append-only-dive-refs).
			const recordedAt = recordedGeneration(seen, scope.ref);
			const lost = seen.filter(({ sha, generation }) => !kept(sha) && !superseded(generation, recordedAt));
			if (lost.length > 0) throw new Error(`nothing was landed: ${scope.name}: ${lost.map(({ ref, sha }) => `${ref} is at ${sha.slice(0, 7)}`).join(", ")}, work this dive did not see and the landed work does not hold: ${LAND_UNSEEN_RECOVERY}`);
			const stampedHead = base && runGit(scope.dir, "rev-list", "--count", `${base}..${head}`).text === "0" ? undefined : stampRange(scope.dir, base, head, trailers);
			const updates: RemoteUpdate[] = [];
			if (stampedHead) {
				updates.push({ ref: `refs/heads/${scope.branch}`, old: work, new: stampedHead.tip, fastForward: true, publishes: stampedHead.made });
				notes.push(`- ${scope.name}: pushed ${stampedHead.tip.slice(0, 7)} to ${scope.branch}`);
			} else notes.push(`- ${scope.name}: unchanged`);
			// The dive's refs stay on origin as they are: deleting one needs a right a teammate may not have, and the landed
			// record in the hero is what ends the dive, so nothing reads them again (append-only-dive-refs).
			const tip = stampedHead?.tip ?? head;
			// The branch moves to the stamped commits before anything is pushed, so a retry finds its own published tip at HEAD.
			pin(scope.dir, head, [tip]);
			if (landedTip !== "") later.push(...runGit(scope.dir, "log", "--reverse", "--format=%h %s", `${landedTip}..${head}`).text.split("\n").filter(Boolean).map((line) => `  ${scope.name}: ${line}`));
			steps.push({ repo: scope.name, dir: scope.dir, local: { moves: [...(tip !== head ? [{ ref: branch, old: head, new: tip }] : []), { ref: sourceRef, old: source || null, new: source || head }, { ref: landedRef, old: landedTip || null, new: tip }] } });
			if (updates.length > 0) steps.push({ repo: scope.name, dir: scope.dir, remote: { name: "origin", updates } });
			// Left where it landed, its branch gone: the work branch holds it now.
			after.push({ repo: scope.name, dir: scope.dir, local: { head: { from: { branch: dive.branch }, to: { detached: tip } }, drop: [{ ref: branch, old: tip, new: null }, { ref: sourceRef, old: source || head, new: null }, { ref: landedRef, old: tip, new: null }] } });
		}

		// The hero's own work, replayed onto the home as it is to be published, then stamped; a conflict is met here, before any scope is pushed.
		const heroSrcAtPlan = runGit(hero.dir, "rev-parse", "--verify", "-q", `refs/nosedive-landed-src/${hero.id}/${id}`).text;
		const d0 = report?.tip ?? head0;
		const from = already ? head0 : d0;
		// Each turn's copy is on the home already (see turn), under another sha once the dive branch holds other work, so a dive
		// commit the home holds a copy of is left out: merged again onto the turns after it, it would conflict (land-drops-turn-copies).
		// Only an exact copy, its diff byte for byte that of a home commit `--cherry-mark` pairs it with (blob ids aside): patch-id
		// ignores whitespace, and a near copy left out would be lost, so it is replayed and conflicts instead.
		const marked = (side: string) => runGit(hero.dir, "rev-list", side, "--cherry-mark", "--no-merges", `${homePlan.tip}...${from}`).text.split("\n").filter((line) => line.startsWith("=")).map((line) => line.slice(1).trim());
		const diff = (sha: Sha) => runGit(hero.dir, "diff-tree", "-p", "--no-color", "--full-index", "--no-commit-id", sha).text.split("\n").filter((line) => !line.startsWith("index ")).join("\n");
		const homeDiffs = new Set(marked("--left-only").map(diff));
		const copies = new Set(marked("--right-only").filter((sha) => homeDiffs.has(diff(sha))));
		const work = runGit(hero.dir, "rev-list", "--reverse", "--topo-order", from, "--not", ...(already && heroSrcAtPlan !== "" ? [heroSrcAtPlan] : [`refs/heads/${home}`])).text.split("\n").filter((sha) => sha !== "" && !copies.has(sha));
		const set = new Set<Sha>();
		let heroTip: Sha = homePlan.tip;
		// A rerun replays the dive as it is now: what the failed run landed is already on the home, so it replays to nothing.
		if (work.length > 0) {
			const replayed = replay(hero.dir, work, homePlan.tip);
			if ("conflict" in replayed) throw new Error(`the hero's work conflicts with ${home}, so nothing was landed: rebase ${dive.branch} onto ${home}, then land ${id} again\n${replayed.conflict}`);
			for (const sha of replayed.made) set.add(sha);
			const stamped = stampRange(hero.dir, homePlan.tip, replayed.tip, trailers);
			for (const sha of stamped.made) set.add(sha);
			heroTip = stamped.tip;
			const count = runGit(hero.dir, "rev-list", "--count", `${homePlan.tip}..${heroTip}`).text;
			if (count !== "0") notes.push(`- hero: ${count} commit${count === "1" ? "" : "s"} onto ${home}, pushed to ${up.remote}/${up.name}`);
		}

		// Home, its work on it between the jump record and the land record, the dive branch gone (loop-returns-home).
		const cleared = new Map<string, string | undefined>([...dive.scopes.map((scope): [string, undefined] => [scope.repoId, undefined]), [hero.id!, undefined]]);
		const doc = heroDoc(hero, id)!;
		const made = already ? { tip: heroTip } : recordOn(hero, heroTip, keyOf(hero, doc), { action: "land", label: "landed", summary: `${me} landed it`, state: "landed", meta: { diver: null }, scopes: scopesWith(hero, doc, cleared), lines: [`${me} landed it.`, "", ...notes] }, version);
		const heroSeen = diveRefs(hero.dir, hero.id, id);
		const recorded = heroRef(hero, dive.doc);
		// What the dive branch held when this land first ran; in recovery the dive's refs are judged against it, not against what the branch holds now.
		const heroSrcRef = `refs/nosedive-landed-src/${hero.id}/${id}`;
		const heroSrc = runGit(hero.dir, "rev-parse", "--verify", "-q", heroSrcRef).text;
		pin(hero.dir, head0, []);
		if (heroSrc !== "") later.push(...runGit(hero.dir, "log", "--reverse", "--format=%h %s", `${heroSrc}..${head0}`).text.split("\n").filter(Boolean).map((line) => `  hero: ${line}`));
		const heroRecordedAt = recordedGeneration(heroSeen, recorded);
		const lostHero = heroSeen.filter(({ sha, generation }) => !(sha === recorded || superseded(generation, heroRecordedAt) || (recorded !== undefined && runGit(hero.dir, "merge-base", "--is-ancestor", sha, recorded).ok) || runGit(hero.dir, "merge-base", "--is-ancestor", sha, d0).ok || (heroSrc !== "" && runGit(hero.dir, "merge-base", "--is-ancestor", sha, heroSrc).ok)));
		if (lostHero.length > 0) throw new Error(`nothing was landed: hero: ${lostHero.map(({ ref, sha }) => `${ref} is at ${sha.slice(0, 7)}`).join(", ")}, work this dive did not see and the landed work does not hold: ${LAND_UNSEEN_RECOVERY}`);
		if (!already) steps.push({ repo: "hero", dir: hero.dir, local: { moves: [{ ref: markerRef, old: marker ?? null, new: made.tip }, { ref: heroSrcRef, old: heroSrc || null, new: heroSrc || head0 }] } });
		steps.push({
			repo: "hero",
			dir: hero.dir,
			remote: { name: up.remote, updates: already && heroTip === homePlan.tip ? [] : [homeUpdate(homePlan, made.tip, [...set, ...(already ? [] : [made.tip])])] },
			local: {
				moves: [{ ref: `refs/heads/${home}`, old: homePlan.old, new: made.tip }],
				head: { from: { branch: dive.branch }, to: { branch: home } },
				files: { from: head0, to: made.tip },
				drop: [{ ref: branch, old: head0, new: null }],
			},
		});
		// The marker goes only once everything else is done; it is not verified up front, since an earlier step writes it.
		after.push({ repo: "hero", dir: hero.dir, local: { drop: [{ ref: markerRef, old: already ? marker! : made.tip, new: null }, ...(heroSrc || !already ? [{ ref: heroSrcRef, old: heroSrc || head0, new: null }] : [])] } });
		if (later.length > 0) notes.push("- commits the failed land had not published, landed now:", ...later);
		carry({ steps, after }, "land");
		return notes;
	});

	const featId = dive.featId;
	for (const scope of dive.scopes.filter((each) => each.ours)) packIgnored(hero, featId, id, scope);
	ctx.out(`landed ${String(dive.doc.fm.name)}${lines.length > 0 ? `\n${lines.join("\n")}` : ""}`);
}

/**
 * The land.gate links on the dive, its scoped repos and the feats its feat reaches along .feat edges, tallest gate-height first,
 * ties in discovery order; a gate reached twice keeps its first link's attributes. What would stop one running is added to `refused`.
 */
function selectGates(hero: Bridge, dive: Dive, refused: string[]): Selected[] {
	const docs = heroDocs(hero);
	const declarers = [dive.doc, ...dive.scopes.flatMap((scope) => docs.get(scope.repoId) ?? []), ...(dive.feat ? reachedFeats(docs, dive.featId).flatMap((id) => docs.get(id) ?? []) : [])];
	const found: { selected: Selected; height: number }[] = [];
	const seen = new Set<string>();
	for (const by of declarers) {
		for (const link of linksOf(by)) {
			if (link.rel !== "land.gate" || seen.has(link.id)) continue;
			seen.add(link.id);
			const gate = docs.get(link.id);
			if (!gate) {
				refused.push(`${String(by.fm.name)} declares gate ${link.id}, which is no doc`);
				continue;
			}
			const name = String(gate.fm.name);
			const script = scriptOf(gate);
			if (!script) {
				refused.push(`gate ${name} has no meta.test-script: add one naming a bridge-relative file`);
				continue;
			}
			const scriptPath = isAbsolute(script) ? script : join(hero.dir, script);
			if (!existsSync(scriptPath)) refused.push(`gate ${name}'s meta.test-script ${script} is no file`);
			else if (runGit(hero.dir, "status", "--porcelain", "--", gate.path, scriptPath).text) refused.push(`gate ${name}'s doc or script has uncommitted changes: commit them first`);
			const height = Number(link.attrs["gate-height"] ?? 0);
			found.push({ selected: { gate, by, flaky: link.attrs["test-is-flaky"] === true }, height: Number.isFinite(height) ? height : 0 });
		}
	}
	return found.sort((a, b) => b.height - a.height).map((each) => each.selected);
}

/** Builds a report commit from the dive doc at the planned parent, without touching a file or ref. */
function recordReport(hero: Bridge, parent: Sha, rel: string, heading: string, results: GateResult[], version: string): { parent: Sha; tip: Sha; made: Set<Sha> } {
	const doc = docAt(hero.dir, parent, rel);
	if (!doc) throw new Error(`${rel} is no dive at ${parent.slice(0, 7)}`);
	const lines = results.map((result) => {
		const link = `[${result.name}](${relative(dirname(join(hero.dir, rel)), result.gate.path).replace(/\\/g, "/")})`;
		if (result.ok) return `- ${link}: passed in ${result.ms}ms`;
		const stderr = result.stderr.trimEnd().split("\n").map((line) => `  ${line}`.trimEnd());
		return [`- ${link}: failed${result.flaky ? " (flaky, a warning)" : ""} in ${result.ms}ms`, "", `  script: ${result.script}`, "", "  ```", ...stderr, "  ```"].join("\n");
	});
	const failed = results.filter((result) => !result.ok).length;
	const change = sectionChange(doc, heading, lines, { action: "land", summary: `ran ${results.length} gate${results.length === 1 ? "" : "s"}, ${failed} failed` });
	return { parent, ...commitOffside(hero.dir, parent, { [rel]: change.text }, change.message, version) };
}
