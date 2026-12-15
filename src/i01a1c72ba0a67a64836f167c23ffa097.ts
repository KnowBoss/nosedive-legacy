import { createHash, randomUUID } from "node:crypto";
import { constants, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { unzipSync, zipSync } from "fflate";
import type { Cape } from "nosedive-core";
import { i01a138b2b8ee703cab227b010f588b6a as locateKbDoc } from "nosedive-core";
import { i01a13c760de87562b4738946402010b8 as checkoutPath } from "nosedive-core";
import { i01a13dee4b1d78f7a699c3777bf63587 as readRepoConfig } from "nosedive-core";
import { i01a147171f057d019118aaa1f269f5fd as findKind, isDurable } from "nosedive-core";
import { i01a18e2a3b4b798d98068d4778a158e6 as docKind } from "nosedive-core";
import { CORE_OWNER, featTree, kingsmetal } from "nosedive-core";
import { commitOffside, commitPlan, describeRefusal, docAt, fetchExact, ownedRange, replay, snapshot, type KbDoc, type LocalMove, type LocalStep, type Plan, type RemoteUpdate, type Sha, type Step } from "nosedive-core";
import { i01a1335482f876d6808aec457f512e80 as readKbDoc } from "nosedive-core";
import { i01a13354850c7ba3ba5b8ac41a7b6b11 as listKbDocs } from "nosedive-core";
import { i01a1335483aa776cb84df698b04adc06 as writeKbDoc } from "nosedive-core";
import { linkedIds } from "nosedive-core";
import { i01a1c72ba0b57a0c80e3fdd641d001a8 as recordDive, type Change, type Doc, type Hero } from "./i01a1c72ba0b57a0c80e3fdd641d001a8.ts";
import { i01a1c72ba0c37d27a058e908481307c3 as runGit } from "./i01a1c72ba0c37d27a058e908481307c3.ts";

/** Legacy's seeded id, which owns its dive kind, its copy of work's. */
export const LEGACY_ID = "01a1b128-2c08-790f-80f4-e2c40a98bfcc";

/** Whether a doc's scopes name a canonical owner for its kind: a dive legacy nosedive wrote names none. */
function hasCanonical(doc: Doc): boolean {
	return (Array.isArray(doc.fm.scopes) ? doc.fm.scopes : []).some((entry) => entry && typeof entry === "object" && Object.values(entry as Record<string, { canonical?: unknown } | null>).some((value) => value?.canonical === true));
}

/**
 * Whether a doc is a dive of legacy's: a doc of kind `dive` whose canonical scope names legacy, or none, as legacy nosedive
 * wrote them. Work's dive, a kind of its own with its own canonical owner, is not.
 */
export function isDive(doc: Doc): boolean {
	const kind = docKind(doc);
	return kind.name === "dive" && (kind.owner === LEGACY_ID || !hasCanonical(doc));
}

/** Where a dive stands, as the rel of the state link its linking doc holds says. */
export const STATES = ["planned", "jumped", "packed", "landed", "bailed"] as const;
export type State = (typeof STATES)[number];
const STATE_REL = /^(planned|jumped|packed|landed|bailed)\.dive$/;
/** Strongest first: a dive linked as landed by one doc and jumped by another is landed. */
const STRONGEST: State[] = ["landed", "bailed", "packed", "jumped", "planned"];

/** A dive's state, and the docs that link it so: its feat, or an effort or bug. */
export type Hung = { state: State; by: Doc[] };

/** Whether a state ends a dive. */
export function isOver(state: State): state is "landed" | "bailed" {
	return state === "landed" || state === "bailed";
}

/** The state links a doc holds, each with the link's key as written, the dive it names and its state. */
export function stateLinksOf(doc: { fm: Record<string, unknown> }): { key: string; id: string; state: State }[] {
	const links = Array.isArray(doc.fm.links) ? doc.fm.links : [];
	return links.flatMap((entry) =>
		Object.entries((entry ?? {}) as Record<string, { rel?: unknown } | null>).flatMap(([key, value]) => {
			const state = typeof value?.rel === "string" ? STATE_REL.exec(value.rel)?.[1] : undefined;
			const id = linkedIds({ fm: { links: [{ [key]: { rel: value?.rel } }] } })[0]?.id;
			return state && id ? [{ key, id, state: state as State }] : [];
		}),
	);
}

/**
 * Every dive the hero's docs link by a state link, `planned.dive`, `jumped.dive`, `packed.dive`, `landed.dive` or `bailed.dive`,
 * as legacy nosedive left them: the dive's id with its state and the docs that hold the link. Core's feat-tree reads no such
 * link, so this reads every doc of the hero's roots.
 */
export function diveLinks(hero: Hero): Map<string, Hung> {
	const docs = new Map<string, Doc>();
	for (const dir of new Set([hero.kbDir, ...hero.roots.map((root) => root.dir)])) for (const doc of listKbDocs(dir)) docs.set(String(doc.fm.id), doc as Doc);
	const found = new Map<string, { states: Set<State>; by: Doc[] }>();
	for (const doc of docs.values()) {
		for (const { id, state } of stateLinksOf(doc)) {
			const known = found.get(id) ?? { states: new Set<State>(), by: [] };
			known.states.add(state);
			if (!known.by.includes(doc)) known.by.push(doc);
			found.set(id, known);
		}
	}
	return new Map([...found].map(([id, { states, by }]) => [id, { state: STRONGEST.find((state) => states.has(state))!, by }]));
}

/** Moves a dive's state link on every doc that holds one to `state`, its other attributes kept; returns the docs it rewrote. */
export function moveLinks(hung: Hung, diveId: string, state: State): Doc[] {
	const moved: Doc[] = [];
	for (const doc of hung.by) {
		const keys = new Set(stateLinksOf(doc).filter((link) => link.id === diveId && link.state !== state).map(({ key }) => key));
		if (keys.size === 0) continue;
		const links = (Array.isArray(doc.fm.links) ? doc.fm.links : []).map((entry) =>
			Object.fromEntries(Object.entries((entry ?? {}) as Record<string, Record<string, unknown> | null>).map(([key, value]) => [key, keys.has(key) ? { ...value, rel: `${state}.dive` } : value])),
		);
		doc.yaml.set("links", links);
		writeKbDoc(doc.path, doc.yaml, doc.body);
		moved.push(doc);
	}
	return moved;
}

/** Ignored files an install or a build remakes, which packs leave out. */
const REBUILDABLE = /(^|\/)(node_modules|dist|build|\.venv|venv|__pycache__)\//;

/** One repo a feat or dive works in: its work goes to `branch`, a scope with none is read-only, and `ref` is its dive ref as last seen. */
export type ScopeEntry = { repoId: string; branch?: string; ref?: string };
/** A scope with its checkout, which is the dive's when on the dive's local branch, or present when read-only. */
export type Scope = ScopeEntry & { repo: Doc; name: string; dir: string; trunk: string; ours: boolean };
/** The dive on deck: its doc, its feat's id and doc, its state and the docs that link it, its scopes, the hero's dive branch, its token, and its home, the branch it was jumped from. */
export type Dive = { hero: Hero; doc: Doc; featId: string; feat: Doc | undefined; hung: Hung; scopes: Scope[]; branch: string; token: string; home: string };
type Say = { out(text: string): void; err(text: string): void };

/** The hero's git user.email, which names a packer and starts a diver. */
export function emailOf(hero: Hero): string {
	const email = runGit(hero.dir, "config", "user.email").text;
	if (!email) throw new Error("git has no user.email here, and a dive is held by one: set it with `git config user.email`");
	return email;
}

/** The hero checkout's branch, which names a dive's local branch. */
export function heroBranch(hero: Hero): string {
	const on = runGit(hero.dir, "symbolic-ref", "-q", "--short", "HEAD");
	if (!on.ok) throw new Error("the hero is detached, so a dive's work has no branch to be named after: put the hero on a branch first");
	return on.text;
}

/** The hero's trunk: the branch origin's HEAD named when last fetched. */
export function heroTrunk(hero: Hero): string {
	return runGit(hero.dir, "symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD").text.replace(/^origin\//, "") || "main";
}

/**
 * The holder token of this checkout on a branch, as core's holder-token makes it for a checkout on that branch: the first
 * 12 hex digits of the sha256 of `<top level>/<branch>/<email>` (held-by-checkout).
 */
export function tokenOf(hero: Hero, branch: string): string {
	const email = emailOf(hero);
	const top = runGit(hero.dir, "rev-parse", "--show-toplevel").text;
	return createHash("sha256").update(`${top}/${branch}/${email}`).digest("hex").slice(0, 12);
}

/** Who holds a dive jumped from a branch of this checkout: `<email>#<token>`, the email for whoever reads the doc, the token what is compared. */
export function diverOf(hero: Hero, branch: string): string {
	return `${emailOf(hero)}#${tokenOf(hero, branch)}`;
}

const DIVE_BRANCH = /^nosedive-([0-9a-f]{12})-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** A dive's branch, in the hero and in each writable scope (dive-branches): one segment, so no branch can clash with it (dive-branch-dashes). */
export function diveBranch(token: string, diveId: string): string {
	return `nosedive-${token}-${diveId}`;
}

/** The token and dive id a branch name carries when it is named as a dive branch. */
export function parseDiveBranch(name: string): { token: string; diveId: string } | undefined {
	const match = DIVE_BRANCH.exec(name);
	return match ? { token: match[1]!, diveId: match[2]! } : undefined;
}

/**
 * This checkout's dive branches: local branches named as dive branches whose token is one of this checkout's branches'.
 * Worktrees of the hero share their branches, and another worktree's dive branch carries its tokens, not this one's.
 */
export function diveBranches(hero: Hero): { branch: string; token: string; diveId: string }[] {
	const tokens = new Set(localBranches(hero).filter((branch) => !parseDiveBranch(branch)).map((branch) => tokenOf(hero, branch)));
	return localBranches(hero).flatMap((branch) => {
		const parsed = parseDiveBranch(branch);
		return parsed && tokens.has(parsed.token) ? [{ branch, ...parsed }] : [];
	});
}

function localBranches(hero: Hero): string[] {
	return runGit(hero.dir, "for-each-ref", "--format=%(refname:short)", "refs/heads/").text.split("\n").filter(Boolean);
}

/** A dive's home: the local branch of this checkout whose holder token is the dive branch's (loop-returns-home). */
export function homeOf(hero: Hero, token: string): string | undefined {
	return localBranches(hero).find((branch) => !parseDiveBranch(branch) && tokenOf(hero, branch) === token);
}

/** A branch's upstream (`branch.<b>.remote` and `.merge`), or its record target, in one shape: the remote, the branch's name there, and the ref it is fetched to; nothing when it has none. */
export type Upstream = { remote: string; name: string; ref: string };
export function upstreamOf(hero: Hero, branch: string): Upstream | undefined {
	const remote = runGit(hero.dir, "config", `branch.${branch}.remote`).text;
	const merge = runGit(hero.dir, "config", `branch.${branch}.merge`).text;
	if (!remote || remote === "." || !merge.startsWith("refs/heads/")) return undefined;
	const name = merge.slice("refs/heads/".length);
	return { remote, name, ref: `refs/remotes/${remote}/${name}` };
}

/**
 * A branch's explicit push target: where a push refspec of its push remote (`remote.<pushRemote>.push`) maps it, read as git
 * resolves `@{push}` but before the tracking ref exists; nothing when no refspec maps it. `push.default` alone never makes one.
 */
export function pushTargetOf(hero: Hero, branch: string): Upstream | undefined {
	const [remote = "", remoteRef = "", tracking = ""] = runGit(hero.dir, "for-each-ref", "--format=%(push:remotename) %(push:remoteref) %(push)", `refs/heads/${branch}`).text.split(" ");
	if (!remote || remote === "." || !remoteRef) return undefined;
	if (!runGit(hero.dir, "config", "--get-all", `remote.${remote}.push`).text) return undefined;
	if (!remoteRef.startsWith("refs/heads/")) throw new Error(`${branch}'s push refspec maps it to ${remote} ${remoteRef}, which is no branch, so nothing was changed: fix remote.${remote}.push`);
	const name = remoteRef.slice("refs/heads/".length);
	return { remote, name, ref: tracking || `refs/remotes/${remote}/${name}` };
}

/** Whether a branch is split: a push refspec sends it somewhere other than its upstream, the remote or the branch name differing. */
export function isSplit(hero: Hero, branch: string): boolean {
	const target = pushTargetOf(hero, branch);
	const up = upstreamOf(hero, branch);
	return target !== undefined && (up === undefined || up.remote !== target.remote || up.name !== target.name);
}

/** The url a push to a remote goes to, which tells two remote names for one repo apart from two repos. */
function pushUrl(hero: Hero, remote: string): string {
	return runGit(hero.dir, "remote", "get-url", "--push", remote).text;
}

/** Whether two remote branches are one: the same name on the same remote, or on remotes that push to the same url. */
function sameBranch(hero: Hero, a: { remote: string; name: string }, b: { remote: string; name: string }): boolean {
	if (a.name !== b.name) return false;
	if (a.remote === b.remote) return true;
	const url = pushUrl(hero, a.remote);
	return url !== "" && url === pushUrl(hero, b.remote);
}

/**
 * Where a branch's records go, its record target: its explicit push target when a push refspec maps it (push-target-source),
 * else its upstream; nothing when it has neither. Every record push resolves through here. A split branch whose refspec maps
 * it to its upstream or to origin's trunk is refused (land-onto-trunk-guard): nosedive never records onto either from a split home.
 */
export function recordTarget(hero: Hero, branch: string): Upstream | undefined {
	const target = pushTargetOf(hero, branch);
	if (!target) return upstreamOf(hero, branch);
	if (!isSplit(hero, branch)) return target;
	const up = upstreamOf(hero, branch);
	const trunk = { remote: "origin", name: heroTrunk(hero) };
	const hit = up && sameBranch(hero, target, up) ? `its upstream, ${up.remote}/${up.name}` : runGit(hero.dir, "remote", "get-url", "origin").ok && sameBranch(hero, target, trunk) ? `origin's trunk, ${trunk.name}` : undefined;
	if (hit) throw new Error(`${branch} is split, and its push refspec sends its records to ${target.remote}/${target.name}, which is ${hit}: nosedive never records there from a split home, so nothing was pushed: map ${branch} to its pilot branch in remote.${target.remote}.push`);
	return target;
}

/** A dive's home with its record target, refusing one with none: the dive's records would be stranded in a local branch (records-on-jumped-branch). */
export function homeTarget(hero: Hero, home: string): Upstream {
	const up = recordTarget(hero, home);
	if (!up) throw new Error(`${home} has no upstream or push target, so the dive's records would be stranded here: push it first, as \`git push -u origin ${home}\``);
	return up;
}

/** Runs a git command that must succeed, naming it when it does not. */
function must(dir: string, ...args: string[]): string {
	const result = runGit(dir, ...args);
	if (!result.ok) throw new Error(`git ${args.join(" ")} failed in ${dir}: ${result.text}`);
	return result.text;
}

/** `<sha> <subject>` of each commit, as jump lists what it published. */
function listed(commits: { sha: string; subject: string }[]): string[] {
	return commits.map((commit) => `${commit.sha.slice(0, 7)} ${commit.subject}`);
}

/** A refusal a plan's commit met because something moved, which a command plans again from a fresh fetch (at most three times). */
export class Stale extends Error {}

/** Carries a plan out; a refusal says what was done, and a stale one is the cue to plan again. */
export function carry(plan: Plan, command: string): void {
	const done = commitPlan(plan, command);
	if (done.ok) return;
	const message = describeRefusal(done.refusal);
	// Planning again cannot free a branch another worktree holds.
	throw done.refusal.kind === "stale" && !/is checked out in/.test(done.refusal.detail) ? new Stale(message) : new Error(message);
}

/** Plans and carries out again from a fresh fetch while the commit finds the world moved, at most three times. */
export async function replanning<T>(attempt: () => Promise<T> | T): Promise<T> {
	for (let tries = 0; ; tries++) {
		try {
			return await attempt();
		} catch (error) {
			if (!(error instanceof Stale) || tries === 2) throw error;
		}
	}
}

/**
 * The home's record target: its own (its push target or upstream), or origin's trunk when the home has neither and shares history
 * with it, adopted in memory only; the config that would keep it is for the commit to write (jump-adopts-trunk-sharing-history).
 * A home with a push target and no upstream adopts nothing.
 */
export function resolveTarget(hero: Hero, home: string): { up: Upstream; adopted?: string; config: [string, string][] } {
	const own = recordTarget(hero, home);
	if (own) return { up: own, config: [] };
	// Origin's own word for its default branch, not a possibly stale origin/HEAD; offline is no reason to say the home has no upstream.
	const asked = runGit(hero.dir, "ls-remote", "--symref", "origin", "HEAD");
	if (!asked.ok) throw new Error(`cannot reach origin to find ${home}'s trunk, so nothing was changed (offline?): ${asked.text}`);
	const trunk = /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(asked.text)?.[1] ?? originTrunk(hero.dir);
	const up: Upstream = { remote: "origin", name: trunk, ref: `refs/remotes/origin/${trunk}` };
	const fetched = runGit(hero.dir, "fetch", "-q", "origin", `+refs/heads/${trunk}:${up.ref}`);
	if (!fetched.ok) throw new Error(`cannot fetch origin/${trunk}, so ${home} was left without an upstream (offline?): ${fetched.text}`);
	if (!runGit(hero.dir, "merge-base", up.ref, `refs/heads/${home}`).ok) return { up: homeTarget(hero, home), config: [] };
	return { up, adopted: `jump: ${home} had no upstream; set it to origin/${trunk}, which it is cut from`, config: [[`branch.${home}.remote`, "origin"], [`branch.${home}.merge`, `refs/heads/${trunk}`]] };
}

/** Fetches a home's record target and reads its sha once, which every lease and range is built on, and the nosedive refs from origin; refuses when either fails, rather than go on with a tracking ref gone stale. */
export function fetchHome(hero: Hero, up: Upstream): Sha {
	const ref = `refs/heads/${up.name}`;
	let tip: Sha | null | undefined;
	let why = "";
	try {
		tip = fetchExact(hero.dir, up.remote, [ref])[ref];
	} catch (error) {
		why = `: ${(error as Error).message}`;
	}
	if (!tip) throw new Error(`cannot fetch ${up.remote}/${up.name}, so nothing was changed (offline, or the branch is gone?)${why}`);
	const refs = runGit(hero.dir, "fetch", "-q", "--prune", "origin", "+refs/nosedive/*:refs/nosedive/*");
	if (!refs.ok) throw new Error(`cannot fetch origin's nosedive refs, so nothing was changed (offline?): ${refs.text}`);
	return tip;
}

/**
 * What a home's unpushed commits become on its upstream, worked out off to the side: no working tree, no ref and no remote is
 * touched. `upstream` is the sha the plan is leased on. Refused when any commit is not nosedive's, or one conflicts with the
 * upstream as it moved. The convention that a commit with nosedive as committer is nosedive's is no proof of who made it.
 * `set` is what a push of `tip` newly publishes: nosedive's own commits, or the ones the replay made.
 */
export type HomePlan = { home: string; up: Upstream; old: Sha; upstream: Sha; tip: Sha; set: Set<Sha>; ahead: { sha: string; subject: string }[]; published: { sha: string; subject: string }[] };

export function planHome(hero: Hero, home: string, up: Upstream, upstream: Sha): HomePlan {
	const plan = planHomeOnto(hero, home, up, upstream);
	// What a push of the tip newly publishes, which a replay may have made fewer than the home held.
	return { ...plan, published: ownedRange(hero.dir, upstream, plan.tip) };
}

function planHomeOnto(hero: Hero, home: string, up: Upstream, upstream: Sha): Omit<HomePlan, "published"> {
	const old = must(hero.dir, "rev-parse", `refs/heads/${home}`);
	const ahead = ownedRange(hero.dir, upstream, old);
	const others = ahead.filter((commit) => !commit.own);
	const rewritten = others.length > 0 ? rewriteRefusal(hero, home, up, upstream, old, ahead) : undefined;
	if (rewritten) throw new Error(rewritten);
	if (others.length > 0) throw new Error(`${home} holds ${others.length} commit${others.length === 1 ? "" : "s"} ${up.remote}/${up.name} lacks that nosedive did not commit: push or drop ${others.length === 1 ? "it" : "them"} first:\n  ${listed(others).join("\n  ")}`);
	if (must(hero.dir, "rev-list", "--count", `${old}..${upstream}`) === "0") return { home, up, old, upstream, tip: old, set: new Set(ahead.map((commit) => commit.sha)), ahead };
	if (ahead.some((commit) => commit.merge)) throw new Error(`${home} holds a merge commit ${up.remote}/${up.name} lacks, which is not replayed onto a moved upstream: push or drop it first`);
	const replayed = replay(hero.dir, ahead.map((commit) => commit.sha), upstream);
	if ("conflict" in replayed) throw new Error(`the ${ahead.length} commit${ahead.length === 1 ? "" : "s"} nosedive made on ${home} conflict${ahead.length === 1 ? "s" : ""} with ${up.remote}/${up.name} as it moved, so nothing was changed: push or drop ${ahead.length === 1 ? "it" : "them"} first: ${replayed.conflict}`);
	return { home, up, old, upstream, tip: replayed.tip, set: replayed.made, ahead };
}

/**
 * On a split home whose record target was rewritten (the pilot rebased the pilot branch onto main and force pushed it) since the
 * home last had it, the refusal naming that rewrite and the reset: every commit the home holds that nosedive did not make is on the
 * target under another hash (`git cherry` marks it `-`). Legacy never resets a home itself. Nothing for any other home: an unpushed
 * rebase holds main's commits, which the target lacks, and is refused as any commit nosedive did not make.
 */
export function rewriteRefusal(hero: Hero, home: string, up: Upstream, target: Sha, old: Sha, ahead: { sha: string; subject: string; own: boolean }[]): string | undefined {
	if (!isSplit(hero, home)) return undefined;
	const marks = new Map(runGit(hero.dir, "cherry", target, old).text.split("\n").filter(Boolean).map((line) => [line.slice(2), line[0]] as const));
	const others = ahead.filter((commit) => !commit.own);
	if (others.length === 0 || !others.every((commit) => marks.get(commit.sha) === "-")) return undefined;
	const moved = ahead.filter((commit) => marks.get(commit.sha) === "-").length;
	const fresh = ahead.filter((commit) => marks.get(commit.sha) !== "-");
	const to = `${up.remote}/${up.name}`;
	return [
		`${to} was rewritten (rebased and force pushed) since ${home} last had it: ${home} holds the old copies of ${moved} commit${moved === 1 ? "" : "s"} ${to} now holds under other hashes, so nothing was changed.`,
		`Legacy never resets a home: with no dive on deck, from the checkout on ${home}, reset it onto the rewritten branch: git reset --keep ${resetPoint(hero, up, target)}${fresh.length > 0 ? `, then cherry-pick the ${fresh.length} commit${fresh.length === 1 ? "" : "s"} nosedive made there that ${to} lacks:\n  ${listed(fresh).join("\n  ")}` : ""}`,
	].join("\n");
}

/**
 * What the rewrite refusal's reset names: the target's own remote-tracking ref (`%(push)`, where its push remote's fetch refspec
 * maps it: `origin/nosedive/pilot/<pilot>` in the runbook's setup, never `<pushRemote>/<name>`) when it holds the tip just fetched;
 * else that tip's sha, so the reset never lands on a stale or missing ref. Legacy moves no ref to make it resolve.
 */
function resetPoint(hero: Hero, up: Upstream, target: Sha): string {
	const tracking = runGit(hero.dir, "rev-parse", "--verify", "-q", `${up.ref}^{commit}`);
	return tracking.ok && tracking.text === target && up.ref.startsWith("refs/remotes/") ? up.ref.slice("refs/remotes/".length) : target;
}

/** The remote update that publishes a home plan's commits and, last, a record on top of them. */
export function homeUpdate(plan: HomePlan, tip: Sha, also: Iterable<Sha> = []): RemoteUpdate {
	return { ref: `refs/heads/${plan.up.name}`, old: plan.upstream, new: tip, fastForward: true, publishes: new Set([...plan.set, ...also]) };
}

/**
 * Refuses, on the home as just fetched and planned, a dive that is over or not held by this checkout: a retry works from a
 * fresh fetch, and another invocation may have landed, bailed or taken the dive since this one began.
 */
export function assertHeld(hero: Hero, dive: Dive, tip: Sha, landed?: Sha): void {
	// The home's tip is the land record this checkout wrote down before it pushed it: the dive is over by its own hand, and only its cleanup is left.
	if (landed && tip === landed) return;
	const id = String(dive.doc.fm.id);
	const name = String(dive.doc.fm.name);
	const doc = docAt(hero.dir, tip, keyOf(hero, dive.doc));
	if (!doc) throw new Error(`dive ${name} is not on ${dive.home} as just fetched, so nothing was changed`);
	for (const linker of dive.hung.by) {
		const there = docAt(hero.dir, tip, keyOf(hero, linker));
		const over = there && stateLinksOf(there).find((link) => link.id === id && isOver(link.state));
		if (over) throw new Error(`dive ${name} is over: it ${over.state}, as ${dive.home} now has it, so nothing was changed`);
	}
	const diver = (doc.fm.meta as { diver?: unknown } | undefined)?.diver;
	if (typeof diver !== "string" || diver.split("#")[1] !== dive.token) throw new Error(`dive ${name} is no longer held by this checkout, as ${dive.home} now has it, so nothing was changed`);
}

/** The commits `tip` adds to a remote ref that held `old`, as git lists them now; for a dive's own ref, every one of which is the dive's work (dive-work-is-the-divers). */
export function diveWork(dir: string, tip: Sha, old: Sha | null): Set<Sha> {
	return new Set(must(dir, "rev-list", tip, ...(old ? ["--not", old] : ["--not", "--remotes=origin"])).split("\n").filter(Boolean));
}



/** Fetches a repo's branches and nosedive refs from origin. */
export function fetchAll(dir: string): void {
	const fetched = runGit(dir, "fetch", "-q", "--prune", "origin", "+refs/heads/*:refs/remotes/origin/*", "+refs/nosedive/*:refs/nosedive/*");
	if (!fetched.ok) throw new Error(`cannot fetch origin in ${dir}, so nothing was planned: ${fetched.text}`);
}

/**
 * The `pushurl`s legacy nosedive (up to 2026.9.18) wrote into each checkout's worktree config to block pushes, by what they
 * blocked. Its land pushed to the resolved url, past them; the loop pushes to `origin`, which they break (render-sentinels-dropped).
 */
export const RENDER_SENTINELS: Record<string, string> = {
	"nosedive-render-587d3f73-2534-5179-b111-ce6c83d6814d": "land-only",
	"nosedive-render-c4e93002-2925-58bd-9b70-d917017a9fc7": "read-only",
};

/** Removes the render sentinels from each checkout's worktree-scoped `remote.origin.pushurl`, saying one line for each checkout it changed; any other pushurl is left. */
export function dropRenderSentinels(scopes: { name: string; dir: string }[], say: (line: string) => void): void {
	for (const { name, dir } of scopes) {
		if (!existsSync(dir)) continue;
		const found = runGit(dir, "config", "--show-scope", "--get-all", "remote.origin.pushurl")
			.text.split("\n")
			.map((line) => line.split("\t") as [string, string | undefined])
			.filter(([scope, value]) => scope === "worktree" && value !== undefined && value in RENDER_SENTINELS)
			.map(([, value]) => value!);
		const dropped = [...new Set(found)];
		if (dropped.length === 0) continue;
		for (const value of dropped) {
			const unset = runGit(dir, "config", "--worktree", "--fixed-value", "--unset-all", "remote.origin.pushurl", value);
			if (!unset.ok) throw new Error(`cannot remove legacy nosedive's ${RENDER_SENTINELS[value]} pushurl from ${name}'s worktree config: ${unset.text}`);
		}
		say(`${name}: removed legacy nosedive's ${dropped.map((value) => RENDER_SENTINELS[value]).join(" and ")} pushurl (${dropped.join(", ")}) from its worktree config`);
	}
}

/**
 * Where a dive's work is kept on each repo's origin, whichever checkout of the hero packs it: its first pack at
 * `refs/nosedive/<hero id>/dives/<dive id>`, generation 0, and each later one at a fresh `<that>.<n>`, generation n. A ref
 * already on origin is never moved or deleted, so a pack needs no right to force push or delete there (append-only-dive-refs).
 */
export function diveRef(hero: Hero, diveId: string, generation = 0): string {
	return `refs/nosedive/${hero.id}/dives/${diveId}${generation > 0 ? `.${generation}` : ""}`;
}

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A dive ref's generation, which orders the dive's packs: n for `refs/nosedive/<hero id>/dives/<dive id>.<n>`, 0 for the bare
 * `refs/nosedive/<hero id>/dives/<dive id>`, -1 for the name from before hero-dive-refs,
 * `refs/nosedive/dives/<hero id>/<hero branch>/<dive id>`; nothing for any other ref, another hero's included. With no hero
 * id, a hero that has none, any hero's segment matches.
 */
export function diveRefGeneration(ref: string, heroId: string | undefined, diveId: string): number | undefined {
	const hero = heroId === undefined ? "[^/]+" : literal(heroId);
	const own = new RegExp(`^refs/nosedive/${hero}/dives/${literal(diveId)}(?:\\.([1-9][0-9]*))?$`).exec(ref);
	if (own) return Number(own[1] ?? 0);
	return new RegExp(`^refs/nosedive/dives/${hero}/.+/${literal(diveId)}$`).test(ref) ? -1 : undefined;
}

/**
 * The generation a dive's record names in a repo: the newest of the dive's refs holding the sha its doc recorded at the last
 * jump or pack. Every ref of the dive at that generation or older is one it has seen, superseded by that record; nothing when
 * no ref holds the recorded sha or it holds only under a name from before hero-dive-refs.
 */
export function recordedGeneration(refs: { sha: string; generation: number }[], recorded: string | undefined): number | undefined {
	if (recorded === undefined) return undefined;
	const held = refs.filter((each) => each.sha === recorded && each.generation >= 0).map((each) => each.generation);
	return held.length > 0 ? Math.max(...held) : undefined;
}

/** Whether a dive ref is superseded by the record: at or before the generation the record names. */
export function superseded(generation: number, recorded: number | undefined): boolean {
	return recorded !== undefined && generation <= recorded;
}

/** The subject of the commit pack makes of uncommitted work, which jump undoes. */
export function wip(dive: Doc): string {
	return `pack(${String(dive.fm.name)}): work in progress`;
}

/** Whether a commit's subject is this dive's work in progress, as pack names it, or as it named it while feats grouped the loop's commits, whatever the feat's name; another dive's is not. */
export function isWip(dive: Doc, subject: string): boolean {
	const name = String(dive.fm.name);
	return subject === `pack(${name}): work in progress` || /^(?:feat\([^)]*\): pack |pack: )work in progress on (.*)$/.exec(subject)?.[1] === name;
}

/** Whether a ref holds the dive's work, under any of its generations' names or the hero's name from before hero-dive-refs. */
export function isDiveRef(ref: string, heroId: string | undefined, diveId: string): boolean {
	return diveRefGeneration(ref, heroId, diveId) !== undefined;
}

/** A ref of a dive with its sha and generation. */
export type DiveRef = { ref: string; sha: string; generation: number };

/** Orders a dive's refs newest first: the highest generation, then, within one, the newest commit as this repo has it. */
function newestFirst(dir: string, refs: DiveRef[]): DiveRef[] {
	const time = (sha: string) => Number(runGit(dir, "log", "-1", "--format=%ct", sha).text || 0);
	return refs.sort((a, b) => b.generation - a.generation || time(b.sha) - time(a.sha));
}

/** Every ref of the dive on origin, under any name it was pushed to, newest first (see newestFirst), as origin has them now. */
export function diveRefs(dir: string, heroId: string | undefined, diveId: string): DiveRef[] {
	return newestFirst(
		dir,
		runGit(dir, "ls-remote", "origin", "refs/nosedive/*")
			.text.split("\n")
			.filter(Boolean)
			.flatMap((line) => {
				const [sha, ref] = line.split("\t") as [string, string];
				const generation = diveRefGeneration(ref, heroId, diveId);
				return generation === undefined ? [] : [{ ref, sha, generation }];
			}),
	);
}

/** The dive's refs among this repo's local refs, as last fetched, newest first (see newestFirst). */
export function newestDiveRefs(dir: string, heroId: string | undefined, diveId: string): DiveRef[] {
	return newestFirst(dir, localDiveRefs(dir, heroId, diveId));
}

/**
 * Which of a dive's refs, newest first, jump takes the dive's work from: the newest holding the sha the dive's record names,
 * so a ref an older version moved in place, under a lower generation, is not passed over for an older pack's higher one
 * (record-picks-the-ref); else the newest. Nothing when the dive has none.
 */
export function takenDiveRef(refs: DiveRef[], recorded: string | undefined): DiveRef | undefined {
	return (recorded === undefined ? undefined : refs.find(({ sha }) => sha === recorded)) ?? refs[0];
}

/** Where commits moved off are kept on this machine: outside `refs/nosedive`, which a fetch prunes to what origin holds. */
const ORPHANS = "refs/nosedive-orphans";

/** The commits `tip` holds that no branch or nosedive ref on origin does, as last fetched, nor a local orphan ref, by sha and subject. */
export function unpushed(dir: string, tip = "HEAD"): string[] {
	return runGit(dir, "log", "--format=%h %s", tip, "--not", "--remotes=origin", "--glob=refs/nosedive/*", `--glob=${ORPHANS}/*`).text.split("\n").filter(Boolean);
}

/**
 * The local ref that keeps `tip` when moving off it would leave commits no ref on origin holds, and the move that makes it;
 * nothing when it holds none. Never pushed: an orphan is a person's commit made outside any dive (dive-work-is-the-divers).
 */
export function keepOrphans(hero: Hero, dir: string, tip: Sha): { ref: string; commits: string[]; move: LocalMove } | undefined {
	const commits = unpushed(dir, tip);
	if (commits.length === 0) return undefined;
	const ref = `${ORPHANS}/${hero.id}/${tip}`;
	return { ref, commits, move: { ref, old: runGit(dir, "rev-parse", "--verify", "-q", ref).text || null, new: tip } };
}



/** The repo's trunk: its `meta.trunk`, else the branch origin's HEAD named when last fetched. */
export function trunkOf(repo: Doc, dir: string): string {
	const trunk = (repo.fm.meta as { trunk?: unknown } | undefined)?.trunk;
	if (typeof trunk === "string") return trunk;
	return existsSync(dir) ? originTrunk(dir) : "main";
}

/** The branch origin's HEAD named when last fetched, else main. */
function originTrunk(dir: string): string {
	return runGit(dir, "symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD").text.replace(/^origin\//, "") || "main";
}

/** Where a scope's work starts: its work branch on origin when there is one, else trunk. */
export function baseOf(scope: { dir: string; branch?: string; trunk: string }): string {
	const branch = `refs/remotes/origin/${scope.branch}`;
	return scope.branch && runGit(scope.dir, "rev-parse", "--verify", "-q", branch).ok ? branch : `refs/remotes/origin/${scope.trunk}`;
}


/**
 * The ignored files a pack keeps: all but those an install or a build remakes, and none under a workspace. Only regular
 * files: git lists a symlink as a file, but a zip holds bytes, and one to a directory cannot be read as a file at all.
 * None under a link either: on Windows git lists the files inside a junction as if they were the checkout's own.
 */
function ignoredFiles(hero: Hero, dir: string, includeRebuildable: boolean): string[] {
	const isSpared = spared(hero, dir);
	const linked = new Map<string, boolean>();
	const isLink = (path: string) => {
		if (!linked.has(path)) linked.set(path, lstatSync(join(dir, path)).isSymbolicLink());
		return linked.get(path)!;
	};
	const isFile = (file: string) => {
		try {
			const parts = file.split("/");
			if (parts.slice(0, -1).some((_, i) => isLink(parts.slice(0, i + 1).join("/")))) return false;
			return lstatSync(join(dir, file)).isFile();
		} catch {
			return false;
		}
	};
	return runGit(dir, "ls-files", "--others", "--ignored", "--exclude-standard")
		.text.split("\n")
		.filter((file) => file && (includeRebuildable || !REBUILDABLE.test(file)) && !isSpared(file) && isFile(file));
}

function keepable(hero: Hero, dir: string): string[] {
	return ignoredFiles(hero, dir, false);
}

/** Ignored link entries git reaches through on Windows; the entry may move, but its target is never read or removed. */
function ignoredLinks(hero: Hero, dir: string): string[] {
	const isSpared = spared(hero, dir);
	const links = new Set<string>();
	for (const file of runGit(dir, "ls-files", "--others", "--ignored", "--exclude-standard").text.split("\n").filter(Boolean)) {
		const parts = file.split("/");
		for (let i = 0; i < parts.length; i++) {
			const path = parts.slice(0, i + 1).join("/");
			try {
				if (!isSpared(path) && lstatSync(join(dir, path)).isSymbolicLink()) links.add(path);
			} catch {}
			if (links.has(path)) break;
		}
	}
	return [...links];
}

/** Whether a path in a checkout lies under a workspace it holds, its repo's own or the hero's, which jump and pack never touch. */
function spared(hero: Hero, dir: string): (path: string) => boolean {
	const inside = [readRepoConfig(dir)?.workspace, hero.workspace].flatMap((workspace) => {
		if (!workspace) return [];
		const path = relative(dir, workspace).replace(/\\/g, "/");
		return path.startsWith("..") || isAbsolute(path) ? [] : [path ? `${path}/` : ""];
	});
	return (path) => inside.some((prefix) => path.startsWith(prefix));
}

/**
 * The hero's packs, one place for every checkout of it: the main checkout's `.nosedive/local/packs`, found by git's common
 * dir as dehydrate-repo.workspace finds a checkout's cache, or `<common dir>/nosedive/packs` when the common dir is no `.git`
 * in a work tree (a bare repo, a separate git dir). Packs a checkout still keeps in its own `.nosedive/local/packs`, where
 * they were before, are moved there first, so none is lost or missed. Resolved, and moved, once per hero a command loads.
 */
function packsDir(hero: Hero): string {
	const known = resolvedPacks.get(hero);
	if (known !== undefined) return known;
	const own = join(hero.dir, ".nosedive", "local", "packs");
	const common = runGit(hero.dir, "rev-parse", "--path-format=absolute", "--git-common-dir");
	let shared = own;
	if (common.ok) {
		const main = dirname(common.text);
		const inTree = basename(common.text) === ".git" && samePath(runGit(main, "rev-parse", "--path-format=absolute", "--git-common-dir").text, common.text);
		shared = inTree ? join(main, ".nosedive", "local", "packs") : join(common.text, "nosedive", "packs");
		// The same folder reached by another path (a symlink, a junction, /tmp's real path) is no move: compared resolved.
		if (!samePath(own, shared)) movePacks(own, shared);
	}
	resolvedPacks.set(hero, shared);
	return shared;
}

const resolvedPacks = new WeakMap<Hero, string>();

/** A path as the filesystem resolves it: its nearest existing ancestor's real path, the rest joined on. */
function canonical(path: string): string {
	const full = resolve(path);
	try {
		return realpathSync.native(full);
	} catch {}
	const parent = dirname(full);
	return parent === full ? full : join(canonical(parent), basename(full));
}

function samePath(a: string, b: string): boolean {
	const [x, y] = [canonical(a), canonical(b)];
	return process.platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y;
}

/** Moves every pack under `from` to the same place under `to`; one already there is kept, and the moved one goes to orphans beside it. */
function movePacks(from: string, to: string): void {
	if (!existsSync(from) || samePath(from, to)) return;
	for (const entry of readdirSync(from, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile()) continue;
		const path = join(entry.parentPath, entry.name);
		const rel = relative(from, path);
		if (moveExclusive(path, join(to, rel))) continue;
		const orphan = join(to, "orphans", `${rel.replace(/[\\/]/g, "-").replace(/\.zip$/, "")}-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.zip`);
		if (!moveExclusive(path, orphan)) throw new Error(`${path} could not be moved to ${orphan}: it exists`);
	}
	rmEmpty(from);
}

/**
 * Moves a file to `to` only if nothing is there, atomically: a hard link then the unlink, or an exclusive copy where links
 * cannot be made (another device, a filesystem without them). False, the file left where it is, when `to` exists.
 */
function moveExclusive(from: string, to: string): boolean {
	mkdirSync(dirname(to), { recursive: true });
	try {
		linkSync(from, to);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "EEXIST") return false;
		if (code !== "EXDEV" && code !== "EPERM" && code !== "ENOTSUP" && code !== "ENOSYS") throw error;
		try {
			copyFileSync(from, to, constants.COPYFILE_EXCL);
		} catch (copying) {
			if ((copying as NodeJS.ErrnoException).code === "EEXIST") return false;
			// COPYFILE_EXCL means nothing was at `to` before: whatever is there now is this copy's part, so it goes.
			rmSync(to, { force: true });
			throw copying;
		}
	}
	unlinkSync(from);
	return true;
}

/** Where a dive keeps a repo's pack: under its feat, by dive, so two dives of a feat never share one. */
function divePack(hero: Hero, featId: string, diveId: string, repo: string): string {
	return join(packsDir(hero), featId, diveId, `${repo}.zip`);
}

/** A feat's packs of a repo: each dive's, and the feat-level one packs were before they were kept by dive. */
function featPacks(packs: string, featId: string, repo: string): string[] {
	const dir = join(packs, featId);
	let entries;
	try {
		entries = readdirSync(dir, { withFileTypes: true });
	} catch {
		return [];
	}
	const dives = entries.filter((entry) => entry.isDirectory()).map((entry) => join(dir, entry.name, `${repo}.zip`));
	return [join(dir, `${repo}.zip`), ...dives].filter(isFile);
}

function isFile(path: string): boolean {
	try {
		return statSync(path).isFile();
	} catch {
		return false;
	}
}

/** The pack a dive's jump restores for a repo: its own, else its feat's newest, so a new dive inherits the feat's ignored files. */
function packToRestore(hero: Hero, featId: string, diveId: string, repo: string): string | undefined {
	const own = divePack(hero, featId, diveId, repo);
	if (isFile(own)) return own;
	return featPacks(packsDir(hero), featId, repo).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}

/**
 * Writes a dive's own pack of a repo, never another dive's nor the feat-level one. A dive with nothing to keep gets an
 * empty pack, not none, so its next jump restores nothing rather than falling back to the feat's: a file it deleted stays gone.
 */
function writeDivePack(path: string, files: Record<string, Uint8Array>): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, zipSync(files));
}

function rmEmpty(dir: string): void {
	for (const entry of readdirSync(dir, { withFileTypes: true })) if (entry.isDirectory()) rmEmpty(join(dir, entry.name));
	try { rmdirSync(dir); } catch {}
}

function read(dir: string, files: string[]): Record<string, Uint8Array> {
	return Object.fromEntries(files.map((file) => [file, new Uint8Array(readFileSync(join(dir, file)))]));
}

/** Atomically stages a rebuildable path; only the staged bytes are deleted, while mismatches are restored exclusively. */
export function removeRebuildable(path: string, staged: string, digest: string, afterRename?: () => void): boolean {
	mkdirSync(dirname(staged), { recursive: true });
	renameSync(path, staged);
	afterRename?.();
	if (createHash("sha256").update(readFileSync(staged)).digest("hex") === digest) {
		unlinkSync(staged);
		return true;
	}
	try {
		copyFileSync(staged, path, constants.COPYFILE_EXCL);
		unlinkSync(staged);
		return false;
	} catch (error) {
		throw new Error(`changed rebuildable bytes were kept in ${staged} because they could not be restored without overwriting ${path}: ${(error as Error).message}`);
	}
}

/** Moves each orphan candidate before reading it, so later cleanup can touch only the staged paths. */
export function stageOrphans(dir: string, files: string[], staging: string, afterRename?: () => void): Record<string, Uint8Array> {
	for (const file of files) {
		const to = join(staging, file);
		mkdirSync(dirname(to), { recursive: true });
		renameSync(join(dir, file), to);
	}
	afterRename?.();
	for (const file of files) if (!lstatSync(join(staging, file)).isFile()) throw new Error(`${file} changed type while it was being saved; it was kept in ${staging}`);
	return read(staging, files);
}

/** Zips a scope's keepable ignored files to the dive's pack under its feat, replacing it, an empty pack when there are none; returns how many. */
export function packIgnored(hero: Hero, featId: string, diveId: string, scope: { name: string; dir: string }): number {
	const path = divePack(hero, featId, diveId, scope.name);
	const files = existsSync(scope.dir) ? keepable(hero, scope.dir) : [];
	writeDivePack(path, read(scope.dir, files));
	return files.length;
}

/** After publication, atomically moves ignored files into same-filesystem staging, then packs exactly those bytes. */
/** What a put-down will clear from a checkout: the files it packs, the rebuildable ones it only removes, each with its bytes' digest as seen, and the links it only unlinks. */
export type IgnoredSeen = { packed: string[]; rebuildable: Map<string, string>; links: string[] };

/** What is ignored in a checkout as it is now, each rebuildable file with a digest, so only that exact file is ever removed. */
export function seeIgnored(hero: Hero, dir: string): IgnoredSeen {
	const packed = ignoredFiles(hero, dir, false);
	const rebuildable = new Map<string, string>();
	for (const file of ignoredFiles(hero, dir, true)) {
		if (packed.includes(file)) continue;
		try {
			rebuildable.set(file, createHash("sha256").update(readFileSync(join(dir, file))).digest("hex"));
		} catch {}
	}
	return { packed, rebuildable, links: ignoredLinks(hero, dir) };
}

function stageAndPackIgnored(hero: Hero, featId: string, diveId: string, scope: { name: string; dir: string }, seen: IgnoredSeen): number {
	const files = seen.packed;
	const path = divePack(hero, featId, diveId, scope.name);
	if (files.length === 0 && seen.rebuildable.size === 0 && seen.links.length === 0) {
		writeDivePack(path, {});
		return 0;
	}
	const staging = mkdtempSync(join(scope.dir, ".nosedive-pack-"));
	const moved: string[] = [];
	const left: string[] = [];
	try {
		for (const file of files) {
			const from = join(scope.dir, file);
			// A path that is no longer a file, as it was when listed, is left where it is, whatever it now holds.
			let isFile = false;
			try {
				isFile = lstatSync(from).isFile();
			} catch {}
			if (!isFile) {
				left.push(file);
				continue;
			}
			const to = join(staging, file);
			mkdirSync(dirname(to), { recursive: true });
			renameSync(from, to);
			moved.push(file);
		}
		// What is zipped is what was moved, whatever it held by then; only that is deleted.
		writeDivePack(path, read(staging, moved));
		const dirs = new Set(moved.flatMap((file) => {
			const parts = file.split("/");
			return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
		}));
		// A rebuildable file goes only if it is still the file that was seen; a link goes as a link, its target never touched.
		for (const [file, digest] of seen.rebuildable) {
			const live = join(scope.dir, file);
			let isFile = false;
			try { isFile = lstatSync(live).isFile(); } catch {}
			if (isFile && removeRebuildable(live, join(staging, ".rebuildable", file), digest)) {
				const parts = file.split("/");
				for (let i = parts.length - 1; i > 0; i--) dirs.add(parts.slice(0, i).join("/"));
			}
		}
		for (const link of seen.links) {
			const path = join(scope.dir, link);
			try {
				if (lstatSync(path).isSymbolicLink()) {
					try { unlinkSync(path); } catch { rmdirSync(path); }
				}
			} catch {}
		}
		for (const dir of [...dirs].sort((a, b) => b.length - a.length)) {
			try { rmdirSync(join(scope.dir, dir)); } catch {}
		}
		rmSync(staging, { recursive: true, force: true });
	} catch (error) {
		throw new Error(`ignored files were kept in ${staging} because their pack could not be completed: ${(error as Error).message}`);
	}
	if (left.length > 0) throw new Error(`${scope.name} was put down, but ${left.length} ignored path${left.length === 1 ? " is" : "s are"} no longer the file listed and ${left.length === 1 ? "was" : "were"} left in place, out of the pack: ${left.join(", ")}`);
	return moved.length;
}

/**
 * Swaps a checkout's keepable ignored files for the dive's pack, or its feat's newest. Files no pack of the repo
 * matches are zipped to an orphan pack first, whose path it returns.
 */
export function swapIgnored(hero: Hero, featId: string, diveId: string, scope: { name: string; dir: string }): string | undefined {
	const files = keepable(hero, scope.dir);
	let orphaned: string | undefined;
	if (files.length > 0) {
		const staging = mkdtempSync(join(scope.dir, ".nosedive-orphan-"));
		try {
			const current = stageOrphans(scope.dir, files, staging);
			// Files there are never matched by an empty pack, a dive's that kept nothing: they go to orphans.
			if (!repoPacks(hero, scope.name).some((pack) => same(current, unzipSync(new Uint8Array(readFileSync(pack)))))) orphaned = writeOrphanPack(hero, scope.name, current);
			rmSync(staging, { recursive: true });
		} catch (error) {
			throw new Error(`ignored files were kept in ${staging} because their orphan pack could not be completed: ${(error as Error).message}`);
		}
	}
	const pack = packToRestore(hero, featId, diveId, scope.name);
	if (pack) {
		// A path the destination tracks is the tree's, never a pack entry's to overwrite.
		const tracked = new Set(runGit(scope.dir, "ls-files").text.split("\n").filter(Boolean));
		const blocked: Record<string, Uint8Array> = {};
		for (const [file, bytes] of Object.entries(unzipSync(new Uint8Array(readFileSync(pack))))) {
			if (tracked.has(file)) continue;
			const path = join(scope.dir, file);
			try {
				lstatSync(path);
				blocked[file] = bytes;
				continue;
			} catch {}
			mkdirSync(dirname(path), { recursive: true });
			try {
				writeFileSync(path, bytes, { flag: "wx" });
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "EEXIST") blocked[file] = bytes;
				else throw error;
			}
		}
		if (Object.keys(blocked).length > 0) orphaned = writeOrphanPack(hero, `${scope.name}-blocked`, blocked);
	}
	return orphaned;
}

function writeOrphanPack(hero: Hero, name: string, files: Record<string, Uint8Array>): string {
	const path = join(packsDir(hero), "orphans", `${name}-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.zip`);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, zipSync(files), { flag: "wx" });
	return path;
}

/** Every pack of a repo, across feats and their dives, orphans left out. */
function repoPacks(hero: Hero, name: string): string[] {
	const dir = packsDir(hero);
	if (!existsSync(dir)) return [];
	return readdirSync(dir).filter((feat) => feat !== "orphans").flatMap((feat) => featPacks(dir, feat, name));
}

function same(a: Record<string, Uint8Array>, b: Record<string, Uint8Array>): boolean {
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => b[key] !== undefined && Buffer.compare(a[key]!, b[key]!) === 0);
}

/** Whether the hero registers the doc as a repo (core's repo kind, by place). */
function isRepo(hero: Hero, id: string): boolean {
	const doc = heroDoc(hero, id);
	const kind = doc && docKind(doc);
	return kind?.owner === CORE_OWNER && kind.name === "repo";
}

/** The work scopes a feat or dive names: `- <repo>: { work-branch, ref }`, or a bare repo quid, read-only, of a repo the hero registers; any other entry is not work's to read. */
export function readScopes(hero: Hero, doc: Doc): ScopeEntry[] {
	const scopes = Array.isArray(doc.fm.scopes) ? doc.fm.scopes : [];
	return scopes.flatMap((entry): ScopeEntry[] => {
		if (typeof entry === "string") return isRepo(hero, entry) ? [{ repoId: entry }] : [];
		if (!entry || typeof entry !== "object") return [];
		return Object.entries(entry as Record<string, Record<string, unknown> | null>)
			.filter(([repoId]) => isRepo(hero, repoId))
			.map(([repoId, value]) => ({
				repoId,
				branch: typeof value?.["work-branch"] === "string" ? value["work-branch"] : undefined,
				ref: typeof value?.ref === "string" ? value.ref : undefined,
			}));
	});
}

/** The hero's dive ref as a dive last saw it, in its scope keyed by the hero's id. */
export function heroRef(hero: Hero, doc: Doc): string | undefined {
	const entries = Array.isArray(doc.fm.scopes) ? doc.fm.scopes : [];
	for (const entry of entries) {
		const value = entry && typeof entry === "object" ? (entry as Record<string, { ref?: unknown } | null>)[hero.id!] : undefined;
		if (typeof value?.ref === "string") return value.ref;
	}
	return undefined;
}

/** A dive's work scopes with each `ref` as given, keyed by repo id, the hero's included; one given none loses it. Every other entry is carried as parsed. */
export function scopesWith(hero: Hero, doc: Doc, refs: Map<string, string | undefined>): unknown[] {
	const scopes: unknown[] = readScopes(hero, doc).map((entry) => {
		const ref = refs.has(entry.repoId) ? refs.get(entry.repoId) : entry.ref;
		return { [entry.repoId]: { ...(entry.branch ? { "work-branch": entry.branch } : {}), ...(ref ? { ref } : {}) } };
	});
	const ref = refs.has(hero.id!) ? refs.get(hero.id!) : heroRef(hero, doc);
	if (ref) scopes.push({ [hero.id!]: { ref } });
	return [...scopes, ...otherScopes(hero, doc)];
}

/** The entries that are no work scope, which the work loop never rewrites: canonical and meta entries alike, bar the hero's own ref entry. */
function otherScopes(hero: Hero, doc: Doc): unknown[] {
	const scopes = Array.isArray(doc.fm.scopes) ? doc.fm.scopes : [];
	return scopes.filter((entry) => {
		if (typeof entry === "string") return !isRepo(hero, entry);
		if (!entry || typeof entry !== "object") return true;
		const keys = Object.keys(entry);
		if (keys.some((key) => isRepo(hero, key))) return false;
		const value = (entry as Record<string, Record<string, unknown> | null>)[keys[0]!];
		const heroRef = keys.length === 1 && keys[0] === hero.id && Object.keys(value ?? {}).every((key) => key === "ref");
		return !heroRef;
	});
}

/** A doc of the hero itself, in its bridge or any of its decks, never one of its workspace's repos. */
export function heroDoc(hero: Hero, id: string): Doc | undefined {
	const doc = locateKbDoc(hero, id);
	return doc?.repoDir === hero.dir ? doc : undefined;
}

/**
 * The hero's docs a name names, in its roots and its kb, where its feats and dives live: a name, as people and `next` say
 * it, finds a doc as its quid does. Several when the name is shared, none when no doc has it.
 */
export function heroDocsNamed(hero: Hero, name: string): Doc[] {
	const dirs = new Set([...hero.roots.map((root) => root.dir), hero.kbDir]);
	const found = new Map<string, Doc>();
	for (const dir of dirs) if (existsSync(dir)) for (const doc of listKbDocs(dir)) if (doc.fm.name === name) found.set(String(doc.fm.id), doc);
	return [...found.values()];
}

/** The scope's repo doc, which the hero must register. */
export function repoDoc(hero: Hero, repoId: string): Doc {
	const repo = heroDoc(hero, repoId);
	const kind = repo && docKind(repo);
	if (!repo || kind?.owner !== CORE_OWNER || kind.name !== "repo") throw new Error(`${repoId} is no repo registered in the hero`);
	return repo;
}

/**
 * The feat a dive works on: what its `meta.feat` names, or, as legacy nosedive's oldest dives had it, its `meta.effort`,
 * by quid or name; else the doc that links it. Nothing is written to the dive for it.
 */
export function featIdOf(hero: Hero, dive: Doc, by: Doc[]): string | undefined {
	const meta = (dive.fm.meta ?? {}) as Record<string, unknown>;
	for (const named of [meta.feat, meta.effort]) {
		const found = typeof named === "string" ? heroDoc(hero, named) : undefined;
		if (found) return String(found.fm.id);
	}
	return by[0] ? String(by[0].fm.id) : undefined;
}

/** A dive's open/held state: who holds it and who last put it down. */
export function metaOf(dive: Doc): { diver?: string; packer?: string } {
	const meta = (dive.fm.meta ?? {}) as Record<string, unknown>;
	const text = (value: unknown) => (typeof value === "string" && value !== "null" ? value : undefined);
	return { diver: text(meta.diver), packer: text(meta.packer) };
}

/** An open dive: its doc, its state and the docs that link it. */
export type Open = { doc: Doc; hung: Hung };

/** Every open dive: a dive of legacy's that a doc links `planned.dive`, `jumped.dive` or `packed.dive`. */
export function openDives(hero: Hero, links = diveLinks(hero)): Open[] {
	return [...links].flatMap(([id, hung]) => {
		const doc = !isOver(hung.state) ? heroDoc(hero, id) : undefined;
		return doc && isDive(doc) ? [{ doc, hung }] : [];
	});
}

/** How a dive is named in what the loop says: its name and quid, its state, and who holds or packed it. */
export function describeDive({ doc, hung }: Open): string {
	const { diver, packer } = metaOf(doc);
	const by = diver ? `, held by ${diver.split("#")[0]}` : packer ? `, packed by ${packer}` : "";
	return `${String(doc.fm.name)} (${String(doc.fm.id)}): ${hung.state}${by}`;
}

/** The dive's first durable feat ancestor, its own feat when none is found. */
export function durableFeat(hero: Hero, dive: { featId: string; hung: Hung }, capes: Cape[]): string {
	const tree = featTree(hero);
	const queue = [dive.featId, ...dive.hung.by.map((doc) => String(doc.fm.id))];
	const seen = new Set<string>();
	while (queue.length > 0) {
		const id = queue.shift()!;
		if (seen.has(id)) continue;
		seen.add(id);
		const doc = heroDoc(hero, id);
		if (doc) {
			const kind = docKind(doc);
			const spelling = kind.owner === hero.id ? kind.name : `${kind.owner}:${kind.name}`;
			if (isDurable(findKind(spelling, hero, capes))) return id;
		}
		queue.push(...(tree.get(id)?.parents ?? []));
	}
	return dive.featId;
}

/** How a doc in the hero's kb is linked: its path from the hero's root, bridge/<id>.md in a seeded hero. */
export function keyOf(hero: Hero, doc: Doc): string {
	return relative(hero.dir, doc.path).replace(/\\/g, "/");
}

/** Hydration says only what it changed: a checkout already there is no news. */
export function quiet(ctx: Say) {
	return { out: (text: string) => (/checked out already$/.test(text) ? undefined : ctx.out(text)), err: ctx.err };
}

/** A dive's scopes with their checkouts, none hydrated or moved; a writable one is the dive's when on its dive branch. */
export function scopesOf(hero: Hero, doc: Doc, token: string): Scope[] {
	const id = String(doc.fm.id);
	return readScopes(hero, doc).map((entry): Scope => {
		const repo = repoDoc(hero, entry.repoId);
		const name = String(repo.fm.name);
		const dir = checkoutPath(hero, name);
		const there = existsSync(dir);
		const ours = there && (entry.branch ? runGit(dir, "symbolic-ref", "-q", "--short", "HEAD").text === diveBranch(token, id) : true);
		return { ...entry, repo, name, dir, trunk: trunkOf(repo, dir), ours };
	});
}

/**
 * The dive on deck: the one the hero's branch names, `nosedive-<token>-<dive id>` (dive-branches), open by its state link
 * and held by that token, with its home, the branch it was jumped from (loop-returns-home). Given a dive's quid, refuses any other.
 */
export function i01a1c72ba0a67a64836f167c23ffa097(hero: Hero, _ctx: Say, id?: string): Dive {
	const branch = runGit(hero.dir, "symbolic-ref", "-q", "--short", "HEAD").text;
	const parsed = parseDiveBranch(branch);
	const doc = parsed && heroDoc(hero, parsed.diveId);
	const hung = parsed && diveLinks(hero).get(parsed.diveId);
	// A dive legacy nosedive landed or bailed is a memo, which its state link still names.
	if (!parsed || !doc || !hung || !(isOver(hung.state) || isDive(doc))) throw new Error("the hero is on no dive branch, so no dive is on deck: `nosedive jump <feat or dive>` picks one up");
	const name = String(doc.fm.name);
	if (id && id !== parsed.diveId && id !== name) throw new Error(`the dive on deck is ${name} (${parsed.diveId}), not ${id}`);
	const { diver } = metaOf(doc);
	if (isOver(hung.state)) throw new Error(`dive ${name} is over: it ${hung.state}`);
	if (diver?.split("#")[1] !== parsed.token) throw new Error(`dive ${name} is ${diver ? `held by ${diver.split("#")[0]}` : "held by nobody"} under another token than ${branch}'s, as a copied branch's would be`);
	const home = homeOf(hero, parsed.token);
	if (!home) throw new Error(`dive ${name}'s home, the branch it was jumped from, is gone: recreate it, as \`git branch <name> <commit>\``);
	const featId = featIdOf(hero, doc, hung.by) ?? parsed.diveId;
	return { hero, doc, featId, feat: heroDoc(hero, featId), hung, scopes: scopesOf(hero, doc, parsed.token), branch, token: parsed.token, home };
}

/** Why each read-only scope holds work it cannot publish: commits origin lacks, or uncommitted changes. */
export function readOnlyRefusals(dive: Dive): string[] {
	return dive.scopes
		.filter((scope) => !scope.branch && scope.ours)
		.flatMap((scope) => {
			if (unpushed(scope.dir).length > 0) return [`${scope.name} is read-only, yet has commits origin lacks`];
			if (runGit(scope.dir, "status", "--porcelain").text) return [`${scope.name} is read-only, yet has uncommitted changes`];
			return [];
		});
}

/** One repo a dive's work is put down from: a writable scope's checkout, or the hero; `ref` is the dive ref it keeps `kept` on, its work's tip or, with no work, the tip it was put down at. */
export type Put = { key: string; name: string; dir: string; base: string; recorded: string | undefined; commits: string[]; sha?: string; head0?: string; tip?: string; dirty?: boolean; ref?: string; kept?: string };

/** The dive's refs in a repo's local refs, a copy of origin's as last fetched. */
export function localDiveRefs(dir: string, heroId: string | undefined, diveId: string): DiveRef[] {
	return runGit(dir, "for-each-ref", "--format=%(refname)%09%(objectname)", "refs/nosedive")
		.text.split("\n")
		.filter(Boolean)
		.flatMap((line) => {
			const [ref, sha] = line.split("\t") as [string, string];
			const generation = diveRefGeneration(ref, heroId, diveId);
			return generation === undefined ? [] : [{ ref, sha, generation }];
		});
}

/** The heading of the section legacy-patches appends to a dive it migrated, as `withSection` heads one: an ISO timestamp, then `migrated`. */
export const MIGRATED = /^## \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z migrated[ \t]*$/m;

/**
 * What jump warns of: for each `patch` link the dive still has, the patch files of its chain, which legacy-patches removes
 * only once pushed, so what is left is work to patch by hand. A chain that breaks at a missing memo says so after those found.
 */
export function patchWarnings(hero: Hero, dive: Doc): string[] {
	return linkedIds(dive)
		.filter((link) => link.rel === "patch")
		.map(({ id: head }) => {
			const files: string[] = [];
			let lost: string | undefined;
			const seen = new Set<string>();
			for (let id: string | undefined = head; id && !seen.has(id); ) {
				seen.add(id);
				const memo = heroDoc(hero, id);
				const file = (memo?.fm.meta as { patch?: unknown } | undefined)?.patch;
				if (!memo || typeof file !== "string") {
					lost = id;
					break;
				}
				files.push(file.replace(/\\/g, "/"));
				id = linkedIds(memo).find((link) => link.rel === "next")?.id;
			}
			return `warning: work legacy-patches passed over is left in ${files.length > 0 ? files.join(", ") : "no patch file"}${lost ? `, and its chain breaks at memo ${lost}, so its later patches are not known` : ""}; apply it by hand, then remove the dive's patch links`;
		});
}

/**
 * A record commit built off to the side on `parent`, which holds the dive doc as it is to be changed: no ref, index or file
 * is touched, and the commit is not on HEAD before it is published. `base` stands for a doc `parent` does not hold yet, and
 * `extra` carries other files in the same commit.
 */
export function recordOn(hero: Hero, parent: Sha, rel: string, change: Change, version: string, options: { base?: KbDoc; extra?: Record<string, string> } = {}): { tip: Sha; made: Set<Sha> } {
	const doc = options.base ?? docAt(hero.dir, parent, rel);
	if (!doc) throw new Error(`${rel} is no dive in the hero`);
	const extra = { ...options.extra };
	// The docs that link the dive move its state link with it, in the same commit.
	if (change.state) {
		const id = String(doc.fm.id);
		for (const linker of diveLinks(hero).get(id)?.by ?? []) {
			const at = keyOf(hero, linker);
			const held = at in extra ? readKbDoc(extra[at]!, at) : docAt(hero.dir, parent, at);
			const moved = held && movedLinks(held, id, change.state);
			if (moved) extra[at] = moved;
		}
	}
	const { text, message } = recordDive(doc, change);
	return commitOffside(hero.dir, parent, { [rel]: text, ...extra }, message, version);
}

/** A doc's text with the state link of a dive moved to `state`, its other attributes kept; nothing when it holds none to move. */
export function movedLinks(doc: KbDoc, diveId: string, state: State): string | undefined {
	const keys = new Set(stateLinksOf(doc).filter((link) => link.id === diveId && link.state !== state).map(({ key }) => key));
	if (keys.size === 0) return undefined;
	const links = (Array.isArray(doc.fm.links) ? doc.fm.links : []).map((entry) =>
		Object.fromEntries(Object.entries((entry ?? {}) as Record<string, Record<string, unknown> | null>).map(([key, value]) => [key, keys.has(key) ? { ...value, rel: `${state}.dive` } : value])),
	);
	doc.yaml.set("links", links);
	kingsmetal(doc.yaml);
	return `---\n${doc.yaml.toString({ lineWidth: 0 })}---\n${doc.body}`;
}

/**
 * What a put-down hands its command's record: the repos put down, each with the dive ref its work is kept on, the sha each
 * holds, and, put down `sure`, each ref of the dive the record did not see that it went past, as `<repo>: <ref> at <sha>`,
 * with a warning for each, for stderr once the put-down is done.
 */
export type PutDown = { puts: Put[]; refs: Map<string, string | undefined>; passed: string[]; warnings: string[] };

/** How a put-down that a ref of the dive the record did not see refuses is got past, which deletes no ref (unseen-ref-recovery). */
export const UNSEEN_RECOVERY = "each is left on origin whatever is done, and none need be deleted: take its work into the dive's branch by hand, or pack the dive --sure, which puts it down past them, a newer generation, so its record sees them, and jump it again";

/**
 * Puts a dive down, for pack and bail, as one plan: uncommitted work held in a commit off to the side, the home replayed,
 * the record built, every conflict found; then each scope and, last, the hero push under its own lease: work first, to a
 * dive ref origin does not have yet, and the record last, with local refs after them. No ref on origin is moved or deleted
 * (append-only-dive-refs). The checkouts are left detached at their base and the hero on its home, the dive branches gone,
 * only once every push is done. `sure`, a ref of the dive the record did not see is gone past, not refused: it stays on
 * origin, older than the generation written now (unseen-ref-recovery).
 */
export function putDown(dive: Dive, version: string, command: string, record: (done: PutDown) => Change, options: { sure?: boolean } = {}): Promise<PutDown> {
	return replanning(() => putDownOnce(dive, version, command, record, options.sure === true));
}

function putDownOnce(dive: Dive, version: string, command: string, record: (done: PutDown) => Change, sure: boolean): PutDown {
	const { hero, home } = dive;
	const id = String(dive.doc.fm.id);
	const up = homeTarget(hero, home);
	// Fetched so every dive ref's commit is here: diveRefs orders them by commit time.
	const upstream = fetchHome(hero, up);
	// A home commit that is not nosedive's, or one that conflicts, is refused before anything is pushed (jump-publishes-nosedive-committed).
	const homePlan = planHome(hero, home, up, upstream);
	assertHeld(hero, dive, homePlan.tip);
	const writable = dive.scopes.filter((scope) => scope.branch && scope.ours);
	for (const scope of writable) fetchAll(scope.dir);
	const puts: Put[] = [
		...writable.map((scope): Put => ({ key: scope.repoId, name: scope.name, dir: scope.dir, base: baseOf(scope), recorded: scope.ref, commits: [] })),
		{ key: hero.id!, name: "hero", dir: hero.dir, base: `refs/heads/${home}`, recorded: heroRef(hero, dive.doc), commits: [] },
	];

	// Before a sha goes to a dive ref, this checkout writes down, locally, that it is about to: a retry that finds the
	// ref there knows it was this command's, which ancestry of HEAD can never say.
	const pushedRef = (_dir: string, sha: string) => `refs/nosedive-pushed/${hero.id}/${id}/${sha}`;
	// What this command would hold is worked out first. The same state on the same parent is the same commit, so a retry
	// recognises its own earlier publish by sha, and anything else the dive's record did not see is refused.
	for (const put of puts) {
		put.head0 = must(put.dir, "rev-parse", "HEAD");
		put.dirty = !!runGit(put.dir, "status", "--porcelain").text;
		put.tip = put.dirty ? snapshot(put.dir, put.head0, wip(dive.doc), version).tip : put.head0;
		put.commits = runGit(put.dir, "log", "--format=%h %s", `${put.base}..${put.tip}`).text.split("\n").filter(Boolean);
		if (put.commits.length > 0) put.sha = put.tip;
	}
	// Every lease is checked before anything is committed or pushed, against what the dive doc recorded at its last jump
	// or pack: local refs are no record, since any fetch into a repo's shared cache moves them. Each ref must hold the
	// recorded commit or older work of the dive, or work the dive's branch now holds, or be of the recorded generation or an
	// older one, which the record superseded; a ref of the dive's own names may also hold a commit this checkout has, its own
	// earlier publish, so a retry goes on.
	const observed = new Map(puts.map((put) => [put.key, diveRefs(put.dir, hero.id, id)]));
	const within = (dir: string, sha: string, tip: string | undefined) => tip !== undefined && runGit(dir, "merge-base", "--is-ancestor", sha, tip).ok;
	const ours = (put: Put, sha: string) => sha === put.tip || sha === put.head0 || runGit(put.dir, "rev-parse", "--verify", "-q", pushedRef(put.dir, sha)).ok;
	const unseen = puts.flatMap((put): { put: Put; ref?: string; sha?: string; refused: string; passed: string }[] => {
		const current = observed.get(put.key)!;
		if (current.length === 0 && put.recorded !== undefined && put.sha) return [{ put, refused: `${put.name}: the dive's ref is gone, which this dive did not see`, passed: `${put.name}: the ref its record named is gone` }];
		const recorded = recordedGeneration(current, put.recorded);
		return current.flatMap(({ ref, sha, generation }) => {
			// Work the dive's branch holds is seen, as one taken in by hand: a merge of the ref into the branch.
			if (within(put.dir, sha, put.recorded) || within(put.dir, sha, put.tip) || superseded(generation, recorded) || (generation >= 0 && ours(put, sha))) return [];
			return [{ put, ref, sha, refused: `${put.name}: ${ref} is at ${sha.slice(0, 7)}, which this dive did not see`, passed: `${put.name}: ${ref} at ${sha.slice(0, 7)}, which the dive had not seen, left on origin` }];
		});
	});
	// Bail goes on the same way, once the dive is put down past them and jumped again.
	if (unseen.length > 0 && !sure) throw new Error(`the dive's refs moved under it, so nothing was put down:\n  ${unseen.map(({ refused }) => refused).join("\n  ")}\n${UNSEEN_RECOVERY}${command === "bail" ? ", then bail it" : ""}`);
	const passed = unseen.map((each) => each.passed);
	// Each repo's work goes to the dive's newest ref when that holds it already, a retry's own earlier publish, else to the
	// next generation's, which origin does not have: never a move of a ref origin has, which would need a force push.
	// With no work, a repo where the dive has refs gets its tip on the next one all the same, so no later jump takes the
	// older work back up: the ref that once was deleted is superseded instead.
	for (const put of puts) {
		const newest = observed.get(put.key)![0];
		const kept = put.sha ?? (newest ? put.tip : undefined);
		if (!kept) continue;
		put.kept = kept;
		put.ref = newest && newest.generation >= 0 && newest.sha === kept ? newest.ref : diveRef(hero, id, newest ? Math.max(newest.generation + 1, 0) : 0);
	}

	// Each ref gone past is said aloud, as jump's warning is, with a way to compare it to the work put down.
	const warnings = unseen.map((each) =>
		each.ref !== undefined && each.sha !== undefined
			? `warning: ${each.put.name}: pack --sure went past ${each.ref}, at ${each.sha.slice(0, 7)}, which the dive had not seen; it is left on origin: compare it, as git -C ${each.put.dir} log --oneline ${each.sha.slice(0, 7)}...${(each.put.kept ?? each.put.tip!).slice(0, 7)}, and take in by hand what is wanted`
			: `warning: ${each.put.name}: pack --sure went past the dive's ref its record named, which is gone from origin`,
	);
	const done: PutDown = { puts, refs: new Map(puts.map((put) => [put.key, put.sha])), passed, warnings };
	const made = recordOn(hero, homePlan.tip, keyOf(hero, dive.doc), record(done), version);
	const ignored = new Map(writable.map((scope) => [scope.repoId, seeIgnored(hero, scope.dir)]));

	const branch = `refs/heads/${dive.branch}`;
	const steps: Step[] = [];
	const after: LocalStep[] = [];
	for (const put of puts) {
		const isHero = put.key === hero.id;
		const seen = observed.get(put.key)!;
		const updates: RemoteUpdate[] = [];
		// Only ever a ref origin does not have: created, never moved or deleted, so no force push and no deletion right is needed.
		if (put.kept && put.ref && !seen.some(({ ref }) => ref === put.ref)) updates.push({ ref: put.ref, old: null, new: put.kept, fastForward: true, publishes: diveWork(put.dir, put.kept, null) });
		if (isHero) updates.push(homeUpdate(homePlan, made.tip, [made.tip]));
		// The local copy follows origin: the ref written, every other ref of the dive left as origin keeps it.
		const held = put.ref ? localDiveRefs(put.dir, hero.id, id).find(({ ref }) => ref === put.ref) : undefined;
		const moves: LocalMove[] = put.kept && put.ref && held?.sha !== put.kept ? [{ ref: put.ref, old: held?.sha ?? null, new: put.kept }] : [];
		if (put.dirty) moves.push({ ref: branch, old: put.head0!, new: put.tip! });
		if (isHero) moves.push({ ref: `refs/heads/${home}`, old: homePlan.old, new: made.tip });
		// The index catches up with the held work, the tree untouched, so the files can then follow.
		const noted = runGit(put.dir, "for-each-ref", "--format=%(refname) %(objectname)", `refs/nosedive-pushed/${hero.id}/${id}`).text.split("\n").filter(Boolean).map((line) => line.split(" ") as [string, string]);
		if (put.sha) steps.push({ repo: put.name, dir: put.dir, local: { moves: [{ ref: pushedRef(put.dir, put.sha), old: noted.find(([ref]) => ref === pushedRef(put.dir, put.sha!))?.[1] ?? null, new: put.sha }] } });
		steps.push({ repo: put.name, dir: put.dir, ...(updates.length > 0 ? { remote: { name: "origin", updates } } : {}), local: { moves, ...(put.dirty ? { files: { from: put.tip!, to: put.tip!, index: put.tip! } } : {}) } });
		const drop: LocalMove[] = [{ ref: branch, old: put.tip!, new: null }, ...noted.filter(([ref]) => !put.sha || ref !== pushedRef(put.dir, put.sha!)).map(([ref, sha]) => ({ ref, old: sha, new: null })), ...(put.sha ? [{ ref: pushedRef(put.dir, put.sha), old: put.sha, new: null }] : [])];
		if (isHero) after.push({ repo: put.name, dir: put.dir, local: { head: { from: { branch: dive.branch }, to: { branch: home } }, files: { from: put.tip!, to: made.tip }, drop } });
		else {
			const base = runGit(put.dir, "merge-base", put.tip!, put.base).text || must(put.dir, "rev-parse", put.base);
			after.push({ repo: put.name, dir: put.dir, local: { head: { from: { branch: dive.branch }, to: { detached: base } }, files: { from: put.tip!, to: base }, drop } });
		}
	}
	carry({ steps, after }, command);
	for (const scope of writable) {
		const found = ignored.get(scope.repoId)!;
		stageAndPackIgnored(hero, dive.featId, id, scope, found);
	}
	for (const scope of dive.scopes.filter((each) => each.ours && !writable.includes(each))) packIgnored(hero, dive.featId, id, scope);
	return done;
}

/** What became of a turn's copy on the dive's home: pushed, kept there unpushed, or left on the dive branch alone. */
export type TurnOutcome = { kind: "pushed"; sha: string; to: string } | { kind: "unpushed"; why: string; to: string } | { kind: "dive-branch-only"; why: string };

/** The lines of git's complaint that say what went wrong, hints and the remote's name left out. */
function complaint(text: string): string {
	return text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("hint:") && !line.startsWith("To ")).slice(0, 2).join("; ");
}

/**
 * Puts a turn's commit, which pass made on the dive branch, on the dive's home and pushes the home to its record target
 * (turn-reaches-home-how): the home is not checked out, so its ref moves and no file does. Pushed with whatever a failed
 * turn left unpushed beneath it, nosedive's only, replayed onto the upstream as fetched. The push is leased on that fetch;
 * a lease that finds the remote moved plans again, three times. Refused while the home holds a commit its upstream lacks
 * that nosedive did not commit (jump-publishes-nosedive-committed). A conflict, or a home another worktree has checked out,
 * leaves the home as it was; a push that cannot be made leaves the turn on the home, unpushed.
 */
export function putTurnOnHome(hero: Hero, home: string, commit: string): TurnOutcome {
	const dir = hero.dir;
	const ref = `refs/heads/${home}`;
	if (runGit(dir, "worktree", "list", "--porcelain").text.split("\n").some((line) => line.trim() === `branch ${ref}`)) return { kind: "dive-branch-only", why: `${home} is checked out in another worktree, which a moved branch would leave confused` };
	let up: Upstream | undefined;
	try {
		up = recordTarget(hero, home);
	} catch (error) {
		return { kind: "dive-branch-only", why: (error as Error).message };
	}
	const to = up ? `${up.remote}/${up.name}` : home;
	const keep = (why: string): TurnOutcome => {
		const before = must(dir, "rev-parse", ref);
		const picked = replay(dir, [commit], before);
		if ("conflict" in picked) return { kind: "dive-branch-only", why: `it conflicts with ${home}: ${picked.conflict}` };
		const done = commitPlan({ steps: [{ repo: "hero", dir, local: { moves: [{ ref, old: before, new: picked.tip }] } }] }, "turn");
		return done.ok ? { kind: "unpushed", why, to } : { kind: "dive-branch-only", why: describeRefusal(done.refusal) };
	};
	if (!up) return keep(`${home} has no upstream or push target`);
	let why = "";
	for (let tries = 0; tries < 3; tries++) {
		let upstream: Sha | null | undefined;
		try {
			upstream = fetchExact(dir, up.remote, [`refs/heads/${up.name}`])[`refs/heads/${up.name}`];
		} catch (error) {
			return keep(complaint((error as Error).message));
		}
		if (!upstream) return keep(`${to} is gone`);
		const before = must(dir, "rev-parse", ref);
		const ahead = ownedRange(dir, upstream, before);
		const others = ahead.filter((each) => !each.own);
		const rewritten = others.length > 0 ? rewriteRefusal(hero, home, up, upstream, before, ahead) : undefined;
		if (rewritten) return { kind: "dive-branch-only", why: rewritten };
		if (others.length > 0) return { kind: "dive-branch-only", why: `${home} holds ${others.length} commit${others.length === 1 ? "" : "s"} ${to} lacks that nosedive did not commit, which a push would publish: push or drop ${others.length === 1 ? "it" : "them"} first` };
		const replayed = replay(dir, [...ahead.map((each) => each.sha), commit], upstream);
		if ("conflict" in replayed) return { kind: "dive-branch-only", why: `it conflicts with ${home}: ${replayed.conflict}` };
		const step: Step = { repo: "hero", dir, remote: { name: up.remote, updates: [{ ref: `refs/heads/${up.name}`, old: upstream, new: replayed.tip, fastForward: true, publishes: replayed.made }] }, local: { moves: [{ ref, old: before, new: replayed.tip }] } };
		const done = commitPlan({ steps: [step] }, "turn");
		if (done.ok) return { kind: "pushed", sha: runGit(dir, "rev-parse", "--short", replayed.tip).text, to };
		why = done.refusal.detail;
		if (/is checked out in/.test(why)) return { kind: "dive-branch-only", why: `${home} is checked out in another worktree, which a moved branch would leave confused` };
		if (done.refusal.kind !== "stale") break;
	}
	return keep(complaint(why));
}
