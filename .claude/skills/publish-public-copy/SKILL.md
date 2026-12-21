---
name: publish-public-copy
description: Publish the public copy of the Harness - audit master for personal data, replace each find, push one snapshot commit to the public repo, and make a release with a version, a changelog section, a tag, and a GitHub Release. Use when the user asks to publish, release, update, or audit the public copy.
---

# Publish the public copy

Features go only into this repo. The public repo changes only in a publish: one snapshot commit of `master`, with no history. A pushed commit stays public, so the audit comes before the push. [Public copy](../../../CLAUDE.md#public-copy) holds the rules for the data of `master`.

## What is personal

Personal data identifies the user or shows private content: his name, the user name and the paths of this PC, the names and the content of his real Projects, the text of a real Prompt, a Session title that describes private work, a real branch name, the data of other people, account data, and keys. His GitHub account is public.

A random ID, a time zone, and a common word are not personal. Leave them.

## Steps

1. **Start clean:** the main checkout is on `master`, with no changes, at `origin/master`.
2. **Defaults:** the public copy starts with the settings of the user. Read `settings.json` of the data folder (read only). Each key in it is a value that he changed. Make each of them the default: the schema in `protocol/src/settings.ts`, the settings default of each Extension for `extensionSettings`, the option `default` of each Module for `moduleOptions`, and `protocol/src/activity-phrases.ts` for `activityPhrases`. Fix the tests and the specs that use the old defaults, and change the defaults in `docs/spec/v1/`. Then each of his values equals the new default, so his Harness keeps its look. Merge the change into `master` with the merge gate. When each key already equals its default, there is nothing to do. Check these rules, so a release never changes or breaks what another user set: a default only fills the keys that a user did not set, and the code never writes a default into a stored value. A change of a default is free. A change of the type or of the allowed values of a key (a renamed or removed enum value, a new limit, a new shape) needs a reader for the old form in the schema, as `RailLayout` reads the old flat list. Add a sample file of the new release to `protocol/src/settings-samples/`, with a made-up value for each key; the test refuses a later schema that refuses one of them.
3. **Release form:** only for a publish that is also a release. Do it on a feature branch.
   - **Version:** raise `version` in the root `package.json` and in the two root entries of `package-lock.json`. New features raise the middle number (`0.3.0` to `0.4.0`). A release with only fixes raises the last number (`0.3.0` to `0.3.1`). `1.0.0` comes only when the user says that v1 is done. The version must be newer than `package.json` at `refs/public/release`.
   - **Changelog:** add the section `## <version> - <date>` at the top of `CHANGELOG.md`, with the groups `New`, `Changed`, and `Fixed`. A snapshot has no history, so first find the commit of `master` that the last release came from: in `git log --first-parent --format="%H %T" master`, the commit whose tree is `git rev-parse "refs/public/release^{tree}"`. Then read `git log --first-parent --format=%B <that commit>..master`: the merge messages list the items. Write one short line for each feature or fix, in the words of a user of the app: no code file, no item or batch number, no word about agents. The made-up-data rules hold for each line.
   - **README:** for each new feature that a reader would look for, add a line to "What it does", or a short section to "A closer look". Add a GIF only when the user asks. A part that follows another product gets its row in Credits.
   - Merge through the merge gate.
4. **Range:** `git diff --stat refs/public/main master` lists each file that changed since the last publish. The audit covers every file of this list. With no `refs/public/main`, it covers every tracked file.
5. **Deny list:** when the user has new Projects or many new Sessions since the last publish, build the deny list again with `denylist.py` of the folder `public-audit\` in the data folder.
6. **Scan:** `npm run public`. It names each deny term, key, and real Session ID that it finds. With no find, it makes the preview commit `refs/public/preview`. With a new version, its subject is `Harness <version>` and its body is the changelog section (`git log -1 --format=%B refs/public/preview`). Else its subject is `Harness snapshot <date>`.
7. **Audit scripts:** run `deep.py`, `sweep.py`, and `extra.py` of `public-audit\`. They compare the repo with the real Session titles, Prompts, branch names, file names, and PC facts, which the scan does not know. Each script names its arguments in its first lines.
8. **Read:** read the diff of step 4 yourself for what no list knows: a real name as the example of a test, a Prompt pasted as sample text, a path, an image with real data. The step is done when each changed file is read, or is named as safe by its kind, such as a lock file.
9. **Replace:** replace each find with made-up data on a feature branch, pass the merge gate, merge, and go back to step 6. The audit is done when steps 6 to 8 give no find.
10. **Push:** when the user asked to publish, run `npm run public -- --push`. Then `git ls-remote` of the public repo gives the commit of `refs/public/main` for `main`. When the user asked only for an audit, stop before this step.
11. **Release:** only when the user asks for a release, run `npm run public -- --release`. It refuses when no snapshot was pushed, when the snapshot has no version newer than the one on `release`, or when `CHANGELOG.md` of the snapshot has no section for its version: then do step 3 and push again. Else it does three parts and names each one:
    - It moves the branch `release` of the public repo to the pushed snapshot, and each public app offers it in Settings > Updates. It never moves `release` backward.
    - It pushes the lightweight tag `v<version>` at the snapshot. It never moves a tag that points at another commit.
    - It makes the GitHub Release `Harness <version>` of the tag with `gh release create`, with the changelog section as its notes. `gh` must be signed in (`gh auth status`).

    Check each part: `git ls-remote <remote> refs/heads/release refs/tags/v<version>` gives the commit of `refs/public/main` for both, and `gh release view v<version> --repo <owner>/<name>` shows the Release. When a part failed, fix its cause (the network, the sign-in of `gh`) and run `npm run public -- --release` again: it skips each part that is done. `npm run public -- --push --release` does steps 10 and 11 in one run. The README installs with `git clone --branch release`. So while the public repo has no branch `release` (`git ls-remote` shows only `main`), tell the user before the push that the install of the README fails until the first release, and ask if this publish is also the first release.
12. **Report:** each find with its replacement, the pushed commit with its count of files, and for a release the version, the move of `release`, the tag, and the link of the GitHub Release.

## Rules

- The public repo gets commits only from `npm run public -- --push`, and `release`, the tags, and the GitHub Releases change only through `npm run public -- --release`, when the user asks for a release. `master`, each other branch, the history, and the issues stay in this repo.
- A find that a pushed commit already holds stays in the history of the public repo. Before the next push, tell the user what it is and which commit holds it.
