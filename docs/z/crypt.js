// Decrypts password-protected pages in /z/ and reveals them with an animation.
// Format (v1): PBKDF2-SHA256 (iter) -> AES-256-GCM. salt/iv/ct are base64.
// Nothing readable is in the HTML; text only appears after the right password.
(function () {
  "use strict";
  var KEY = "z-pass"; // sessionStorage: survives navigation in this tab only
  // Runic block U+16A0–U+16EA (Elder/Younger Futhark, Anglo-Saxon runes)
  var GLYPHS = Array.from({ length: 0x16EB - 0x16A0 }, function (_, i) { return String.fromCharCode(0x16A0 + i); });
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function glyph() { return GLYPHS[(Math.random() * GLYPHS.length) | 0]; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ---------- crypto ----------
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

  // ---------- starry sky ----------
  function sky() {
    var c = el("canvas"); c.id = "sky"; document.body.prepend(c);
    var x = c.getContext("2d"), stars = [], w, h;
    function size() {
      var d = devicePixelRatio || 1; w = innerWidth; h = innerHeight;
      c.width = w * d; c.height = h * d; x.setTransform(d, 0, 0, d, 0, 0);
    }
    size(); addEventListener("resize", size);
    for (var i = 0; i < 90; i++) stars.push({
      x: Math.random(), y: Math.random() * .7, r: rnd(.3, 1.1), p: rnd(0, 6.3), s: rnd(.15, .6)
    });
    function frame(t) {
      x.clearRect(0, 0, w, h);
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        x.globalAlpha = (.15 + .45 * Math.abs(Math.sin(s.p + t / 1000 * s.s))) * (1 - s.y);
        x.fillStyle = "#dfe8f5";
        x.beginPath();
        x.arc(s.x * w, s.y * h, s.r, 0, 6.283);
        x.fill();
      }
      if (!reduce) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ---------- flickering gibberish ----------
  function gibberish(container, n) {
    container.textContent = "";
    var spans = [], left = 0;
    for (var i = 0; i < n; i++) {
      if (left-- <= 0) { if (i) container.appendChild(document.createTextNode(" ")); left = (rnd(3, 10) | 0); }
      var s = el("span", "g", glyph());
      s.style.animationDelay = rnd(-4, 0).toFixed(2) + "s";
      container.appendChild(s); spans.push(s);
    }
    var timer = setInterval(function () {
      for (var k = 0; k < n / 60; k++) spans[(Math.random() * n) | 0].textContent = glyph();
    }, 160);
    return { spans: spans, stop: function () { clearInterval(timer); } };
  }

  // ---------- message body ----------
  function renderBody(target, data) {
    target.textContent = "";
    if (data.f === "html") { // author-written HTML: images arrive as data: URIs
      target.innerHTML = data.b;
      return function runScripts() { // innerHTML does not run <script>; re-create them in order
        target.querySelectorAll("script").forEach(function (old) {
          var s = document.createElement("script");
          for (var i = 0; i < old.attributes.length; i++) s.setAttribute(old.attributes[i].name, old.attributes[i].value);
          s.textContent = old.textContent;
          old.replaceWith(s);
        });
      };
    }
    String(data.b).split(/\n\s*\n/).forEach(function (para) {
      var p = el("p");
      para.split("\n").forEach(function (line, i) {
        if (i) p.appendChild(document.createElement("br"));
        p.appendChild(document.createTextNode(line));
      });
      target.appendChild(p);
    });
    return function () {};
  }

  // Wrap every visible character in its own span (words kept unbreakable);
  // restore() puts the original text nodes back afterwards.
  function splitChars(root) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentNode.nodeName;
        return p === "SCRIPT" || p === "STYLE" || !n.nodeValue.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [], chars = [], swaps = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      var zt = el("span", "zt");
      node.nodeValue.split(/(\s+)/).forEach(function (part) {
        if (!part) return;
        if (/^\s+$/.test(part)) { zt.appendChild(document.createTextNode(part)); return; }
        var w = el("span", "zw");
        Array.from(part).forEach(function (ch) { var s = el("span", "zc", ch); w.appendChild(s); chars.push(s); });
        zt.appendChild(w);
      });
      node.replaceWith(zt);
      swaps.push([zt, node]);
    });
    return { chars: chars, restore: function () { swaps.forEach(function (p) { p[0].replaceWith(p[1]); }); } };
  }

  // Letters start where the gibberish glyphs were, swirl around, and land in
  // place while cycling through random glyphs, then settle with a glow.
  function conjure(out, sources) {
    return new Promise(function (resolve) {
      // only letters on screen fly (the whole time window is theirs); the rest fade in
      var sp = splitChars(out), MAX = 1400, anim = [], rects = [], late = [];
      var all = sp.chars.map(function (c) { return c.getBoundingClientRect(); });
      sp.chars.forEach(function (c, i) {
        var r = all[i];
        if (anim.length < MAX && r.width && r.top < innerHeight + 40) { anim.push(c); rects.push(r); }
        else late.push(c);
      });
      late.forEach(function (c) { c.classList.add("late"); });
      var box = out.getBoundingClientRect();
      var cx = box.left + box.width / 2, cy = box.top + Math.min(box.height, innerHeight - box.top) / 2;
      var spread = 2200, start = performance.now(), items = [], lastEnd = 0;

      anim.forEach(function (c, i) {
        var r = rects[i];
        var src = sources.length ? sources[(Math.random() * sources.length) | 0] : { left: cx, top: cy };
        var ang = rnd(0, 6.283), rad = rnd(20, Math.min(160, box.width / 3));
        var dx = src.left - r.left, dy = src.top - r.top;
        // drift: partway from the rune toward its place, pushed gently off the straight line
        var mx = (dx * .45) + Math.cos(ang) * rad, my = (dy * .45) + Math.sin(ang) * rad * .5;
        var delay = (i / Math.max(1, anim.length)) * spread + rnd(0, 500), dur = rnd(2200, 3200);
        var o = el("i", null, glyph());
        c.classList.add("fly"); c.appendChild(o);
        c.animate([
          { transform: "translate(" + dx + "px," + dy + "px)", opacity: .9, offset: 0 },
          { transform: "translate(" + mx + "px," + my + "px) rotate(" + rnd(-25, 25) + "deg) scale(1.12)", opacity: 1, offset: .5 },
          { transform: "none", offset: 1 }
        ], { duration: dur, delay: delay, easing: "cubic-bezier(.4,0,.2,1)", fill: "backwards" });
        var end = start + delay + dur * .9;
        lastEnd = Math.max(lastEnd, end);
        items.push({ c: c, o: o, end: end, next: 0 });
      });

      setTimeout(function () { out.classList.add("media-in"); }, spread * .6);
      setTimeout(function () {
        late.forEach(function (c) { c.classList.add("late-in"); c.classList.remove("late"); });
      }, spread + 1500);

      function finish() {
        setTimeout(function () { sp.restore(); resolve(); }, late.length ? 2000 : 2400);
      }
      requestAnimationFrame(function loop(now) {
        var flying = 0;
        for (var k = 0; k < items.length; k++) {
          var it = items[k];
          if (!it.o) continue;
          if (now >= it.end) {
            it.o.remove(); it.o = null;
            it.c.classList.remove("fly"); it.c.classList.add("lit");
            continue;
          }
          flying++;
          if (now >= it.next) { it.o.textContent = glyph(); it.next = now + rnd(110, 240); }
        }
        if (flying) requestAnimationFrame(loop); else finish();
      });
    });
  }

  async function settleAssets(root) {
    var fonts = document.fonts ? Promise.all([
      document.fonts.load("700 1em Cinzel"), document.fonts.load("1em Cinzel"),
      document.fonts.load("1em 'Cormorant Garamond'"), document.fonts.load("italic 1em 'Cormorant Garamond'"),
      document.fonts.load("600 1em 'Cormorant Garamond'")
    ]) : null;
    var imgs = Array.prototype.map.call(root.querySelectorAll("img"), function (i) { return i.decode().catch(function () {}); });
    await Promise.race([Promise.all([fonts].concat(imgs)), sleep(2500)]);
  }

  // ---------- single page ----------
  var gib = null;
  async function unlockPage(password, onOk) {
    var blob = JSON.parse(document.getElementById("payload").textContent);
    var data = await decrypt(blob, password);
    onOk();
    document.title = data.t + " — dasatomic";
    var out = document.getElementById("plain"), cipher = document.getElementById("cipher");
    out.textContent = "";
    out.appendChild(el("h1", null, data.t));
    if (data.d) out.appendChild(el("div", "date", data.d));
    var body = el("div", "body");
    var runScripts = renderBody(body, data);
    if (data.f !== "html" && String(data.b).length < 240) body.classList.add("short");
    out.appendChild(body);

    if (reduce || !gib) { cipher.hidden = true; out.hidden = false; runScripts(); return; }
    cipher.classList.add("awake"); // the inscription kindles under the moon
    await Promise.all([settleAssets(out), sleep(1700)]);
    var sources = gib.spans.map(function (s) { return s.getBoundingClientRect(); });
    gib.stop();
    out.classList.add("conjuring");
    cipher.hidden = true; out.hidden = false;
    await conjure(out, sources);
    out.classList.remove("conjuring", "media-in");
    runScripts();
  }

  // ---------- list page ----------
  function scrambleTo(target, text, dur) {
    var chars = Array.from(text), t0 = performance.now();
    return new Promise(function (res) {
      requestAnimationFrame(function f(now) {
        var p = Math.min(1, (now - t0) / dur), n = Math.floor(p * chars.length), s = chars.slice(0, n).join("");
        for (var i = n; i < chars.length; i++) s += chars[i] === " " ? " " : glyph();
        target.textContent = s;
        if (p < 1) requestAnimationFrame(f); else res();
      });
    });
  }
  var listGibs = [];
  function listGibberish() {
    document.querySelectorAll("[data-blob] .t").forEach(function (t) {
      var g = { t: t, s: Array.from({ length: (rnd(16, 32) | 0) }, glyph), on: true };
      t.textContent = g.s.join(""); listGibs.push(g);
    });
    setInterval(function () {
      listGibs.forEach(function (g) {
        if (!g.on) return;
        for (var k = 0; k < 2; k++) g.s[(Math.random() * g.s.length) | 0] = glyph();
        g.t.textContent = g.s.join("");
      });
    }, 220);
  }
  async function unlockList(password, onOk) {
    var opened = [];
    for (var i = 0; i < listGibs.length; i++) {
      var g = listGibs[i], a = g.t.parentNode;
      try {
        var data = await decrypt(JSON.parse(a.getAttribute("data-blob")), password);
        opened.push([g, a, data]);
      } catch (e) { /* entry under another password: stays gibberish */ }
    }
    if (!opened.length) throw new Error("no entry opened");
    onOk();
    opened.forEach(function (o, k) {
      o[0].on = false;
      setTimeout(function () {
        o[1].classList.add("open");
        scrambleTo(o[0].t, o[2].t, reduce ? 0 : 1800);
        o[1].querySelector(".d").textContent = o[2].d || "";
      }, reduce ? 0 : k * 260);
    });
  }

  // ---------- wiring ----------
  async function attempt(password, quiet) {
    var form = document.getElementById("unlock"), msg = document.getElementById("msg");
    var btn = form.querySelector("button");
    var isPage = !!document.getElementById("payload");
    btn.disabled = true;
    msg.textContent = "";
    function onOk() {
      sessionStorage.setItem(KEY, password);
      form.hidden = true;
      msg.textContent = "";
    }
    try {
      await (isPage ? unlockPage : unlockList)(password, onOk);
      document.getElementById("lock").hidden = false;
    } catch (e) {
      // a saved password that belongs to another message: just ask for this one
      if (!quiet) {
        msg.textContent = "Pogrešna lozinka.";
        var box = document.querySelector(".gib");
        if (box) { box.classList.remove("deny"); void box.offsetWidth; box.classList.add("deny"); }
      }
    } finally {
      btn.disabled = false;
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    sky();
    var box = document.querySelector("#cipher .gib");
    if (box) {
      var len = box.textContent.replace(/\s/g, "").length;
      gib = gibberish(box, Math.max(120, Math.min(420, (len / 3) | 0)));
    } else {
      listGibberish();
    }
    var form = document.getElementById("unlock");
    var input = form.querySelector("input");
    input.placeholder = "izgovori lozinku";
    form.querySelector("button").textContent = "Otvori";
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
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
