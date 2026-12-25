# Search and stats

This file tells how the Harness finds Sessions and how it counts their use. It covers the Search page, the Prompts page, the search index, the Open in the Claude app action, the Stats page and the content of its summary on the New Session page, the usage record, and the Limit readings. Find in page uses the search index, but its bar belongs to [Chat view](session-view.md#chat-view). The 5-hour and Weekly Modules show the Limit readings, but they belong to [Status line](window.md#status-line). Disk use belongs to [Delete and the Storage page](sessions.md#delete-and-the-storage-page).

## Search page

The Search page finds Sessions by their names and by their text. It does everything that the old searcher (an earlier search tool of the user) does, and more.

### Place

- **A page in a Tab:** the Search page shows in the main area of a Tab, in place of its Session, as the New Session page does. The Tab keeps its Session, and the status line shows that Session. The Tab label shows "Search" with the query below it ([Tabs](window.md#tabs)).
- **Open it:**
  - The row "Search all text for “…”" under the Sidebar filter, Ctrl+Enter in the filter, or "Search in all text" in the Session list of the phone. It opens the Search page in the active Tab with the text of the filter in the main box. The text takes the place of the text that the page held, and the Name box becomes empty. The main box has the focus, but not on the phone: there the keyboard stays closed, so you see the results.
  - Ctrl+Shift+F opens it with the Search scope "All".
  - Ctrl+, opens it with "Names", to go to a Session by name.
  - When the Search page shows, these keys only change its Search scope. The text in the boxes stays, and the text of the main box is selected, so new text replaces it.
  - In a Terminal, these three keys go to the program.
- **Layout:** a header row with the title, "Ask an agent", and its model chips. Under it the two boxes, then the Search scope and the filters (one row when both fit, else two), then the count line with the Sort list at its right end, then the results. Only the results scroll. The main box has the focus when the page opens, and a click on the Search scope leaves the focus in it.
- **State:** a new Search page starts with an empty query, and with the last scope, filters, and sort. The side store keeps this last state in a row, as it keeps the last filters of the other pages ([Settings stores](settings-and-keys.md#settings-stores)). Each Tab also keeps the state of its own Search page, so Back and a restart bring back its query and its scroll position ([Tabs](window.md#tabs)).
- **Extension:** the Search page is the Search Extension. The search index and the search call are core, so Find in page works also while the Search Extension is off ([Search index](#search-index)).

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) points 1 and 7, [#12](https://github.com/HaroldasKogstas/Harness/issues/12) points 4, 5, 6, and 27, [#32](https://github.com/HaroldasKogstas/Harness/issues/32) points 8 and 12, [ADR 0006](../../adr/0006-core-extensions-and-builds.md).

### Query

- **Two boxes:** a main box and a small Name box. A Session must match both. The Name box matches only the names of a Session. The main box matches the kinds of text that the Search scope turns on. An empty box matches every Session, so with two empty boxes the page lists every Session that the filters let through.
- **Syntax:** as in the old searcher, with one change for `--`. Both boxes use it.

| You type | Meaning |
|---|---|
| `a b` | Both terms must occur in the Session (AND). Each term can match a different message. |
| `-term` | The term must not occur in the Session. The `-` starts the term, and a character that is not a space follows it. |
| `"a phrase"` | One term, with its spaces. Spaces at the two ends inside the quotes are dropped. |
| `-"a phrase"` | The phrase must not occur in the Session. |
| `--resume` | A term that starts with `--` is an include term, and it matches as typed. To exclude text that starts with `-`, type `-"-foo"`. |
| `well-known` | One term: a `-` inside a term is text. |
| `"an open phrase` | A quote with no end runs to the end of the box. |
| `a"b c"d` | A quote counts only at the start of a term. This is two terms: `a"b` and `c"d`. |
| `-` alone, `""` | Ignored. |

- **Match:** case does not matter. A term matches any part of a word: `rktre` finds "worktree", and `Store` finds "SessionStore". Punctuation matches as typed. A box with only exclude terms lists every Session that has none of them.
- **Word forms:** a plain word of the query also matches its other forms, so `renaming` finds "rename" and "renamed", `anchors` finds "anchor", and `checking` finds "check". The rule cuts one common English ending: `-ing` or `-ed` (with a doubled last letter), `-es` after s, x, z, ch, or sh, `-s`, or `-e`. After `-es` or `-s`, the stem is the singular word, and it keeps at least 4 letters. After the other endings, the stem keeps at least 5 letters. A shorter stem is not used, so `game`, `file`, `theme`, `state`, `missing`, and `pending` match only as typed: a short stem such as "them", "stat", or "miss" is the start of too many other words. Another form matches only at the start of a word: the stem comes at the start of the text or after a space or a character such as `(`, `/`, `_`, `-`, or `.`, and the mark covers the letters that follow. So `lighting` finds "light" and "lights", but not "highlight" or "slightly". The typed form matches anywhere, as before. A term in quotes, an exclude term, and a term with a digit or a character that is not an ASCII letter match only as typed. A match of the typed form counts more in the Match score than a match of another form.
- **Stop words:** a word of one letter and a common short word, such as "a", "for", "the", "this", or "with", do not count when the box has other words. So `notes for a demo` searches for "notes" and "demo". A stop word in quotes counts. A box with only stop words searches for all of them. The phrase of the whole box keeps its stop words.
- **Typos:** a plain word of 5 letters or more that the index almost does not know (fewer than 3 blocks of names, Prompts, replies, and thinking hold it) also finds the known words that are one change away from it, or two changes for a word of 9 letters or more. A change is a letter that is different, added, or dropped, or two letters that swapped places. A known word has 5 letters or more and is in 2 blocks or more. A known word that holds the typed word, or that starts with its stem, is another form and not a typo. At most 4 words, the most frequent first. So `recieve` finds "receive", and `buidl` finds "build". A hit through a typo counts half of a hit in the typed form. The count line shows the words that a typo found: `"recieve" also finds "receive"`. The Fix typos filter turns typos off ([Filters](#filters)). A term in quotes and an exclude term never find typos. `find_sessions` does not use typos.
- **Not in the syntax:** OR, regex, wildcards, and saved searches.
- **Hints:** an empty box shows an example query. The main box shows "Text:" with a word, a phrase, and an exclude term. The Name box shows "Name:" with a word and an exclude term.
- **Live:** a search runs 160 ms after the last key, and at once after a change of a chip, a filter, or the sort.

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) points 2 to 4, [Old searcher research](https://github.com/HaroldasKogstas/Harness/blob/research/chat-searcher/docs/research/chat-searcher.md) sections 4, 5, and 8.

### Search scope

The Search scope is one row of buttons, in the look of the mode buttons of the chat view: "All", and one button for each kind of text. The default is "All". The Search scope applies to the main box only.

| Button | Text |
|---|---|
| Names | Every name that the Session has had |
| My messages | Your Prompts ([Transcript reader](sessions.md#transcript-reader)). Claude writes the prompt of a Subagent, so My messages never holds it. |
| Claude's replies | The text of Claude's replies |
| Thinking | The text of Claude's thinking |
| Tool calls | The key values of each tool call: its command, path, pattern, URL, query, and so on |
| Tool output | The output of each tool call, cut |
| Subagents | All text of the Subagents of the Session: their prompts, replies, thinking, tool calls, and tool output |

- **Order:** All, My messages, Claude's replies, Names, Thinking, Tool calls, Tool output, Subagents.
- **Click:** a click picks only that kind. A click on "All" picks every kind.
- **Ctrl+click:** adds a kind to the picked kinds, or removes it. When "All" is picked, a Ctrl+click picks only that kind. The last picked kind stays: a Ctrl+click on it does nothing. A mix of all kinds shows as "All".
- **Look:** each picked kind has the active look, and "All" has it when every kind is picked. Only "All" and a click change the picked kinds of other buttons. A hover hint on the row tells about Ctrl+click.
- **Narrow page:** when the row has no room for all kinds, it shows All, My messages, Claude's replies, and Names. The last button "More" opens a menu with the other kinds, and it shows the name of the kind when one of them is picked. The row never scrolls.
- **Saved form:** the Harness saves the Search scope as a list of kinds. A list of every kind shows as "All". An empty list, which an older build could save, loads as "All" and searches all kinds.
- My messages plus Claude's replies is the "Anywhere" of the old searcher.
- The kinds other than Subagents cover the main transcript of the Session, with its side paths.
- [Search index](#search-index) tells what each kind holds.

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) point 5.

### Filters

| Filter | Choices | Default |
|---|---|---|
| Project | A checklist: one row for each Project, with its Session count, sorted by name. "Select all" and "Select none". At its top is a search field, as in each list of Projects ([Window](window.md)). It has the focus when the list opens. While it holds text, the two buttons are "Select these" and "Unselect these" and act on the shown Projects, and Enter shows only these Projects and closes the list. The up and down arrows move between the field and the rows. A row under the pointer, or with the keyboard focus, has the button "only": it turns all other Projects off. When the list holds the Projects of more than one PC, each row shows the icon of its PC, and a joined Project shows the icon of each of its PCs. The button shows "All Projects", the name of the one Project that is on, or "N of M Projects". The counts ignore the query. "Select none" gives no results. | All on. The Harness saves the Projects that you turn off, so a new Project is on. |
| Date range | The last activity of the Session, in the ranges of the Stats graph: today, 7 days, 30 days, this month, this year, all time, or custom | All time |
| Origin | App, CLI, Rider, and Harness ([Origin and Device](sessions.md#origin-and-device)) | All on |
| Marks | "Archived Sessions" and "Unimportant Sessions" (the Session or its Project has the Mark) show or hide these Sessions. | Shown |
| Fix typos | A word with a small typo also finds its word ([Query](#query)). The page keeps the choice with its other choices. | On |
| PC | All PCs, This PC, or one paired PC ([Search across Devices](#search-across-devices)). It stands next to the title, as on the Fork tree, and it shows only when a PC is paired. The page keeps the choice with its other choices. | All PCs |

- **Look:** the Project, date, and PC filters are lists with a ▾ mark. The Origin, Marks, and Fix typos filters are check rows in the list of the button "Filters". A click turns only that row on or off, and the list stays open. The button shows how many of its groups are not at their default, and the list then has "Reset the filters" at its end.

The Fork tree uses the Project and date filters of this page ([Fork tree](sessions.md#fork-tree)).

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) points 6 and 10, [#16](https://github.com/HaroldasKogstas/Harness/issues/16) points 13, 14, and 16 to 18, [#18](https://github.com/HaroldasKogstas/Harness/issues/18) point 19, [Old searcher research](https://github.com/HaroldasKogstas/Harness/blob/research/chat-searcher/docs/research/chat-searcher.md) section 6.

### Results

- **No cap:** the table has one result row for each matching Session. The 800-row cap of the old searcher is gone. The table loads more rows as you scroll.

| Part | Shows |
|---|---|
| Name | The Session name ([Session names](sessions.md#session-names)) with the Name box terms highlighted, the main box terms too when the Search scope holds Names, and the Flairs of its Archived and Unimportant Marks |
| Snippets | Up to 2 lines under the row, as wide as the row. They come from the blocks that hold the most terms. With the same count, your Prompts and Claude's replies come first, then the other kinds, then the names, each in transcript order. Each line starts with the label of its kind (You, Claude, Thinking, Tool call, Output, Subagent, Other name) and highlights the include terms. A reply and thinking show without their Markdown signs. In a narrow window, the text before the first highlight is cut, so the highlight stays in view. The current name makes no line, because the title shows it. An earlier name shows as "Other name". A hit on a side path also shows "side path". |
| Project | The Project name, with its path on hover |
| Origin | App, CLI, Rider, or Harness |
| Last activity | The same text as the Last activity Flair of the Sidebar, with the local date and time on hover |
| Created | The local date that the Session was created, with the date and time on hover |
| Messages | The number of your Prompts and of Claude's replies on the main line: the Length of the Session list ([Session list and Projects](sessions.md#session-list-and-projects)) |
| Size | The size of the transcript file |
| Hits | The number of index rows of the Session that match an include term of the main box |
| Best match | The Match score as a short bar, relative to the best full match of the query. The hover text names its main parts in plain words, for example "Both terms in the name. 14 Turns hold both terms." The hover text of a weak match starts with its reason. With two empty boxes, the cell is empty. |

- **Snippet text:** about 110 characters before the hit in the block and 190 characters after it. The hit is the one with the most terms in the text that follows it. A hit in another form of a word highlights the whole word ("renamed" for `renaming`). White space is collapsed, and "…" shows a cut end. A cut never splits a character, such as an emoji. When highlighted terms overlap, the longest term wins.
- **Sort:** a click on a column header sorts all results by that column, and a second click reverses the order. Origin, Name, and Project start from A. The other columns start from the largest or the newest value. The arrow follows the rule of [Lists](window.md#lists): ↑ for A to Z and smallest first, ↓ for Z to A and largest or newest first. The default sort is Best match: the Match score, the best first. Last activity gives the newest or the oldest first, and Hits gives the Sessions with the most hits first. With two empty boxes no row has a score, so the order is the newest activity first, and the arrow shows on Last activity. The engine server sorts all results before it sends a part. The Search page keeps its sort in its page state, with its scope and filters, not in `listSorts`.
- **Sort list:** the count line ends with "Sort: Best match ▾", with the same sorts as the columns and a button that reverses the order. So each sort stays in reach, also when its column does not show. With two empty boxes, "Best match" is off in the list.
- **No words:** with two empty boxes, the page lists the newest Sessions, and the Hits and Best match columns do not show. The two columns come and go together with the rows of the new answer.
- **Narrow page:** the Created, Size, Messages, Hits, and Best match columns hide one after the other when the page is too narrow for them, so the name keeps its room. Under 700 px the results are a list with no columns: the name with the last activity at its right end, then one line with the Project, the Origin when it is not the Harness, and the value of the sort (the Messages, the Size, the Hits, or the date Created) when the list has that sort, then the snippets.
- **Selected row:** it has an accent line at its left edge. Up and Down scroll it into view. A new query scrolls the table to its top and selects the first row. The selection stays on its Session when rows come in above it. Enter while the page still searches waits for the new rows and opens the first one, never a row of the old text.
- **Strong and weak matches:** each sort shows the strong matches first, and the weak matches under them in the same sort. A row before the first weak match counts them: "N weaker matches". Its hover text tells why they are weaker: the words are far apart, only in tool calls or tool output, or only inside longer words. So a weak match never stands above a strong match, also in the sort by date.
- **Weak rule:** a full match is weak when one of these is true. A key term is a term that 90% of the Sessions or fewer hold; when each term is in more Sessions than that, all terms are key terms.
  - A key term of fewer than 5 characters is only inside longer words, in the hit blocks that the engine server reads ("ui" only in "build").
  - A key term is only in tool calls, tool output, or Subagents: not in the name, the Prompts, the replies, or the thinking.
  - With 2 or more key terms: the name does not hold them all, the name and the Prompts do not hold them all, no Prompt, reply, or thinking block holds them all (also not close together or as the phrase), and no Turn holds them all in its Prompt, replies, or thinking.
- **Why this rule:** on 49 judged queries of real searches (2026-12-21), the wanted Session was strong in each query, and the strong group held a median of 5 Sessions. In the first case of the user, a search of two words by date, the Session that he wanted is now first. The Session that stood above it before is weak: one of the words was only in its tool output.
- **Old stored sort:** a stored sort from a build before Best match, which sorts by the newest activity first, not reversed, loads as Best match one time. Also a sort that a build with the first Match score stored loads so. The page then stores a mark with its choices, so a later pick of Last activity stays.
- **Match score:** a pure function gives each result a score from parts that the index gives fast. It follows BM25F for the terms, and the ranking rules of Algolia and Meilisearch for the rest: the place of the terms, how close they are, and how exact they are. Each kind of text has a weight, the count of hits saturates, and the length of the Session (its index rows against the mean) damps the count.

| Part | Rule |
|---|---|
| Where | The weight of a hit: name 8, My messages 4, Claude's replies 2, Thinking 1, Tool calls 0.8, Tool output and Subagents 0.5. The best place of each term also adds a fixed share (name 1, My messages 0.8, replies 0.6, thinking 0.45, tool calls 0.4, tool output and Subagents 0.3). The share counts 0.85 when the term has only hits in other forms, and 0.75 when it has only hits through a typo. |
| How often | For each term, the weighted hit count *f* gives *f* / (*f* + 2 × (0.5 + 0.5 × rows / mean rows)). A hit in another form of a word counts 0.6, and a hit through a typo 0.5. A term part is half this value and half the best-place share, times the word fit. |
| Word fit | A whole word counts 1, the start of a word 0.93, and the inside of a word 0.85 ("boat" in "houseboat"). The engine server reads up to 3 hit blocks of each term in the best 150 full matches and the best 50 near matches. When a key term has fewer than 5 characters, it reads them in all full matches, up to 3,000, for the weak rule. A Session that it does not read counts as the start of a word. |
| Terms | The term parts add up with the BM25 weight ln(1 + (N − n + 0.5) / (n + 0.5)) of each term, with N Sessions and n Sessions that hold the term, so a rare term counts more. |
| Name | The share of the key terms in the name, by their BM25 weight. A term that is in the name only through a typo counts 0.8. |
| About | How much of the Session is about the terms: the square root of the Turns that hold a key term, divided by the Prompts of the Session, at most 1. A Turn is a Prompt and the index rows after it, up to the next Prompt. |
| Together | With 2 or more key terms, the best of these: all key terms in the name 1; the phrase of the main box in the name or a Prompt, reply, or thinking block 1, in another block 0.75; the key terms close together (FTS5 `NEAR`, at most 12 characters apart for each term after the first) in the name or a Prompt, reply, or thinking block 0.9, in another block 0.65; one block with all key terms: name 1, Prompt 0.85, reply 0.75, thinking 0.6, tool call 0.5, tool output or Subagent 0.4; one Turn with all key terms in its Prompt, replies, or thinking 0.55, in any kind 0.4. |
| Often | With 2 or more key terms, how often they stand together: the weighted blocks with all key terms, plus the weighted blocks with the terms close together, plus 2 × the Turns with all key terms in the talk, saturated as in How often. |
| Exact | With 2 or more key terms: 1 when the phrase of the main box is in the name or a Prompt, reply, or thinking block, else 0. So "Fix the invoice export" beats "Export each invoice" for `invoice export`. |
| Sum | With one key term: 0.6 × Terms + 0.25 × Name + 0.15 × About. With more: 0.35 × Terms + 0.2 × Name + 0.25 × Together + 0.1 × Often + 0.1 × About + 0.05 × Exact. |
| Age | The sum times 0.9 + 0.1 × 0.5^(days since the last activity / 90). The newest activity breaks a tie. |

- **Judged set:** the user's real searches and Ask an agent asks, and queries in his words from the names and first Prompts of real Sessions, each with the Session that he wanted. On 49 queries (2026-12-21, a copy of the real index), the wanted Session was first in 43 for Best match (38 with the first Match score), in the top 3 in 49 (43), and in the top 10 in 49 (46). In the sort by date it was first in 16 (3), in the top 3 in 36 (8), and in the top 10 in 45 (16). In the sort by Hits: 17 (4), 31 (11), and 44 (20). One query got worse, for a reason: a query with a typo had no full match before, so its near matches showed at once in the order of the Match score, with the wanted Session first. Now the typo gives full matches, and the sort by Hits puts the wanted Session eighth. The set holds real data, so it stays out of the repo.

- **Near matches:** when Sessions hold most of the include terms of the main box but not all, one row after the full matches says "N more Sessions have some of the words". A click shows them, sorted by the Match score, each with the terms that it lacks ("Missing: boat"). With 2 terms a near match holds 1 term; with 3 or more terms it holds more than half of them. A term in quotes, an exclude term, and a Name box term are never optional. When there is no full match, the near matches show at once in place of "No matches", and the count line says "No Session has all the words". The count line counts only the full matches.
- **Forks:** a Fork whose hits are all in its copied part folds under the result row of its source, as "+N Forks". A click on it shows their rows. A Fork with a hit in its own part gets its own row. A Fork whose source is not in the results gets its own row too. The copied part comes from the Fork link ([Forks and rewinds](sessions.md#forks-and-rewinds)).
- **Side paths:** a hit on a side path shows "side path" in its snippet ([Search index](#search-index)).
- **Live results:** new matches show as an "N new · refresh" button at the right end of the count line, so rows do not move. One check for new matches runs at a time, and a slow one waits four times as long as it took before the next one starts. So a common word does not keep the index busy while a Session works.
- **Count line:** under the boxes, the count line shows the number of Sessions and of Projects in the results, and the words that a typo found ([Query](#query)). While the index builds, it shows the progress of the build instead, and search works on the part that is built. It is never called the status line, which is the Module grid of the window ([Status line](window.md#status-line)).
- **Searching:** the rows of the last answer stay until the new rows come. When the answer for the current text is more than 400 ms late, the count line shows "Searching" with a spinner, and the old rows look dimmed. So the table never flashes. With no rows, the table shows "Searching".
- **Empty:** the table shows "No matches", with a button that turns all filters off when one is on, a button for all kinds of text when the Search scope is not All, and "Ask an agent" when the main box has text. It shows this only for an answer that came, over a still [Glyph water](window.md#glyph-water) with one ring. While the index builds, it shows "No matches yet. The index is still being built."
- **Worker down:** while the worker thread of the index is stopped, the table shows an error line in place of "No matches". The engine server starts the worker again, after 5 s, then after a wait that doubles up to 10 minutes.

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) points 8 to 14, [Old searcher research](https://github.com/HaroldasKogstas/Harness/blob/research/chat-searcher/docs/research/chat-searcher.md) sections 7 and 8.

### Open a result

- **Click:** it acts as a click on that Session in the Sidebar. The Session opens in the active Tab, or the Harness moves you to the Tab that holds it ([Tabs](window.md#tabs)). Then the chat view jumps to the first hit, with the Find bar open on the query ([Chat view](session-view.md#chat-view)). A near match opens with only the terms that it holds: the query leaves out the terms that it lacks, keeps the other terms in their order, and keeps quoted terms and exclude terms as typed.
- **Click on a snippet:** on a snippet of a Prompt or a reply, the Session opens at the hit in that message, with the Find bar. When only the Name box has words, it opens at that message with no Find bar.
- **Ctrl+click, middle-click:** the Session opens in a new Tab.
- **Right-click:** the [Session menu](window.md#session-menu), the same menu as in the Sidebar.
- **Back:** it returns to the results, with the query, the scroll position, and the opened result selected, also when the rows of another PC come later. The page shows its last results at once, also after a look at another Tab, and it searches again in the background. The window keeps the results of the last 8 searches in memory.
- **Side path and Subagent hits:** the chat view opens a side path hit at the point where the side path leaves, with the side path in view. It opens a Subagent hit at the Agent tool call that started the Subagent ([Chat view](session-view.md#chat-view)).
- **No Engine:** opening a Session starts no Engine and uses no tokens until you send a Prompt.
- **Find in page:** Ctrl+F in the chat uses the same syntax, the same word forms, and the same search call, so it finds hits in the whole Session, also in the parts that are not loaded ([Chat view](session-view.md#chat-view)). So a result that matched through another form of a word opens on a marked hit.
- The chat view replaces the drawer and the Immersive view of the old searcher.

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) points 15 to 20, [#12](https://github.com/HaroldasKogstas/Harness/issues/12) points 8, 9, and 12, [#28](https://github.com/HaroldasKogstas/Harness/issues/28) points 4 and 5.

### Search across Devices

The Search page also finds the Sessions of the paired PCs ([Devices](devices-ui.md)), in one list with the Sessions of this PC.

- **Ask:** when the page searches, the engine server also asks each trusted PC, all at the same time, with a signed `POST /device/search` (a wait of at most 5 s). It also asks a PC that the Devices page shows as offline, because that state can be late. The new rows show in one step: the results of this PC wait at most 400 ms for the online PCs, so rows do not move under the pointer. After that they show, and the count line says "asking travel-laptop" until the late rows come in. A PC that gave no answer to the last query gets no wait.
- **Home side:** the PC that is asked reads its shares at each request. It answers only when it shares `sessions` and `search` with the asking Device, else 403. It runs its own Search list, with the same query, sort, filters, and part, and answers with the stable fields of each result: the Session ID, the name, the Project, the Origin, the dates, the Messages, the Size, the Hits, the Match score with its hover text, the weak mark, and up to 2 snippets with their marks. Forks do not fold under their source.
- **Wire form:** the request has `v: 1`, the main box text and the Name box text (at most 2,000 characters each), the scope kinds, Fix typos, the sort, the reverse flag, the part, and the filters (Projects by path, dates, Origins, Marks). The answer has `v: 1`, `total`, `weak`, `near`, `top`, `resultProjects`, and at most 50 results. Each side ignores a field, a kind, a sort, or an Origin that it does not know, so two builds can talk. An answer of a wrong form is dropped. A bad snippet or mark is dropped alone.
- **Projects:** the Project filter lists the Projects of each PC that the page asks, with the icons of the PCs in each row. A joined Project is one entry, and its count adds up the Sessions of these PCs. A Project that you turn off in the filter also turns off the same Project on each other PC, at its folder there ([One Project on more than one Device](devices-ui.md#one-project-on-more-than-one-device)). A result of a joined Project shows the Project name of this PC.
- **One order:** each PC gives its best raw Match score (`top`), so the page puts the scores of all PCs on one scale. Then the rules of [Results](#results) sort the merged list: strong matches first, then the sort key, then the newest activity. The page shows a row only when each PC with more results has sent the results before it, and it reads the next part of that PC when you scroll.
- **Count line:** the counts add up the Sessions and the Projects of all PCs. Under it, one quiet line for each PC that has no results in the list: "travel-laptop does not share Search, so its Sessions are missing." (it answered 403), "travel-laptop is offline, so its Sessions are missing." (the Devices page shows it offline, and it did not answer yet), or "travel-laptop does not answer, so its Sessions are missing." (an online PC that did not answer in 5 s, gave an error, or gave an answer of a wrong form; also a PC of an older build with no such route). "No matches" waits for the answers of the online PCs.
- **Rows:** a result of another PC shows the icon of that PC before its name, with the name of the PC on hover. A click opens a remote Tab of the Session ([Remote window](remote-window.md)) at the text of its first snippet of a Prompt or a reply, and a click on a snippet opens it at that text. A result with other snippets only, such as the text of a Subagent or of a tool call, opens at its first hit. The Find bar of the remote chat opens with the query, as in a chat of this PC. When the other PC has an older build, its chat opens at the start of the message with no Find bar. A right-click opens the [Session menu](window.md#session-menu).
- **Not across Devices:** the near matches and the "N new · refresh" bar stay local. Ask an agent and the `find_sessions` tool search each PC ([Agents on each PC](agents-on-devices.md)). With no paired PC, the page shows nothing new.
- **On the phone:** the page also finds the Sessions of each PC that shares `sessions` and `search` with the phone. The home PC of the phone asks for it over the [channel](device-link.md), with the Search list of the other PC. The window of another PC in a remote Tab asks no other PC.

### Agent search

An Agent search finds a message that you describe in your own words, when you do not know the words of the message.

- **Place:** the button "Ask an agent" in the header row, with a model chip and an effort chip after it. The chips show on the list too, so you pick the model and the effort before you ask. A click changes the title to "Ask an agent", and a text box and a Find button replace the two boxes, the filters, and the list. The button ‹ before the title, Esc in the text box, the Search button, Ctrl+Shift+F, or Ctrl+F goes back to the list, with the cursor in the main box. Text that you type in the search box of the top row also goes back to the list.
- **Ask at once:** a click on "Ask an agent" asks the agent at once with the text of the main box, or of the Name box when the main box is empty. The agent box shows that text, and you do not click Find. When the last run asked the same text and it still runs or has its answer, the click only shows that run, so a click back and forth does not ask again. With two empty boxes, the click only opens the agent box, with the focus in it.
- **Find:** write what was said, about when, and in which Project, and click Find or push Ctrl+Enter in the box. Find also asks again after you change the text, the model, or the effort. The Harness starts a short run of the Engine with no Session: it writes no transcript and shows in no list. The run has only two tools: `find_sessions`, the read-only search tool of the [Harness commands](architecture.md#harness-commands), and `report_results`, which gives its answer. It has no built-in tool, no file tool, no Bash, and no web, and each other tool is refused. Its system prompt follows the `find-session` skill: search with several queries, read around the hits, and give 1 to 5 results, best first.
- **Model and effort:** the chips use the menus of the [Prompt row](session-view.md#prompt-row). The default is Sonnet with the effort medium. The setting `agentSearch` keeps the last pick, and the Search section of the Settings page shows it.
- **While it runs:** the Spinner, each query of the agent as a short live line, and a Stop button in the place of Find.
- **Results:** a row for each result: the name of the Session, its Project, the time of the message, a short quote of the message, the reason of the agent, and its confidence (high, medium, or low). A click opens the Session at that message, as a Session link with `?at=<uuid>` does ([Chat view](session-view.md#chat-view)). Ctrl+click and middle-click open it in a new Tab, and a right-click opens the [Session menu](window.md#session-menu). A result on another PC shows the icon of that PC, and a click opens it in a remote Tab. A remote window gets only the results of the PCs that let its Device see their Sessions. A result of a Session that no PC knows does not show. An error, a stop, or no result shows one short line.
- **One run at a time:** a new Find stops the run before it. A run goes on when you leave the Search page, and its result stays until the next Find. When you come back to the list, the button "Ask an agent" says "The agent searches" with the Spinner, and then "The agent is done" until you look at the answer. A click shows the run. With other words in the search box, the button asks the agent for them, as before.
- **Tokens:** a run uses plan tokens, so it starts only on a click of "Ask an agent" with text in a box, or on Find. It stops after 5 minutes or 30 turns.

### Keys

| Key | Action on the Search page |
|---|---|
| Up, Down | Move in the results |
| Enter | Open the selected result. The first result is selected by default. |
| Ctrl+Enter | Open the selected result in a new Tab |
| Ctrl+F | Focus the main box |
| Esc | Back |

[Key map](settings-and-keys.md#key-map) is the table of record.

Sources: [#32](https://github.com/HaroldasKogstas/Harness/issues/32) point 12.

## Prompts page

The Prompts page lists all your Prompts and all your Drafts of all Projects in one place. You can scroll back to a Draft that you lost and use it again.

### Place

- **A page in a Tab:** as the Search page. The Tab label shows "Prompts" with the filter text below it, or "Sent" or "Drafts" when that filter is on ([Tabs](window.md#tabs)).
- **Open it:** the Prompts button (a speech bubble) right of the search box in the top Module of the Sidebar, or Ctrl+Alt+P. Ctrl+click and middle-click on the button open the page in a new Tab. In a Terminal, Ctrl+Alt+P stays with the Harness.
- **Layout:** from top to bottom: the title, the filter box, one row with Show, the Project filter, and the Filters menu, and one row with the counts and the Sort menu. Only the list scrolls. The page has the focus in the filter box when it opens.
- **State:** each Tab keeps the filters, the filter text, the open rows, the selected row, and the scroll position in its page state, so Back and a restart bring them back. The sort is in `listSorts` (list `prompts.list`), so all Prompts pages share it.
- **Extension:** the Prompts page is the Prompts Extension. The core service `prompts` gives it the rows ([Code layout](architecture.md#code-layout)).

### Sources

| Source | What it gives |
|---|---|
| Search index, the My messages rows | The text of each Prompt of each transcript, from the CLI, the Claude app, Rider, and the Harness. The engine server reads all of them one time, then only the Sessions that change ([Search index](#search-index)). |
| Usage record | The time of each Prompt ([Usage record](#usage-record)) |
| Sent Prompts of the Harness | A Prompt that the Harness sent and that no transcript holds yet |
| CLI history (`history.jsonl`) | A CLI Prompt whose transcript is gone, and the bare slash commands. A paste shows its text. |
| Drafts | The Draft of each Prompt box: of a Session, or of the New Session page of a Tab ([The Draft](session-view.md#the-draft)) |
| Stashes | The stash of each Prompt box ([Stash](session-view.md#stash)) |
| Unsent drafts | The Drafts that left their box without a send ([Prompt history](session-view.md#prompt-history)) |

- **One row for each Prompt:** the sources join by the ID of the message, else by the same text in the same Session. A copy of a message in a Fork shows one time, in the Session that the usage record names. A Prompt of an older transcript of a Session counts for the newest Session. A Dialog run does not show.
- **One row for each Draft text:** Drafts with the same text show as one row. The row takes the best place: an open Tab, then a Session, a closed Tab, the stash, and the unsent drafts last. It takes the newest time. So the live Draft of a Tab and its unsent record show as one row.
- **Sent Drafts:** a Draft does not show when you sent a Prompt with the same trimmed text at or after the time of the Draft. This is the read rule of the unsent drafts. A Draft with no time does not show when you sent its text at any time.
- **Time:** a Prompt has its time from the usage record, else from the other sources. A Draft has the time of its last text change, else the close time of its Tab. A stash has no time. A row with no time shows "–" and goes last in the Date sort.
- **First Prompt:** the oldest Prompt of a Session that has a time and is not a bare slash command.

### Rows

The text comes first, with the time at its right. A second line in muted color holds the other facts.

| Part | Shows |
|---|---|
| Text | The first 2 lines, with the terms of the filter box marked. When the first hit of the filter stands further down, the text starts near that hit, after "…". A text that does not fit has "More", which shows all the text, and "Less". A click on such a row shows all the text too. While a long text is open, its buttons stay at the bottom edge of the list. |
| Time | The same text as the Last activity Flair, with the local date and time on hover |
| Draft | Only on a Draft: "Draft" in the accent look, then where the Draft lives: in an open Tab, in a closed Tab, in its Session, in the stash, or kept (an unsent draft). A sent Prompt has no mark. |
| Project | The Project name, with its path on hover. A Prompt of a deleted Session keeps its Project. "No Project" when the row has none. |
| Session | The Session name. "New Session" for a Draft that has no Session. "Deleted Session" for a Session that the Session list does not hold. |
| First Prompt | "first Prompt" on the first Prompt of a Session |
| Copy | Copies the text |
| Use again | Opens a new Tab with a New Session page. The text is its Draft, and the Project of the row is its Folder. |
| Open | A sent Prompt: opens its Session at that Prompt, as a Session link with `?at=<uuid>` does. A Draft of a Session: opens the Session. Ctrl+click and middle-click open a new Tab. It is off for a Session that the Session list does not hold. |

- **Buttons:** More, Copy, Use again, and Open show on the selected row and on the row under the mouse.
- **Right-click:** a row of a Session opens the [Session menu](window.md#session-menu). A row whose Session is deleted, or that has none, opens a menu with Copy and Use again.
- **No delete:** the page changes no record.
- **Empty:** with a filter on, the list says "No Prompt matches the filters." and has a button that turns all filters off. With no filter, it says what the page is for: "No Prompts yet. Each Prompt that you send or draft shows here."

### Filters and sorts

| Filter | Choices | Default |
|---|---|---|
| Show | All, Sent, Drafts | All |
| First Prompts only | In the Filters menu | Off |
| Bare commands | In the Filters menu. It shows the slash commands with no text after them, such as `/clear`. The CLI history holds many of them. | Off |
| Project | The Project checklist of the Search page. Its counts are the rows of each Project. | All on |
| Filter box | The syntax of the main box of the Search page: terms, phrases in quotes, and `-` exclude terms. A term matches any part of the text, and case does not matter. Word forms do not apply. The list changes 160 ms after the last key. | Empty |

| Sort | Order |
|---|---|
| Date | The newest first. This is the default. |
| Project | Groups by Project name, from A. Inside a group, the newest first. A label line with the name and the row count stands above each group. |
| Session | Groups by Session: the Session with the newest row first. Inside a group, the rows in the order of the conversation. The Drafts with no Session make the group "New Session". |
| Length | The longest text first |

- **Sort menu:** the Sort list and the arrow of [Lists](window.md#lists). The arrow turns the order. For Project and Session, it turns only the order of the groups.

### Size and speed

- **Pages:** the engine server keeps one snapshot of all rows and sends pages of 100 rows. It sorts and filters the snapshot. The page draws only the rows in view, so a list of 50,000 rows scrolls smoothly. A scroll to rows that did not come yet shows empty rows until their page comes.
- **Fresh:** the first page of a new view reads a new snapshot when the old one changed or is older than 2 s. When a transcript changes, the list reads it again if it is at the top. Else a "The list changed · refresh" button shows on the count line, so rows do not move.
- **More than one PC:** the page asks each PC for its rows in the same sort and merges them. It can place a row only when it has the rows before it, so it reads each list from its start, in parts of 100 to 500 rows, until the rows in view are there ([Pages of all PCs](devices-ui.md#pages-of-all-pcs)).
- **Measured** on 2026-12-19 on 6,400 real rows: the first rows show about 0.1 s after the click. With 50,000 rows, a filter or a sort takes 6 ms to 25 ms in the engine server, and a scroll step draws in one frame.

### Keys

| Key | Action |
|---|---|
| Ctrl+Alt+P | Open the Prompts page, with the focus in the filter box |
| Ctrl+F | Focus the filter box |
| Up, Down | Move the selected row. The first row is selected by default. |
| Enter | Open the Session of the selected row at its Prompt. For a row with no Session in the Session list, it does what Use again does. |
| Ctrl+Enter | Open the Session in a new Tab |

[Key map](settings-and-keys.md#key-map) is the table of record.

## Search index

### Owner and call

- **Owner:** the engine server owns search. The search index and the search call are a core part, because the core owns the stores and the core chat view uses them for Find in page. Only the Search page is an Extension, so Find in page works also while the Search Extension is off ([Code layout](architecture.md#code-layout)).
- **One worker thread:** one worker thread owns the index file. It runs the build, the updates, and the queries, so a query never blocks the engine server.
- **One search call:** the Search page, Find in page, and the Later items use the same call. The call takes the main query, the Name query, the Search scope, the filters, the sort, and the part of the results to return. It returns the matching Sessions with their hit counts and snippets. For one Session, it returns the hits of that Session in transcript order. Each hit has its message, its block, its kind, the Turn that holds it, and whether it is on a side path, so the chat view can load that part first. Find in page uses this form.

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) point 29, [ADR 0003](../../adr/0003-harness-stack.md), [ADR 0006](../../adr/0006-core-extensions-and-builds.md).

### What it holds

| Kind | Index rows | Rule |
|---|---|---|
| Names | One row for each distinct `custom-title` and `ai-title` value that the Session has had | With neither, the made name and the first Prompt are the name rows ([Session names](sessions.md#session-names)). Names come only from the transcripts and the made names of the side store. The Harness never reads the titles of the Claude app: they equal the latest custom title in 346 of 352 app records. |
| My messages | One row for each of your Prompts, by the rule of the [Transcript reader](sessions.md#transcript-reader) | A slash command with arguments also counts, as `/name args`, as in the old searcher. |
| Claude replies | One row for each text block of a reply | |
| Thinking | One row for each thinking block that has text | Only about 1 in 5 thinking blocks has text. The others hold only a signature. |
| Tool calls | One row for each tool call | The values of these input keys: `command`, `file_path`, `path`, `pattern`, `url`, `query`, `description`, `prompt`, `skill`, `subject`, `title`, and `name`. A call with none of them makes no row. The full input (file text, edit text) is not in the index. |
| Tool output | One row for each tool result | A result of more than 2,000 characters keeps its first 1,500 and its last 500 characters. |
| Subagents | The same kinds from each Subagent transcript of the Session | Subagent transcripts have no names. |

- **Side paths:** the index holds them. 8.5% of the text of names, Prompts, and replies is on side paths. The older transcripts of an app rewind index under their Session, as side paths ([Forks and rewinds](sessions.md#forks-and-rewinds)). The search call shows a hit as "side path" when its message is not on the main line of the [Transcript reader](sessions.md#transcript-reader). So a rewind changes these hits with no new index rows.
- **Dialog runs:** the side store records the Session ID of each dialog run, and search leaves these Sessions out. A dialog run that gets a Prompt becomes a normal Session, and search finds it ([Terminal pane](session-view.md#terminal-pane)).

| Skipped | Marker |
|---|---|
| Images and other base64 data | Image and document blocks |
| Injected text | `isMeta` |
| Compaction summaries | `isCompactSummary` |
| Command output | Text that starts with `<local-command-stdout` |
| Task notifications | Text that starts with `<task-notification>` |
| Interrupt markers | Text that starts with `[Request interrupted` |
| API errors | `isApiErrorMessage` |
| Slash commands with no arguments | `<command-name>` with no arguments |
| Lines with no kind above | `agent-name`, `attachment`, `queue-operation`, `last-prompt`, `api-request`, and others |
| The large tool output files in `tool-results/` | The index takes only the tool result text in the transcript. |

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) points 12, 22, and 23, [#27](https://github.com/HaroldasKogstas/Harness/issues/27) point 15, [search-index research](https://github.com/HaroldasKogstas/Harness/blob/research/search-index/docs/research/search-index.md) sections A, E, and H, [Old searcher research](https://github.com/HaroldasKogstas/Harness/blob/research/chat-searcher/docs/research/chat-searcher.md) sections 3 and 10.

### Index rows

- **Small rows:** each index row holds one block of one message. Reason: large text must go in small rows. With the trigram tokenizer, `snippet()` took about 20 s on one row of 19.8 million characters, but 12.8 ms on rows of up to 100,000 characters. So no row holds a whole side file, and a block of more than 100,000 characters splits into rows of at most 100,000 characters.
- **Key:** each index row has the key of its Session, its message `uuid`, and its block. So a `uuid` that repeats in one file makes no second row (3.1% of the text of names, Prompts, and replies, in 6 files). A message that a copy carries into a second transcript, as a Fork of the Claude app does, gets a row in each Session (0.5% of that text). The Fork fold of the Search page handles these.
- **Table:** one SQLite FTS5 table with `tokenize='trigram case_sensitive 0'` and normal FTS5 content, so `snippet()` works. The Session ID, the `uuid`, and the kind are `UNINDEXED` columns.
- **Match rule:** a Session matches when each include term occurs in it, in the kinds that the chips turn on, and no exclude term occurs in it. The terms can match in different rows. For the list and `find_sessions`, the worker thread asks the index only for the row IDs of each `MATCH`, and it does the set logic and the counts of the Match score in memory. A row table in memory gives the Session, the kind, and the Turn of each row ID. The worker thread fills it with one read of the index (0.8 s for 455,000 rows) when the build ends, and keeps it current with each new row. It also counts the Prompts of each Session. For the terms that stand close together, the worker thread asks one FTS5 `NEAR` query of the key terms. Find in page runs the set logic in SQL: `INTERSECT` and `EXCEPT` over the Session IDs of each `MATCH`.
- **Typo words:** the worker thread keeps the words of 3 letters or more of the names, Prompts, replies, and thinking in memory, each with the count of blocks that hold it. It fills the list with one read of the index when the build ends (0.5 s for 32,000 words in about 450,000 rows), and keeps it current with each new row. A typo of a query looks through this list in about 5 ms ([Query](#query)).
- **Short terms:** the trigram index finds nothing for a term of 1 or 2 characters. So such a term uses a `LIKE` scan of the indexed text, which takes about 0.6 s on about 450,000 rows. A term of 1 character is a stop word, so it makes no scan when the query has other words ([Query](#query)).
- **Trigram, not words:** a word index (`unicode61`) is 2.5 times smaller, but it cannot match inside words.

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) points 4 and 24, [#14](https://github.com/HaroldasKogstas/Harness/issues/14), [search-index research](https://github.com/HaroldasKogstas/Harness/blob/research/search-index/docs/research/search-index.md) sections B, C, E, F, and G.

### Size and speed

| Measure | On 2026-10-29 |
|---|---|
| Store read | 469 main transcripts (2,900 MiB) and 163 Subagent transcripts (703 MiB) |
| Index rows | 124,522, with 75.2 million characters |
| Index file | 361 MiB |
| Growth | 37 MiB a week (the mean of 8 weeks), and up to 94 MiB in the busiest October weeks: about 2 to 5 GiB a year |
| Query | Under 0.3 s for the list of Sessions with the Match score. On 2026-12-19 (about 1,000 Sessions, about 450,000 index rows, 1.5 GB): 0.05 s for "boat anchor", 0.09 s for "file", 0.27 s for five frequent words. The SQL set logic before it took 0.2 s, 0.34 s, and 1.2 s. On 2026-12-21 (about 1,000 Sessions, about 450,000 index rows, 1.6 GB), the list call of the 49 judged queries took a median of 0.076 s with Best match (0.063 s with the first Match score), and at most 0.77 s (0.88 s). A query with a term of 2 characters is the slowest, because of its `LIKE` scan. |
| Snippets | About 0.1 s for the snippets of one screen of results (0.03 s to 0.15 s on 2026-12-19, before 0.2 s to 0.9 s) |
| First build | About 15 s to read the store and 13 s to index it |

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) points 24 to 26, [search-index research](https://github.com/HaroldasKogstas/Harness/blob/research/search-index/docs/research/search-index.md) sections B to D.

### Build and freshness

- **First start:** the engine server builds the index in the background. Search works on the part that is built ([Engine server](architecture.md#engine-server)).
- **Live:** the file watcher of the [Transcript reader](sessions.md#transcript-reader) gives the index each new line in about 1 s. Its stat pass catches the events that Windows drops. At each start, the index reads the new lines of each transcript that changed while the Harness was off. A transcript that gets shorter, or that changed before the point that the index read to, is read again in full.
- **Read points:** the index file keeps its own read point for each transcript and Subagent file, so the index loses no line when it stops before the watcher does. An event of the watcher tells the index which file changed, and the index reads the new lines itself through the transcript reader. "Changed before the read point" means that the 4 KiB before the read point changed. The watcher compares only sizes, so a change that keeps the size reaches the index at the next start.
- **Live event:** after each change, the index sends the IDs of the changed Sessions, so a page can show new results.
- **Deletes:** a deleted transcript leaves the index. When the deleted transcripts are 5% or more of the size of all others, the index compacts in the background, so the file gets smaller ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)). A smaller Delete compacts nothing: the index uses the free place again. The compaction runs 60 s after the last Delete and the last search: the FTS5 `optimize`, then `VACUUM`, then a checkpoint that empties the WAL file. On 2026-11-01, it took 5.9 s on the index of the real store (469 MiB to 432 MiB). Queries wait during that time, so it does not run after each Delete. A Session that you restore from the Recycle Bin comes back through the file watcher.
- **No Rescan button:** the Search section of the Settings page has the action "Rebuild index". It deletes the index file and builds it again in the background ([Settings](settings-and-keys.md#settings)).
- **Side paths:** a result that lies on a side path says so, and for this the worker thread reads the whole transcript. It keeps the marks in the index file, with the size and the time of the transcript. After each start, it reads in the background the transcripts that changed or that have no marks yet, the newest first, with a pause between two files. So the first search for a word does not wait for these reads. On 2026-12-25, the reads of 965 transcripts (3.8 GB) took about 9 s, one time.
- **WAL file:** when a build ends, a checkpoint empties the WAL file of the index. At other times, a checkpoint cuts it to at most 4 MiB.
- **File:** the index is its own SQLite file, `search-index.db` in the data folder (`%LOCALAPPDATA%\Harness`), not in the side store ([Stores and files](architecture.md#stores-and-files)). It holds nothing that the transcripts do not hold. So the Harness can delete and rebuild it at any time. A Harness build that cannot read the index file builds a new one.
- **Storage page:** it shows the size of the index, with no delete button.

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) points 26 to 28, [#30](https://github.com/HaroldasKogstas/Harness/issues/30) points 17, 21, and 22, [ADR 0003](../../adr/0003-harness-stack.md), [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md).

## Open in the Claude app

- **The action:** "Open in the Claude app" is an item of the [Session menu](window.md#session-menu). It runs Claude Code's own `claude --desktop --resume <id>` in the Session folder ([Session list and Projects](sessions.md#session-list-and-projects)), with the `claude.exe` of the Engine ([Engine](architecture.md#engine)). For an imported Session, the Session folder is the folder that you picked at the import.
- **After it:** the Claude app has the Session open, so the open-elsewhere rules apply ([Open elsewhere](sessions.md#open-elsewhere)).
- **No writes to the app:** the Harness never writes the private store of the Claude app. Its entries have 78 keys, and the store moved on 2026-10-20.
- **Add to Desktop is dropped:** the Harness has no "Restore" or "Copy" to the app, and no `.desktop_copies.json` log. A copy of a Session is a Fork or a Session bundle ([Forks and rewinds](sessions.md#forks-and-rewinds), [Export and import](sessions.md#export-and-import)).

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) points 20 and 21, [#6](https://github.com/HaroldasKogstas/Harness/issues/6), [Old searcher research](https://github.com/HaroldasKogstas/Harness/blob/research/chat-searcher/docs/research/chat-searcher.md) sections 11 and 16, [ADR 0001](../../adr/0001-agent-sdk-engine.md).

## Stats page

### Place

- **A page in a Tab:** the Stats page shows all stats. Before the first use, one line says what comes there. The Stats button in the top Module of the Sidebar and `/stats` open it ([Sidebar](window.md#sidebar)). A click on the 5-hour or the Weekly Module opens it, and so does a click on a Limit event of the Inbox. It has no key.
- **Header:** one row holds the title and the button of the [Devices choice](devices-ui.md#devices-choice) at the left, and the time of the last load and the Refresh button at the right. The page scrolls under this row. The charts and the tables use the whole width of the page.
- **Order:** the Limits come first, then the Activity block, then the Usage and Cost graph, then the [Words block](#words-block), then the tables of Projects and Sessions, then the other stats, then the records. On a wide page, the Limits and the Activity block stand side by side. The button "Open the Storage page" is at the end.
- **The range of a block:** the title row of a block names the range of its numbers. The graph and the Words block have their controls there. The tables and the other stats use the range of the graph and show it as a text, such as "Last 30 days". The records show "All time".
- **Activity block:** it shows the Usage and the Cost of today, this week, this month, this year, and all time ("Total"), the activity heatmap, and the current streak, the longest streak, and the active days. One line under the totals says "Cost at API prices". The totals are columns side by side, and in a narrow place they are rows with aligned numbers. The heatmap shows as many of the newest weeks as fit, up to one year. The totals and the heatmap are the same part with the same data as in the [Stats summary](#stats-summary). The block does not show the Limits again. The user asked for it on 2026-11-12.
- **Which PC:** a line under the Limits tells that they count all Claude use: claude.ai, the phone app, and other PCs. A line under the Usage and Cost graph tells from which PCs its transcripts come. With another PC paired, the button next to the title picks the PCs ([Stats of all PCs](#stats-of-all-pcs)).
- **Limits:** each Limit is a card with its name, its percent used, a bar, its reset time, and its burn forecast. The hover of a card gives its "as of" time. A reading older than 1 hour shows this time in place of the forecast, so the card keeps its height when the next reading comes. A Limit window with no use yet says "No use in this window yet". The usage-credit spend shows when credits are on. [Limits](#limits) has the rules.
- **First start:** the page shows the progress of the backfill. When the backfill ends, the page loads again one time.
- **Refresh:** the page loads its data one time when it opens, and it does not change while it shows, also while Sessions work. A Refresh button at the top right loads it again, and the time of the last load shows next to it. The page also loads again when you come back to its Tab from another Tab: it shows the last numbers at once, and the new numbers replace them in place. On the first load, each block keeps its room, so nothing on the page moves. A chart keeps its old bars until the numbers of a new choice are there. A new choice of the graph reads the sums of that choice. The Stats summary refreshes at most every 5 s, and only after the usage record wrote rows. One refresh computes the all-time parts (the records, the heatmap, and the ranks of the models and the Projects) once for all pages. A worker thread with its own read-only connection to the side store reads all these sums, so a read never stops the engine server. On 2026-12-22, on a large store, one open of the page took 0.5 to 1.5 s of the main thread before that. The user asked for the Refresh button on 2026-11-16.
- **Extension:** the Stats page, the Stats summary (a Module), and the views of `/stats`, `/usage`, and `/cost` are the Stats Extension. The usage record and the Limit readings with the `/usage` run are core. So the 5-hour and Weekly Modules and the Inbox work also while the Stats Extension is off ([Code layout](architecture.md#code-layout)).
- **Not on the page:** network use ([Skip list](scope.md#skip-list)) and disk use ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)).
- **On a phone:** the bar at the top holds the title, the time of the last load, and Refresh. With another PC paired, the button of the Devices choice is a chip above the Limits. The controls of a block are one row under its title, and this row scrolls sideways when it does not fit. The tables of Projects and Sessions have rows of two lines: the name with the tokens at the right, and under it the Project, the date, and the Cost. A narrow page on a PC shows the Session table in the same form. Nothing else scrolls sideways.

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) points 1, 2, 9, 11, and 12, [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 11, [#21](https://github.com/HaroldasKogstas/Harness/issues/21) point 32, [#32](https://github.com/HaroldasKogstas/Harness/issues/32) point 12, [ADR 0006](../../adr/0006-core-extensions-and-builds.md).

### Usage and Cost graph

| Control | Choices |
|---|---|
| Range | Today, 7 days, 30 days, this month, this year, all time, or custom |
| Per | Day, week, month, or year |
| Stack by | Model, model and effort, Project, Origin (App, CLI, Rider, Harness), token type (input, output, cache reads, cache writes), or the main Session against its Subagents. With another PC paired, also Device. |
| Tokens or Cost | A switch shows Cost in place of tokens. Each Cost has the label "at API prices". |

- **Totals:** above the bars, the graph shows the tokens and the Cost at API prices of the range.
- **Value axis:** up to five thin lines with round numbers show the height of the bars, such as 2B, 4B, and 6B. The highest line is at or above the highest bar.
- **No use:** a range with no use shows the empty chart with the text "No use in this range".
- **Partial data:** the graph shows CLI data before about 2026-09-28 as partial, because Claude Code deleted those transcripts ([Usage record](#usage-record)). The bars of the slots before that date are dim. When the range holds such data, one line under the legend says so: "Dim bars: CLI data before 29 Sep is partial, because Claude Code deleted those transcripts."
- **Model and effort:** each pair of a model and an effort is its own series, for example "Opus 5.5 · max" and "Opus 5.5 · xhigh". A reply with no effort goes to the series of the model alone. The series of one model stay together, from the highest effort to the lowest. The user asked for it on 2026-11-16.
- **Slots:** the graph has one slot for each day, week, month, or year of the range, also for a slot with no use. For "All time", the slots start at the first bucket with use. When the Words block also shows "All time" with the same Per, the slots of both charts start at the first bucket of the two, so both charts cover the same days, bar for bar, and show the same dates under them. A day is a local day in both charts. The user asked for it on 2026-12-02. Each slot is an equal part of the width, so the bars and the gaps get thinner as the slots get more, and the graph never runs past the right edge of its block.
- **Axis labels:** the label format comes from Per: "12 Nov" for a day or a week (the week starts on Monday), "Nov" for a month, and "2026" for a year. A day, week, or month label adds the year only when the slots reach into a year other than this year. The graph shows a label under a slot only where the whole label fits with no overlap. So it skips slots in even steps (for days: 1, 2, 3, 7, 14, 28, and more), until the labels fit at the width and the zoom of the window. A label never runs past an edge.
- **Hover:** a hover on a slot shows the full date ("Thu 12 Nov 2026", "Week of 9 Nov 2026", "November 2026", or "2026"), the value of each stack with its color, and the total, in tokens or Cost. The numbers are in one column at the right. The place that reacts is the full height of the slot, not only its bar.
- **Keyboard and finger:** Tab puts the focus on a chart. Then Left and Right move the text from slot to slot, Home and End go to the first and the last slot, and Esc hides the text. On a phone, a tap shows the text of a slot, and a finger that slides over the chart moves it.
- **Names:** a model shows its display name, such as "Opus 5.5". A Project shows the name of its folder, with the folder above it when two Projects have the same name, and its path on hover. The page uses these names in each chart and table.
- **Custom range:** when you pick Custom, the two dates start with the range that the graph shows.
- **Tables:** the block "Projects and Sessions" lists the totals of the range per Project and per Session, side by side when the page is wide. The Project table has the columns Project, Tokens, Cost, and Last used. The Session table has Session, Project, Tokens, Cost, and Last used. Last used is the date of the newest use in the range, with the time on hover. Each column header sorts ([Lists](window.md#lists)). Without a sort, both tables show the most tokens first. The Project table shows 10 rows and the Session table 11 rows, and "Show all" shows the others. The last row of the Project table is the Total of the range. A Session row is a Session link ([Tabs](window.md#tabs)). A deleted Session shows its name from the usage record, with "deleted" and no link.
- **Defaults:** the first time, the graph shows 30 days, per day, stacked by model, in tokens. After that, the page opens with its last choices. The side store keeps them.
- **Colors:** a model has the color of its rank by all-time tokens, ties by name. So a model has the same color in each range and each stack. Rank 1 is the reddish orange of the theme, rank 2 a yellowish orange, and ranks 3 to 8 are blue, teal, violet, green, pink, and lime. The models past rank 8 show as "Other", in gray. With model and effort, the first series of a model has the color of the model, and each next series of that model is a darker shade of it. The Model colors setting changes the color of each rank, and the graph shows a change at once. A Project has the color of its rank by all-time tokens too, and the Projects past rank 7 show as "Other". Each Origin, token type, and the main Session and its Subagents have one fixed color. With Device, each PC has its color of the [Devices choice](devices-ui.md#devices-choice), and the legend shows its icon.

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) points 5, 7, and 8, [#32](https://github.com/HaroldasKogstas/Harness/issues/32) points 8 and 9, [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md).

### Words block

- **Chart:** the Words block of the Stats page has a bar chart over time, in the style of Usage and Cost. Its controls are in one row: **Range** and **Per**, as Usage and Cost has them, **Count** (Words, Characters, or Messages), and **Texts of** (You and Claude, Only you, or Only Claude). You is the Mine count, Claude the Claude's count, and the two together the All count of the word count ([Counting rules](#counting-rules)). With both, each bar stacks You and Claude in two colors. With one of them, each bar has one color. The value axis, the hover, the keys, and the finger work as in the graph.
- **Totals:** above the chart, the block shows the totals of the range for the picked Count: You, Claude, and Together. They do not change with Texts of. The color of You and of Claude stands next to its name here, so the chart has no other legend.
- **Messages:** a message of You is one Prompt. A message of Claude is one reply message (one `message.id`) with text. A reply message with only thinking or tool calls is not a message here.
- **Choices:** the block has its own Range and Per, not the range of Usage and Cost. The first time, it shows 30 days, per day, Words, of You and Claude. The Stats page keeps the choices of the block with its other choices.
- **Same numbers:** for one Session, the numbers agree with its Words and Characters Modules, because both sum the same rows of the usage record.
- **Data:** the usage record keeps one row for each Prompt and each text block of a reply, with its Session, its time, and its words and characters. The chart reads the rows in the time span of the range, with an index on the time, and adds them into the periods of Per in the local time zone. The text blocks of one reply message add up to one row first. On a copy of the real store (3,063 Prompts, 15,795 text blocks), the read of all time took 15 ms. The rows are finer than a sum per Session and day, because a copied Prompt or text block needs its own key (`uuid` or `message.id`) to count once.
- **While the backfill runs:** the block says "Counting: 1,240 of 3,100 Sessions" and shows the counts that it has. The block reads the counts again when you click Refresh and when the backfill ends.
- **Cost:** on 2026-11-13, on a copy of the real store (631 Sessions, 902 transcript and Subagent files, 4.8 GB), the word count of all Sessions again took 7.2 s. The process used at most 361 MiB, and the longest stop of the event loop was 34 ms. The full first backfill took 10.2 s, at most 477 MiB, with stops of at most 99 ms. The worker reads each file in parts of 4 MiB, so a large transcript does not fill the memory. The old rule 1 gave Mine 146,281 words and 1,017,636 characters; the new rule gives 122,991 words and 709,526 characters, because 152 app Prompts carried `<system-reminder>` blocks.

Sources: user feedback of 2026-11-12 (item 22 of round 5) and of 2026-11-30 (item 13 of batch 6).

### Other stats

All 13 stats are v1. They use the range of the graph, except the heatmap and the streaks (the last 12 months) and "Records" (all time). The heatmap and the streaks show in the Activity block, stats 10 and 12 in the "Records" block, and the others in the "Other stats" block. That block starts with the single numbers with their names: Favorite model, Hours Claude worked (with the peak hour), From the cache, Average context, Compactions, Subagents started, Web searches, and Limit hits. The share of fast mode is under the list of the models. Under them come the lists. Each number and each list has a name in plain words and says what it counts, and a number with no data says "No data". The API errors have short names, such as "Rate limit", "Server error", and "Sign-in failed", with the kind of the API on hover. Shares are shares of Usage. A list with more than 9 rows shows its first 8 rows and "Show all". Each list of the other stats with more than one column is a table with sortable column headers ([Lists](window.md#lists)): the Sessions and Prompts per Origin, the lines per Project, the share per model and per effort, the tool calls per tool, the API errors, and the Limit history. [Usage record](#usage-record) has the counting rules and the work time rule.

| # | Stat | From |
|---|---|---|
| 1 | Activity heatmap (one cell per day, shaded by Usage), current and longest streak, active days | A day is active when it has a reply. A hover on a cell shows its date, its tokens, and its Cost at API prices. The columns are weeks from Monday, with the names of the months above them and of three days next to them. The days with use have four shades, each for a quarter of these days, and a key under the map shows them from less to more. |
| 2 | Sessions started and Prompts sent, per Origin | The first line of each Session. Your Prompts, by the rule of the [Transcript reader](sessions.md#transcript-reader). |
| 3 | Hours that Claude worked, and the peak hour of the day | The work time. The peak hour is the local hour with the most work time. |
| 4 | Lines added and removed, per Project | The `structuredPatch` of each Edit and Write result, Subagents included. A new file counts all its lines as added. |
| 5 | Share per model, favorite model, share per effort level, fast mode share | The favorite model has the largest share. The effort comes from `effort` on each reply. Fast mode comes from `usage.speed`. |
| 6 | Share of input tokens from the cache, and average context size per reply | Cache reads ÷ (input + cache writes + cache reads). Input + cache writes + cache reads of each reply. |
| 7 | Tool calls per tool, Subagents started, web searches and fetches | The tool calls by name, MCP tools by full name. The Agent tool calls. The WebSearch and WebFetch calls, and `server_tool_use.web_search_requests`. |
| 8 | Compactions, manual and auto | The `compact_boundary` lines, by `compactMetadata.trigger` |
| 9 | API errors and Limit hits | The replies with `isApiErrorMessage`, by `error`. The Limit hits of [Limits](#limits). |
| 10 | "Records": biggest day, longest Session, Session with the highest Cost | The biggest day has the most Usage. The longest Session has the most work time. |
| 11 | Limit history: the highest percent in each 5-hour and weekly Limit window, newest first. A window with no use has no row. | The Limit readings of the usage record |
| 12 | Plan value: the Cost of the month next to the monthly plan fee | The Monthly plan fee setting. While it is empty, the stat asks you to set it, with a link to the Stats section of the Settings page. |
| 13 | Words: the words, characters, and messages of You, Claude, and All, over time | The word count ([Counting rules](#counting-rules)). It is its own block, [Words block](#words-block), not a part of "Other stats". The user asked for it on 2026-11-07 ([#217](https://github.com/HaroldasKogstas/Harness/issues/217)). |

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 10, [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 7, [#21](https://github.com/HaroldasKogstas/Harness/issues/21) comment of 2026-10-30, [ADR 0007](../../adr/0007-diffs-from-the-transcript.md), [live-state research](https://github.com/HaroldasKogstas/Harness/blob/research/live-state/docs/research/live-state.md) section 5.

### Stats of all PCs

With another PC paired, the page and the Stats summary show the PCs of the [Devices choice](devices-ui.md#devices-choice): all of them (the default), or the ones that you pick. Each number, chart, and table follows it, but not the Limits, because they count for the account.

- **Sums:** the numbers, the graph, the Words block, the tables, and the heatmap of the picked PCs add up. A joined Project is one row. A row of a Session of another PC shows the icon of its Device.
- **Streaks:** they come from the joined days: a day is active when one PC has a reply on it.
- **Time zones:** each PC counts in its own days, and a range such as Today or Last 7 days is the one of each PC. A column adds up the days with the same date. So a phone in another time zone shows the same days as its PC. With PCs in two time zones, a range can have one more column at an end. The page finds the time zone of a PC from the days of its heatmap.
- **Shares and averages:** each PC counts with its weight: its Usage for the shares per model, per effort level, and of fast mode, its input tokens for the cache share, its replies for the average context, and its work time for each hour for the peak hour.
- **Older Harness:** a PC with an older Harness does not give the weights of the cache share, the average context, and the peak hour. These three then show this PC only, and the page says so. By Device works with each PC that gives the sums per model.
- **A PC that is off, or that gives nothing now:** its last known numbers stay in the sums, and a line says from when they are: "travel-laptop is offline. Its numbers are from 14:05." So the sums never fall without a word when a PC sleeps. This Device keeps the last answers in `localStorage`, also through a restart, for each PC and for the last range of each block. The numbers of another range never stand for the range that shows. Then the line says "travel-laptop is offline, so its numbers of this range are missing." When no picked PC has numbers, the values show "–" and the chart says "No numbers".
- **A PC that stops the share of its Stats, or that is not paired any more:** its numbers leave the sums at once, and this Device deletes its last answers. When it shares them again, the page asks for them by itself.
- **Records:** the biggest day comes from the joined days. The longest and the costliest Session show the icon of their Device.
- **Limits:** a Limit counts for the account, so each Limit shows one time, with its newest reading of all PCs. The Limit history shows each window one time, with its highest percent.
- **Colors:** the ranks of all PCs count, with this PC first, so a model keeps its color with each choice of the Devices.
- **Partial CLI data:** the bars look dim before the day from which the CLI data of this PC is whole, or that of the other PC when you pick only one other PC. In a sum, one line for each other PC says before which day its CLI data is partial.
- **Wait:** after a change of the range or of the Devices, the old numbers stay dim until each PC answered, at most 1.5 s. Then the page shows what it has, with "Reading the numbers of travel-laptop…" in the header, and the other numbers join later.
- **Stats summary:** the summary on the New Session page has the same choice and the same rules.

### Stats summary

The Stats summary is a Module of the Stats Extension. Its place is the summary area of the New Session page: the fourth place of the Module kind, next to the Sidebar, the Session rail, and the status line ([Code layout](architecture.md#code-layout)). [New Session page](window.md#new-session-page) puts that area below the launch options and the Prompt box. While the Stats Extension is off, the page shows no summary. The Module shows:

- each Limit, with its percent, its reset time, and its burn forecast. The weekly limits come first, in one row: "Weekly limit" and then each per-model weekly limit, such as "Weekly limit, Fable". The 5-hour limit and the other Limits are in the row below. "Limit reached" is in the red of the error texts; "Reaches the limit at ..." stays in the accent color, because it is a warning. The cards of a row have the same width. A Limit that does not apply has no card: a quiet line under the cards names it. The Limits block of the Stats page has the same cards in the same order, and the Usage rail part lists Weekly, Fable weekly, and then 5-hour, with "Limit reached" in red. User feedback, 2026-12-09.
- the Usage and the Cost of today, this week, this month, this year, and all time, each in its own column, so the numbers are in line. The engine server reads the days before today one time in 10 minutes, and today at each change;
- the activity heatmap. A hover on a cell shows its date, its tokens, and its Cost.

A reset time and a forecast name the day and how far away it is: "Resets Sat 7 Nov 09:00, in 4 days". Each reset time is rounded to the minute, because the readings of one window differ by a second.

The Activity block of the Stats page uses the same part for the totals and the heatmap.

With another PC paired, the head of the summary has the button of the [Devices choice](devices-ui.md#devices-choice), the same choice as on the Stats page.

A click on the summary opens the Stats page.

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 1, [#12](https://github.com/HaroldasKogstas/Harness/issues/12) point 13, [ADR 0006](../../adr/0006-core-extensions-and-builds.md).

### Commands

| Command | Result |
|---|---|
| `/stats` | The Stats page opens in the active Tab. |
| `/usage`, `/cost` | A local notice in the chat of the Session, as in Claude Code: the Usage of the Session by token type, its Cost at API prices, its work time, and its lines added and removed, plus the Limit bars. The notice goes neither to Claude nor into the transcript. |

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 1, [v1 cut](../../v1-cut.md) group 5, [claude-code-parity research](https://github.com/HaroldasKogstas/Harness/blob/research/claude-code-parity/docs/research/claude-code-parity.md) group 27.

### Settings and state

| Item | Value | Store |
|---|---|---|
| Monthly plan fee (Stats section) | Empty, in USD | `settings.json` |
| Model colors (Stats section) | One color for each model rank 1 to 8 and one for "Other". Empty: the colors of the theme. Only hex colors. | `settings.json` |
| Rebuild index (Search section) | An action | - |
| The `/usage` run | Every 5 minutes while the window shows and you are not Away, and up to 1 hour after failed runs, fixed in v1 | The code |
| Graph choices | 30 days, per day, by model, in tokens the first time. Then the last choices. | The side store |
| Devices | Empty: All Devices. Else the IDs of the picked PCs ([Devices choice](devices-ui.md#devices-choice)) | `settings.json` (`stats.pcs`) |
| The sort of each list | No sort: the own order of the list ([Lists](window.md#lists)) | `settings.json` (`listSorts`) |
| A new Search page | An empty query, with the last scope, filters, and sort | The side store |

[Settings](settings-and-keys.md#settings) is the table of record.

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 14, [#32](https://github.com/HaroldasKogstas/Harness/issues/32) points 5, 8, 9, and 10.

## Usage record

### What it keeps

The Harness keeps its own record of the use of Sessions, so the stats outlive the transcripts. The usage record keeps the facts of every stat, so a Delete changes no stat. It is a set of tables in the side store ([Stores and files](architecture.md#stores-and-files)). Only the engine server writes it. It is a core part, and its tests go through its interface ([Tests](architecture.md#tests)).

| Record row | Facts |
|---|---|
| Reply | The `message.id`; the Session; the Subagent file and its agent type, or the main transcript; the time; the model; the effort; the speed (fast mode); the input, output, cache read, 5-minute cache write, and 1-hour cache write tokens; the web searches; the names of its tool calls; the lines that its Edit and Write results added and removed; and the words and characters of each of its text blocks in the main transcript |
| Session | The Session ID, its latest Session name, its Project, its Origin, its Device, and its start time |
| Prompt | The Session, the time, and the words and characters of its text |
| Turn | The Session, its start, and its end, which give its work time |
| Compaction | The Session, the time, and manual or auto |
| API error | The Session, the time, the `error` kind, and whether it is a Limit hit |
| Limit reading | The Limit, the percent, the reset time, the "as of" time, and where it came from: the `/usage` run, a `rate_limit_event`, or the app history |

- **Device:** each record row stores the PC that it came from, so the Later multi-device merge needs no rewrite ([Origin and Device](sessions.md#origin-and-device)).
- **Rows stay:** a record row stays when its transcript is gone. A Delete keeps all record rows of the Session, also its Session row with the name. So no stat changes, and the Stats page can still name a deleted Session ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)).

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 5, [#30](https://github.com/HaroldasKogstas/Harness/issues/30) point 12, [ADR 0003](../../adr/0003-harness-stack.md), [ADR 0006](../../adr/0006-core-extensions-and-builds.md), [ADR 0010](../../adr/0010-deletes-by-hand-to-the-recycle-bin.md).

### Fill

- **Backfill:** at the first start, a worker thread fills the record from all transcripts and their Subagent files, Session by Session, the oldest transcript first. The engine server writes the rows, one batch at a time, so it answers while the backfill runs. The record keeps a mark for each projects folder after a full backfill. A restart before the mark runs the backfill again, and the same rows change no count. On 2026-11-01, the backfill of 560 Sessions took 16 s, and the longest stop of the engine server was 0.3 s.
- **App history:** the backfill also reads the `plan-usage-history.json` of the Claude app one time, for 30 days of Limit history. On this PC, the file is in `%LOCALAPPDATA%\Claude-Data\claude_pzs8sxrjxfjjc\`. It holds samples of the 5-hour and the 7-day percent (`{t, org, u: {fh, sd}}`), at most one sample per 270 s. The tolerant reader of [ADR 0003](../../adr/0003-harness-stack.md) reads it, and the Harness never writes it. If the file is missing or its format changed, the Limit history starts empty.
- **Live:** the record follows the [Transcript reader](sessions.md#transcript-reader) for every Session, so all Origins count by the same rules. At each start, it reads the new lines of each transcript that changed while the Harness was off.
- **Cost:** on 2026-11-01, one pass of the record over the whole store (557 transcripts and 199 Subagent files, 4.2 GB, 279,061 message lines) kept 53,028 replies. The side store grew by 23 MiB, and the record took 4.7 s to write its rows.
- **Imports:** the record skips the replies that an import brought in, because they ran before: on another PC, or they are already counted here. The import record of the side store keeps the size of the imported transcript, so the record skips each reply within that size. The import gives each file and its size to the record, and the record keeps them. It skips all rows of the lines within that size: the replies, the Prompts, the compactions, and the API errors. The new Turns of an imported Session count ([Export and import](sessions.md#export-and-import)).
- **Partial data:** Claude Code deleted the CLI transcripts that were older than 30 days, until `cleanupPeriodDays` became 36500. So CLI data before about 2026-09-28 is partial. App transcripts were kept at every age. The backfill finds this date: the oldest change time of a CLI transcript (2026-09-29 08:00 UTC on this PC). The record keeps it, so a later Delete does not move it.

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 5, [#23](https://github.com/HaroldasKogstas/Harness/issues/23) point 26, [ADR 0003](../../adr/0003-harness-stack.md), [ADR 0009](../../adr/0009-session-bundles.md), [live-state research](https://github.com/HaroldasKogstas/Harness/blob/research/live-state/docs/research/live-state.md) section 5.

### Counting rules

The Stats page, the status line, `/usage`, and `/cost` use these rules, so their numbers match. They do not match ccstatusline in Rider, which adds up every transcript line and skips the Subagent files ([Status line](window.md#status-line)).

| Rule | Detail |
|---|---|
| One reply, one count | Claude Code writes one line for each content block of a reply, and each line repeats the usage. So each reply counts once per `message.id`, from its line with the highest counts. The last line has the final output count. A sum over all lines is 2.2 to 3.7 times too high (77,846 lines, but 33,493 replies). |
| Subagents | The Subagent files of a Session count, under that Session. |
| One reply in two transcripts | A reply that a copy carries into a second transcript counts once, under the Session where it came first. |
| Side paths | Replies on side paths count, because they ran. |
| App rewinds | The older transcripts of an app rewind count under their Session ([Forks and rewinds](sessions.md#forks-and-rewinds)). |
| API errors | Replies of the model `<synthetic>` add no Usage. |
| Project | Each Session counts under one Project: the Project that the Sidebar shows it under ([Session list and Projects](sessions.md#session-list-and-projects)). After a `/cd`, the whole Session counts under its new Project. An imported Session counts under the Project of the target folder of its import. |
| Days and weeks | Days use the local time zone. Weeks start on Monday, also with the en-US Windows culture of this PC, whose weeks start on Sunday. |
| Cached and Total | "Cached" is cache reads plus cache writes. "Total" is input + output + cached. |
| Words and characters | The word count has three counts. **Mine** ("You") counts the text of the Prompts that you sent, by the rule of the [Transcript reader](sessions.md#transcript-reader): typed and pasted text, and queued Prompts. It also counts the command lines that you typed: the command name and its arguments, so `/demo Fix the build` counts 4 words, also for a command before a model change, a resume, or a Limit hit. It leaves out tool results, system text (the `<system-reminder>` blocks that the Claude app puts into a Prompt), the skill text that a command expands and other `isMeta` lines, the output of commands, and the content of attached files, which comes on its own lines. A command line counts in the words, not in the Prompt counts of the Stats page. **Claude's** ("Claude") counts the text blocks of Claude's replies in the main transcript: the replies and the text between tool calls. It leaves out thinking, tool input, Subagent files, and replies of the model `<synthetic>`. **All** ("Total") is Mine plus Claude's. A word is a run of non-space characters. A character is a Unicode character, spaces included. A Prompt counts once per `uuid` and a text block once per `message.id`, also when a copy carries it into a second transcript, so a Fork, an app rewind, or a resumed Session adds no copied words. One function counts the words of each line, and Session Info, the Words and Characters Modules, and the Words block of the Stats page sum its rows. |
| Word rule | Each change of this rule has a number. A record with an older number counts the words of all transcripts again, one time, in the worker thread of the backfill. The record marks each transcript that it counted, so a restart goes on with the transcripts that it did not count yet. Until 2026-11-13, Mine also counted the `<system-reminder>` blocks of app Prompts (rule 1). Until 2026-12-10, Mine left out the command lines that you typed (rule 2): a Session that started with a skill command and went on with "continue" showed 1 word of yours. |

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 6, [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 6, [#16](https://github.com/HaroldasKogstas/Harness/issues/16) point 6, [live-state research](https://github.com/HaroldasKogstas/Harness/blob/research/live-state/docs/research/live-state.md) section 5.

### Work time

- **Work time** is the time that Claude worked in a Session: the sum of its Turn times. The Session clock Module, the "hours that Claude worked" stat, and `/usage` use it. While a Turn runs, the work time grows.
- **CLI transcripts:** the `system` lines with subtype `turn_duration` give the Turn times.
- **App and `sdk-ts` transcripts** (Harness Sessions too) have no such lines. For them, a Turn runs from its first line to its last assistant line with `stop_reason: "end_turn"` or `"stop_sequence"`. An API error line or a stop with Esc also ends a Turn. A Turn with no end line ends at its last line when the next Turn starts. A Turn that starts at a command, such as `/compact`, ends at its last command output line. A Turn with no end line never runs across a gap of 2 hours or more with no line: it ends at its last line before the gap. A long tool call writes no line while it runs, so the limit is not shorter. On 2026-11-09, a `/compact` Turn with no end ran 191 hours to the next Prompt, 8 days later. While the Session is not Idle, its open Turn counts up to now.

Sources: [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 7 and comment of 2026-10-30, [#21](https://github.com/HaroldasKogstas/Harness/issues/21) comment of 2026-10-30.

### Cost and the price table

- **Cost** is Usage at API list prices. The Claude plan does not bill it, so every Cost has the label "at API prices".
- **Price table:** a table in the Harness code, with one row for each model ID: the price per million tokens of input, output, 5-minute cache writes, 1-hour cache writes, and cache reads, the price of one web search, and the fast mode price. The prices come from the [Anthropic pricing page](https://platform.claude.com/docs/en/about-claude/pricing).
- **Model facts:** each row also gives the display name of the model (`claude-opus-5-5` shows as "Opus 5.5") and its default context window. The Model Module shows the display name, and the Context Module uses the default window when no Engine reported one for the Session ([Status line](window.md#status-line)). When a prompt of that model in the Session was larger than the default window, the Context Module uses the 1M window, so its percent never passes 100%. A window that an Engine reported for the Session does not count when a prompt of the model in the Session was larger than it, because it then comes from an older Engine. The engine server keeps each auto-compaction point with the window that the Engine reported with it, and the point counts only for a Session with that window. On 2026-11-11, Engine 2.1.316 gave `claude-fable-5-2` a 200k window and a point of 167k, and Engine 2.1.322 gives it 1M and 967k. On 2026-11-11, the [models overview](https://platform.claude.com/docs/en/about-claude/models/overview) gave Haiku 5.5 a 1M window: the real record had prompts of up to 315,148 tokens on it.
- **Sum:** input × the input price, + output × the output price, + each kind of cache write × its price, + cache reads × the cache read price, + web searches × the search price. A fast mode reply (`usage.speed`) uses the fast prices of its model.
- **Newest rows:** Opus 5.6 and Sonnet 5.6 have the prices of Opus 5.5 and Sonnet 5.5, and a 1M window (pricing page and models overview, 2026-12-22).
- **No price:** a model with no row shows its tokens and "no price".
- **Checked rows:** on 2026-11-01, the table gave the same Cost as every `cost-state` window of the real transcripts whose tokens the record could match: 207 for `claude-opus-5-5`, 23 for `claude-sonnet-5-5`, 13 for `claude-fable-5-1`, and 5 more for Haiku 5.5, Opus 5, and Opus 4.8. `claude-haiku-5-5` has higher prices for a prompt over 100,000 tokens (input + cache writes + cache reads), and fast mode doubles the token prices of Opus 5.5, Opus 5, and Opus 4.8. Claude Code's own `cost-state` lines match these prices exactly: `claude-opus-5-5` at $4 input, $20 output, $0.20 cache reads, and $8 1-hour cache writes; `claude-haiku-5-5` at $0.10 input, $0.50 output, and $0.01 per web search.

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 8, [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 6, [live-state research](https://github.com/HaroldasKogstas/Harness/blob/research/live-state/docs/research/live-state.md) section 5.

## Limits

### Kinds

- The Harness shows every Limit that the API reports: the 5-hour limit, the weekly limit, each per-model weekly limit, and the usage-credit spend when credits are on. Each Limit shows its percent used and its reset time.
- **Reset time:** a short reset time names its day: "today 09:00", "tomorrow 09:00", the weekday within 7 days ("Sat 09:00"), else the date ("14 Nov 09:00"). One function makes this text for the Limit notice, the Queue rows, the Limit notices of the chat, the Limit events of the Inbox, the Keep going hover, and the Usage rail part. An Inbox event names the day from the time of the event. User feedback, 2026-12-09: the notice said "resets 09:00" for a reset 3 days later.
- Each `rateLimitType` is its own Limit, with its own readings and its own Inbox events, except `seven_day_overage_included` ([Inbox events](inbox.md#inbox-events)). The table gives the name that the Stats page uses for each one.
- A Limit of a kind that the Harness does not know shows under the name that its reading gives.
- The label is "5-hour limit", never "session limit", because a Session is a different thing in the Harness.
- The 5-hour and Weekly Modules of the status line are the Limit indicator that is always on screen. The Weekly Module shows the weekly limit for all models (`seven_day`). The Fable Module shows the weekly limit for Fable (`seven_day_fable`), in the same look. Only the `/usage` run gives that Limit. The Prompt box has no usage ring ([Status line](window.md#status-line)).

| `rateLimitType` of `rate_limit_event` | Name on the Stats page |
|---|---|
| `five_hour` | 5-hour limit |
| `seven_day` | Weekly limit |
| `seven_day_opus` | Weekly limit, Opus |
| `seven_day_sonnet` | Weekly limit, Sonnet |
| `seven_day_fable` | Weekly limit, Fable |
| `seven_day_overage_included` | Weekly limit, Fable: the same Limit as `seven_day_fable` |
| `overage` | Usage credits |

- **`seven_day_overage_included` is the Fable limit:** the table of Limit names in the Engine says "Fable limit" for it, and in the real usage record each of its readings equals the `seven_day_fable` reading of the same time. So a reading of either kind is a reading of the one Limit "Weekly limit, Fable", and the newest reading of the two wins in each place that shows a Limit: the Stats page, the Stats summary, the Fable Module, the Limit events of the Inbox, the forecast, Keep going, and the Limit hits. The usage record keeps each reading with the kind that it came with. User feedback, 2026-11-27: the Stats page showed a separate card "Weekly limit, with usage credits" at 99%, with an old reading, next to "Weekly limit, Fable" at 100%.

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 2, [#20](https://github.com/HaroldasKogstas/Harness/issues/20) points 2 and 5, [#21](https://github.com/HaroldasKogstas/Harness/issues/21) point 10 and comment of 2026-10-30, [GLOSSARY.md](../../../GLOSSARY.md).

### Limit readings

- **A reading** is the percent used and the reset time of one Limit, with its "as of" time. While the window shows and you are not Away, each reading is at most 5 minutes old. Every place that shows a reading also shows its "as of" time, at least on hover.
- **The `/usage` run:** the engine server runs a short Engine with the Prompt `/usage` every 5 minutes, only while the Harness window shows and you are not Away ([Away](inbox.md#away)). A window that is hidden in the tray or minimized does not count. The window shell tells it, because the page of a window with no background throttling always says that it is visible. A Session that runs does not start runs: its `rate_limit_event` gives the readings of the 5-hour and the weekly limit. When the window shows again, or you come back, and the newest reading of the run is more than 5 minutes old, a run starts at once. User feedback, 2026-11-14: the run went every 5 minutes all night, because the window counted as shown while the user was away. Only one run goes at a time. The timer counts from the newest reading of the run itself: a `rate_limit_event` gives only the 5-hour and the weekly limit, so it does not put off the run.
- **Failed runs:** a run fails when it gives no Limit rows, when it ends in an error, or when it takes more than 60 s. After each failure in a row, the wait doubles, up to 1 hour. A run that works sets the wait back to 5 minutes. The log of a run with no Limit rows names the `subtype`, the `is_error`, and the text of its result. While there is no reading, the hover of the 5-hour and Weekly Modules shows "No reading yet", or the time of the last failed try. Its reply has `usage_report.rate_limits.limits[]`, with `kind`, `percent`, and `resets_at`. When the Engine leaves the report out, because its own check of the data failed, the run takes the readings from the text of its result ("Current week (all models): 18% used · resets Nov 7, 9am"). Engine 2.1.346 did it.
- **`rate_limit_event`:** each such event of a Harness Session that has a percent (`utilization`) is a reading of its Limit. `sdk.d.ts` says that the event comes "when rate limit info changes".
- **Checked on 2026-11-01:** a real `/usage` run cost no tokens (`total_cost_usd` 0, no API time) and wrote no transcript. Its `usage_report` comes on a `<synthetic>` assistant message. Its rows have the kinds `session` (the 5-hour limit), `weekly_all` (the weekly limit), and `weekly_scoped` with a model (a weekly limit of that model, such as "Weekly limit, Fable"), with `percent` from 0 to 100. The usage credits are a reading only while `extra_usage.is_enabled` is true: used credits ÷ monthly limit. The `rate_limit_event` of Engine 2.1.316 has `unifiedWindows` with `five_hour` and `seven_day`: `utilization` from 0 to 1, and `resetsAt` in seconds.
- **The newest reading wins:** for each Limit, the newest reading wins in every place: the Stats page, the Stats summary, the 5-hour and Weekly Modules, the "waits for 14:05" note of the Prompt box ([Prompt box](session-view.md#prompt-box)), and the Limit events of the Inbox ([Inbox events](inbox.md#inbox-events)).
- **No 5-hour limit:** a plan can have no 5-hour limit. Then the `/usage` run gives no `session` row, and a `rate_limit_event` gives no `five_hour` window, while both still give the weekly limit. Checked on 2026-11-15: the newest `five_hour` reading was 17.5 hours older than the newest `seven_day` reading, and about 140 runs in a row gave no `session` row. The rule: no 5-hour limit applies when a `/usage` run is newer than the newest 5-hour reading. The `/usage` run decides, because it always gives all Limits, while one `rate_limit_event` can leave out a window. Then each place shows "No limit" for the 5-hour limit, with the time of that run: the 5-hour Module, the Stats page, the Stats summary, and `/usage`. The 5-hour limit has no forecast then, and Keep going and the Limit hits do not use its old reading. A new 5-hour reading, from a run or from a `rate_limit_event`, shows the limit again.
- **A window that ended:** when the reset time of a reading passes and no new reading came, the Limit shows 0% with no reset time and no forecast, until the next reading. This is what the `/usage` run gives between two 5-hour windows: a `session` row with 0% and no `resets_at`. So it is not "no limit". At the reset time, the new value goes out as a live event, so the 5-hour Module and the Stats summary change at once.
- **The usage record keeps every reading** ([Usage record](#usage-record)).

| The `/usage` run | Rule |
|---|---|
| Login | The saved login. The Harness never touches the token. The clean environment of [Engine](architecture.md#engine) applies. |
| Transcript | `persistSession: false`: the run writes no transcript. |
| Folder | An empty folder, `tmp\usage\` in the data folder, never the data folder itself, because that folder holds the token file. It is no Project and has no project settings, so the folder trust question of Engine start never applies to the run ([Engine](architecture.md#engine)). |
| Settings, hooks, MCP servers | None. So the run plays no sounds and starts no extra processes. |
| Process | An Engine that the Session host starts, as it starts every Engine ([Session host](architecture.md#session-host)). It is not a Session, and it ends after its reply. |
| Refused | If Anthropic refuses a request, the last reading stays, with its "as of" time. |
| Inbox | The run makes no Inbox events. |
| SDK | `usage_report` needs Agent SDK 0.3.273 or later. |

- **Never:** the Harness never calls `/api/oauth/usage`, because it needs the OAuth token. It never calls `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET()` on an Engine that stays open, because the SDK says not to rely on it yet.

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 3, [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 8, [#21](https://github.com/HaroldasKogstas/Harness/issues/21) point 4, [#32](https://github.com/HaroldasKogstas/Harness/issues/32) point 10, [ADR 0008](../../adr/0008-tray-and-lifecycle.md), [ADR 0011](../../adr/0011-alerts-without-hooks.md).

### Burn forecast

- **Pace** = the percent used ÷ the time since the Limit window started. The Limit window starts 5 hours (the 5-hour limit) or 7 days (a weekly limit) before the reset time.
- **Forecast** = the percent at the reset time at that pace. Above 100%, the forecast shows the time when you reach the Limit.
- **Never in the past:** a forecast never shows a time in the past. When the time of an old reading has passed, the Limit shows no forecast until the next reading. A Limit at 100% has no forecast: it shows "Limit reached" with its reset time.
- **Too early:** a Limit has no forecast in the first 30 minutes of a 5-hour window and in the first 12 hours of a weekly window. Reason: on real data, a 5-hour window forecast 129% at minute 7, and then its peak was 43%.
- Each Limit has its own forecast. The usage credits have no forecast.
- The hover of the 5-hour and Weekly Modules shows the "as of" time, the reset time, and the forecast. The Inbox lists a Limit forecast event when a forecast goes over 100% for the first time in a Limit window ([Inbox events](inbox.md#inbox-events)).

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 4, [#20](https://github.com/HaroldasKogstas/Harness/issues/20) point 8, [#21](https://github.com/HaroldasKogstas/Harness/issues/21) point 6.

### Limit hits

- **A Limit hit** is a Turn that a Limit stopped:
  - in a Harness Session, a `rate_limit_event` with `status: "rejected"` and a `rateLimitType` or a `resetsAt`. One with neither comes when the API takes no more requests for a moment (a 429 with no limit headers): that is an API error with "Try again", not a Limit hit;
  - in a CLI or app Session, an API error line (`isApiErrorMessage: true`) with `quotaLimits`: `status: "rejected"`, `rateLimitType`, and `resetsAt`.
- The usage record counts each hit for the "API errors and Limit hits" stat. The Inbox makes one Limit reached event for each Limit and Limit window, with the Sessions that it stopped ([Inbox events](inbox.md#inbox-events)).
- As in Claude Code, a Harness Session that a Limit stopped continues by itself at the reset, and its Queue goes out then ([Prompt box](session-view.md#prompt-box)).
- **The Session goes on:** the wait of a Limit hit ends before the reset when the Session goes on after the hit: when a reply of the main thread comes from a model, when a Turn with an answer ends with no Limit error, or when the model of the Session changes to a model other than the model of the Turn that hit the Limit, by the model chip, by `/model <model>`, or by another path. A Turn that the same Limit stops again keeps the wait, and so does a Turn with no answer of a model, such as a Turn that starts for the report of a Subagent that the Limit stopped too. These Turns make no Alert. A model change needs no Prompt. A change back to the same model keeps the wait. The engine server compares the plain model IDs (with no `[1m]` and no date, and an alias resolved by the model list). After a restart, the model of the hit is the model of the last reply of the main thread before the hit, from the usage record. Then the Queue goes out by the Queue rules, after the Turn that runs, and the Session does not continue at the reset. So a hit of a model Limit, such as "Weekly limit, Fable", ends when you change to another model. If the new model also hits a Limit, the wait comes again by the normal rule. A hit of the shared weekly limit or the 5-hour limit does not end by a model change, because each model gets the same Limit error. A report of the same hit that comes later, such as the API error line of the transcript, does not start the wait again; a new hit does. At the start, the engine server does not start the wait again for a recorded hit when the usage record has a reply of the main thread of that Session after the hit. User feedback, 2026-12-09: a Session that went on with Opus after a Fable limit hit showed the Limit notice again after a restart of the engine server, and its Queue waited 3 days for the reset of the Fable limit.
- **Checked on 2026-11-01:** `sdk.d.ts` of SDK 0.3.316 has no option or message for the quota auto-resume of Claude Code (only the CLI binary names it). So the engine server continues the Session: at the reset time of the newest reading of that Limit, it sends one Prompt, "Continue from where you left off." (the text that Claude Code uses), unless a Prompt came first. A CLI or app Session never continues by itself. The wait survives a Quit and a Full restart: at the start, the engine server reads the recorded Limit hits again, and at the reset it starts an Engine for the Session, through the open-elsewhere guard. A Session whose Engine you stopped before the reset, for example with `/stop` or a Delete, gets nothing. When the Limit still stops the Session after its reset time, the next try comes one minute later, and the notice shows that time.
- **Keep going:** a Session with the Keep going switch gets a keep-going Prompt after its idle time, also when no Limit stopped it. That Prompt waits while the 5-hour or weekly limit is at 95 % or more, until 1 minute after its reset ([Keep going](session-view.md#keep-going)).
- **Count:** the usage record keeps one hit for each Session, Limit, and reset time, from an API error line with `quotaLimits` or a rejected `rate_limit_event`, so a hit that both report counts once.
- **Rate-limit options:** the Limit notice in the chat of a stopped Harness Session offers Wait and a link to the usage page of claude.ai ([Chat view](session-view.md#chat-view)). The Harness has no purchase or upgrade action.

Sources: [#21](https://github.com/HaroldasKogstas/Harness/issues/21) point 10 and comment of 2026-10-30, [#17](https://github.com/HaroldasKogstas/Harness/issues/17) point 28, [v1 cut](../../v1-cut.md) group 27.

## Later seams

| Later item | What v1 keeps |
|---|---|
| Command palette | The one search call serves it. Ctrl+Q stays free for it. |
| @ Session mentions, and context from another Session | The same search call finds the Session. |
| Harness MCP server | An MCP route on the engine server ([ADR 0003](../../adr/0003-harness-stack.md)) calls the same search call and reads the usage record. |
| Other devices (item 16) | The phone and other PCs use the same search call, through the second listener of [ADR 0003](../../adr/0003-harness-stack.md). |
| "This PC / All my PCs" switch for Usage and Cost (item 16) | Each record row stores its PC. claude.ai and the phone app give no token counts on Pro or Max, so they stay out. |
| Usage per skill, Subagent, and MCP server | Each reply row keeps its Subagent file, its agent type, and the names of its tool calls, MCP tools by full name. |

Sources: [#19](https://github.com/HaroldasKogstas/Harness/issues/19) point 29, [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 13, [#32](https://github.com/HaroldasKogstas/Harness/issues/32) point 12, [v1 cut](../../v1-cut.md).

## Check before coding

| Fact to check | If it fails |
|---|---|
| Whether the `/usage` run costs tokens: the docs say that `/usage` "may generate requests". | If a run costs tokens, the 5-minute timer does not ship. The readings come from `rate_limit_event` and from one `/usage` run when the window shows and the newest reading is more than 30 minutes old. |
| The exact SDK types of `usage_report`: the `kind` values of `limits[]`, the scale of `percent`, and where the usage-credit spend is. The `/api/oauth/usage` reply that ccstatusline reads has the kinds `session`, `weekly_all`, and `weekly_scoped`, and `extra_usage`. Map them to the Limits of [Kinds](#kinds), and check the meaning of `seven_day_overage_included` and `overage`. Checked on 2026-11-28: `seven_day_overage_included` is the Fable weekly limit (see [Kinds](#kinds)). `overage` is the usage-credit spend. | A kind that does not map shows under its own name. |
| How often `rate_limit_event` comes, whether it always has `utilization`, and its scale (0 to 1, or a percent) | The 5-minute `/usage` run keeps the readings fresh. |
| Whether `forkSession()` keeps `message.id` on the copied replies | The usage record skips the copied part of each Harness Fork, up to the last copied message of its Fork link. |
| Turns of app and `sdk-ts` transcripts that end with no `end_turn` or `stop_sequence` reply: a stop with Esc, an API error, or a cut-off | The Turn ends at its last line before the next Prompt. |
| Whether the Engine itself waits for the reset and continues a Harness Session that a Limit stopped. The hook types include `quota_auto_resume_*`. | The engine server continues the Session at the reset time of the newest reading. |
| `claude --desktop --resume <id>` on a Harness (`sdk-ts`) Session and on an imported Session, and the `--desktop` flag of the Engine's `claude.exe`. A test writes app data, so run it only with the user. | The menu item shows the error. The Harness never writes the app store instead. |
| FTS5 with the trigram tokenizer in `node:sqlite` on Node 26. It passed on Node 24.12.0 (SQLite 3.50.4) and Bun 1.3.13 (SQLite 3.51.2). | The index file alone uses a maintained SQLite package for Node that bundles its own SQLite with FTS5, such as `better-sqlite3`. The side store stays on `node:sqlite` ([Check before coding](architecture.md#check-before-coding)). |
| The build time and the cost of each new line on Node 26. The numbers come from Python with SQLite 3.50.4, with a warm OS cache and no parse in the loop. The cold-cache query time is not measured. | The build runs in the background, and search works on the built part. |
| The `snippet()` time on the largest index rows after the cut and the split | Make the split size smaller. |
| The format of `plan-usage-history.json`, which has no docs | The Limit history starts empty. |
| The prices: fill each row from the pricing page, with the fast mode prices and any price that changes with the prompt size. Check each row against Claude Code's `cost-state` lines. | A model with no row shows its tokens and "no price". |

Sources: [#22](https://github.com/HaroldasKogstas/Harness/issues/22) point 3, [#20](https://github.com/HaroldasKogstas/Harness/issues/20) check list and comment of 2026-10-30, [#18](https://github.com/HaroldasKogstas/Harness/issues/18) "Not tested", [#19](https://github.com/HaroldasKogstas/Harness/issues/19) point 21, [#21](https://github.com/HaroldasKogstas/Harness/issues/21) comment of 2026-10-30, [#23](https://github.com/HaroldasKogstas/Harness/issues/23) "Not tested", [ADR 0003](../../adr/0003-harness-stack.md) "Not tested", [ADR 0004](../../adr/0004-forks-and-rewinds.md), [search-index research](https://github.com/HaroldasKogstas/Harness/blob/research/search-index/docs/research/search-index.md) "What I could not measure", [live-state research](https://github.com/HaroldasKogstas/Harness/blob/research/live-state/docs/research/live-state.md) section 5.
