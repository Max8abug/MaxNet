/* MaxNet for old browsers. Written the old way on purpose: see the note in index.html.
   The app for old Macs (legacy-mac/) adds window.MaxNetApp, for notifications. */
(function () {
  "use strict";
  var API = "/companion/api/desktop/", SITE = "https://moonbat.ddns.net";
  var state = null, view = { kind: "chat", source: "global" }, online = false;
  var lastTouched = +new Date(), drawn = "", drafts = {}, asked = 0, known = null, globalSeen = null;
  var $ = function (id) { return document.getElementById(id); };

  /* ---- small helpers ---- */

  function make(tag, options, inside) {
    var it = document.createElement(tag), name, i;
    options = options || {};
    for (name in options) if (options.hasOwnProperty(name)) {
      if (name === "click") it.onclick = options[name];
      else if (name === "css") it.style.cssText = options[name];
      else if (name in it && name !== "maxlength") it[name] = options[name];
      else it.setAttribute(name, options[name]);
    }
    inside = inside === undefined || inside === null ? [] : inside instanceof Array ? inside : [inside];
    for (i = 0; i < inside.length; i++) if (inside[i]) it.appendChild(typeof inside[i] === "string" ? document.createTextNode(inside[i]) : inside[i]);
    return it;
  }
  function fill(place, inside) {
    while (place.firstChild) place.removeChild(place.firstChild);
    for (var i = 0; i < inside.length; i++) if (inside[i]) place.appendChild(inside[i]);
  }
  function saved(name, value) {
    if (value !== undefined) { document.cookie = "mx_" + name + "=" + encodeURIComponent(value) + "; path=/legacy; expires=" + new Date(+new Date() + 31536e6).toUTCString(); return value; }
    var found = new RegExp("(?:^|; )mx_" + name + "=([^;]*)").exec(document.cookie);
    return found ? decodeURIComponent(found[1]) : "";
  }
  function when(text) { // 2026-12-31T03:20:44.000Z, which the oldest browsers can't read themselves
    var p = /^(\d+)-(\d+)-(\d+)T(\d+):(\d+):(\d+)/.exec(text || "");
    return p ? Date.UTC(+p[1], p[2] - 1, +p[3], +p[4], +p[5], +p[6]) : 0;
  }
  function ago(text) {
    var s = (+new Date() - when(text)) / 1000;
    return !when(text) ? "" : s < 60 ? "just now" : s < 3600 ? Math.floor(s / 60) + "m ago" : s < 86400 ? Math.floor(s / 3600) + "h ago" : s < 2592000 ? Math.floor(s / 86400) + "d ago" : new Date(when(text)).toLocaleDateString();
  }
  // Snow Leopard has no emoji, only boxes.
  var FACES = { "\ud83d\ude00": ":D", "\ud83d\ude02": ":'D", "\ud83e\udd23": ":'D", "\ud83d\ude0a": ":)", "\ud83d\ude42": ":)", "\ud83d\ude09": ";)", "\ud83d\ude0d": "<3", "\ud83d\ude2d": ":'(", "\ud83d\ude22": ":'(",
    "\ud83d\ude21": ">:(", "\ud83d\udc4d": "(y)", "\ud83d\udc4e": "(n)", "\ud83d\udd25": "*fire*", "\ud83d\udc80": "*skull*", "\ud83d\ude0e": "B)", "\ud83d\ude2e": ":o", "\ud83d\ude14": ":(" };
  var plain = /Mac OS X 10[_.][0-6](\D|$)/.test(navigator.userAgent);
  function shown(text) {
    text = String(text || "");
    return plain ? text.replace(/[\ud800-\udbff][\udc00-\udfff]/g, function (one) { return FACES[one] || "\u263a"; }).replace(/[\ufe0f\u200d]/g, "") : text;
  }
  function words(text, className) { // text with its links
    var parts = shown(text).split(/(https?:\/\/[^\s<>"]+)/), i, out = [];
    for (i = 0; i < parts.length; i++) out.push(i % 2 ? make("a", { href: parts[i], target: "_blank" }, parts[i]) : parts[i]);
    return make("div", { className: "text " + (className || "") }, out);
  }
  function local(url) { return url && url.indexOf(SITE + "/") === 0 ? url.slice(SITE.length) : url; }
  function picture(url) {
    if (!url) return null;
    var it = make("img", { className: "picture", src: local(url), alt: "" });
    it.onclick = function () { var whole = make("div", { id: "whole", click: function () { document.body.removeChild(whole); } }, make("img", { src: it.src })); document.body.appendChild(whole); };
    it.onload = follow;
    it.onerror = function () { if (it.parentNode) it.parentNode.replaceChild(make("div", { className: "soft" }, "[A picture this computer can't show]"), it); };
    return it;
  }
  function person(name) { var all = state ? state.users : [], i; for (i = 0; i < all.length; i++) if (all[i].username === name) return all[i]; return null; }
  function face(name, small) {
    var who = person(name), letters = String(name || "?").slice(0, 2).toUpperCase(), it = make("span", { className: "face" + (small ? " small" : "") }, letters), image;
    if (who && who.avatarUrl) {
      image = make("img", { alt: "" });
      image.onload = function () { fill(it, [image]); };
      image.src = local(who.avatarUrl);
    }
    return it;
  }
  function lamp(lit) { return make("span", { className: "lamp" + (lit ? " lit" : "") }); }
  function idle() { return +new Date() - lastTouched > 5 * 60000; }

  function call(method, path, data, done) {
    var ask = new XMLHttpRequest(), over = false;
    var finish = function (problem, answer) { if (over) return; over = true; clearTimeout(limit); done(problem, answer); };
    var limit = setTimeout(function () { finish("MaxNet took too long to answer."); ask.abort(); }, 30000);
    ask.open(method, API + path, true);
    ask.setRequestHeader("Accept", "application/json");
    if (data) ask.setRequestHeader("Content-Type", "application/json");
    // Nobody at the computer: keep looking for news, without showing its owner as online.
    if (method === "GET" && idle()) ask.setRequestHeader("X-MaxNet-Background", "1");
    ask.onreadystatechange = function () {
      if (ask.readyState !== 4) return;
      var answer = null;
      try { answer = JSON.parse(ask.responseText); } catch (e) { /* said below */ }
      if (ask.status >= 200 && ask.status < 300 && answer) finish(null, answer);
      else finish((answer && answer.error) || (ask.status === 502 && ask.responseText.length < 300 && ask.responseText.indexOf("<") < 0 && ask.responseText) || "MaxNet can't be reached right now.");
    };
    ask.send(data ? JSON.stringify(data) : null);
  }
  function act(data, done) { call("POST", "action", data, done || function () {}); }
  function site(path, done) { call("GET", "site?path=" + encodeURIComponent(path), null, done); }
  function change(method, path, payload, done) { call("POST", "site", { method: method, path: path, payload: payload }, done); }
  function notice(text) {
    $("notice").style.display = text ? "block" : "none";
    fill($("notice"), [document.createTextNode(text || "")]);
    dress();
  }

  /* ---- the frame around the page ---- */

  function dress() {
    document.body.className = (saved("screen") || "green") + ($("writer").style.display === "none" ? "" : " writing") + ($("notice").style.display === "none" ? "" : " noticed");
    follow();
  }
  function same(a, b) { return a.kind === b.kind && a.source === b.source && a.target === b.target; }
  function room() { var i; for (i = 0; state && i < state.rooms.length; i++) if (state.rooms[i].id === view.target) return state.rooms[i]; return null; }
  function channels(of) { var out = [], i; for (i = 0; of && i < of.channels.length; i++) if (of.channels[i].kind !== "voice") out.push(of.channels[i]); return out; }
  function item(label, to, count, before) {
    return make("div", { className: "item" + (same(view, to) ? " on" : ""), click: function () { go(to); } }, [count ? make("span", { className: "count" }, count > 99 ? "99+" : String(count)) : null, before || null, shown(label)]);
  }
  var PAGES = [["News", "news"], ["Network", "network"], ["Forums", "forums"], ["Users", "users"], ["Settings", "settings"]];
  function side() {
    var out = [], i, one, user = state && state.user, menu = [];
    for (i = 0; i < PAGES.length; i++) menu.push(item(PAGES[i][0], { kind: PAGES[i][1] }));
    fill($("menu"), menu);
    out.push(make("div", { className: "heading" }, "Chats"), item("Global", { kind: "chat", source: "global" }));
    if (user) {
      out.push(make("div", { className: "heading" }, [make("span", { click: join }, "join"), "Rooms"]));
      for (i = 0; i < state.rooms.length; i++) { one = state.rooms[i]; out.push(item(one.name, { kind: "chat", source: "room", target: one.id }, one.unread)); }
      if (!state.rooms.length) out.push(make("div", { className: "item soft" }, "No rooms yet"));
      out.push(make("div", { className: "heading" }, [make("span", { click: function () { go({ kind: "users" }); } }, "new"), "Direct"]));
      for (i = 0; i < state.conversations.length; i++) {
        one = state.conversations[i];
        out.push(item(one.username, { kind: "chat", source: "dm", target: one.username }, one.unread, lamp((person(one.username) || {}).online)));
      }
      if (!state.conversations.length) out.push(make("div", { className: "item soft" }, "No messages yet"));
    }
    fill($("chats"), out);
  }
  function openPin(pin) {
    if (pin.kind === "news") go({ kind: "news" });
    else if (pin.source === "dm") go({ kind: "chat", source: "dm", target: pin.target });
    else if (pin.source === "room" && pin.kind !== "invite") go({ kind: "chat", source: "room", target: pin.target, channel: pin.channel });
    else if (pin.source === "global") go({ kind: "chat", source: "global" });
    if (state.user && !pin.read) act({ action: "markRead", source: "notification", target: pin.id }, refresh);
  }
  function pins() {
    var all = state ? state.notifications.slice() : [], out = [], unread = 0, user = state && state.user;
    all.sort(function (a, b) { return when(b.createdAt) - when(a.createdAt); });
    function pin(one) {
      var card = make("div", { className: "card" + (one.kind === "invite" ? "" : " open") + (one.read ? "" : " on") }, [make("b", {}, shown(one.title)), make("div", {}, shown(one.body)), make("small", {}, ago(one.createdAt) + (one.read ? "" : " - NEW"))]);
      if (one.kind === "invite" && one.inviteCode && !one.read && user) card.appendChild(make("div", { className: "row" }, make("button", { className: "main", click: function () {
        act({ action: "joinRoom", code: one.inviteCode }, function (problem, answer) { if (problem) { notice(problem); return; } refresh(function () { go({ kind: "chat", source: "room", target: answer.id || one.target }); }); });
      } }, "Join")));
      if (one.kind !== "invite") card.onclick = function () { openPin(one); };
      return card;
    }
    for (var i = 0; i < all.length; i++) { if (!all[i].read) unread++; if (i < 60) out.push(pin(all[i])); }
    if (!out.length) out.push(make("div", { className: "empty soft" }, "Nothing pinned here."));
    if (!user) unread = 0;
    fill($("pins"), out);
    fill($("allread"), [unread ? make("button", { click: function () { act({ action: "markAllRead" }, refresh); } }, "All read") : null]);
    fill($("status"), [lamp(online), document.createTextNode((online ? "online" : "offline") + (unread ? " - " + unread + " new" : ""))]);
    document.title = (unread ? "(" + unread + ") " : "") + "MaxNet";
    if (window.MaxNetApp) window.MaxNetApp.badge(unread);
  }
  function me() {
    var user = state && state.user;
    fill($("me"), !state ? [] : user ? [make("button", { click: function () { act({ action: "logout" }, function () { known = null; refresh(function () { go({ kind: "chat", source: "global" }); }); }); } }, "Sign out"), face(user.username, true), document.createTextNode(user.username)]
      : [make("button", { className: "main", click: function () { go({ kind: "signin" }); } }, "Sign in"), make("div", { className: "soft", css: "padding-top:12px" }, "Reading as a guest")]);
  }

  /* ---- notifications ---- */

  function announce(title, body, link) { if (window.MaxNetApp) window.MaxNetApp.notify(shown(title), shown(body), JSON.stringify(link)); }
  window.openLink = function (text) { lastTouched = +new Date(); try { openPin(JSON.parse(text)); } catch (e) { /* nothing to open */ } };
  function lookForNew() {
    var all = state.notifications, seen = +saved("seen"), newest = seen, fresh = [], i, one, at, first = !known;
    if (first) known = {};
    for (i = 0; i < all.length; i++) {
      one = all[i]; at = when(one.createdAt);
      if (at > newest) newest = at;
      if (!one.read && !known[one.id] && seen && at > seen && !(one.kind === "dm" && !idle() && view.kind === "chat" && view.source === "dm" && view.target === one.target)) fresh.push(one);
      known[one.id] = 1;
    }
    if (newest !== seen) saved("seen", newest);
    fresh.sort(function (a, b) { return when(a.createdAt) - when(b.createdAt); });
    if (first && fresh.length > 3) announce(fresh.length + " new since last time", "They are on the Pinboard.", {});
    else for (i = 0; i < fresh.length; i++) announce(fresh[i].title, fresh[i].body, fresh[i]);
  }
  function watchGlobal() { // when asked for in Settings: every message in Global
    if (saved("global") !== "1") { globalSeen = null; return; }
    call("GET", "messages?source=global", null, function (problem, all) {
      if (problem || !all.length) return;
      var i, from = globalSeen, mine = state && state.user && state.user.username;
      globalSeen = +all[all.length - 1].id;
      if (from === null || (!idle() && view.kind === "chat" && view.source === "global")) return;
      for (i = Math.max(0, all.length - 3); i < all.length; i++) if (+all[i].id > from && all[i].author !== mine && !(mine && all[i].body.toLowerCase().indexOf("@" + mine.toLowerCase()) >= 0))
        announce(all[i].author + " in Global", all[i].body || "sent a picture", { source: "global", read: true });
    });
  }

  /* ---- pages ---- */

  var atEnd = true, height = 0;
  function follow() { // stays at the newest message, also when pictures above it arrive later
    var place = $("page");
    if (view.kind === "chat" && atEnd) place.scrollTop = 1e7;
    height = place.scrollHeight;
  }
  function go(to) {
    var words = $("words");
    drafts[draftKey()] = words.value;
    view = to; drawn = ""; atEnd = true; asked++; opened = null; lastRead = 0;
    fill($("page"), []); fill($("tools"), []); $("page").scrollTop = 0;
    $("writer").style.display = "none";
    notice("");
    words.value = drafts[draftKey()] || "";
    side(); page(true);
  }
  function draftKey() { return [view.kind, view.source, view.target, view.channel, view.id].join("/"); }
  function title(name, about) { fill($("title"), [document.createTextNode(shown(name))]); fill($("about"), [document.createTextNode(shown(about))]); }
  function writer(hint, most, send) {
    $("writer").style.display = "block"; dress();
    var words = $("words"), button = $("writer").getElementsByTagName("button")[0];
    words.placeholder = hint; words.setAttribute("maxlength", most);
    $("writer").onsubmit = function () {
      var text = words.value.replace(/^\s+|\s+$/g, "").slice(0, most), key = draftKey();
      if (!text || button.disabled) return false;
      button.disabled = true;
      send(text, function (problem) {
        button.disabled = false;
        if (problem) { notice(problem); return; }
        drafts[key] = "";
        if (key === draftKey()) { words.value = ""; atEnd = true; notice(""); page(); }
      });
      return false;
    };
  }
  function empty(big, small) { return make("div", { className: "empty" }, [make("h2", {}, big), make("div", { className: "soft" }, small)]); }
  /** Asks for something and draws it, unless another page was opened meanwhile or nothing changed. */
  function show(ask, draw) {
    var turn = asked;
    ask(function (problem, answer) {
      if (turn !== asked) return;
      if (problem === "password required") { locked(); return; }
      if (problem) { if (!drawn) fill($("page"), [empty("No answer.", problem)]); else notice(problem); return; }
      if (drawn && $("notice").style.display !== "none") notice("");
      var now = JSON.stringify(answer) + Math.floor(+new Date() / 60000);
      if (now === drawn) return;
      var place = $("page"), top = place.scrollTop;
      drawn = now; fill(place, draw(answer)); place.scrollTop = top;
      follow();
    });
  }
  function locked() {
    if (drawn === "form") return;
    drawn = "form"; $("writer").style.display = "none"; dress();
    var password = field("password", { type: "password" }), error = make("div", { className: "error" }), form = make("form", { className: "card", css: "max-width:420px;margin:30px auto" }, [make("h2", {}, "This thread is locked"),
      make("label", {}, "Password"), password, error, make("div", { className: "row" }, make("button", { type: "submit", className: "main" }, "Unlock"))]);
    form.onsubmit = function () {
      change("POST", "/forum/threads/" + view.id + "/unlock", { password: password.value }, function (problem) { if (problem) fill(error, [document.createTextNode(problem)]); else go(view); });
      return false;
    };
    fill($("page"), [form]); password.focus();
  }
  function field(name, options) { options.id = "field-" + name; options.name = name; return make(options.rows ? "textarea" : "input", options); }

  var draw = {
    chat: function () {
      var user = state && state.user, here = room(), list = channels(here), channel = null, i, path = "messages?source=" + view.source, name, about, most = 500;
      if (view.source === "room") {
        if (!state) return;
        if (!here) { title("Room", ""); fill($("page"), [empty("That room is gone.", "You may have left it, or it was removed.")]); return; }
        for (i = 0; i < list.length; i++) if (!channel || list[i].id === view.channel) channel = list[i];
        name = here.name; about = here.members.length + (here.members.length === 1 ? " member" : " members"); most = 2000;
        if (!channel) { title(name, about); fill($("page"), [empty("Voice only.", "This room has no text channels, and voice needs a newer computer.")]); return; }
        if (list.length > 1) {
          var pick = make("select", { css: "padding:4px 8px" });
          for (i = 0; i < list.length; i++) pick.appendChild(make("option", { value: list[i].id, selected: list[i].id === channel.id }, "# " + list[i].name));
          pick.onchange = function () { go({ kind: "chat", source: "room", target: here.id, channel: pick.value }); };
          if (!$("tools").firstChild) fill($("tools"), [pick]);
        } else about = "# " + channel.name + " - " + about;
        path += "&target=" + encodeURIComponent(here.id) + "&channel=" + encodeURIComponent(channel.id);
      } else if (view.source === "dm") {
        if (state && !user) { title(view.target, ""); fill($("page"), [empty("Messages are private.", "Sign in to read them.")]); return; }
        name = view.target; about = (person(name) || {}).online ? "online now" : "private conversation"; most = 1000;
        path += "&target=" + encodeURIComponent(name);
      } else { name = "Global"; about = "Shared with the whole MaxNet site, live."; }
      title(name, about);
      if (user && $("writer").style.display === "none") writer("Say something in " + name, most, function (text, done) {
        act({ action: "send", source: view.source, target: view.target || undefined, channel: channel ? channel.id : undefined, body: text }, done);
      });
      show(function (done) { call("GET", path, null, done); }, function (all) {
        var out = [], before, one, first;
        for (i = 0; i < all.length; i++) {
          one = all[i];
          first = !before || before.author !== one.author || when(one.createdAt) - when(before.createdAt) > 300000;
          out.push(make("div", { className: "message" + (first ? " first" : "") }, [first ? face(one.author) : null, first ? make("div", {}, [one.author + " ", make("small", {}, ago(one.createdAt))]) : null,
            one.body ? words(one.body) : null, picture(one.imageUrl), one.videoUrl ? make("div", { className: "soft" }, "[A video, for newer computers]") : null]));
          before = one;
        }
        read(channel);
        if (out.length) out.push(make("div", { className: "end" }));
        return out.length ? out : [empty("Blank page.", "Nobody has said anything here yet. Be first.")];
      });
    },
    news: function () {
      title("Site News", "From the front desk");
      var all = state ? state.news : [], out = [], i;
      for (i = 0; i < all.length; i++) out.push(make("div", { className: "card" }, [make("h2", {}, shown(all[i].title)), words(all[i].body), make("small", {}, all[i].author + " - " + ago(all[i].createdAt))]));
      if (state) fill($("page"), [make("div", { className: "narrow" }, out.length ? out : [empty("No news.", "Nothing has been announced yet.")])]);
    },
    network: function () {
      title("The Network", "The MaxNet social feed");
      if (state && state.user && $("writer").style.display === "none") writer("What's going on?", 2000, function (text, done) { change("POST", "/social/posts", { body: text }, done); });
      show(function (done) { site("/social/feed", done); }, function (data) {
        var all = data instanceof Array ? data : data.posts || [], out = [], i;
        function post(one) {
          var like = make("button", { className: "start" + (one.myLike ? " main" : ""), disabled: !(state && state.user), click: function () { like.disabled = true; change("POST", "/social/posts/" + one.id + "/like", {}, function (problem) { like.disabled = false; if (problem) notice(problem); else page(); }); } },
            "\u2665 " + (one.likes || one.likeCount || 0));
          var image = one.mediaUrl || one.imageUrl, moving = String(one.mediaType || "").indexOf("video") === 0;
          return make("div", { className: "card" }, [face(one.author, true), one.author + " ", make("small", {}, ago(one.createdAt)), words(one.body || ""), moving ? make("div", { className: "soft" }, "[A video, for newer computers]") : picture(image), make("div", { className: "row" }, like)]);
        }
        for (i = 0; i < all.length; i++) out.push(post(all[i]));
        return [make("div", { className: "narrow" }, out.length ? out : [empty("The feed is quiet.", "Nothing posted yet.")])];
      });
    },
    forums: function () {
      title("Forums", "Long-form arguments welcome");
      if (state && state.user && !$("tools").firstChild) fill($("tools"), [make("button", { click: function () { go({ kind: "newthread" }); } }, "New thread")]);
      show(function (done) { site("/forum/threads", done); }, function (all) {
        var out = [], i;
        all.sort(function (a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0); });
        function thread(one) {
          return make("div", { className: "card open", click: function () { go({ kind: "thread", id: one.id }); } }, [make("h2", {}, (one.pinned ? "[pinned] " : "") + (one.hasPassword ? "[locked] " : "") + shown(one.title)),
            make("small", {}, one.author + " - " + ago(one.createdAt) + " - " + (one.postCount || 0) + " posts")]);
        }
        for (i = 0; i < all.length; i++) out.push(thread(all[i]));
        return [make("div", { className: "narrow" }, out.length ? out : [empty("No threads yet.", "Start the first conversation.")])];
      });
    },
    thread: function () {
      if (drawn === "form") return;
      if (!drawn) title("Thread", "Forums");
      if (!$("tools").firstChild) fill($("tools"), [make("button", { click: function () { go({ kind: "forums" }); } }, "All threads")]);
      if (state && state.user && $("writer").style.display === "none") writer("Write a reply", 5000, function (text, done) { change("POST", "/forum/threads/" + view.id + "/posts", { body: text }, done); });
      show(function (done) { site("/forum/threads/" + view.id, done); }, function (data) {
        var top = data.thread || data, posts = data.posts || [], out = [], i;
        title(top.title || "Thread", "Forums");
        function said(one) { return make("div", { className: "card" }, [face(one.author, true), String(one.author || "") + " ", make("small", {}, ago(one.createdAt)), words(one.body || ""), picture(one.imageUrl)]); }
        if (top.body) out.push(said(top));
        for (i = 0; i < posts.length; i++) out.push(said(posts[i]));
        return [make("div", { className: "narrow" }, out.length ? out : [empty("No replies yet.", "Be the first.")])];
      });
    },
    newthread: function () {
      title("New thread", "Forums");
      if (drawn) return;
      drawn = "form";
      var name = field("title", { type: "text", maxlength: 200 }), body = field("body", { rows: 10, maxlength: 5000 }), error = make("div", { className: "error" }), button = make("button", { type: "submit", className: "main" }, "Post it");
      var form = make("form", { className: "card" }, [make("label", {}, "Title"), name, make("label", {}, "What you want to say"), body, error, make("div", { className: "row" }, [button, make("button", { type: "button", click: function () { go({ kind: "forums" }); } }, "Cancel")])]);
      form.onsubmit = function () {
        if (!name.value || !body.value) { fill(error, [document.createTextNode("Fill in both.")]); return false; }
        button.disabled = true;
        change("POST", "/forum/threads", { title: name.value, body: body.value }, function (problem, made) { button.disabled = false; if (problem) fill(error, [document.createTextNode(problem)]); else go(made.id ? { kind: "thread", id: made.id } : { kind: "forums" }); });
        return false;
      };
      fill($("page"), [make("div", { className: "narrow" }, form)]); name.focus();
    },
    users: function () {
      if (!state) return;
      var all = state.users.slice(), lit = 0, i, list = $("userlist"), find = $("field-find"), out = [], mine = state.user && state.user.username, looking;
      all.sort(function (a, b) { return (b.online ? 1 : 0) - (a.online ? 1 : 0) || (a.username.toLowerCase() < b.username.toLowerCase() ? -1 : 1); });
      for (i = 0; i < all.length; i++) if (all[i].online) lit++;
      title("Users", lit + " online of " + all.length);
      if (!list) {
        find = field("find", { type: "text", placeholder: "Find someone" }); find.onkeyup = function () { page(); };
        list = make("div", { id: "userlist", css: "margin-top:12px" });
        fill($("page"), [make("div", { className: "narrow" }, [find, list])]);
      }
      looking = find.value.toLowerCase();
      function row(one) {
        return make("div", { className: "card", css: "padding:7px 10px;margin-bottom:7px" }, [mine && one.username !== mine ? make("button", { css: "float:right;margin-top:1px", click: function () { go({ kind: "chat", source: "dm", target: one.username }); } }, "Message") : null,
          face(one.username, true), lamp(one.online), one.username + (one.isAdmin ? " (admin)" : "")]);
      }
      for (i = 0; i < all.length; i++) if (all[i].username.toLowerCase().indexOf(looking) >= 0) out.push(row(all[i]));
      fill(list, out.length ? out : [empty("Nobody matches.", "Try fewer letters.")]);
    },
    signin: function () {
      title("Sign in", "With your MaxNet account");
      if (drawn) return;
      drawn = "form";
      var name = field("name", { type: "text" }), password = field("password", { type: "password" }), error = make("div", { className: "error" }), button = make("button", { type: "submit", className: "main" }, "Sign in");
      var form = make("form", { className: "card", css: "max-width:420px;margin:30px auto" }, [make("label", {}, "Username"), name, make("label", {}, "Password"), password, error, make("div", { className: "row" }, button)]);
      form.onsubmit = function () {
        button.disabled = true;
        act({ action: "login", username: name.value, password: password.value }, function (problem) {
          button.disabled = false;
          if (problem) { fill(error, [document.createTextNode(problem)]); return; }
          known = null; refresh(function () { go({ kind: "chat", source: "global" }); });
        });
        return false;
      };
      fill($("page"), [form]); name.focus();
    },
    settings: function () {
      title("Settings", "Kept on this computer");
      var screens = [["green", "Green screen"], ["grey", "Classic grey"], ["dark", "Classic dark"]], now = saved("screen") || "green", row = [], i;
      function screen(one) { return make("button", { className: "start" + (one[0] === now ? " main" : ""), css: "margin:0 10px 10px 0", click: function () { saved("screen", one[0]); dress(); page(); } }, one[1]); }
      function check(name, label, normally) {
        var box = make("input", { type: "checkbox", id: "field-" + name });
        box.checked = (saved(name) || normally) === "1";
        box.onclick = function () { saved(name, box.checked ? "1" : "0"); clock(); };
        return make("label", { className: "check" }, [box, label]);
      }
      for (i = 0; i < screens.length; i++) row.push(screen(screens[i]));
      fill($("page"), [make("div", { className: "narrow" }, [make("div", { className: "card" }, [make("h2", {}, "Screen"), make("div", { className: "row" }, row)]),
        make("div", { className: "card" }, [make("h2", {}, "Clock"), check("h24", "24-hour clock", "0")]),
        make("div", { className: "card" }, [make("h2", {}, "Notifications"), make("div", { className: "soft" }, window.MaxNetApp ? "Direct messages, mentions, invitations and news always show. The View menu has the sound, and one to try."
          : "These need the MaxNet app for old Macs. In a browser, the Pinboard and the window's title show what is new."), window.MaxNetApp ? check("global", "Every message in Global too", "0") : null])])]);
    }
  };
  function page() { draw[view.kind](); }
  var opened = null, lastRead = 0;
  function read(channel) {
    opened = channel;
    if (+new Date() - lastRead < 3000) return;
    if (!state || !state.user || idle() || view.kind !== "chat" || view.source === "global") return;
    var i, unread = 0, all = view.source === "dm" ? state.conversations : state.rooms;
    for (i = 0; i < all.length; i++) if ((all[i].username || all[i].id) === view.target) unread = all[i].unread;
    for (i = 0; i < state.notifications.length; i++) if (!state.notifications[i].read && state.notifications[i].source === view.source && state.notifications[i].target === view.target && state.notifications[i].kind !== "invite") unread++;
    if (unread) lastRead = +new Date();
    if (unread) act({ action: "markRead", source: view.source, target: view.target, channel: channel ? channel.id : undefined }, function () { refresh(); });
  }
  function join() { go({ kind: "join" }); }
  draw.join = function () {
    title("Join a room", "With a code from someone in it");
    if (drawn) return;
    drawn = "form";
    var code = field("code", { type: "text" }), error = make("div", { className: "error" }), form = make("form", { className: "card", css: "max-width:420px;margin:30px auto" }, [make("label", {}, "Invite code"), code, error, make("div", { className: "row" }, make("button", { type: "submit", className: "main" }, "Join"))]);
    form.onsubmit = function () {
      act({ action: "joinRoom", code: code.value.replace(/\s/g, "") }, function (problem, answer) { if (problem) fill(error, [document.createTextNode(problem)]); else refresh(function () { go({ kind: "chat", source: "room", target: answer.id }); }); });
      return false;
    };
    fill($("page"), [form]); code.focus();
  };

  /* ---- keeping up to date ---- */

  var refreshing = false, then = [];
  function refresh(done) {
    if (typeof done === "function") then.push(done);
    if (refreshing) return;
    refreshing = true;
    var waiting = then; then = [];
    call("GET", "state", null, function (problem, answer) {
      var i, before = state;
      refreshing = false;
      online = !problem && answer.connected;
      if (!problem) {
        // A hiccup must not look like being signed out.
        if (before && before.user && !answer.user && answer.notice) { answer.user = before.user; answer.rooms = before.rooms; answer.conversations = before.conversations; answer.notifications = before.notifications; }
        state = answer;
        if (state.user) lookForNew();
      }
      side(); pins(); me();
      if (!before && state) page();
      else if (view.kind === "news" || view.kind === "users") page();
      if (!problem && drawn) read(opened);
      for (i = 0; i < waiting.length; i++) waiting[i]();
      if (then.length) refresh();
    });
  }
  function clock() {
    var now = new Date(), h = now.getHours(), m = now.getMinutes(), long = saved("h24") === "1";
    fill($("time"), [document.createTextNode((long ? (h < 10 ? "0" : "") + h : h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m)]);
    fill($("date"), [document.createTextNode(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][now.getDay()] + ", " +
      ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][now.getMonth()] + " " + now.getDate())]);
  }
  function touched() { var was = idle(); lastTouched = +new Date(); if (was) { refresh(); drawn = ""; page(); } }
  document.onmousemove = document.onmousedown = document.onkeydown = touched;
  $("page").onscroll = function () { var p = $("page"); if (p.scrollHeight !== height) follow(); else atEnd = p.scrollHeight - p.scrollTop - p.clientHeight < 60; };
  $("words").onkeydown = function (event) { touched(); if (event.keyCode === 13 && !event.shiftKey && !event.isComposing && event.which !== 229) { $("writer").onsubmit(); return false; } };
  window.legacyTest = { idle: function () { lastTouched = 0; }, refresh: refresh };

  dress(); clock(); side(); page(); refresh();
  window.onresize = follow;
  setInterval(clock, 5000);
  setInterval(refresh, 15000);
  setInterval(function () { if (view.kind === "chat" || view.kind === "network" || view.kind === "thread") page(); }, 5000);
  setInterval(watchGlobal, 10000);
}());
