// Tests for site/hidelists.js. Run: npm test (node --test test/). No network: fetch is stubbed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SRC = readFileSync(new URL("../site/hidelists.js", import.meta.url), "utf8");
const SN = "0x6225e2eacdf209fa4c28c14e645135176b805898";
const TOKEN = "0xd34a99bc0f67ae1bbd63c660e6d0b0dd03e263b7";
const HOLDER = "0x" + "a".repeat(40);
const OTHER = "0x" + "b".repeat(40);
const SCHED = "123e4567-e89b-12d3-a456-426614174000";
const ID = (n) => "0x" + n.toString(16).padStart(64, "0");
const noteRef = (n) => `eip155:1:${SN}/${ID(n)}`;
const TXREF = "eip155:8453:tx:0x" + "c".repeat(64) + "#3";

// ---- a tiny DOM: enough for the script, and innerHTML is refused ----
class Node {
  constructor(tag, doc) { this.tagName = tag; this.ownerDocument = doc; this.childNodes = []; this.parentNode = null; this.attrs = {}; this._text = ""; this.className = ""; }
  get nextSibling() { const p = this.parentNode; if (!p) return null; return p.childNodes[p.childNodes.indexOf(this) + 1] || null; }
  get isConnected() { return true; }
  appendChild(c) { return this.insertBefore(c, null); }
  insertBefore(c, ref) {
    if (c.parentNode) c.parentNode.childNodes.splice(c.parentNode.childNodes.indexOf(c), 1);
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i < 0) this.childNodes.push(c); else this.childNodes.splice(i, 0, c);
    c.parentNode = this; return c;
  }
  get textContent() { return this.tagName === "#text" ? this._text : this._text + this.childNodes.map((c) => c.textContent).join(""); }
  set textContent(v) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; this._text = String(v); }
  set innerHTML(v) { throw new Error("innerHTML used"); }
  get innerHTML() { throw new Error("innerHTML read"); }
  insertAdjacentHTML() { throw new Error("insertAdjacentHTML used"); }
  getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; }
  setAttribute(n, v) { this.attrs[n] = String(v); }
  all() { return this.childNodes.flatMap((c) => [c, ...c.all()]); }
}
function makeDoc(scriptAttrs) {
  const doc = { readyState: "complete" };
  doc.createElement = (t) => new Node(t, doc);
  doc.createTextNode = (t) => { const n = new Node("#text", doc); n._text = String(t); return n; };
  doc.body = new Node("body", doc);
  const s = new Node("script", doc); Object.assign(s.attrs, scriptAttrs);
  doc.currentScript = s;
  doc.querySelectorAll = (sel) => (sel === "[data-sidenotes]" ? doc.body.all().filter((n) => n.attrs["data-sidenotes"] != null) : []);
  doc.addEventListener = () => {};
  return doc;
}

// ---- fetch stub: lists by URL, eth_call by data, schedules ----
function makeFetch({ files = {}, balances = {}, decimals = {}, runs = {} }) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    calls.push(url);
    const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => (typeof body === "string" ? JSON.parse(body) : body) });
    if (url in files) return files[url] === 404 ? json({}, 404) : json(files[url]);
    if (url.startsWith("https://api.imd.fun/schedules/")) {
      const id = url.split("/").pop();
      return id in runs ? json({ id, runs: { remaining: runs[id] } }) : json({}, 404);
    }
    if (url === "https://ethereum-rpc.publicnode.com" || url === "https://eth.drpc.org") {
      const { params } = JSON.parse(opts.body);
      const { to, data } = params[0];
      if (data === "0x313ce567") return to in decimals ? json({ result: "0x" + decimals[to].toString(16).padStart(64, "0") }) : json({ error: { message: "revert" } });
      const who = "0x" + data.slice(-40);
      const bal = (balances[to] || {})[who] || 0n;
      return json({ result: "0x" + bal.toString(16).padStart(64, "0") });
    }
    throw new Error("unexpected fetch " + url);
  };
  return { fetch, calls };
}
function load(scriptAttrs, net) {
  const doc = makeDoc(scriptAttrs);
  const stub = makeFetch(net || {});
  const ctx = { fetch: stub.fetch, document: doc, setTimeout, BigInt, Promise, console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return { hl: ctx.hidelists, doc, ctx, calls: stub.calls };
}
const plain = (o) => JSON.parse(JSON.stringify(o));
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

const LIST = {
  hidelists: 1, name: "Example", policy: "/policy/general.txt", made: "2026-12-15", schedule: null,
  sources: [{ kind: "sidenotes", chain: 1, contract: SN, checked: 100 }, { kind: "events", chain: 8453, contract: "0x" + "d".repeat(40), checked: 500 }],
  entries: [
    { ref: noteRef(7).toUpperCase().replace("EIP155", "eip155"), action: "hide", reason: "spam", run: "r1" },
    { ref: noteRef(8), action: "hide", reason: "scam", run: "r1" },
    { ref: TXREF, action: "hide", reason: "threat", run: "r2" },
    { ref: noteRef(9), action: "hide", reason: "opinion", run: "r3" },
  ],
};

test("data-show all: shows until a list hides it; sidenote ref compared in lowercase", async () => {
  const { hl } = load({ "data-lists": "/a.json" }, { files: { "/a.json": LIST } });
  assert.equal(hl.settings.show, "all");
  assert.deepEqual(plain(await hl.check(noteRef(1), OTHER, 999999)), { action: "show", reason: "" });
  assert.deepEqual(plain(await hl.check(noteRef(7), OTHER, 1)), { action: "hide", reason: "spam" });
  assert.deepEqual(plain(await hl.check(noteRef(8).toUpperCase().replace("EIP155", "eip155"), OTHER, 1)), { action: "hide", reason: "scam" });
  // an entry with a reason outside the five is not a hide
  assert.equal((await hl.check(noteRef(9), OTHER, 1)).action, "show");
});

test("tx ref form: hidden by ref; reviewed by chain, or by chain and contract with a 4th argument", async () => {
  const { hl } = load({ "data-lists": "/a.json", "data-show": "holders-first" }, { files: { "/a.json": LIST } });
  assert.deepEqual(plain(await hl.check(TXREF, OTHER, 1)), { action: "hide", reason: "threat" });
  const other = "eip155:8453:tx:0x" + "e".repeat(64) + "#0";
  assert.equal((await hl.check(other, OTHER, 500)).action, "show");
  assert.deepEqual(plain(await hl.check(other, OTHER, 501)), { action: "hide", reason: "waiting for review" });
  assert.equal((await hl.check(other, OTHER, 400, "0x" + "d".repeat(40))).action, "show");
  assert.deepEqual(plain(await hl.check(other, OTHER, 400, "0x" + "f".repeat(40))), { action: "hide", reason: "waiting for review" });
  assert.deepEqual(plain(await hl.check("eip155:10:tx:0x" + "e".repeat(64) + "#0", OTHER, 1)), { action: "hide", reason: "waiting for review" });
});

test("data-show holders-first: holders at once, others after review, a list's hide wins", async () => {
  const net = { files: { "/a.json": LIST }, balances: { [TOKEN]: { [HOLDER]: 2n * 10n ** 18n, [OTHER]: 10n ** 17n } }, decimals: { [TOKEN]: 18 } };
  const { hl } = load({ "data-lists": "/a.json", "data-show": "holders-first", "data-tokens": TOKEN + ":1" }, net);
  assert.equal(hl.settings.tokens.length, 1);
  assert.equal((await hl.check(noteRef(1), HOLDER, 5000)).action, "show");
  assert.deepEqual(plain(await hl.check(noteRef(1), OTHER, 5000)), { action: "hide", reason: "waiting for review" }); // 0.1 < 1 token
  assert.equal((await hl.check(noteRef(1), OTHER, 100)).action, "show"); // checked >= block
  assert.deepEqual(plain(await hl.check(noteRef(7), HOLDER, 1)), { action: "hide", reason: "spam" });
});

test("data-show holders-only: only holders; no minimum means any balance; decimals 0 when it fails", async () => {
  const NFT = "0x" + "1".repeat(40);
  const net = { files: { "/a.json": LIST }, balances: { [NFT]: { [HOLDER]: 1n } } };
  const { hl } = load({ "data-lists": "/a.json", "data-show": "holders-only", "data-tokens": `${TOKEN}:1, ${NFT}` }, net);
  assert.equal((await hl.check(noteRef(1), HOLDER, 1)).action, "show");
  assert.deepEqual(plain(await hl.check(noteRef(1), OTHER, 1)), { action: "hide", reason: "not a holder" });
  assert.deepEqual(plain(await hl.check(noteRef(8), HOLDER, 1)), { action: "hide", reason: "scam" });
  const { hl: h2 } = load({ "data-show": "holders-only", "data-tokens": NFT + ":1" }, { balances: { [NFT]: { [HOLDER]: 1n } } });
  assert.equal((await h2.check(noteRef(1), HOLDER, 1)).action, "show"); // decimals reverts -> 0, 1 >= 1
  const { hl: h3 } = load({ "data-show": "nonsense" }, {});
  assert.equal(h3.settings.show, "all");
});

test("line: counts only, no text", async () => {
  const { hl } = load({ "data-lists": "/a.json" }, { files: { "/a.json": LIST } });
  await hl.check(noteRef(1), OTHER, 1);
  assert.equal(hl.line([]), "");
  assert.equal(hl.line([{ action: "show", reason: "" }]), "");
  assert.equal(hl.line([{ action: "hide", reason: "spam" }, { action: "hide", reason: "scam" }, ...Array(3).fill({ action: "hide", reason: "waiting for review" })]),
    "2 notes hidden: scam, spam; 3 waiting for review");
  assert.equal(hl.line([{ action: "hide", reason: "spam" }, { action: "hide", reason: "not a holder" }]), "1 note hidden: spam; 1 not from a holder");
});

test("a list that cannot be read or is not format 1 is skipped and named in the line", async () => {
  const files = { "/a.json": LIST, "/gone.json": 404, "/v2.json": { ...LIST, hidelists: 2 } };
  const { hl } = load({ "data-lists": "/gone.json, /a.json, /v2.json, /missing.json" }, { files });
  assert.deepEqual(plain(await hl.check(noteRef(7), OTHER, 1)), { action: "hide", reason: "spam" });
  assert.equal(hl.line([{ action: "hide", reason: "spam" }]), "1 note hidden: spam; lists skipped: /gone.json, /v2.json, /missing.json");
});

function fakeSidenotes(doc, notes) {
  const root = doc.createElement("div"); root.setAttribute("data-sidenotes", "hidelists");
  doc.body.appendChild(root);
  const t = {
    notes, renders: 0,
    head: root.appendChild(doc.createElement("p")),
    list: root.appendChild(doc.createElement("ol")),
    paging: root.appendChild(doc.createElement("div")),
    render() {
      this.renders++;
      this.list.textContent = "";
      this.notes.filter((n) => n.kind === 0).forEach((n) => { const li = doc.createElement("li"); li.textContent = n.text; this.list.appendChild(li); });
    },
  };
  root.__sidenotes = t;
  return { root, t };
}

test("wrapped thread: draws only shown notes, writes the counts line and runs left; HTML stays text", async () => {
  const list = { ...LIST, name: "<img src=x onerror=alert(1)>Mods", schedule: SCHED };
  const ctxNet = { files: { "/a.json": list }, runs: { [SCHED]: 42 } };
  const doc = makeDoc({ "data-lists": "/a.json", "data-show": "holders-first" });
  const notes = [
    { id: ID(1), kind: 0, author: OTHER, block: 50, text: "<b>reviewed</b>" },
    { id: ID(7), kind: 0, author: OTHER, block: 50, text: "spam text" },
    { id: ID(2), kind: 0, author: OTHER, block: 200, text: "too new" },
    { id: ID(3), kind: 1, author: OTHER, block: 50, parent: ID(1), text: "" },
  ];
  const { root, t } = fakeSidenotes(doc, notes);
  const stub = makeFetch(ctxNet);
  const ctx = { fetch: stub.fetch, document: doc, setTimeout, BigInt, Promise, console };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(SRC, ctx);
  await tick(60);
  assert.equal(t.notes.length, 4, "notes restored after render");
  const items = t.list.childNodes.map((li) => li.textContent);
  assert.deepEqual(items, ["<b>reviewed</b>"]);
  const box = root.childNodes.find((n) => n.className === "hl-line");
  assert.ok(box, "counts line under the thread");
  assert.equal(root.childNodes.indexOf(box), root.childNodes.indexOf(t.paging) - 1);
  assert.equal(box.childNodes[0].textContent, "1 note hidden: spam; 1 waiting for review");
  const a = box.all().find((n) => n.tagName === "a");
  assert.equal(a.textContent, "<img src=x onerror=alert(1)>Mods: 42 runs left");
  assert.equal(a.href, "https://explorer.imd.fun/heartbeats/" + SCHED);
  assert.ok(!doc.body.all().some((n) => n.tagName === "img"), "no element made from list text");
  // only the lists, the schedule status: no RPC needed without data-tokens
  assert.deepEqual([...new Set(stub.calls)].sort(), ["/a.json", "https://api.imd.fun/schedules/" + SCHED]);
  // a new note arriving is checked on the next render
  t.notes.push({ id: ID(4), kind: 0, author: OTHER, block: 90, text: "later" });
  t.render(); await tick(30);
  assert.deepEqual(t.list.childNodes.map((li) => li.textContent), ["<b>reviewed</b>", "later"]);
});

test("a schedule that is not a UUID is not called", async () => {
  const doc = makeDoc({ "data-lists": "/a.json" });
  const { root } = fakeSidenotes(doc, []);
  const stub = makeFetch({ files: { "/a.json": { ...LIST, schedule: "../../admin" } } });
  const ctx = { fetch: stub.fetch, document: doc, setTimeout, BigInt, Promise, console };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(SRC, ctx);
  await tick(40);
  assert.deepEqual(stub.calls, ["/a.json"]);
  assert.equal(root.childNodes.find((n) => n.className === "hl-line").all().filter((n) => n.tagName === "a").length, 0);
});

test("no way in: thread without __sidenotes.render is left alone and one plain line says so", async () => {
  const doc = makeDoc({ "data-lists": "/a.json" });
  const root = doc.createElement("div"); root.setAttribute("data-sidenotes", "x"); doc.body.appendChild(root);
  root.__sidenotes = { notes: [] }; // no render
  const ctx = { fetch: makeFetch({ files: { "/a.json": LIST } }).fetch, document: doc, setTimeout, BigInt, Promise, console };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(SRC, ctx);
  await tick(20);
  assert.equal(root.childNodes.length, 0);
  assert.equal(root.nextSibling.textContent, "hidelists: sidenotes.js gives no way in here, so this thread is not filtered.");
});
