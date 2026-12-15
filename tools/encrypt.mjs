#!/usr/bin/env node
// Encrypts a text into a password-protected page under docs/z/ and rebuilds
// the hidden list docs/z/index.html. Plaintext and password never touch the repo.
//
//   node tools/encrypt.mjs add <file> [--title "Naslov"] [--date 2026-12-16] [--html] [--unlisted]
//   node tools/encrypt.mjs index          # rebuild the list only
//
// The list (docs/z/index.html) is public: it shows each page's title and date
// as links. Each page's content is encrypted, every page with its own password.
// --unlisted keeps a page off the list (reachable only by its link). Title, date
// and listing live in the page's plain <script id="meta"> JSON: edit it there
// and run `index` to change them.
//
// <file>: the text to encrypt (use - for stdin). Without --title, its first line
// is the title and the rest is the body. A .html file (or --html) is rich content:
// formatting, <style>, <script>, and local images/audio/video referenced by
// relative path, which get embedded into the encrypted data. Password: ENC_PASSWORD env var, or
// typed at a hidden prompt (asked twice).
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { randomBytes, webcrypto } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ITER = 600000;
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "docs", "z");
const { subtle } = webcrypto;

async function encrypt(obj, password) {
  const salt = randomBytes(16), iv = randomBytes(12);
  const base = await subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITER },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const ct = await subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  const b = (u) => Buffer.from(u).toString("base64");
  return { v: 1, iter: ITER, salt: b(salt), iv: b(iv), ct: b(ct) };
}

function askHidden(question) {
  return new Promise((resolve) => {
    const { stdin, stderr } = process;
    stderr.write(question);
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding("utf8");
    let s = "";
    const onData = (ch) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n") { stdin.setRawMode(false); stdin.pause(); stdin.off("data", onData); stderr.write("\n"); return resolve(s); }
        if (c === "\u0003") process.exit(130);
        if (c === "\u007f") s = s.slice(0, -1); else s += c;
      }
    };
    stdin.on("data", onData);
  });
}

async function getPassword() {
  if (process.env.ENC_PASSWORD) return process.env.ENC_PASSWORD;
  if (!process.stdin.isTTY) throw new Error("set ENC_PASSWORD when stdin is not a terminal");
  const a = await askHidden("Lozinka: "), b = await askHidden("Ponovo: ");
  if (a !== b) throw new Error("passwords differ");
  if (!a) throw new Error("empty password");
  return a;
}

// Replace local src="..." / url(...) references (images, audio, video) with
// data: URIs, so they end up inside the ciphertext instead of as public files.
const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  svg: "image/svg+xml", avif: "image/avif", mp3: "audio/mpeg", ogg: "audio/ogg", mp4: "video/mp4", webm: "video/webm" };
function inlineAssets(html, baseDir) {
  const toData = (ref) => {
    if (/^(data:|https?:|\/\/|#)/i.test(ref)) return ref;
    const mime = MIME[path.extname(ref).slice(1).toLowerCase()];
    if (!mime) return ref;
    return `data:${mime};base64,${readFileSync(path.resolve(baseDir, decodeURIComponent(ref))).toString("base64")}`;
  };
  return html
    .replace(/(\ssrc\s*=\s*)(["'])(.*?)\2/gi, (_, a, q, ref) => a + q + toData(ref) + q)
    .replace(/url\(\s*(["']?)(.*?)\1\s*\)/gi, (_, q, ref) => `url(${q}${toData(ref)}${q})`);
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const jsonInScript = (o) => JSON.stringify(o).replace(/</g, "\\u003c");

function shell(head, body, form = true) {
  return `---
layout: null
sitemap: false
---
<!doctype html>
<html lang="sr-Latn">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive">
<meta name="referrer" content="no-referrer">
<title>🔒 — dasatomic</title>
<link rel="stylesheet" href="/z/z.css">
${head}<script src="/z/crypt.js" defer></script>
</head>
<body>
<div class="wrap">
${body}
${form ? `<form id="unlock" autocomplete="off"><input type="password" placeholder="Lozinka" aria-label="Lozinka" autofocus><button>Otključaj</button></form>
<div id="msg" role="status"></div>
<button id="lock" hidden>Zaključaj</button>
` : ""}</div>
</body>
</html>
`;
}

function pageHtml(meta, blob) {
  const gib = blob.ct.slice(0, 1280).match(/.{1,64}/g).join(" "); // a sample: JS turns it into runes
  return shell(
    `<script type="application/json" id="payload">${jsonInScript(blob)}</script>
<script type="application/json" id="meta">${jsonInScript(meta)}</script>
`,
    `<a class="home" href="/z/">← zapisi</a>
<div id="cipher"><div class="gib">${esc(gib)}</div></div>
<article id="plain" hidden></article>`);
}

function readEntries() {
  return readdirSync(DIR).filter((f) => /^[0-9a-f]{12}\.html$/.test(f)).map((f) => {
    const m = readFileSync(path.join(DIR, f), "utf8").match(/<script type="application\/json" id="meta">(.*?)<\/script>/);
    if (!m) { console.error(`skipping ${f}: no meta`); return null; }
    return { file: f, ...JSON.parse(m[1]) };
  }).filter(Boolean).sort((a, b) => b.n - a.n);
}

function writeIndex() {
  const items = readEntries().filter((e) => e.listed !== false).map(({ file, title, date }) =>
    `<li><a href="/z/${file.replace(/\.html$/, "")}"><span class="t">${esc(title)}</span><span class="d">${esc(date || "")}</span></a></li>`
  ).join("\n");
  writeFileSync(path.join(DIR, "index.html"),
    shell("", `<a class="home" href="/">dasatomic</a>\n<h1 class="list-title">Zapisi</h1>\n<ul>\n${items}\n</ul>`, false)
      .replace("<title>🔒 — dasatomic</title>", "<title>Zapisi — dasatomic</title>"));
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  mkdirSync(DIR, { recursive: true });
  if (cmd === "index") { writeIndex(); return; }
  if (cmd !== "add" || !rest.length) {
    console.error("usage: node tools/encrypt.mjs add <file|-> [--title T] [--date YYYY-MM-DD] [--html] [--unlisted]\n       node tools/encrypt.mjs index");
    process.exit(2);
  }
  const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : undefined; };
  const file = rest[0];
  let text = readFileSync(file === "-" ? 0 : file, "utf8").replace(/\r\n/g, "\n").trim();
  let title = opt("--title");
  if (!title) { const i = text.indexOf("\n"); title = i < 0 ? text : text.slice(0, i); text = i < 0 ? "" : text.slice(i + 1).trim(); }
  const date = opt("--date") || new Date().toLocaleDateString("sv-SE"); // local YYYY-MM-DD
  const html = rest.includes("--html") || /\.html?$/i.test(file);
  if (html) text = inlineAssets(text, file === "-" ? process.cwd() : path.dirname(path.resolve(file)));
  const password = await getPassword();

  const n = readEntries().reduce((m, e) => Math.max(m, e.n), 0) + 1;
  const id = randomBytes(6).toString("hex");
  const blob = await encrypt({ t: title, d: date, b: text, f: html ? "html" : "text" }, password);
  const meta = { n, title, date, listed: !rest.includes("--unlisted") };
  writeFileSync(path.join(DIR, `${id}.html`), pageHtml(meta, blob));
  writeIndex();
  console.log(`docs/z/${id}.html  ->  https://dasatomic.com/z/${id}`);
}

main().catch((e) => { console.error("error:", e.message); process.exit(1); });
