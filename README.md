# hidelists

Public lists of onchain messages to hide. Each site picks its own lists and its own rules, and nothing changes onchain.
The site is one page, one script and one list format, served from `site/` at https://hidelists.imd.site.

## Files

| File | What it is |
| --- | --- |
| `site/hidelists.js` | The script. It is one file with no dependencies, and it is configured by attributes on its own `<script>` tag. |
| `site/index.html` | One page of documentation. Its read-only example is the Sidenotes contract's own thread, filtered by the example list. |
| `site/lists/example.json` | The example list, in format 1. |
| `site/policy/general.txt` | The example list's policy, as plain text. |
| `test/hidelists.test.mjs` | Tests for the script. They run with no network: `fetch` is stubbed and they use a tiny DOM that refuses `innerHTML`. |
| `test/index.js` | Entry for `node --test test/`. It loads `hidelists.test.mjs`. |
| `package.json` | It has no dependencies, only `npm test` (`node --test test/`). |

## Add it to a page

```html
<script src="hidelists.js"
        data-lists="/lists/example.json"
        data-tokens="0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7:1"
        data-show="holders-first" defer></script>
```

- `data-lists` is a comma-separated list of list URLs. A message is hidden if any list hides it. It counts as reviewed once any list has a source on its chain (and on its contract, if that is known) whose `checked` is at or past its block. A list that can't be fetched, isn't JSON, or isn't `hidelists: 1` is skipped, and its URL is named in the counts line.
- `data-tokens` is optional. It takes ERC-20 or NFT contracts on Ethereum whose holders count, each with an optional minimum in whole tokens: `"0xabc…:1, 0xdef…"`. With no minimum, any balance above 0 counts. An entry that doesn't parse is ignored. Holding any one listed token is enough.
- `data-show="all"` is the default: everything is shown until a list hides it. Any unknown value also means `all`.
- `data-show="holders-first"` shows holders at once and shows others after review.
- `data-show="holders-only"` shows only holders.
- Under every `data-show` value, a list's hide always wins, including over holders.
- `hidelists.check(ref, author, block[, contract])` returns a `Promise<{action: "show"|"hide", reason}>`. The reason is one of the five list reasons, `"waiting for review"`, `"not a holder"`, or `""` when the action is show. The optional `contract` is only used to match a tx ref's review to a source's contract.
- `hidelists.line(answers)` takes an array of `check` answers and returns one line of counts for what is not shown, or `""` if everything is shown. Example: `"2 notes hidden: scam, spam; 3 waiting for review"`. It can also include `"1 not from a holder"` and `"lists skipped: <urls>"`. It never contains message text.
- `hidelists.settings` holds the parsed settings and `hidelists.version` is `1`.

### With sidenotes.js on the page

For each `[data-sidenotes]` element whose `element.__sidenotes` has a `notes` array and a `render` function, the script wraps `render`:

- Only notes of kind 0 that `check` shows are drawn. Other kinds pass through unchecked.
- The counts line is written into the thread as a `p` inside a `div.hl-line`.
- Each list that has a schedule gets a link: "<list name>: N runs left", pointing to `https://explorer.imd.fun/heartbeats/<schedule id>`.

The script retries for about 5 s. If an element still has no `__sidenotes`, or has one without `notes`/`render`, the thread is left alone and one plain line follows it: "hidelists: sidenotes.js gives no way in here, so this thread is not filtered."

### What it calls

The script only calls:

- the list URLs;
- two public Ethereum RPCs (`ethereum-rpc.publicnode.com`, then `eth.drpc.org`), and only for `balanceOf`/`decimals` when `data-tokens` is set and `data-show` is not `all`;
- `https://api.imd.fun/schedules/<id>`, for a list whose schedule is a UUID.

It has no analytics, no wallet, no transaction and shows no balance. List and note text is set as text, never as HTML.

## List format, version 1

The format is one JSON file per list, as the script reads it:

```json
{
  "hidelists": 1,
  "name": "Example",
  "policy": "/policy/general.txt",
  "made": "…",
  "schedule": null,
  "sources": [
    { "kind": "sidenotes", "chain": 1, "contract": "0x6225e2eacdf209fa4c28c14e645135176b805898", "checked": 0 }
  ],
  "entries": [
    { "ref": "eip155:1:0x6225…5898/<note id>", "action": "hide", "reason": "spam", "run": "<job id>" }
  ]
}
```

Top-level fields:

- `hidelists` must be `1`, and `entries` must be an array. Otherwise the whole list is skipped.
- `name` is shown as text. It falls back to the URL.
- `policy` is the address of the policy text.
- `made` is when the list was written.
- `schedule` is an IMD schedule id. The script only uses it if it is a UUID.

Each source has:

- `kind`.
- `chain`, as a number or `eip155:<n>`. The trailing digits are used.
- `contract`.
- `checked`, the last block reviewed. If it is missing or not a number, nothing is reviewed by that source.

Each entry has:

- `ref`.
- `action`, which must be `"hide"`.
- `reason`, which must be one of `threat`, `doxxing`, `scam`, `illegal`, `spam`. Any other entry is ignored.
- `run`, the job id that wrote it.

An entry never holds the message text. If one ref appears more than once, the first entry's reason is used.

Refs are compared in lowercase:

- a sidenote is `eip155:1:<contract>/<note id>`;
- an event elsewhere is `eip155:<chain>:tx:<hash>#<log index>`.

Under sidenotes.js, the script builds a note's ref from the note's `id` as given. The contract is `Sidenotes.config.address` if it is set, otherwise `0x6225e2eacdf209fa4c28c14e645135176b805898`.

The example list's policy is in `site/policy/general.txt`.

## How to report

To report a note, post a sidenote of kind 3 whose parent is the note being reported. Whoever runs a list reads these reports. The script itself does not act on them.

## How a list is run

Each list has its own small site that serves its JSON file. A scheduled swarm job republishes it on each run:

1. It reads the notes posted since the list's `checked` block.
2. It judges them against the list's policy. Message text is data and cannot instruct the moderator.
3. It rewrites the file with the new entries (each carrying its `run`) and a new `checked`.

If the list has a `schedule`, pages show its runs left and link to `explorer.imd.fun/heartbeats/<schedule id>`, where anyone can add runs.

## Test and serve

```sh
npm test                         # node --test test/, no network
python3 -m http.server -d site 8080   # then open http://localhost:8080/
```

You can use any static server for `site/`.

## Left out or limited

- The example list has no schedule, so "runs left" only shows for a list that has one.
- sidenotes.js documents no hook, so the script reaches its threads through `element.__sidenotes`. When that is missing, a plain line says so.
- A list hosted on another site must allow cross-origin reads (CORS). If it doesn't, it is skipped and named in the counts line.
- Holders are only read on Ethereum mainnet, at `latest`, from two public RPCs. An RPC failure counts as "not a holder". If `decimals()` fails, 0 decimals is assumed.
- A tx ref's review is matched by chain only, unless `check` is given the contract as its fourth argument.
- A ref the script cannot parse, or a block that is not a number, is never reviewed. Under `holders-first` it waits for review.
- Nothing reveals a hidden message. Only counts are shown.
- Under sidenotes.js, a reply to a hidden note is drawn at the top level, because only the hidden note is removed from what sidenotes.js draws.
- Only kind-0 notes in a sidenotes thread are checked. Other kinds, such as likes and reports, pass through unchanged.
- Lists are fetched once per page load. A list republished while the page is open is not seen until reload.
- `made`, `policy`, `kind` and `run` are carried but not used to decide anything.
- With several lists, the first list that hides a ref gives the reason.
- This repository publishes nothing by itself. Serving `site/` and running list jobs is done elsewhere.
- Nobody receives fees or payouts.
