---
name: publish-public-copy
description: Publish the public copy of the Harness - audit master for personal data, replace each find, and push one snapshot commit to the public repo. Use when the user asks to publish, update, or audit the public copy.
---

# Publish the public copy

Features go only into this repo. The public repo changes only in a publish: one snapshot commit of `master`, with no history. A pushed commit stays public, so the audit comes before the push. [Public copy](../../../CLAUDE.md#public-copy) holds the rules for the data of `master`.

## What is personal

Personal data identifies the user or shows private content: his name, the user name and the paths of this PC, the names and the content of his real Projects, the text of a real Prompt, a Session title that describes private work, a real branch name, the data of other people, account data, and keys. His GitHub account is public.

A random ID, a time zone, and a common word are not personal. Leave them.

## Steps

1. **Start clean:** the main checkout is on `master`, with no changes, at `origin/master`.
2. **Defaults:** the public copy starts with the settings of the user. Read `settings.json` of the data folder (read only). Each key in it is a value that he changed. Make each of them the default: the schema in `protocol/src/settings.ts`, the settings default of each Extension for `extensionSettings`, the option `default` of each Module for `moduleOptions`, and `protocol/src/activity-phrases.ts` for `activityPhrases`. Fix the tests and the specs that use the old defaults, and change the defaults in `docs/spec/v1/`. Then each of his values equals the new default, so his Harness keeps its look. Merge the change into `master` with the merge gate. When each key already equals its default, there is nothing to do.
3. **Range:** `git diff --stat refs/public/main master` lists each file that changed since the last publish. The audit covers every file of this list. With no `refs/public/main`, it covers every tracked file.
4. **Deny list:** when the user has new Projects or many new Sessions since the last publish, build the deny list again with `denylist.py` of the folder `public-audit\` in the data folder.
5. **Scan:** `npm run public`. It names each deny term, key, and real Session ID that it finds. With no find, it makes the preview commit `refs/public/preview`.
6. **Audit scripts:** run `deep.py`, `sweep.py`, and `extra.py` of `public-audit\`. They compare the repo with the real Session titles, Prompts, branch names, file names, and PC facts, which the scan does not know. Each script names its arguments in its first lines.
7. **Read:** read the diff of step 3 yourself for what no list knows: a real name as the example of a test, a Prompt pasted as sample text, a path, an image with real data. The step is done when each changed file is read, or is named as safe by its kind, such as a lock file.
8. **Replace:** replace each find with made-up data on a feature branch, pass the merge gate, merge, and go back to step 5. The audit is done when steps 5 to 7 give no find.
9. **Push:** when the user asked to publish, run `npm run public -- --push`. Then `git ls-remote` of the public repo gives the commit of `refs/public/main` for `main`. When the user asked only for an audit, stop before this step.
10. **Release:** only when the user asks for a release, run `npm run public -- --release`. It moves the branch `release` of the public repo to the pushed snapshot, and each public app offers it in Settings > Updates. It says the old commit, the new commit, and the subject. It refuses when no snapshot was pushed, and it never moves `release` backward. `npm run public -- --push --release` does steps 9 and 10 in one run. The README installs with `git clone --branch release`. So while the public repo has no branch `release` (`git ls-remote` shows only `main`), tell the user before the push that the install of the README fails until the first release, and ask if this publish is also the first release.
11. **Report:** each find with its replacement, the pushed commit with its count of files, and the move of `release`.

## Rules

- The public repo gets commits only from `npm run public -- --push`, and `release` moves only through `npm run public -- --release`. `master`, each other branch, the history, and the issues stay in this repo.
- A find that a pushed commit already holds stays in the history of the public repo. Before the next push, tell the user what it is and which commit holds it.
