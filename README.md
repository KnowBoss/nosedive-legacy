# [nosedive-legacy-cape](kb/01a1b128-2c08-790f-80f4-e2c40a98bfcc.md)

Legacy nosedive's actions, for a hero migrated to core:

- the work loop, frozen from the work cape at 260eb82, on legacy's own dive kind and the dives legacy nosedive wrote, hung from their feats by `planned.dive`, `jumped.dive`, `packed.dive`, `landed.dive` or `bailed.dive` links that the loop moves: `jump`, `pack`, `land` and `bail`, with the `dive-shape` crud gate and `pass --turn`. It writes only a dive's `diver`, `packer`, scope `ref`s and dated sections, and its link's rel (see the dive kind, Shape). The kind names those rels in `meta.next`, so core's `next` lists each dive under the doc that links it;
- `test`, `hydrate-repo.workspace`, `dehydrate-repo.workspace`, `record.gate` and `note`;
- the migrations `legacy-dives`, retired for a hero that wears legacy and not work (it changes nothing; it still converts a hero wearing work), `legacy-patches`, which pushes a legacy hero's packed patches to its dives' refs and rewrites no doc, and `legacy-dives-restored`, which gives a hero an earlier `legacy-dives` converted its dives' state links back (run `nosedive seed --migrate` on a hero that has already seeded).

## Dive refs on origin

`pack` and `bail` keep a dive's work on refs under `refs/nosedive/` on each repo's origin: `refs/nosedive/<hero id>/dives/<dive id>` for its first pack and `<that>.<n>` for each later one. The loop only ever creates such a ref; it never moves or deletes one, so a teammate without the right to force push or delete refs on a repo (a hosted repo's force-push permission, or a hook refusing non-fast-forward updates and deletions; git's own `receive.denyNonFastForwards` and `receive.denyDeletes` cover only `refs/heads`) can still `pack`, `bail` and `land`. Earlier versions deleted refs on `land` and moved them on `pack`, which failed without those rights and could leave refs behind.

### What they cost

Refs grow with every pack: each writes one more ref in each repo where the dive has work or refs, and none is ever removed by the loop. Each ref keeps its commits on origin, the dive's work in progress included: pack commits every uncommitted change, untracked files too (anything the repo does not ignore), as a snapshot, and that snapshot stays on origin, readable by anyone who can fetch the repo, until someone deletes the ref. So never leave a secret uncommitted and unignored in a dive's checkout. Roughly, a pack costs one ref (about 100 bytes in every `git ls-remote` of the repo) and the objects its work in progress adds, usually a few kilobytes, as much as the changed files compressed: a dive packed ten times keeps ten snapshots. A landed or bailed dive's refs are read by nothing again.

### Upgrading

Versions before append-only dive refs moved a dive's one ref in place; this one writes a new ref per pack, and jump takes the ref holding the commit the dive's record names (else the newest), warning when the newest differs. A dive packed by both may still mislead one of them, so **upgrade the whole team before anyone packs a dive again**. Should a ref the dive's record did not see then refuse `pack`, `land` or `bail`, the refusal says how to go on without deleting anything: take the work in by hand (merge it into the dive's branch, and the next pack or land sees it), or `pack --sure`, which puts the dive down past it on a newer ref and warns of each ref it went past, with a command to compare it, then jump it again (and bail it, if bailing).

One mixed-version edge is left: an older version that moved a dive's first ref in place, then failed to push the record of that pack, leaves the ref holding work the record does not name. The work is not lost, it stays on that ref, but the next `pack` or `land` by this version refuses on it as unseen; go on as above.

### Clearing them

Someone with the right to delete refs on a repo can clear the refs of a hero's dives that are over, landed or bailed, from any clone of it. A packed dive's work lives only on its refs: **delete one and its work is lost**, so delete only the refs of dives the hero records as landed or bailed. In a checkout of the hero, list those dives' ids:

```sh
git grep -h -B1 -E 'rel: (landed|bailed)\.dive$' | grep -oE '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.md' | sed 's/\.md$//' | sort -u > over.txt
```

Then, in a clone of the repo, with `<hero id>` the hero's (its `.nosedive/config.yaml` `id`), list that hero's dive refs for those dives, under their names now and before hero-dive-refs, check the list, and delete them:

```sh
git ls-remote origin 'refs/nosedive/<hero id>/dives/*' 'refs/nosedive/dives/<hero id>/*' | cut -f2 | grep -F -f over.txt > delete.txt
cat delete.txt
xargs -r -n 50 git push origin --delete < delete.txt
```

Only that hero's refs are listed, and only those of its dives that are over; every other ref is left. The list holds every ref a `pack --sure` went past, whose work the dive never took in: compare each first, as that pack's warning says, if its work may be wanted. A canonical action that prunes them is future work.

## Testing

Legacy runs against a built [nosedive-core](https://github.com/KnowBoss/nosedive-core) checked out beside it, at `../nosedive-core` (or `NOSEDIVE_CORE_DIR`): `npm ci && npm run build` there first.

- `npm run typecheck`: `tsc`, against core's `dist/core.d.ts`.
- `npm test`: every `src/*.test.ts`, `nosedive-core` resolved to core's `dist/core.js`, as core's `pass --test` runs a cape's tests.
- `npm run smoke`: `scripts/smoke.sh` seeds a throwaway hero with core's launcher, wears legacy at this checkout's HEAD commit (so commit first), lets core build the cape and run its migrations, then jumps, packs, jumps again, lands and drops a dive (checking core groups the dive branch's commits under it), and jumps and bails another.

CI (`.github/workflows/core-main.yml`) runs all three against core's `main` head on every push to main, every PR and daily.
