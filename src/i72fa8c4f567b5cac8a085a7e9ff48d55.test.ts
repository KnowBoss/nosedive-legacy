// pack [<dive>] --sure
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { i72fa8c4f567b5cac8a085a7e9ff48d55 as packSure } from "./i72fa8c4f567b5cac8a085a7e9ff48d55.ts";
import { i0e2024913efd5dc8afe194f5650bda20 as jump } from "./i0e2024913efd5dc8afe194f5650bda20.ts";
import { i5f74ee87748f528b9fd9b00a48c2275b as pack } from "./i5f74ee87748f528b9fd9b00a48c2275b.ts";
import { i3b8461aa9eac5f10837c2515b5231e78 as land } from "./i3b8461aa9eac5f10837c2515b5231e78.ts";
import { ia159fdc01ac85e4f831dc1c523787ce6 as bail } from "./ia159fdc01ac85e4f831dc1c523787ce6.ts";
import { loopFixture as fixture, git } from "../test/harness.ts";

/** A commit in a bare repo that no branch has, as another checkout's work on a dive ref would be. */
function strayCommit(remote: string): string {
	const env = { ...process.env, GIT_AUTHOR_NAME: "Other", GIT_AUTHOR_EMAIL: "other@example.com", GIT_COMMITTER_NAME: "Other", GIT_COMMITTER_EMAIL: "other@example.com" };
	const tree = spawnSync("git", ["--git-dir", remote, "rev-parse", "refs/heads/main^{tree}"], { encoding: "utf8" }).stdout.trim();
	const parent = spawnSync("git", ["--git-dir", remote, "rev-parse", "refs/heads/main"], { encoding: "utf8" }).stdout.trim();
	return spawnSync("git", ["--git-dir", remote, "commit-tree", tree, "-p", parent, "-m", "unseen work"], { encoding: "utf8", env }).stdout.trim();
}

const allRefs = (remote: string) => git(remote, "for-each-ref", "--format=%(refname) %(objectname)", "refs/nosedive");

test("a ref of the dive its record did not see refuses pack and land, each naming a way past it that deletes nothing; --sure packs past it, and the dive then jumps and lands with every ref left (unseen-ref-recovery)", async () => {
	const f = fixture("pack-sure");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	await pack({}, f.ctx);
	await jump({ ref: id }, f.ctx);
	f.commit("more.md", "more\n");
	const own = `refs/nosedive/${f.heroId}/dives/${id}`;
	// Work on a later generation than the record saw, as a teammate's pack under another holder would leave it.
	const unseen = strayCommit(f.remote);
	git(f.remote, "update-ref", `${own}.1`, unseen);

	await assert.rejects(land({}, f.ctx), /work this dive did not see and the landed work does not hold: take it in by merging it into the dive's branch, or pack the dive --sure, which puts it down past it and leaves it on origin, then jump it again and land it; no ref need be deleted/);
	await assert.rejects(pack({}, f.ctx), new RegExp(`data: ${own.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.1 is at ${unseen.slice(0, 7)}, which this dive did not see\\neach is left on origin whatever is done, and none need be deleted: .*pack the dive --sure`));
	assert.equal(f.remoteRef(`${own}.2`), "", "nothing pushed");
	assert.equal(f.onDeck(), id, "still held");

	await packSure({}, f.ctx);
	const tip = f.remoteRef(`${own}.2`);
	assert.notEqual(tip, "", "the work goes past it, to the next generation");
	assert.equal(f.remoteRef(`${own}.1`), unseen, "the unseen ref is left as it was");
	assert.ok(f.out.some((line) => line.includes(`- data: ${own}.1 at ${unseen.slice(0, 7)}, which the dive had not seen, left on origin; put down past it`)), f.out.join("\n"));
	assert.ok(f.err.some((line) => line.startsWith(`warning: data: pack --sure went past ${own}.1, at ${unseen.slice(0, 7)}`) && line.includes(`log --oneline ${unseen.slice(0, 7)}...${tip.slice(0, 7)}`)), f.err.join("\n"));
	assert.match(f.doc(id), new RegExp(`ref: ${tip}\\n`), "the record names the pack, so every ref there counts as seen");

	await jump({ ref: id }, f.ctx);
	assert.equal(git(f.checkout, "rev-parse", "HEAD"), tip);
	const refs = allRefs(f.remote);
	await land({}, f.ctx);
	assert.equal(f.relOf(f.featId, id), "landed.dive");
	assert.equal(allRefs(f.remote), refs, "no ref deleted");
});

test("an unseen ref taken in by hand, merged into the dive's branch, is seen: pack goes on without --sure (unseen-ref-recovery)", async () => {
	const f = fixture("pack-merged");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	await pack({}, f.ctx);
	await jump({ ref: id }, f.ctx);
	const own = `refs/nosedive/${f.heroId}/dives/${id}`;
	const unseen = strayCommit(f.remote);
	git(f.remote, "update-ref", `${own}.1`, unseen);
	await assert.rejects(pack({}, f.ctx), /which this dive did not see/);

	git(f.checkout, "fetch", "-q", "origin", `${own}.1`);
	git(f.checkout, "merge", "-q", "--no-edit", unseen);
	await pack({}, f.ctx);
	const tip = f.remoteRef(`${own}.2`);
	assert.notEqual(tip, "", "the merged work is put down on the next generation");
	assert.equal(git(f.remote, "merge-base", "--is-ancestor", unseen, tip), "", "and holds the unseen work");
	assert.equal(f.remoteRef(`${own}.1`), unseen, "the unseen ref is left as it was");
	assert.ok(!f.err.some((line) => line.includes("went past")), f.err.join("\n"));
});

test("bail refused on an unseen ref says to pack --sure, jump, then bail", async () => {
	const f = fixture("bail-unseen");
	await jump({ ref: f.featId }, f.ctx);
	const id = f.onDeck();
	f.commit("idea.md", "an idea\n");
	await pack({}, f.ctx);
	await jump({ ref: id }, f.ctx);
	git(f.remote, "update-ref", `refs/nosedive/${f.heroId}/dives/${id}.1`, strayCommit(f.remote));
	await assert.rejects(bail({ reason: "no longer wanted" }, f.ctx), /pack the dive --sure, .*and jump it again, then bail it$/);
	assert.equal(f.onDeck(), id, "still held");
});
