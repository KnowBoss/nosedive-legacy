import assert from "node:assert/strict";
import { readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import * as core from "nosedive-core";
import type { Cape } from "nosedive-core";
import { i01a1335480147d0686528aee80f8ee34 as namespacedUuid, i01a1335480c776ba8945020d0af333eb as mintUuid, i01a1335487e477549d84a6fc2c901bf6 as describeCape, i01a1336a958f71c7beec4db3195c7966 as launch } from "nosedive-core";
import { loopFixture as fixture, git } from "../test/harness.ts";
import { i0e2024913efd5dc8afe194f5650bda20 as jump } from "./i0e2024913efd5dc8afe194f5650bda20.ts";
import { i5f74ee87748f528b9fd9b00a48c2275b as pack } from "./i5f74ee87748f528b9fd9b00a48c2275b.ts";
import { i3b8461aa9eac5f10837c2515b5231e78 as land } from "./i3b8461aa9eac5f10837c2515b5231e78.ts";
import { i01a1c72ba0f07508a3987c47eef04568 as diveShape } from "./i01a1c72ba0f07508a3987c47eef04568.ts";
import { i01a1c72ba0d2794783de8f2dd490283a as turn } from "./i01a1c72ba0d2794783de8f2dd490283a.ts";

const TURN = "01a1c72b-a0d2-7947-83de-8f2dd490283a";
const DIVE_SHAPE = "01a1c72b-a0f0-7508-a398-7c47eef04568";
const source = describeCape(dirname(dirname(fileURLToPath(import.meta.url))));
const timestamp = /^## (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))(?: (.*))?$/m;

async function setup(label: string) {
	const f = fixture(`turn-${label}`);
	await jump({ ref: f.featId }, f.ctx);
	const plain = { ...f.ctx };
	const work = f.ctx.capes[1]!;
	const dive = work.kinds.dive as Record<string, unknown>;
	const declaredDive = source.kinds.dive as Record<string, unknown>;
	const cape: Cape = {
		...work,
		docs: source.docs,
		index: { [namespacedUuid(TURN, work.id)]: turn, [namespacedUuid(DIVE_SHAPE, work.id)]: diveShape },
		kinds: { ...work.kinds, dive: { ...dive, links: declaredDive.links } },
	};
	f.ctx.capes = [core as Cape, cape];
	const id = f.onDeck();
	const run = (args: string[]) => launch(["pass", "--turn", id, ...args], f.ctx);
	// `plain` is the ctx as the fixture made it, for the loop's own actions (jump, pack, land); `run` runs pass with core and the cape.
	return { ...f, id, run, plain };
}

for (const { label, args, content, headingLabel } of [
	{ label: "summary", args: ["Implemented the gate."], content: "Implemented the gate.", headingLabel: undefined },
	{ label: "next", args: ["--next", "Run the tests"], content: "Next: Run the tests", headingLabel: undefined },
	{ label: "both", args: ["Implemented the gate.", "--next", "Run the tests"], content: "Implemented the gate.\nNext: Run the tests", headingLabel: undefined },
	{ label: "label", args: ["Reviewed the implementation.", "--label", "Review"], content: "Reviewed the implementation.", headingLabel: "Review" },
]) {
	test(`pass --turn records ${label} through the launcher in one ordinary commit`, async () => {
		const f = await setup(label);
		const before = f.doc(f.id);
		const head = git(f.hero, "rev-parse", "HEAD");
		assert.equal(await f.run(args), 0, f.err.join("\n"));
		const text = f.doc(f.id);
		assert.ok(text.startsWith(before.trimEnd()), "the original dive remains before its appended turn");
		const appended = text.slice(before.trimEnd().length).trim();
		const match = timestamp.exec(appended);
		assert.ok(match, appended);
		assert.equal(match[2], headingLabel);
		assert.ok(Number.isFinite(Date.parse(match[1]!)));
		assert.equal(appended.slice(match[0].length).trim(), content);
		assert.equal(git(f.hero, "rev-list", "--count", `${head}..HEAD`), "1");
		assert.equal(git(f.hero, "diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD"), `kb/${f.id}.md`);
		assert.equal(git(f.hero, "status", "--porcelain"), "");
	});
}

test("pass --turn reads a multiline summary from stdin", async () => {
	const f = await setup("stdin");
	let reads = 0;
	f.ctx.stdin = async () => { reads++; return "First paragraph.\n\nSecond paragraph.\n"; };
	assert.equal(await f.run(["-", "--next", "Review it"]), 0, f.err.join("\n"));
	assert.equal(reads, 1);
	assert.match(f.doc(f.id), /First paragraph\.\n\nSecond paragraph\.\nNext: Review it\n$/);
});

test("pass --turn appends two turns in invocation order", async () => {
	const f = await setup("order");
	assert.equal(await f.run(["First turn", "--label", "First"]), 0, f.err.join("\n"));
	assert.equal(await f.run(["Second turn", "--label", "Second"]), 0, f.err.join("\n"));
	const text = f.doc(f.id);
	assert.equal((text.match(/^## \d{4}-\S+ (First|Second)$/gm) ?? []).length, 2);
	assert.ok(text.indexOf("First turn") < text.indexOf("Second turn"));
	assert.match(text, /First\n\nFirst turn[\s\S]*Second\n\nSecond turn\n$/);
});

test("pass --turn commits its computed turn when an editor saves after the gate's fresh read, preserving that save", async () => {
	const f = await setup("editor-race");
	const path = join(f.hero, "kb", `${f.id}.md`);
	const edited = `${readFileSync(path, "utf8").trimEnd()}\n\neditor save\n`;
	const key = namespacedUuid(TURN, f.ctx.capes[1]!.id);
	const real = f.ctx.capes[1]!.index[key] as typeof turn;
	f.ctx.capes[1]!.index[key] = (async (call: Parameters<typeof turn>[0]) => {
		await real(call);
		writeFileSync(path, edited);
	}) as never;
	assert.equal(await f.run(["stale turn"]), 0);
	assert.match(f.err.join("\n"), /warning:.*committed.*left.*file.*alone/i);
	assert.equal(readFileSync(path, "utf8"), edited);
	assert.match(git(f.hero, "show", `HEAD:kb/${f.id}.md`), /stale turn/);
	assert.doesNotMatch(git(f.hero, "show", `HEAD:kb/${f.id}.md`), /editor save/);
});

test("pass --turn commits only its computed text while editor saves at both commit windows survive", async () => {
	for (const stage of ["post-index-change", "reference-transaction"] as const) {
		const f = await setup(`editor-${stage}`);
		const path = join(f.hero, "kb", `${f.id}.md`);
		const edited = `editor save at ${stage}\n`;
		const guard = stage === "reference-transaction" ? '[ "$1" = committed ] || exit 0\n' : "";
		writeFileSync(join(f.hero, ".git", "hooks", stage), `#!/bin/sh\n${guard}printf '${edited}' > '${path.replace(/\\/g, "/")}'\n`, { mode: 0o755 });

		assert.equal(await f.run(["nosedive turn", "--label", "Race"]), 0, f.err.join("\n"));
		assert.equal(readFileSync(path, "utf8"), edited);
		assert.match(git(f.hero, "show", `HEAD:kb/${f.id}.md`), /nosedive turn/);
		assert.doesNotMatch(git(f.hero, "show", `HEAD:kb/${f.id}.md`), /editor save at/);
		assert.match(f.err.join("\n"), /warning:.*committed.*left.*file.*alone/i);
	}
});

for (const { label, args } of [
	{ label: "no content", args: [] },
	{ label: "label only", args: ["--label", "Review"] },
	{ label: "multiline next", args: ["Summary", "--next", "first\nsecond"] },
	{ label: "CR multiline next", args: ["Summary", "--next", "first\rsecond"] },
]) {
	test(`pass --turn refuses ${label} without writing or committing`, async () => {
		const f = await setup(label.replaceAll(" ", "-"));
		const before = f.doc(f.id);
		const head = git(f.hero, "rev-parse", "HEAD");
		assert.equal(await f.run(args), 1);
		assert.match(f.err.join("\n"), /gate turn failed/);
		assert.equal(f.doc(f.id), before);
		assert.equal(git(f.hero, "rev-parse", "HEAD"), head);
		assert.equal(git(f.hero, "status", "--porcelain"), "");
	});
}

test("pass --turn refuses a different canonical dive than the one on deck", async () => {
	const f = await setup("wrong-dive");
	const other = mintUuid();
	writeFileSync(join(f.hero, "kb", `${other}.md`), f.doc(f.id).replaceAll(f.id, other));
	git(f.hero, "add", "-A");
	git(f.hero, "commit", "-qm", "another dive");
	const head = git(f.hero, "rev-parse", "HEAD");
	const before = f.doc(other);
	assert.equal(await launch(["pass", "--turn", other, "Wrong dive"], f.ctx), 1);
	assert.match(f.err.join("\n"), /holds no dive|on deck|held/);
	assert.equal(f.doc(other), before);
	assert.equal(git(f.hero, "rev-parse", "HEAD"), head);
});

test("pass --turn refuses a dive held by another worktree", async () => {
	const f = await setup("unheld");
	writeFileSync(join(f.hero, "kb", `${f.id}.md`), f.doc(f.id).replace(/diver: .+/, "diver: elsewhere@example.com#other-holder"));
	git(f.hero, "add", "-A");
	git(f.hero, "commit", "-qm", "held elsewhere");
	const head = git(f.hero, "rev-parse", "HEAD");
	const before = f.doc(f.id);
	assert.equal(await f.run(["Wrong holder"]), 1);
	assert.match(f.err.join("\n"), /holds no dive|on deck|held/);
	assert.equal(f.doc(f.id), before);
	assert.equal(git(f.hero, "rev-parse", "HEAD"), head);
});

// A turn reaches the dive's home (turns-on-jumped-branch)

/** Commits `file` with `text` on the origin's main from a second clone, as another checkout's push would. */
function pushElsewhere(f: Awaited<ReturnType<typeof setup>>, file: string, text: string): string {
	const origin = git(f.hero, "remote", "get-url", "origin");
	const other = join(f.hero, "..", `other-${file}`);
	git(f.hero, "clone", "-q", origin, other);
	writeFileSync(join(other, file), text);
	git(other, "add", "-A");
	git(other, "-c", "user.name=O", "-c", "user.email=o@example.com", "commit", "-q", "-m", `add ${file}`);
	git(other, "push", "-q", "origin", "HEAD:main");
	return git(other, "rev-parse", "HEAD");
}

const heading = (text: string, label: string) => (text.match(new RegExp(`^## \\S+ ${label}$`, "gm")) ?? []).length;

test("a turn is committed on the home and pushed, and on the dive branch, and leaves the hero's work in progress alone", async () => {
	const f = await setup("home");
	const origin = git(f.hero, "remote", "get-url", "origin");
	const root = join(f.hero, "kb", `${f.heroId}.md`);
	writeFileSync(root, `${readFileSync(root, "utf8")}\nedited, not staged\n`);
	writeFileSync(join(f.hero, "kb", "draft.md"), "half a thought\n");
	const status = git(f.hero, "status", "--porcelain");
	const base = git(f.hero, "rev-parse", "main");

	assert.equal(await f.run(["Implemented the gate.", "--label", "First"]), 0, f.err.join("\n"));
	assert.match(f.out.join("\n"), /turn: [0-9a-f]{7} on main, pushed to origin\/main/);
	assert.equal(f.err.join(""), "");
	const turn = git(f.hero, "rev-parse", "HEAD");
	assert.match(git(f.hero, "symbolic-ref", "--short", "HEAD"), /^nosedive-/, "the hero stays on the dive branch");
	assert.equal(git(f.hero, "rev-list", "--count", `${base}..main`), "1", "one commit on the home");
	assert.equal(git(origin, "rev-parse", "refs/heads/main"), git(f.hero, "rev-parse", "main"), "pushed");
	assert.equal(git(f.hero, "rev-parse", "refs/remotes/origin/main"), git(f.hero, "rev-parse", "main"));
	assert.equal(git(f.hero, "show", `main:kb/${f.id}.md`), git(f.hero, "show", `${turn}:kb/${f.id}.md`), "the dive's doc alike on both");
	assert.equal(heading(git(f.hero, "show", `main:kb/${f.id}.md`), "First"), 1);
	assert.equal(git(f.hero, "diff-tree", "--no-commit-id", "--name-only", "-r", "main"), `kb/${f.id}.md`, "only the turn's change goes home");
	const show = (rev: string) => git(f.hero, "log", "-1", "--format=%B|%an %ae %aI %cn %ce %cI", rev);
	assert.equal(show("main"), show(turn), "its message, author and dates");
	assert.equal(git(f.hero, "status", "--porcelain"), status, "the working tree's other changes are as they were");
	assert.match(readFileSync(root, "utf8"), /edited, not staged\n$/);
	assert.equal(git(f.hero, "rev-list", "--count", `${base}..${turn}`), "1", "the dive branch holds it too");
});

test("a turn while the upstream has moved goes on top of it", async () => {
	const f = await setup("moved");
	const theirs = pushElsewhere(f, "elsewhere.md", "someone else's work\n");
	assert.equal(await f.run(["Mine.", "--label", "Mine"]), 0, f.err.join("\n"));
	const origin = git(f.hero, "remote", "get-url", "origin");
	assert.equal(f.err.join(""), "");
	assert.equal(git(origin, "rev-parse", "refs/heads/main^"), theirs, "on top of the other push");
	assert.equal(git(f.hero, "rev-parse", "main"), git(origin, "rev-parse", "refs/heads/main"), "the home followed");
	assert.equal(git(f.hero, "show", "main:elsewhere.md"), "someone else's work");
	assert.equal(heading(git(f.hero, "show", `main:kb/${f.id}.md`), "Mine"), 1);
	assert.equal(git(f.hero, "rev-list", "--count", "refs/remotes/origin/main..main"), "0");
	assert.match(f.out.join("\n"), /pushed to origin\/main/);
});

test("a turn while the upstream has moved takes the turns an offline one kept on top of it too", async () => {
	const f = await setup("moved-kept");
	const origin = git(f.hero, "remote", "get-url", "origin");
	git(f.hero, "remote", "set-url", "origin", join(f.hero, "..", "missing.git"));
	assert.equal(await f.run(["Offline.", "--label", "Offline"]), 0, f.err.join("\n"));
	git(f.hero, "remote", "set-url", "origin", origin);
	const theirs = pushElsewhere(f, "elsewhere.md", "someone else's work\n");
	assert.equal(await f.run(["Online.", "--label", "Online"]), 0, f.err.join("\n"));
	assert.equal(git(origin, "rev-list", "--count", `${theirs}..refs/heads/main`), "2", "both turns on top of theirs");
	assert.equal(git(f.hero, "rev-parse", "main"), git(origin, "rev-parse", "refs/heads/main"));
	const doc = git(f.hero, "show", `main:kb/${f.id}.md`);
	assert.equal(heading(doc, "Offline") + heading(doc, "Online"), 2);
});

test("a turn with the upstream unreachable is kept on both branches, warned, and pushed by the next turn", async () => {
	const f = await setup("offline");
	const origin = git(f.hero, "remote", "get-url", "origin");
	const base = git(f.hero, "rev-parse", "main");
	git(f.hero, "remote", "set-url", "origin", join(f.hero, "..", "missing.git"));
	assert.equal(await f.run(["Offline.", "--label", "First"]), 0, f.err.join("\n"));
	assert.match(f.err.join("\n"), /warning: the turn is on main but not pushed to origin\/main: .+; the next turn, pack or land pushes it/);
	assert.equal(git(f.hero, "rev-list", "--count", `${base}..main`), "1", "kept on the home");
	assert.equal(git(f.hero, "rev-list", "--count", "refs/remotes/origin/main..main"), "1", "ahead of its upstream");
	assert.equal(heading(git(f.hero, "show", `HEAD:kb/${f.id}.md`), "First"), 1, "and on the dive branch");

	git(f.hero, "remote", "set-url", "origin", origin);
	f.err.length = 0;
	assert.equal(await f.run(["Online.", "--label", "Second"]), 0, f.err.join("\n"));
	assert.equal(f.err.join(""), "");
	assert.equal(git(origin, "rev-list", "--count", `${base}..refs/heads/main`), "2", "both pushed");
	assert.equal(git(f.hero, "rev-list", "--count", "refs/remotes/origin/main..main"), "0");
	const doc = git(origin, "show", `refs/heads/main:kb/${f.id}.md`);
	assert.equal(heading(doc, "First") + heading(doc, "Second"), 2);
});

test("a turn the upstream refuses, as a protected trunk does, is kept and warned, and pack pushes it", async () => {
	const f = await setup("refused");
	const origin = git(f.hero, "remote", "get-url", "origin");
	const base = git(f.hero, "rev-parse", "main");
	const hook = join(origin, "hooks", "pre-receive");
	writeFileSync(hook, "#!/bin/sh\necho protected >&2\nexit 1\n", { mode: 0o755 });
	assert.equal(await f.run(["Refused.", "--label", "First"]), 0, f.err.join("\n"));
	assert.match(f.err.join("\n"), /warning: the turn is on main but not pushed to origin\/main: .*protected.*; the next turn, pack or land pushes it/);
	assert.equal(git(origin, "rev-parse", "refs/heads/main"), base, "nothing reached the upstream");
	assert.equal(git(f.hero, "rev-list", "--count", `${base}..main`), "1");

	unlinkSync(hook);
	await pack({}, f.plain);
	assert.equal(git(f.hero, "rev-list", "--count", "refs/remotes/origin/main..main"), "0", "pack pushed the home");
	assert.equal(heading(git(origin, "show", `refs/heads/main:kb/${f.id}.md`), "First"), 1);
});

test("a turn whose merge conflicts with the home leaves the home as it was, stays on the dive branch, and says so", async () => {
	const f = await setup("conflict");
	const origin = git(f.hero, "remote", "get-url", "origin");
	// The home's copy of the dive doc is changed by hand at its end, where a turn appends.
	const tree = join(f.hero, "..", "home-tree");
	git(f.hero, "worktree", "add", "-q", tree, "main");
	const path = join(tree, "kb", `${f.id}.md`);
	writeFileSync(path, `${readFileSync(path, "utf8").trimEnd()} Changed by hand.\n`);
	// By nosedive's hand, so it is the conflict that refuses the turn, not whose commit it is.
	git(tree, "-c", "user.name=nosedive", "-c", "user.email=noreply@nosedive.dev", "commit", "-qam", "by hand");
	git(f.hero, "worktree", "remove", "--force", tree);
	const home = git(f.hero, "rev-parse", "main");

	assert.equal(await f.run(["Conflicting.", "--label", "First"]), 0, f.err.join("\n"));
	assert.match(f.err.join("\n"), /warning: the turn is on the dive branch only: it conflicts with main: .+; land carries it/);
	assert.equal(git(f.hero, "rev-parse", "main"), home, "the home is as it was");
	assert.equal(git(origin, "rev-parse", "refs/heads/main"), git(f.hero, "rev-parse", "refs/remotes/origin/main"), "nothing pushed");
	assert.equal(heading(git(f.hero, "show", `HEAD:kb/${f.id}.md`), "First"), 1, "the dive branch holds it");
	assert.equal(git(f.hero, "status", "--porcelain"), "");
});

test("a core that gives gates no committed hook leaves the turn on the dive branch and says so", async () => {
	const f = await setup("old-core");
	const cape = f.ctx.capes[1]!;
	const key = namespacedUuid(TURN, cape.id);
	const real = cape.index[key] as typeof turn;
	cape.index[key] = ((call: Parameters<typeof turn>[0]) => real({ ...call, gate: { ...call.gate!, committed: undefined } })) as never;
	const base = git(f.hero, "rev-parse", "main");
	assert.equal(await f.run(["Old.", "--label", "First"]), 0, f.err.join("\n"));
	assert.match(f.err.join("\n"), /warning: this nosedive cannot put the turn on main, so it is on the dive branch only: update nosedive core/);
	assert.equal(git(f.hero, "rev-parse", "main"), base);
	assert.equal(heading(git(f.hero, "show", `HEAD:kb/${f.id}.md`), "First"), 1);
});

test("two turns then a land leave each section once on the home, and no empty commit", async () => {
	const f = await setup("land");
	const origin = git(f.hero, "remote", "get-url", "origin");
	const base = git(f.hero, "rev-parse", "main");
	assert.equal(await f.run(["One.", "--label", "First"]), 0, f.err.join("\n"));
	assert.equal(await f.run(["Two.", "--label", "Second"]), 0, f.err.join("\n"));
	const pushed = git(origin, "show", `refs/heads/main:kb/${f.id}.md`);
	assert.equal(heading(pushed, "First") + heading(pushed, "Second"), 2, "both on the home before the land");
	await land({}, f.plain);
	const doc = f.doc(f.id);
	assert.equal(heading(doc, "First"), 1);
	assert.equal(heading(doc, "Second"), 1);
	assert.equal(git(f.hero, "symbolic-ref", "--short", "HEAD"), "main");
	const commits = git(f.hero, "rev-list", `${base}..main`).split("\n");
	assert.equal(commits.length, 3, "the two turns and the land record");
	for (const commit of commits) assert.notEqual(git(f.hero, "diff-tree", "--no-commit-id", "--name-only", "-r", commit), "", `${commit} changes something`);
	assert.equal(git(origin, "rev-parse", "refs/heads/main"), git(f.hero, "rev-parse", "main"));
	assert.equal(git(f.hero, "branch", "--list", "nosedive-*"), "");
});

test("two turns after the hero's own work land once each, dropping only the turns' copies and keeping the dive's other edits to its doc (land-drops-turn-copies)", async () => {
	const f = await setup("land-copies");
	const origin = git(f.hero, "remote", "get-url", "origin");
	const base = git(f.hero, "rev-parse", "main");
	// The hero's own work comes first, so each turn's copy on the home has another parent, and another sha, than the turn.
	writeFileSync(join(f.hero, "kb", "notes.md"), "the hero's own work\n");
	git(f.hero, "add", "kb/notes.md");
	git(f.hero, "commit", "-q", "-m", "the hero's own work");
	assert.equal(await f.run(["One.", "--label", "First"]), 0, f.err.join("\n"));
	assert.equal(await f.run(["Two.", "--label", "Second"]), 0, f.err.join("\n"));
	assert.equal(git(f.hero, "rev-list", "--count", `${base}..main`), "2", "both turns' copies are on the home");
	assert.notEqual(git(f.hero, "rev-parse", "main"), git(f.hero, "rev-parse", "HEAD"), "the copies are not the dive branch's commits");
	// An edit to the dive's doc on the dive branch alone, which is no turn's copy, rides with the hero's work.
	const path = join(f.hero, "kb", `${f.id}.md`);
	writeFileSync(path, `${readFileSync(path, "utf8").trimEnd()}\n\nAn edit on the dive branch alone.\n`);
	git(f.hero, "commit", "-q", "-am", "an edit to the dive's doc");

	await land({}, f.plain);
	assert.equal(f.err.join(""), "");
	assert.equal(git(f.hero, "symbolic-ref", "--short", "HEAD"), "main");
	const doc = git(origin, "show", `refs/heads/main:kb/${f.id}.md`);
	assert.equal(heading(doc, "First"), 1);
	assert.equal(heading(doc, "Second"), 1);
	assert.equal(heading(doc, "landed"), 1);
	assert.equal((doc.match(/^An edit on the dive branch alone\.$/gm) ?? []).length, 1, "the dive-only edit is kept");
	assert.equal(git(origin, "show", "refs/heads/main:kb/notes.md"), "the hero's own work", "the hero's own work landed");
	const subjects = git(f.hero, "log", "--reverse", "--format=%s", `${base}..main`).split("\n");
	assert.deepEqual(subjects.slice(0, 4), ["pass: turn", "pass: turn", "the hero's own work", "an edit to the dive's doc"], "each turn once, then the dive's other commits");
	assert.equal(subjects.length, 5, "and the land record");
	for (const commit of git(f.hero, "rev-list", `${base}..main`).split("\n")) assert.notEqual(git(f.hero, "diff-tree", "--no-commit-id", "--name-only", "-r", commit), "", `${commit} changes something`);
	assert.equal(git(origin, "rev-parse", "refs/heads/main"), git(f.hero, "rev-parse", "main"));
	assert.equal(git(f.hero, "branch", "--list", "nosedive-*"), "");
});

test("a dive commit that differs from a home commit only in whitespace is no copy: land replays it and refuses on the conflict (land-drops-turn-copies)", async () => {
	const f = await setup("land-whitespace");
	const origin = git(f.hero, "remote", "get-url", "origin");
	const branch = git(f.hero, "symbolic-ref", "--short", "HEAD");
	git(f.hero, "switch", "-q", "main");
	writeFileSync(join(f.hero, "kb", "notes.md"), "a b\n");
	git(f.hero, "add", "kb/notes.md");
	git(f.hero, "commit", "-q", "-m", "notes on the home");
	git(f.hero, "push", "-q", "origin", "main");
	const home = git(f.hero, "rev-parse", "main");
	git(f.hero, "switch", "-q", branch);
	writeFileSync(join(f.hero, "kb", "notes.md"), "ab\n");
	git(f.hero, "add", "kb/notes.md");
	git(f.hero, "commit", "-q", "-m", "notes on the dive branch");
	assert.match(git(f.hero, "rev-list", "--right-only", "--cherry-mark", "main...HEAD"), /^=/, "git patch-id ignores whitespace, so it calls the two the same");

	await assert.rejects(land({}, f.plain), /the hero's work conflicts with main, so nothing was landed/);
	assert.equal(git(origin, "rev-parse", "refs/heads/main"), home, "nothing was pushed");
	assert.equal(git(f.hero, "symbolic-ref", "--short", "HEAD"), branch);
	assert.equal(git(f.hero, "show", "HEAD:kb/notes.md"), "ab", "the dive's version is still there to resolve");
});

test("a rerun after a land failed past publishing lands each turn and the hero's own work once (land-drops-turn-copies)", async () => {
	const f = await setup("land-rerun");
	const origin = git(f.hero, "remote", "get-url", "origin");
	const base = git(f.hero, "rev-parse", "main");
	writeFileSync(join(f.hero, "kb", "notes.md"), "the hero's own work\n");
	git(f.hero, "add", "kb/notes.md");
	git(f.hero, "commit", "-q", "-m", "the hero's own work");
	assert.equal(await f.run(["One.", "--label", "First"]), 0, f.err.join("\n"));
	assert.equal(await f.run(["Two.", "--label", "Second"]), 0, f.err.join("\n"));
	// The land's record is published, then moving the home onto it fails here, as a crash between the two would leave it.
	const hook = join(git(f.hero, "rev-parse", "--path-format=absolute", "--git-common-dir"), "hooks", "reference-transaction");
	writeFileSync(hook, `#!/bin/sh\n[ "$1" = prepared ] || exit 0\nif grep -q " refs/heads/main$"; then\n  echo "injected home move failure" >&2\n  exit 1\nfi\nexit 0\n`, { mode: 0o755 });
	await assert.rejects(land({}, f.plain), /injected home move failure|refs were not moved/);
	assert.match(git(origin, "log", "-1", "--format=%s", "refs/heads/main"), /^land\(/, "the record was published");
	rmSync(hook);

	await land({}, f.plain);
	assert.equal(git(f.hero, "symbolic-ref", "--short", "HEAD"), "main");
	const doc = git(origin, "show", `refs/heads/main:kb/${f.id}.md`);
	assert.equal(heading(doc, "First"), 1);
	assert.equal(heading(doc, "Second"), 1);
	assert.equal(heading(doc, "landed"), 1);
	assert.equal(git(origin, "show", "refs/heads/main:kb/notes.md"), "the hero's own work");
	assert.deepEqual(git(f.hero, "log", "--reverse", "--format=%s", `${base}..main`).split("\n").slice(0, 3), ["pass: turn", "pass: turn", "the hero's own work"]);
	assert.equal(git(origin, "rev-parse", "refs/heads/main"), git(f.hero, "rev-parse", "main"));
});

test("land pushes a turn that could not be, with its record", async () => {
	const f = await setup("land-kept");
	const origin = git(f.hero, "remote", "get-url", "origin");
	git(f.hero, "remote", "set-url", "origin", join(f.hero, "..", "missing.git"));
	assert.equal(await f.run(["Offline.", "--label", "First"]), 0, f.err.join("\n"));
	git(f.hero, "remote", "set-url", "origin", origin);
	assert.equal(git(f.hero, "rev-list", "--count", "refs/remotes/origin/main..main"), "1", "the turn waits on the home");
	await land({}, f.plain);
	assert.equal(git(f.hero, "rev-list", "--count", "refs/remotes/origin/main..main"), "0");
	const doc = git(origin, "show", `refs/heads/main:kb/${f.id}.md`);
	assert.equal(heading(doc, "First"), 1);
	assert.equal(heading(doc, "landed"), 1, "with its land record");
});

test("a packed dive's turns are on the home already, so jumping it again drops their copies", async () => {
	const f = await setup("repack");
	await f.run(["One.", "--label", "First"]);
	await pack({}, f.plain);
	await jump({ ref: f.id }, f.plain);
	assert.match(git(f.hero, "symbolic-ref", "--short", "HEAD"), /^nosedive-/);
	assert.equal(heading(f.doc(f.id), "First"), 1);
	assert.equal(git(f.hero, "rev-list", "--count", "main..HEAD"), "0", "the dive branch holds nothing the home lacks");
	await f.run(["Two.", "--label", "Second"]);
	await land({}, f.plain);
	assert.equal(heading(f.doc(f.id), "First") + heading(f.doc(f.id), "Second"), 2);
});

test("crud refuses to edit or drop a held dive's doc, and edits it once packed", async () => {
	const f = await setup("held");
	const before = f.doc(f.id);
	const head = git(f.hero, "rev-parse", "HEAD");
	assert.equal(await launch(["crud", f.id, "--gist", "A better gist"], f.ctx), 1);
	assert.match(f.err.join("\n"), /dive [0-9a-f]{6}\.ideas is held by diver@example\.com, so its doc changes only through the loop: record a turn with `pass --turn` instead, or pack it first/);
	f.err.length = 0;
	assert.equal(await launch(["crud", "--drop", f.id], f.ctx), 1);
	assert.match(f.err.join("\n"), /dive [0-9a-f]{6}\.ideas is held by diver@example\.com: it is not over/);
	assert.equal(f.doc(f.id), before);
	assert.equal(git(f.hero, "rev-parse", "HEAD"), head);

	await pack({}, f.plain);
	f.err.length = 0;
	assert.equal(await launch(["crud", f.id, "--gist", "A better gist"], f.ctx), 0, f.err.join("\n"));
	assert.match(f.doc(f.id), /\ngist: "?A better gist"?\n/);
	f.err.length = 0;
	assert.equal(await launch(["crud", "--drop", f.id], f.ctx), 1, "a packed dive is still not dropped");
	assert.match(f.err.join("\n"), /was packed by diver@example\.com, unfinished/);
});
