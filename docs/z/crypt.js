// Decrypts password-protected pages in /z/.
// Format (v1): PBKDF2-SHA256 (iter) -> AES-256-GCM. salt/iv/ct are base64.
// Nothing readable is in the HTML; text only appears after the right password.
(function () {
  "use strict";
  var KEY = "z-pass"; // sessionStorage: survives navigation in this tab only

  function b64(s) {
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function decrypt(blob, password) {
    var base = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
    var key = await crypto.subtle.deriveKey(
      { name: "PBKDF2", hash: "SHA-256", salt: b64(blob.salt), iterations: blob.iter },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    var pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(blob.iv) }, key, b64(blob.ct));
    return JSON.parse(new TextDecoder().decode(pt)); // throws on wrong password (GCM tag)
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function renderBody(target, data) {
    target.textContent = "";
    if (data.f === "html") { // author-written HTML: images arrive as data: URIs
      target.innerHTML = data.b;
      // innerHTML does not run <script>; re-create them in order so they execute
      target.querySelectorAll("script").forEach(function (old) {
        var s = document.createElement("script");
        for (var i = 0; i < old.attributes.length; i++) s.setAttribute(old.attributes[i].name, old.attributes[i].value);
        s.textContent = old.textContent;
        old.replaceWith(s);
      });
      return;
    }
    String(data.b).split(/\n\s*\n/).forEach(function (para) {
      var p = el("p");
      para.split("\n").forEach(function (line, i) {
        if (i) p.appendChild(document.createElement("br"));
        p.appendChild(document.createTextNode(line));
      });
      target.appendChild(p);
    });
  }

  // ---- single page ----
  async function unlockPage(password) {
    var blob = JSON.parse(document.getElementById("payload").textContent);
    var data = await decrypt(blob, password);
    document.title = data.t + " — dasatomic";
    var out = document.getElementById("plain");
    out.textContent = "";
    out.appendChild(el("h1", null, data.t));
    if (data.d) out.appendChild(el("div", "date", data.d));
    var body = el("div", "body");
    renderBody(body, data);
    out.appendChild(body);
    document.getElementById("cipher").hidden = true;
    out.hidden = false;
  }

  // ---- list page ----
  async function unlockList(password) {
    var items = document.querySelectorAll("[data-blob]");
    var opened = 0;
    for (var i = 0; i < items.length; i++) {
      var a = items[i];
      try {
        var data = await decrypt(JSON.parse(a.getAttribute("data-blob")), password);
        a.querySelector(".t").textContent = data.t;
        a.querySelector(".d").textContent = data.d || "";
        a.classList.add("open");
        opened++;
      } catch (e) { /* entry under another password: stays gibberish */ }
    }
    if (!opened) throw new Error("no entry opened");
  }

  async function attempt(password, quiet) {
    var form = document.getElementById("unlock");
    var msg = document.getElementById("msg");
    var btn = form.querySelector("button");
    btn.disabled = true;
    msg.textContent = quiet ? "" : "Dešifrujem…";
    try {
      if (document.getElementById("payload")) await unlockPage(password);
      else await unlockList(password);
      sessionStorage.setItem(KEY, password);
      form.hidden = true;
      document.getElementById("lock").hidden = false;
      msg.textContent = "";
    } catch (e) {
      // saved password belongs to another message: keep it for the list, ask for this one
      msg.textContent = quiet ? "" : "Pogrešna lozinka.";
    } finally {
      btn.disabled = false;
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    var form = document.getElementById("unlock");
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var input = form.querySelector("input");
      attempt(input.value, false).then(function () { input.value = ""; });
    });
    document.getElementById("lock").addEventListener("click", function () {
      sessionStorage.removeItem(KEY);
      location.reload();
    });
    var saved = sessionStorage.getItem(KEY);
    if (saved) attempt(saved, true);
  });
})();
