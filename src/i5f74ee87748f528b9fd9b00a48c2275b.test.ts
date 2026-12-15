// pack [<dive>]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { unzipSync, zipSync } from "fflate";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { i0e2024913efd5dc8afe194f5650bda20 as jump } from "./i0e2024913efd5dc8afe194f5650bda20.ts";
import { i5f74ee87748f528b9fd9b00a48c2275b as pack } from "./i5f74ee87748f528b9fd9b00a48c2275b.ts";
import { i3b8461aa9eac5f10837c2515b5231e78 as land } from "./i3b8461aa9eac5f10837c2515b5231e78.ts";
import { ia159fdc01ac85e4f831dc1c523787ce6 as bail } from "./ia159fdc01ac85e4f831dc1c523787ce6.ts";
import { fetchAll } from "./i01a1c72ba0a67a64836f167c23ffa097.ts";
import { loopFixture as fixture, git, tempDir } from "../test/harness.ts";

function rejectDelete(remote: string, ref: string): string {
	const hook = join(remote, "hooks", "pre-receive");
	writeFileSync(hook, `#!/bin/sh
while read old new ref; do
  if [ "$new" = "${"0".repeat(40)}" ] && [ "$ref" = "${ref}" ]; then
    echo "injected deletion failure" >&2
    exit 1
  fi
done
exit 0
`, { mode: 0o755 });
	return hook;
}

/**
 * Fails every local move of the hero's home branch, as a crash between publishing a land's record and moving the home onto it
 * would leave things: the record is on origin, the dive still on deck here. Returns the hook, to remove.
 */
function failHomeMove(hero: string, home = "main"): string {
	const hook = join(git(hero, "rev-parse", "--path-format=absolute", "--git-common-dir"), "hooks", "reference-transaction");
	writeFileSync(hook, `#!/bin/sh\n[ "$1" = prepared ] || exit 0\nif grep -q " refs/heads/${home}$"; then\n  echo "injected home move failure" >&2\n  exit 1\nfi\nexit 0\n`, { mode: 0o755 });
	return hook;
}

const HOME_MOVE_FAILED = /injected home move failure|refs were not moved/;

test("keeps the work on the dive's ref, uncommitted changes and all, packs ignored files for the feat, leaves the checkout at its base, and the next jump brings it all back", async () => {
	const f = fixture("pack");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	const base = git(f.checkout, "rev-parse", "HEAD");
	writeFileSync(join(f.checkout, ".gitignore"), "secrets.local\nnode_modules/\n");
	const committed = f.commit("idea.md", "an idea\n");
	writeFileSync(join(f.checkout, "draft.md"), "half a thought\n");
	writeFileSync(join(f.checkout, "README.md"), "data, edited\n");
	writeFileSync(join(f.checkout, "secrets.local"), "KEY=secret\n");
	mkdirSync(join(f.checkout, "node_modules"));
	writeFileSync(join(f.checkout, "node_modules", "dep.js"), "remade by an install\n");

	await pack({}, f.ctx);
	const ref = `refs/nosedive/${f.heroId}/dives/${id}`;
	const tip = f.remoteRef(ref);
	assert.equal(f.remoteRef(`${ref}^`), committed, "the ref holds the commit, then the uncommitted work");
	assert.equal(git(f.checkout, "rev-parse", "HEAD"), base, "the checkout sits at its base");
	assert.equal(spawnSync("git", ["symbolic-ref", "-q", "HEAD"], { cwd: f.checkout }).status, 1, "detached");
	assert.equal(git(f.checkout, "branch", "--list", `*/${id}`), "", "its branch is gone");
	assert.equal(existsSync(join(f.checkout, "secrets.local")), false, "ignored files the base does not ignore are cleared, the pack holding them");
	assert.equal(existsSync(join(f.checkout, "node_modules")), false);
	assert.equal(git(f.remote, "for-each-ref", "refs/heads"), git(f.remote, "for-each-ref", "refs/heads/main"), "no branch was made");
	assert.equal(existsSync(join(f.hero, ".nosedive", "local", "packs", f.featId, id, "data.zip")), true);
	assert.throws(() => f.onDeck(), "nothing is held");
	const doc = f.doc(id);
	assert.match(doc, new RegExp(`scopes:\\n {2}- ${f.repoId}:\\n {6}work-branch: work/ideas\\n {6}ref: ${tip}\\n`));
	assert.match(doc, /\nmeta:\n {2}feat: [0-9a-f-]{36}\n {2}packer: diver@example\.com\n/);
	assert.equal(f.relOf(f.featId, id), "packed.dive");
	assert.match(doc, new RegExp(`\\n## \\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z packed\\n\\ndiver@example\\.com put it down\\.\\n\\n- data: 2 commits kept on ${ref} at \\w+\\n- hero: no work\\n$`));
	assert.equal(git(f.hero, "rev-parse", "HEAD"), git(f.hero, "ls-remote", "origin", "refs/heads/main").split("\t")[0], "the record is on trunk");

	await jump({ ref: id }, f.ctx);
	assert.equal(git(f.checkout, "rev-parse", "HEAD"), committed);
	assert.equal(readFileSync(join(f.checkout, "draft.md"), "utf8"), "half a thought\n");
	assert.equal(git(f.checkout, "status", "--porcelain"), "M README.md\n?? draft.md", "uncommitted again");
	assert.equal(readFileSync(join(f.checkout, "secrets.local"), "utf8"), "KEY=secret\n", "the feat's ignored files are back");
	assert.doesNotMatch(f.doc(id), /packer:/);
});

test("an ignored file rewritten during publication is captured, never cleaned from an older path list", async () => {
	const f = fixture("pack-ignored-race");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	writeFileSync(join(f.checkout, ".gitignore"), "secrets.local\n");
	f.commit("idea.md", "an idea\n");
	writeFileSync(join(f.checkout, "secrets.local"), "before\n");
	const hook = join(git(f.checkout, "rev-parse", "--path-format=absolute", "--git-common-dir"), "hooks", "pre-push");
	writeFileSync(hook, `#!/bin/sh\nprintf 'during publish\\n' > "${join(f.checkout, "secrets.local").replace(/\\/g, "/")}"\nexit 0\n`, { mode: 0o755 });

	await pack({}, f.ctx);

	const zip = unzipSync(new Uint8Array(readFileSync(join(f.hero, ".nosedive", "local", "packs", f.featId, id, "data.zip"))));
	assert.equal(new TextDecoder().decode(zip["secrets.local"]), "during publish\n");
});

test("fetchAll refuses a scope fetch failure", () => {
	const f = fixture("fetch-all-failure");
	renameSync(f.remote, `${f.remote}-offline`);
	assert.throws(() => fetchAll(f.checkout), /cannot fetch origin/);
});

test("packs ignored regular files only: a venv is remade, and a symlink, even to a directory, is not read", async () => {
	const f = fixture("pack-symlinks");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit(".gitignore", "secrets.local\n.venv/\nlinked\n");
	writeFileSync(join(f.checkout, "secrets.local"), "KEY=secret\n");
	mkdirSync(join(f.checkout, ".venv", "lib"), { recursive: true });
	writeFileSync(join(f.checkout, ".venv", "lib", "site.py"), "remade by a venv\n");
	// Junctions, which Windows lets anyone make; elsewhere the type is ignored and these are plain symlinks.
	symlinkSync(join(f.checkout, ".venv", "lib"), join(f.checkout, ".venv", "lib64"), "junction");
	symlinkSync(join(f.checkout, ".venv"), join(f.checkout, "linked"), "junction");

	await pack({}, f.ctx);
	const zip = join(f.hero, ".nosedive", "local", "packs", f.featId, id, "data.zip");
	assert.deepEqual(Object.keys(unzipSync(new Uint8Array(readFileSync(zip)))), ["secrets.local"], "neither the venv nor a symlink is packed");
	await jump({ ref: id }, f.ctx);
	assert.equal(readFileSync(join(f.checkout, "secrets.local"), "utf8"), "KEY=secret\n");
});

test("never packs or clears a workspace the checkout's own config names, nor the checkouts in it", async () => {
	const f = fixture("pack-workspace");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	mkdirSync(join(f.checkout, ".nosedive"));
	f.commit(".nosedive/config.yaml", "workspace: ./workspace\n");
	mkdirSync(join(f.checkout, "workspace", "nested"), { recursive: true });
	writeFileSync(join(f.checkout, "workspace", ".gitignore"), "*\n");
	writeFileSync(join(f.checkout, "workspace", "notes.md"), "kept\n");
	git(join(f.checkout, "workspace", "nested"), "init", "-q");
	writeFileSync(join(f.checkout, "workspace", "nested", "work.md"), "a nested checkout's work\n");

	await pack({}, f.ctx);
	assert.equal(readFileSync(join(f.checkout, "workspace", "notes.md"), "utf8"), "kept\n", "kept in place, not packed");
	assert.equal(readFileSync(join(f.checkout, "workspace", "nested", "work.md"), "utf8"), "a nested checkout's work\n");
	assert.deepEqual(unzipSync(new Uint8Array(readFileSync(join(f.hero, ".nosedive", "local", "packs", f.featId, id, "data.zip")))), {}, "nothing was packed");

	await jump({ ref: id }, f.ctx);
	assert.equal(readFileSync(join(f.checkout, "workspace", "notes.md"), "utf8"), "kept\n", "and jump leaves it alone");
	assert.equal(existsSync(join(f.checkout, "workspace", "nested", ".git")), true);
});

test("refuses when the dive's ref moved since it was jumped, pushing nothing", async () => {
	const f = fixture("pack-lease");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	const other = join(f.hero, "..", "other");
	git(f.hero, "clone", "-q", f.remote, other);
	git(other, "-c", "user.name=O", "-c", "user.email=o@example.com", "commit", "-q", "--allow-empty", "-m", "theirs");
	git(other, "push", "-q", "origin", `HEAD:refs/nosedive/dives/${f.heroId}/elsewhere/${id}`);
	await assert.rejects(pack({}, f.ctx), new RegExp(`the dive's refs moved under it, so nothing was put down:\\n {2}data: refs/nosedive/dives/${f.heroId}/elsewhere/${id} is at \\w{7}, which this dive did not see`));
	assert.equal(f.remoteRef(`refs/nosedive/${f.heroId}/dives/${id}`), "", "nothing pushed");
	assert.equal(f.onDeck(), id, "still held");
});

test("refuses a ref pushed since jump even once a fetch into the shared cache has brought it here", async () => {
	const f = fixture("pack-lease-fetched");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	const other = join(f.hero, "..", "other");
	git(f.hero, "clone", "-q", f.remote, other);
	git(other, "-c", "user.name=O", "-c", "user.email=o@example.com", "commit", "-q", "--allow-empty", "-m", "theirs");
	const theirs = `refs/nosedive/dives/${f.heroId}/elsewhere/${id}`;
	git(other, "push", "-q", "origin", `HEAD:${theirs}`);
	// As core's hydrate does to the cache whenever any checkout of the repo is hydrated or docked.
	git(f.checkout, "fetch", "-q", "--prune", "origin", "+refs/nosedive/*:refs/nosedive/*");
	await assert.rejects(pack({}, f.ctx), new RegExp(`data: ${theirs.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} is at \\w{7}, which this dive did not see`));
	assert.notEqual(f.remoteRef(theirs), "", "their ref is kept");
	assert.equal(f.onDeck(), id, "still held");
});

test("a dive packed from one checkout of the hero is jumped from another with its work, and its next pack goes to the next ref", async () => {
	const f = fixture("pack-shared");
	// A clone, not a worktree: it shares no refs, so jump finds the dive through what it fetches.
	const other = join(f.hero, "..", "other-clone");
	git(f.hero, "clone", "-q", git(f.hero, "remote", "get-url", "origin"), other);
	git(other, "config", "user.name", "Work Test");
	git(other, "config", "user.email", "diver@example.com");
	await jump({ ref: f.featId }, { ...f.ctx, cwd: other });
	const theirs = join(other, "workspace", "data");
	writeFileSync(join(theirs, "idea.md"), "theirs\n");
	git(theirs, "add", "-A");
	git(theirs, "commit", "-q", "-m", "add idea.md");
	const committed = git(theirs, "rev-parse", "HEAD");
	await pack({}, { ...f.ctx, cwd: other });
	const ref = git(f.remote, "for-each-ref", "--format=%(refname)", "refs/nosedive");
	assert.match(ref, new RegExp(`^refs/nosedive/${f.heroId}/dives/[0-9a-f-]{36}$`), "no branch in its name");

	await jump({ ref: ref.split("/").pop() }, f.ctx);
	assert.equal(git(f.checkout, "rev-parse", "HEAD"), committed, "the other checkout's work is here");
	const mine = f.commit("more.md", "mine\n");
	await pack({}, f.ctx);
	assert.equal(git(f.remote, "for-each-ref", "--format=%(refname) %(objectname)", "refs/nosedive"), `${ref} ${committed}\n${ref}.1 ${mine}`, "the dive's refs, whichever checkout packed it, the earlier left as it was");
});

test("a dive's ref under the name before hero-dive-refs is jumped, and its next pack writes the dive's own beside it", async () => {
	const f = fixture("pack-old-ref");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	const committed = f.commit("idea.md", "an idea\n");
	await pack({}, f.ctx);
	const ref = `refs/nosedive/${f.heroId}/dives/${id}`;
	const old = `refs/nosedive/dives/${f.heroId}/main/${id}`;
	git(f.remote, "update-ref", old, committed);
	git(f.remote, "update-ref", "-d", ref);

	await jump({ ref: id }, f.ctx);
	assert.equal(git(f.checkout, "rev-parse", "HEAD"), committed);
	const mine = f.commit("more.md", "more\n");
	await pack({}, f.ctx);
	assert.deepEqual(git(f.remote, "for-each-ref", "--format=%(refname) %(objectname)", "refs/nosedive").split("\n").sort(), [`${old} ${committed}`, `${ref} ${mine}`].sort());
});

/** A linked worktree of the hero, on a new branch cut from main, holding a dive on the feat with an ignored file in its checkout of data. */
async function packedInWorktree(f: ReturnType<typeof fixture>): Promise<{ wt: string; id: string }> {
	const wt = join(tempDir("pack-wt"), "feat");
	git(f.hero, "worktree", "add", "-q", "-b", "feat", wt, "main");
	const ctx = { ...f.ctx, cwd: wt };
	await jump({ ref: f.featId }, ctx);
	const id = f.onDeck(wt);
	const checkout = join(wt, "workspace", "data");
	writeFileSync(join(checkout, ".gitignore"), "secrets.local\n");
	git(checkout, "add", "-A");
	git(checkout, "commit", "-q", "-m", "ignore secrets");
	writeFileSync(join(checkout, "secrets.local"), "KEY=secret\n");
	await pack({}, ctx);
	return { wt, id };
}

test("a worktree's pack is kept in the hero's main checkout, so removing the worktree loses nothing and the main checkout's jump restores it", async () => {
	const f = fixture("pack-worktree");
	const { wt, id } = await packedInWorktree(f);
	assert.equal(existsSync(join(f.hero, ".nosedive", "local", "packs", f.featId, id, "data.zip")), true, "packed in the main checkout");
	assert.equal(existsSync(join(wt, ".nosedive", "local", "packs")), false, "not in the worktree");
	git(f.hero, "worktree", "remove", "--force", wt);

	await jump({ ref: id }, f.ctx);
	assert.equal(readFileSync(join(f.checkout, "secrets.local"), "utf8"), "KEY=secret\n", "the ignored file is back");
});

test("a pack still in a worktree's own packs, where packs were kept before, is moved to the main checkout's and restored", async () => {
	const f = fixture("pack-worktree-old");
	const { wt, id } = await packedInWorktree(f);
	const shared = join(f.hero, ".nosedive", "local", "packs");
	const old = join(wt, ".nosedive", "local", "packs");
	mkdirSync(join(old, f.featId, id), { recursive: true });
	renameSync(join(shared, f.featId, id, "data.zip"), join(old, f.featId, id, "data.zip"));

	await jump({ ref: id }, { ...f.ctx, cwd: wt });
	assert.equal(readFileSync(join(wt, "workspace", "data", "secrets.local"), "utf8"), "KEY=secret\n", "the ignored file is back");
	assert.equal(existsSync(join(shared, f.featId, id, "data.zip")), true, "the pack now sits in the main checkout");
	assert.equal(existsSync(old), false, "and the worktree's packs are gone");
});

test("a hero reached through a symlink keeps its packs where they are: none is moved onto itself into orphans, and jump restores it", async () => {
	const f = fixture("pack-worktree-symlink");
	const link = join(tempDir("pack-link"), "hero");
	symlinkSync(f.hero, link, "junction");
	const { wt, id } = await packedInWorktree(f);
	git(f.hero, "worktree", "remove", "--force", wt);

	await jump({ ref: id }, { ...f.ctx, cwd: link });
	assert.equal(readFileSync(join(link, "workspace", "data", "secrets.local"), "utf8"), "KEY=secret\n", "the ignored file is back");
	const packs = join(f.hero, ".nosedive", "local", "packs");
	assert.equal(existsSync(join(packs, "orphans")), false, "nothing went to orphans");
	await pack({}, { ...f.ctx, cwd: link });
	assert.equal(existsSync(join(packs, f.featId, id, "data.zip")), true, "packed again in place");
	assert.equal(existsSync(join(packs, "orphans")), false, "and still nothing in orphans");
});

/** Commits an ignore rule for `file` in a checkout of data, then writes it. */
function ignored(checkout: string, file: string, text: string): void {
	writeFileSync(join(checkout, ".gitignore"), `${file}\n`);
	git(checkout, "add", "-A");
	git(checkout, "commit", "-q", "-m", `ignore ${file}`);
	writeFileSync(join(checkout, file), text);
}

test("two dives of a feat in two worktrees keep their own packs: neither packing deletes or overwrites the other's, and each jumps back to its own", async () => {
	const f = fixture("pack-two-dives");
	const [one, two, three] = [f.plan("Do one part"), f.plan("Do another part"), f.plan("Do a third part")];
	const at = tempDir("pack-two-wt");
	const [a, b] = [join(at, "a"), join(at, "b")];
	git(f.hero, "worktree", "add", "-q", "-b", "a", a, "main");
	git(f.hero, "worktree", "add", "-q", "-b", "b", b, "main");
	const [inA, inB] = [{ ...f.ctx, cwd: a }, { ...f.ctx, cwd: b }];
	const [dataA, dataB] = [join(a, "workspace", "data"), join(b, "workspace", "data")];
	const packs = join(f.hero, ".nosedive", "local", "packs", f.featId);

	await jump({ ref: one }, inA);
	await jump({ ref: two }, inB);
	ignored(dataA, "secrets.local", "A\n");
	await pack({}, inA);
	await pack({}, inB);
	assert.equal(existsSync(join(packs, one, "data.zip")), true, "a dive packing nothing leaves the other's pack");

	await jump({ ref: two }, inB);
	ignored(dataB, "secrets.local", "B\n");
	await pack({}, inB);
	const unzipped = (id: string) => new TextDecoder().decode(unzipSync(new Uint8Array(readFileSync(join(packs, id, "data.zip"))))["secrets.local"]);
	assert.equal(unzipped(one), "A\n", "the other's pack is not overwritten");
	assert.equal(unzipped(two), "B\n");

	await jump({ ref: one }, inA);
	await jump({ ref: two }, inB);
	assert.equal(readFileSync(join(dataA, "secrets.local"), "utf8"), "A\n", "each dive gets its own back");
	assert.equal(readFileSync(join(dataB, "secrets.local"), "utf8"), "B\n");
	await pack({}, inA);
	await pack({}, inB);

	await jump({ ref: three }, f.ctx);
	assert.equal(readFileSync(join(f.checkout, "secrets.local"), "utf8"), "B\n", "a new dive on the feat inherits its newest pack");
	assert.equal(existsSync(join(f.hero, ".nosedive", "local", "packs", "orphans")), false, "nothing was orphaned");
});

test("a feat's pack from before packs were kept by dive is restored to its next dive, and never deleted by a dive packing nothing", async () => {
	const f = fixture("pack-feat-level");
	const old = join(f.hero, ".nosedive", "local", "packs", f.featId, "data.zip");
	mkdirSync(dirname(old), { recursive: true });
	writeFileSync(old, zipSync({ "secrets.local": new TextEncoder().encode("KEY=old\n") }));

	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	assert.equal(readFileSync(join(f.checkout, "secrets.local"), "utf8"), "KEY=old\n", "the feat-level pack is restored");
	unlinkSync(join(f.checkout, "secrets.local"));
	await pack({}, f.ctx);
	assert.equal(existsSync(old), true, "the feat-level pack is kept");
	assert.deepEqual(unzipSync(new Uint8Array(readFileSync(join(dirname(old), id, "data.zip")))), {}, "and the dive, packing nothing, has an empty pack of its own");
});

test("a file a dive deletes stays deleted on its next jump, with a sibling dive's pack and a feat-level pack there to fall back to", async () => {
	const f = fixture("pack-deleted");
	const [mine, sibling] = [f.plan("Do my part"), f.plan("Do a sibling part")];
	const packs = join(f.hero, ".nosedive", "local", "packs", f.featId);
	mkdirSync(join(packs, sibling), { recursive: true });
	writeFileSync(join(packs, "data.zip"), zipSync({ "secrets.local": new TextEncoder().encode("KEY=feat-level\n") }));
	writeFileSync(join(packs, sibling, "data.zip"), zipSync({ "secrets.local": new TextEncoder().encode("KEY=sibling\n") }));

	await jump({ ref: mine }, f.ctx);
	ignored(f.checkout, "secrets.local", "KEY=mine\n");
	await pack({}, f.ctx);
	await jump({ ref: mine }, f.ctx);
	assert.equal(readFileSync(join(f.checkout, "secrets.local"), "utf8"), "KEY=mine\n", "its own pack is restored");
	unlinkSync(join(f.checkout, "secrets.local"));
	await pack({}, f.ctx);
	assert.deepEqual(unzipSync(new Uint8Array(readFileSync(join(packs, mine, "data.zip")))), {}, "the dive keeps an empty pack");

	await jump({ ref: mine }, f.ctx);
	assert.equal(existsSync(join(f.checkout, "secrets.local")), false, "the deleted file stays deleted");
	assert.equal(existsSync(join(f.hero, ".nosedive", "local", "packs", "orphans")), false, "and nothing was orphaned");
});

test("refuses work in a read-only scope", async () => {
	const f = fixture("pack-readonly", { readOnly: true });
	await jump({ ref: f.featId }, f.ctx);
	f.commit("idea.md", "an idea\n");
	await assert.rejects(pack({}, f.ctx), /read-only scopes hold work with nowhere to go, so nothing was packed:\n {2}data is read-only, yet has commits origin lacks/);
	assert.equal(f.onDeck().length, 36, "still held");
});

test("publishes without atomic-push support at the origin", async () => {
	const f = fixture("pack-no-atomic");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	const committed = f.commit("idea.md", "an idea\n");
	git(f.remote, "config", "receive.advertiseAtomic", "false");

	await pack({}, f.ctx);

	assert.equal(f.remoteRef(`refs/nosedive/${f.heroId}/dives/${id}`), committed);
	assert.throws(() => f.onDeck());
});

/** Makes the hero's origin refuse its home's push while a guard file exists, so a put-down publishes its work and not its record. */
function refuseHome(heroRemote: string, home = "main"): { open(): void } {
	const guard = join(tempDir("refuse-home"), "shut").replace(/\\/g, "/");
	writeFileSync(guard, "");
	writeFileSync(join(heroRemote, "hooks", "pre-receive"), `#!/bin/sh\nwhile read old new ref; do\n  if [ "$ref" = "refs/heads/${home}" ] && [ -e "${guard}" ]; then\n    echo "injected home refusal" >&2\n    exit 1\n  fi\ndone\nexit 0\n`, { mode: 0o755 });
	return { open: () => unlinkSync(guard) };
}

test("a pack whose record was refused after its work was published retries across a scope and the hero, writing nothing twice", async () => {
	const f = fixture("pack-partial-retry");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	const first = f.commit("first.md", "first work\n");
	await pack({}, f.ctx);
	const dataOwn = `refs/nosedive/${f.heroId}/dives/${id}`;
	const dataLegacy = `refs/nosedive/dives/${f.heroId}/a/${id}`;
	git(f.remote, "update-ref", dataLegacy, first);

	await jump({ ref: id }, f.ctx);
	const dataTarget = f.commit("second.md", "second work\n");
	writeFileSync(join(f.hero, "hero-work.md"), "hero work\n");
	git(f.hero, "add", "-A");
	git(f.hero, "commit", "-q", "-m", "hero work");
	const heroTarget = git(f.hero, "rev-parse", "HEAD");
	const home = refuseHome(f.heroRemote);

	await assert.rejects(pack({}, f.ctx), /injected home refusal/);
	assert.equal(f.remoteRef(`${dataOwn}.1`), dataTarget, "the scope's work was published to the next ref");
	assert.equal(git(f.heroRemote, "rev-parse", dataOwn), heroTarget, "the hero's work was published before its refused record");
	assert.equal(git(f.hero, "rev-parse", "HEAD"), heroTarget, "hero work remains recoverable");
	assert.equal(git(f.checkout, "rev-parse", "HEAD"), dataTarget, "scope work remains recoverable");
	assert.equal(f.onDeck(), id);

	home.open();
	// Work added between the failed pack and its retry: its next ref holds the earlier publish, which HEAD contains.
	const dataRetried = f.commit("third.md", "third work\n");
	await pack({}, f.ctx);
	assert.deepEqual(git(f.remote, "for-each-ref", "--format=%(refname) %(objectname)", "refs/nosedive").split("\n").sort(), [`${dataLegacy} ${first}`, `${dataOwn} ${first}`, `${dataOwn}.1 ${dataTarget}`, `${dataOwn}.2 ${dataRetried}`].sort());
	assert.equal(git(f.heroRemote, "for-each-ref", "--format=%(refname) %(objectname)", "refs/nosedive"), `${dataOwn} ${heroTarget}`, "the hero's earlier publish is its own, so nothing new");
	assert.match(f.doc(id), new RegExp(`ref: ${dataRetried}\\n`));
});

test("leaves every ref, legacy names included, when there is no work, and the next jump starts from the work branch", async () => {
	const f = fixture("pack-no-work");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	const committed = f.commit("idea.md", "an idea\n");
	await pack({}, f.ctx);
	const own = `refs/nosedive/${f.heroId}/dives/${id}`;
	const legacy = `refs/nosedive/dives/${f.heroId}/main/${id}`;
	git(f.checkout, "push", "-q", "origin", `${committed}:refs/heads/work/ideas`);
	git(f.remote, "update-ref", legacy, committed);

	await jump({ ref: id }, f.ctx);
	await pack({}, f.ctx);

	assert.deepEqual(git(f.remote, "for-each-ref", "--format=%(refname) %(objectname)", "refs/nosedive").split("\n").sort(), [`${legacy} ${committed}`, `${own} ${committed}`].sort(), "the newest holds what was put down already, so nothing is written");
	assert.ok(f.out.some((line) => line.includes("- data: no work")));
	assert.doesNotMatch(f.doc(id), new RegExp(`ref: ${committed}`), "the dive records no work");
});

// Fix round 2: recovery from the partial prefixes a per-ref publish may leave, at the command level.

/** A commit in a bare repo that no branch has, as another checkout's newer work on a dive ref would be. */
function strayCommit(remote: string): string {
	const env = { ...process.env, GIT_AUTHOR_NAME: "Other", GIT_AUTHOR_EMAIL: "other@example.com", GIT_COMMITTER_NAME: "Other", GIT_COMMITTER_EMAIL: "other@example.com" };
	const tree = spawnSync("git", ["--git-dir", remote, "rev-parse", "refs/heads/main^{tree}"], { encoding: "utf8" }).stdout.trim();
	const parent = spawnSync("git", ["--git-dir", remote, "rev-parse", "refs/heads/main"], { encoding: "utf8" }).stdout.trim();
	return spawnSync("git", ["--git-dir", remote, "commit-tree", tree, "-p", parent, "-m", "newer work"], { encoding: "utf8", env }).stdout.trim();
}

test("land deletes no dive ref, so an origin hook refusing their deletion never stops it (append-only-dive-refs)", async () => {
	const f = fixture("land-resume");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	const tip = f.commit("idea.md", "an idea\n");
	const legacy = `refs/nosedive/dives/${f.heroId}/main/${id}`;
	git(f.checkout, "push", "-q", "origin", `${tip}:${legacy}`);
	rejectDelete(f.remote, legacy);
	await land({}, f.ctx);
	assert.notEqual(f.remoteRef("refs/heads/work/ideas"), "", "the stamped work was published");
	assert.equal(f.remoteRef(legacy), tip, "the dive's ref is left");
	assert.throws(() => f.onDeck(), "the dive is over");
});

for (const command of ["pack", "bail"] as const) {
	test(`${command} resumes after its dirty snapshot was published and its record was refused, recognising its own sha`, async () => {
		const f = fixture(`${command}-resume-dirty`);
		await jump({ ref: f.featId }, f.ctx);
		const id = f.onDeck();
		const oldTip = f.commit("idea.md", "an idea\n");
		await pack({}, f.ctx);
		await jump({ ref: id }, f.ctx);
		writeFileSync(join(f.checkout, "draft.md"), "unsaved work\n");
		const home = refuseHome(f.heroRemote);
		const run = () => (command === "pack" ? pack({}, f.ctx) : bail({ reason: "superseded" }, f.ctx));
		await assert.rejects(run(), /injected home refusal/);
		const own = `refs/nosedive/${f.heroId}/dives/${id}`;
		const wip = f.remoteRef(`${own}.1`);
		assert.notEqual(wip, "", "the snapshot was published to the next ref");
		assert.equal(f.remoteRef(own), oldTip, "the earlier pack's ref is left");
		home.open();
		await run();
		assert.equal(f.remoteRef(`${own}.1`), wip, "the retry recognised the snapshot as its own");
		assert.equal(f.remoteRef(`${own}.2`), "", "and published nothing new");
		assert.equal(git(f.remote, "show", `${wip}:draft.md`), "unsaved work");
		if (command === "bail") assert.match(f.doc(id), /## .* bailed\n/);
	});
}

test("an own ref pack did not publish that the dive's branch holds loses nothing: pack goes on past it, leaving it as it was", async () => {
	const f = fixture("pack-own-ancestor");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	const first = f.commit("first.md", "first\n");
	const second = f.commit("second.md", "second\n");
	const own = `refs/nosedive/${f.heroId}/dives/${id}`;
	git(f.checkout, "push", "-q", "origin", `${first}:${own}`);
	await pack({}, f.ctx);
	assert.equal(f.remoteRef(own), first, "left as it was");
	assert.equal(f.remoteRef(`${own}.1`), second, "the work goes to the next generation, which holds it");
});

test("land refuses to delete a dive ref holding newer work than the landed work or the recorded tip", async () => {
	const f = fixture("land-newer-ref");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	const newer = strayCommit(f.remote);
	const legacy = `refs/nosedive/dives/${f.heroId}/main/${id}`;
	git(f.remote, "update-ref", legacy, newer);
	const heads = git(f.checkout, "ls-remote", "origin", "refs/heads/work/ideas");
	await assert.rejects(land({}, f.ctx), /work this dive did not see and the landed work does not hold/);
	assert.equal(git(f.checkout, "ls-remote", "origin", "refs/heads/work/ideas"), heads, "nothing was pushed");
	assert.equal(f.remoteRef(legacy), newer, "the newer work was not deleted");
});

test("land refuses to delete an unproven hero dive tip", async () => {
	const f = fixture("land-newer-hero-ref");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	const heroRemote = git(f.hero, "remote", "get-url", "origin");
	const newer = strayCommit(heroRemote);
	const legacy = `refs/nosedive/dives/${f.heroId}/main/${id}`;
	git(heroRemote, "update-ref", legacy, newer);
	const heads = git(f.checkout, "ls-remote", "origin", "refs/heads/work/ideas");
	await assert.rejects(land({}, f.ctx), /work this dive did not see and the landed work does not hold/);
	assert.equal(git(f.checkout, "ls-remote", "origin", "refs/heads/work/ideas"), heads, "nothing was pushed");
	assert.equal(git(heroRemote, "rev-parse", legacy), newer, "the unproven hero work was not deleted");
});

test("a retry refuses a dive another invocation has landed meanwhile", async () => {
	const f = fixture("pack-landed-meanwhile");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	const parent = tempDir("pack-other");
	git(parent, "clone", "-q", git(f.hero, "remote", "get-url", "origin"), "clone");
	const clone = join(parent, "clone");
	const doc = join(clone, "kb", `${f.featId}.md`);
	writeFileSync(doc, readFileSync(doc, "utf8").replace("rel: jumped.dive", "rel: landed.dive"));
	git(clone, "add", "-A");
	git(clone, "-c", "user.name=Other", "-c", "user.email=other@example.com", "commit", "-q", "-m", "landed elsewhere");
	git(clone, "push", "-q", "origin", "HEAD:main");
	await assert.rejects(pack({}, f.ctx), /is over: it landed/);
	assert.equal(f.onDeck(), id, "nothing was put down");
});

test("an ignored path that became a directory during publication is left in place with its new work, and rebuildable ones are never deleted", async () => {
	const f = fixture("pack-ignored-dir");
	await jump({ ref: f.featId }, f.ctx);
	writeFileSync(join(f.checkout, ".gitignore"), "secrets.local\nnode_modules/\n");
	f.commit("idea.md", "an idea\n");
	writeFileSync(join(f.checkout, "secrets.local"), "before\n");
	mkdirSync(join(f.checkout, "node_modules"));
	writeFileSync(join(f.checkout, "node_modules", "dep.js"), "dep\n");
	const hook = join(git(f.checkout, "rev-parse", "--path-format=absolute", "--git-common-dir"), "hooks", "pre-push");
	const target = join(f.checkout, "secrets.local").replace(/\\/g, "/");
	writeFileSync(hook, `#!/bin/sh\nrm -f "${target}"\nmkdir "${target}"\nprintf 'new work\\n' > "${target}/new.txt"\nprintf 'changed meanwhile\\n' > "${join(f.checkout, "node_modules", "dep.js").replace(/\\/g, "/")}"\nexit 0\n`, { mode: 0o755 });
	await assert.rejects(pack({}, f.ctx), /left in place, out of the pack: secrets\.local/);
	assert.equal(readFileSync(join(f.checkout, "secrets.local", "new.txt"), "utf8"), "new work\n", "the new work is intact");
	assert.equal(readFileSync(join(f.checkout, "node_modules", "dep.js"), "utf8"), "changed meanwhile\n", "a rebuildable file that is no longer the one seen is never deleted");
});

test("land finishes the cleanup of a landed record it published, when moving the home onto it failed", async () => {
	const f = fixture("land-hero-cleanup");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	const heroRemote = git(f.hero, "remote", "get-url", "origin");
	const hook = failHomeMove(f.hero);
	await assert.rejects(land({}, f.ctx), HOME_MOVE_FAILED);
	assert.match(git(heroRemote, "log", "-1", "--format=%s", "refs/heads/main"), /^land\(/, "the landed record was published");
	assert.equal(f.onDeck(), id, "the dive is still on deck here");
	unlinkSync(hook);
	await land({}, f.ctx);
	assert.throws(() => f.onDeck(), "the dive is over here too");
	assert.equal(git(heroRemote, "rev-list", "--count", "refs/heads/main", "--grep=^land("), "1", "no second record");
});

test("a retry refuses a dive someone else landed, whatever marker this checkout holds", async () => {
	const f = fixture("land-someone-else");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	const parent = tempDir("land-other");
	git(parent, "clone", "-q", git(f.hero, "remote", "get-url", "origin"), "clone");
	const clone = join(parent, "clone");
	const doc = join(clone, "kb", `${f.featId}.md`);
	writeFileSync(doc, readFileSync(doc, "utf8").replace("rel: jumped.dive", "rel: landed.dive"));
	git(clone, "add", "-A");
	git(clone, "-c", "user.name=Other", "-c", "user.email=other@example.com", "commit", "-q", "-m", "landed elsewhere");
	git(clone, "push", "-q", "origin", "HEAD:main");
	await assert.rejects(land({}, f.ctx), /is over: it landed/);
});

test("land finishes its cleanup when someone pushed a commit on top of its landed record, without rewinding the home", async () => {
	const f = fixture("land-record-buried");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	const heroRemote = git(f.hero, "remote", "get-url", "origin");
	const hook = failHomeMove(f.hero);
	await assert.rejects(land({}, f.ctx), HOME_MOVE_FAILED);
	const parent = tempDir("land-buried");
	git(parent, "clone", "-q", heroRemote, "clone");
	const clone = join(parent, "clone");
	writeFileSync(join(clone, "later.md"), "later\n");
	git(clone, "add", "-A");
	git(clone, "-c", "user.name=Other", "-c", "user.email=other@example.com", "commit", "-q", "-m", "later work");
	git(clone, "push", "-q", "origin", "HEAD:main");
	const tip = git(heroRemote, "rev-parse", "refs/heads/main");
	unlinkSync(hook);
	await land({}, f.ctx);
	assert.throws(() => f.onDeck(), "the dive is over here");
	assert.equal(git(f.hero, "rev-parse", "main"), tip, "the home is at the latest published tip, not rewound to the record");
	assert.equal(git(heroRemote, "rev-parse", "refs/heads/main"), tip, "and nothing was pushed");
});

test("a land rerun lands the dive as it is now, fast-forwarding what the failed run published, and names the commits that run had not", async () => {
	const f = fixture("land-rerun-current");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	const heroRemote = git(f.hero, "remote", "get-url", "origin");
	const hook = failHomeMove(f.hero);
	await assert.rejects(land({}, f.ctx), HOME_MOVE_FAILED);
	const published = f.remoteRef("refs/heads/work/ideas");
	const late = f.commit("late.md", "made after the failure\n");
	writeFileSync(join(f.hero, "late-hero.md"), "hero work after the failure\n");
	git(f.hero, "add", "-A");
	git(f.hero, "commit", "-q", "-m", "late hero work");
	unlinkSync(hook);
	f.out.length = 0;
	await land({}, f.ctx);
	assert.equal(git(f.remote, "rev-list", "--count", `${published}..refs/heads/work/ideas`), "1", "the rerun fast-forwarded from what the failed run published");
	assert.equal(git(f.remote, "merge-base", published, "refs/heads/work/ideas"), published);
	assert.equal(git(f.remote, "show", "refs/heads/work/ideas:late.md"), "made after the failure");
	assert.equal(git(heroRemote, "show", "refs/heads/main:late-hero.md"), "hero work after the failure");
	const said = f.out.join("\n");
	assert.match(said, /commits the failed land had not published/);
	assert.match(said, new RegExp(`${late.slice(0, 7)} add late\\.md`));
	assert.match(said, /[0-9a-f]{7} late hero work/);
	assert.throws(() => f.onDeck(), "the dive is over");
});

test("a land rerun whose plan would rewrite what the failed run published refuses instead", async () => {
	const f = fixture("land-rerun-rewrite");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	const heroRemote = git(f.hero, "remote", "get-url", "origin");
	const hook = failHomeMove(f.hero);
	await assert.rejects(land({}, f.ctx), HOME_MOVE_FAILED);
	const published = f.remoteRef("refs/heads/work/ideas");
	git(f.checkout, "reset", "-q", "--hard", "HEAD~1");
	f.commit("other.md", "a different history\n");
	unlinkSync(hook);
	await assert.rejects(land({}, f.ctx), /has moved to/);
	assert.equal(f.remoteRef("refs/heads/work/ideas"), published, "nothing was rewritten");
});

test("a re-plan inside one land run never publishes a commit made while it ran", async () => {
	const f = fixture("land-pinned");
	await jump({ ref: f.featId }, f.ctx);
	f.commit("idea.md", "an idea\n");
	const parent = tempDir("land-pinned-other");
	git(parent, "clone", "-q", git(f.hero, "remote", "get-url", "origin"), "clone");
	const clone = join(parent, "clone").replace(/\\/g, "/");
	const guard = join(parent, "ran").replace(/\\/g, "/");
	const scope = f.checkout.replace(/\\/g, "/");
	const hook = join(git(f.hero, "rev-parse", "--path-format=absolute", "--git-common-dir"), "hooks", "pre-push");
	const person = `git -c user.name=O -c user.email=o@example.com`;
	// While the hero's push is on its way: a commit lands on the scope's dive branch, and the home moves, so the run plans again.
	writeFileSync(hook, `#!/bin/sh\ncase "$(cat)" in *" refs/heads/main "*) ;; *) exit 0;; esac\n[ -e "${guard}" ] && exit 0\n: > "${guard}"\nunset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE\ncd "${scope}" && echo late > late.md && git add -A && ${person} commit -qm made-during-the-run\ncd "${clone}" && echo x > x.md && git add -A && ${person} commit -qm other && git push -q origin HEAD:main\nexit 0\n`, { mode: 0o755 });
	await assert.rejects(land({}, f.ctx), /gained commits while this run was publishing/);
	assert.doesNotMatch(git(f.remote, "ls-tree", "-r", "--name-only", "refs/heads/work/ideas"), /late\.md/, "the commit made during the run was not published");
});

test("a rerun names the commits the failed run had not published even when the hero record never reached the home", async () => {
	const f = fixture("land-rerun-names-no-record");
	await jump({ ref: f.featId }, f.ctx);
	f.commit("idea.md", "an idea\n");
	const heroRemote = git(f.hero, "remote", "get-url", "origin");
	const guard = join(tempDir("land-names-guard"), "open").replace(/\\/g, "/");
	const hook = join(heroRemote, "hooks", "pre-receive");
	// The hero's home refuses its push until the guard file exists, so the scope is published and the record is not.
	writeFileSync(hook, `#!/bin/sh\nwhile read old new ref; do\n  if [ "$ref" = "refs/heads/main" ] && [ ! -e "${guard}" ]; then\n    echo "injected home refusal" >&2\n    exit 1\n  fi\ndone\nexit 0\n`, { mode: 0o755 });
	await assert.rejects(land({}, f.ctx), /injected home refusal/);
	const late = f.commit("late.md", "made after the failure\n");
	writeFileSync(join(f.hero, "late-hero.md"), "hero work after the failure\n");
	git(f.hero, "add", "-A");
	git(f.hero, "commit", "-q", "-m", "late hero work");
	writeFileSync(guard, "");
	f.out.length = 0;
	await land({}, f.ctx);
	const said = f.out.join("\n");
	assert.match(said, /commits the failed land had not published/);
	assert.match(said, new RegExp(`${late.slice(0, 7)} add late\\.md`));
	assert.match(said, /[0-9a-f]{7} late hero work/);
});

test("a commit made on a scope after the run took its tips is never planned or published by that run", async () => {
	const f = fixture("land-snapshot-tips");
	await jump({ ref: f.featId }, f.ctx);
	f.commit("idea.md", "an idea\n");
	const parent = tempDir("land-snapshot-other");
	git(parent, "clone", "-q", git(f.hero, "remote", "get-url", "origin"), "clone");
	const clone = join(parent, "clone");
	writeFileSync(join(clone, "x.md"), "x\n");
	git(clone, "add", "-A");
	git(clone, "-c", "user.name=O", "-c", "user.email=o@example.com", "commit", "-q", "-m", "other");
	git(clone, "push", "-q", "origin", "HEAD:main");
	const guard = join(parent, "ran").replace(/\\/g, "/");
	const scope = f.checkout.replace(/\\/g, "/");
	const hook = join(git(f.hero, "rev-parse", "--path-format=absolute", "--git-common-dir"), "hooks", "reference-transaction");
	// The run's own fetch of the moved home fires this, after the tips were taken and before anything is planned.
	writeFileSync(hook, `#!/bin/sh\n[ "$1" = committed ] || exit 0\ncase "$(cat)" in *refs/remotes/origin/main*) ;; *) exit 0;; esac\n[ -e "${guard}" ] && exit 0\n: > "${guard}"\nunset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE\ncd "${scope}" && echo late > late.md && git add -A && git -c user.name=O -c user.email=o@example.com commit -qm made-after-the-tips\nexit 0\n`, { mode: 0o755 });
	await assert.rejects(land({}, f.ctx), /gained commits while this run was publishing/);
	assert.equal(f.remoteRef("refs/heads/work/ideas"), "", "nothing was published");
});

// append-only-dive-refs: an origin where the teammate may not force push or delete refs, as a hosted repo without that permission.

/**
 * Makes a bare repo refuse every non-fast-forward update and every deletion, of any ref, as a host does to someone without its
 * force-push permission. git's own `receive.denyNonFastForwards` and `receive.denyDeletes` cover only `refs/heads/*`, so a
 * pre-receive hook holds every other ref, `refs/nosedive/*` included, to the same.
 */
function denyForce(remote: string): void {
	git(remote, "config", "receive.denyNonFastForwards", "true");
	git(remote, "config", "receive.denyDeletes", "true");
	const zero = "0".repeat(40);
	writeFileSync(join(remote, "hooks", "pre-receive"), `#!/bin/sh
while read old new ref; do
  if [ "$new" = "${zero}" ]; then echo "denied: deleting $ref needs force-push rights" >&2; exit 1; fi
  if [ "$old" != "${zero}" ] && ! git merge-base --is-ancestor "$old" "$new"; then echo "denied: $ref is no fast-forward, which needs force-push rights" >&2; exit 1; fi
done
exit 0
`, { mode: 0o755 });
}

const allRefs = (remote: string) => git(remote, "for-each-ref", "--format=%(refname) %(objectname)", "refs/nosedive");

test("packs twice, the second not a fast-forward of the first, to an origin that denies force pushes and deletions: each pack writes a fresh ref, and jump takes the latest (append-only-dive-refs)", async () => {
	const f = fixture("pack-deny-force");
	denyForce(f.remote);
	denyForce(f.heroRemote);
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	writeFileSync(join(f.checkout, "draft.md"), "first draft\n");
	await pack({}, f.ctx);
	const first = `refs/nosedive/${f.heroId}/dives/${id}`;
	const wip = f.remoteRef(first);
	assert.equal(git(f.remote, "show", `${wip}:draft.md`), "first draft");

	// jump undoes the work-in-progress commit, so the next pack's tip does not contain the first's: not a fast-forward.
	await jump({ ref: id }, f.ctx);
	writeFileSync(join(f.checkout, "draft.md"), "second draft\n");
	await pack({}, f.ctx);
	const second = `${first}.1`;
	const latest = f.remoteRef(second);
	assert.equal(spawnSync("git", ["merge-base", "--is-ancestor", wip, latest], { cwd: f.remote }).status, 1, "the second pack is no fast-forward of the first");
	assert.equal(f.remoteRef(first), wip, "the first pack's ref is left as it was");
	assert.equal(allRefs(f.remote), `${first} ${wip}\n${second} ${latest}`);
	assert.match(f.doc(id), new RegExp(`ref: ${latest}\\n`), "the record names the latest");
	assert.ok(f.out.some((line) => line.includes(`- data: 2 commits kept on ${second} at ${latest.slice(0, 7)}`)), f.out.join("\n"));

	await jump({ ref: id }, f.ctx);
	assert.equal(readFileSync(join(f.checkout, "draft.md"), "utf8"), "second draft\n", "jump takes the latest pack");
	writeFileSync(join(f.checkout, "draft.md"), "third draft\n");
	await pack({}, f.ctx);
	assert.equal(git(f.remote, "show", `${f.remoteRef(`${first}.2`)}:draft.md`), "third draft", "and a third pack goes to the next");
	await jump({ ref: id }, f.ctx);
	assert.equal(readFileSync(join(f.checkout, "draft.md"), "utf8"), "third draft\n");
});

test("lands to an origin that denies force pushes and deletions, leaving the dive's refs as they are (append-only-dive-refs)", async () => {
	const f = fixture("land-deny-force");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	writeFileSync(join(f.hero, "hero-work.md"), "hero work\n");
	git(f.hero, "add", "-A");
	git(f.hero, "commit", "-q", "-m", "hero work");
	await pack({}, f.ctx);
	await jump({ ref: id }, f.ctx);
	f.commit("more.md", "more\n");
	await pack({}, f.ctx);
	await jump({ ref: id }, f.ctx);
	const data = allRefs(f.remote);
	const hero = allRefs(f.heroRemote);
	assert.notEqual(data, "", "the packs left refs to delete");
	denyForce(f.remote);
	denyForce(f.heroRemote);

	await land({}, f.ctx);
	assert.throws(() => f.onDeck(), "the dive is over");
	assert.equal(f.relOf(f.featId, id), "landed.dive", "the hero records it landed");
	assert.equal(git(f.remote, "show", "refs/heads/work/ideas:more.md"), "more");
	assert.equal(git(f.heroRemote, "show", "refs/heads/main:hero-work.md"), "hero work");
	assert.equal(allRefs(f.remote), data, "the dive's refs are left on the scope's origin");
	assert.equal(allRefs(f.heroRemote), hero, "and on the hero's");
});

test("refs an older version packed, under the bare name and the name before hero-dive-refs, still jump, and the next pack writes beside them (append-only-dive-refs)", async () => {
	const f = fixture("pack-old-generations");
	denyForce(f.remote);
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	const older = f.commit("older.md", "older\n");
	const newer = f.commit("newer.md", "newer\n");
	await pack({}, f.ctx);
	const own = `refs/nosedive/${f.heroId}/dives/${id}`;
	assert.equal(f.remoteRef(own), newer);
	// An older version's leftover under the name before hero-dive-refs: older than any generation of the dive's own names.
	const legacy = `refs/nosedive/dives/${f.heroId}/main/${id}`;
	git(f.remote, "update-ref", legacy, older);

	await jump({ ref: id }, f.ctx);
	assert.equal(git(f.checkout, "rev-parse", "HEAD"), newer, "the bare name is newer than the name before hero-dive-refs");
	const mine = f.commit("mine.md", "mine\n");
	await pack({}, f.ctx);
	assert.equal(f.remoteRef(`${own}.1`), mine);
	assert.equal(f.remoteRef(own), newer, "the older refs are left");
	assert.equal(f.remoteRef(legacy), older);
	await jump({ ref: id }, f.ctx);
	assert.equal(git(f.checkout, "rev-parse", "HEAD"), mine);
});

test("a pack with no work, once the dive has refs, keeps its tip on the next one, so the next jump does not take the older work back up (append-only-dive-refs)", async () => {
	const f = fixture("pack-no-work-refs");
	denyForce(f.remote);
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	const committed = f.commit("idea.md", "an idea\n");
	await pack({}, f.ctx);
	await jump({ ref: id }, f.ctx);
	git(f.checkout, "reset", "-q", "--hard", "HEAD~1");
	const base = git(f.checkout, "rev-parse", "HEAD");
	await pack({}, f.ctx);
	const own = `refs/nosedive/${f.heroId}/dives/${id}`;
	assert.equal(f.remoteRef(own), committed, "the earlier pack is left");
	assert.equal(f.remoteRef(`${own}.1`), base, "the empty pack's tip is the newest");
	assert.ok(f.out.some((line) => line.includes("- data: no work")));
	await jump({ ref: id }, f.ctx);
	assert.equal(git(f.checkout, "rev-parse", "HEAD"), base, "the dropped work stays dropped");
});

test("jump takes up the ref the dive's record names over a higher generation, as an older version's in-place pack leaves it, warns, and records the newest, so the next pack goes past them all (record-picks-the-ref)", async () => {
	const f = fixture("jump-recorded-ref");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	await pack({}, f.ctx);
	await jump({ ref: id }, f.ctx);
	f.commit("more.md", "more\n");
	await pack({}, f.ctx);
	const own = `refs/nosedive/${f.heroId}/dives/${id}`;
	const second = f.remoteRef(`${own}.1`);
	assert.match(f.doc(id), new RegExp(`ref: ${second}\\n`));
	// An older version, which moved the dive's one ref in place, packs the dive again: the bare ref forced to its work, its record naming that.
	const older = f.commit("older.md", "an older version's work\n");
	git(f.checkout, "push", "-q", "--force", "origin", `${older}:${own}`);
	const docPath = join(f.hero, "kb", `${id}.md`);
	writeFileSync(docPath, f.doc(id).replace(`ref: ${second}\n`, `ref: ${older}\n`));
	git(f.hero, "commit", "-qam", "an older version's pack");
	git(f.hero, "push", "-q", "origin", "HEAD:main");

	await jump({ ref: id }, f.ctx);
	assert.equal(git(f.checkout, "rev-parse", "HEAD"), older, "the work the record names, not the higher generation's");
	assert.ok(f.err.some((line) => line.startsWith(`warning: data: the dive's newest ref, ${own}.1, is at ${second.slice(0, 7)}, not at ${older.slice(0, 7)}, which its record names, so jump took up ${own} instead`) && line.includes("upgrade every teammate before anyone packs the dive again")), f.err.join("\n"));
	assert.match(f.doc(id), new RegExp(`ref: ${second}\\n`), "the record names the newest, so every ref there counts as seen");
	const mine = f.commit("mine.md", "mine\n");
	await pack({}, f.ctx);
	assert.equal(f.remoteRef(`${own}.2`), mine, "the next pack goes past them, to the next generation");
	assert.equal(f.remoteRef(`${own}.1`), second, "every earlier ref is left");
	assert.equal(f.remoteRef(own), older);
});

test("a hero commit made between reading the dive and taking the tips is refused, not published under the older read", async () => {
	const f = fixture("land-hero-after-read");
	await jump({ ref: f.featId }, f.ctx);
	f.commit("idea.md", "an idea\n");
	const heroRemote = git(f.hero, "remote", "get-url", "origin");
	let done = false;
	// The cape's version is read right after the dive is, before the run takes its tips: a commit lands in between.
	const cape = { ...f.ctx.capes[0]! };
	Object.defineProperty(cape, "version", {
		get() {
			if (!done) {
				done = true;
				writeFileSync(join(f.hero, "late-hero.md"), "made after the dive was read\n");
				git(f.hero, "add", "-A");
				git(f.hero, "commit", "-q", "-m", "late hero work");
			}
			return "test";
		},
	});
	await assert.rejects(land({}, { ...f.ctx, capes: [cape, ...f.ctx.capes.slice(1)] }), /gained commits while this run was publishing/);
	assert.equal(f.remoteRef("refs/heads/work/ideas"), "", "nothing was published");
	assert.equal(spawnSync("git", ["cat-file", "-e", "refs/heads/main:late-hero.md"], { cwd: heroRemote }).status === 0, false);
});
