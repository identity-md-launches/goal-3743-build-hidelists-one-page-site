import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)];

test("five documentation sections in order and IMD minimum of one", () => {
  const headings = [...html.matchAll(/<section>\s*<h2>(.*?)<\/h2>/g)];
  assert.deepEqual(headings.map(m => m[1]), [
    "Working example", "How to add it", "List format and policy",
    "How to report", "How to run a list"
  ]);
  assert.match(html, /data-tokens="0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7:1"/);
});

test("plain local script before the reader, no HTML injection or wallet calls", () => {
  assert.equal(scripts.length, 2);
  assert.equal(scripts[0][1].trim(), 'src="./hidelists.js" data-lists="lists/example.json"');
  assert.match(scripts[1][2], /hidelists\.check\(/);
  assert.doesNotMatch(html, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|window\.ethereum|\.request\s*\(|eth_requestAccounts|eth_send|personal_sign|wallet_/i);
});

test("only an author's own hide removes a note before filtering", async () => {
  const word = n => n.toString(16).padStart(64, "0");
  const target = "eip155:1:0x6225e2eacdf209fa4c28c14e645135176b805898";
  const string = s => {
    const bytes = Buffer.from(s);
    return word(bytes.length) + bytes.toString("hex").padEnd(Math.ceil(bytes.length / 32) * 64, "0");
  };
  function log(id, author, kind, parent, previous, text = "") {
    const head = [parent, kind, previous, 0, 0, id, 256, 256 + string(target).length / 2];
    return {
      topics: ["", "0x" + word(id), "0x" + word(author)],
      data: "0x" + head.map(word).join("") + string(target) + string(text),
      logIndex: id, blockNumber: id > 3 ? "0xb" : "0xa"
    };
  }
  const visible = "<b>hello 🌍</b>";
  const logs = {
    "0xb": [log(4, 1, 2, 1, 10), log(5, 2, 2, 2, 11), log(6, 1, 3, 2, 11)],
    "0xa": [log(1, 1, 0, 0, 0, "removed"), log(2, 1, 0, 0, 10, visible),
            log(3, 1, 0, 0, 10, "filtered")]
  };
  const notes = [];
  const nodes = { notes: { append: p => notes.push(p.textContent) }, counts: {}, policy: {} };
  const checked = [];
  const methods = [];
  await runInNewContext(scripts[1][2], {
    AbortSignal, TextDecoder,
    document: { getElementById: id => nodes[id], createElement: () => ({}) },
    async fetch(url, opts) {
      if (url === "policy/general.txt") return { ok: true, text: async () => "<i>policy</i>" };
      const { method, params } = JSON.parse(opts.body);
      methods.push(method);
      const result = method === "eth_call" ? "0x" + word(10) + word(11) : logs[params[0].fromBlock];
      return { ok: true, json: async () => ({ result }) };
    },
    hidelists: {
      async check(ref, author, block) {
        checked.push([ref, author, block]);
        return { action: ref.endsWith(word(3)) ? "hide" : "show" };
      },
      line: answers => answers.map(a => a.action).join(",")
    }
  });
  assert.deepEqual(methods, ["eth_call", "eth_getLogs", "eth_getLogs"]);
  assert.deepEqual(checked, [3, 2].map(id => [target + "/0x" + word(id), "0x" + word(1).slice(-40), 10]));
  assert.deepEqual(notes, [visible]);
  assert.equal(nodes.counts.textContent, "hide,show");
  assert.equal(nodes.policy.textContent, "<i>policy</i>");
});
