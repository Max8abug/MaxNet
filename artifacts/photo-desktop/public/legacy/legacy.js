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
  function unless(place, key, build) { // draws only what changed: pictures blink when they are drawn again
    key = JSON.stringify(key);
    if ($(place).drawnFrom === key) return;
    $(place).drawnFrom = key; fill($(place), build());
  }
  function minute() { return Math.floor(+new Date() / 60000); }
  function svg(tag, options, inside) {
    var it = document.createElementNS("http://www.w3.org/2000/svg", tag), name, i;
    for (name in options) if (options.hasOwnProperty(name)) it.setAttribute(name, options[name]);
    for (i = 0; inside && i < inside.length; i++) it.appendChild(inside[i]);
    return it;
  }
  // The icons of Social, from Lucide (ISC License, https://lucide.dev). "o" is a circle, "r" a rectangle, the rest are paths.
  var ICONS = {
    news: ["M15 18h-5","M18 14h-8","M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2h2","r10,6,8,4,1"],
    network: ["M16.247 7.761a6 6 0 0 1 0 8.478","M19.075 4.933a10 10 0 0 1 0 14.134","M4.925 19.067a10 10 0 0 1 0-14.134","M7.753 16.239a6 6 0 0 1 0-8.478","o12,12,2"],
    forums: ["M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z","M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1"],
    users: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2","M16 3.128a4 4 0 0 1 0 7.744","M22 21v-2a4 4 0 0 0-3-3.87","o9,7,4"],
    settings: ["M14 17H5","M19 7h-9","o17,17,3","o7,7,3"],
    global: ["M21.54 15H17a2 2 0 0 0-2 2v4.54","M7 3.34V5a3 3 0 0 0 3 3a2 2 0 0 1 2 2c0 1.1.9 2 2 2a2 2 0 0 0 2-2c0-1.1.9-2 2-2h3.17","M11 21.95V18a2 2 0 0 0-2-2a2 2 0 0 1-2-2v-1a2 2 0 0 0-2-2H2.05","o12,12,10"],
    direct: ["M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"],
    plus: ["M5 12h14","M12 5v14"],
    bell: ["M10.268 21a2 2 0 0 0 3.464 0","M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"],
    allread: ["M18 6 7 17l-5-5","m22 10-7.5 7.5L13 16"],
    mention: ["o12,12,4","M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"],
    dm: ["m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7","r2,4,20,16,2"],
    invite: ["M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z","M13 5v2","M13 17v2","M13 11v2"],
    send: ["M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z","m21.854 2.147-10.94 10.939"],
    hash: ["M4 9L20 9","M4 15L20 15","M10 3L8 21","M16 3L14 21"],
    heart: ["M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"],
    out: ["m16 17 5-5-5-5","M21 12H9","M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"],
    into: ["m10 17 5-5-5-5","M15 12H3","M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"],
    lock: ["r3,11,18,11,2","M7 11V7a5 5 0 0 1 10 0v4"],
    announce: ["M11 6a13 13 0 0 0 8.4-2.8A1 1 0 0 1 21 4v12a1 1 0 0 1-1.6.8A13 13 0 0 0 11 14H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z","M6 14a12 12 0 0 0 2.4 7.2 2 2 0 0 0 3.2-2.4A8 8 0 0 1 10 14","M8 6v8"],
    back: ["m12 19-7-7 7-7","M19 12H5"]
  };
  function icon(name) {
    var parts = ICONS[name], out = [], i, n;
    for (i = 0; i < parts.length; i++) {
      n = parts[i].slice(1).split(",");
      out.push(parts[i].charAt(0) === "o" ? svg("circle", { cx: n[0], cy: n[1], r: n[2] }) : parts[i].charAt(0) === "r" ? svg("rect", { x: n[0], y: n[1], width: n[2], height: n[3], rx: n[4] }) : svg("path", { d: parts[i] }));
    }
    return svg("svg", { viewBox: "0 0 24 24", width: 16, height: 16 }, out);
  }
  function framed(name, className) { return make("span", { className: "icon " + (className || "") }, icon(name)); }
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
  function initials(name) {
    var parts = String(name || "").replace(/[^a-zA-Z0-9 _\-]/g, "").split(/[ _\-]+/), out = [], i;
    for (i = 0; i < parts.length; i++) if (parts[i]) out.push(parts[i]);
    return (out.length > 1 ? out[0].charAt(0) + out[1].charAt(0) : String(name || "?").slice(0, 2)).toUpperCase();
  }
  function face(name, kind, url) { // kind: "small", or "lit" and "dim" for who is online and who isn't
    var who = url === undefined ? person(name) : null, it = make("span", { className: "face " + (kind || "") }, initials(name)), image;
    url = url || (who && who.avatarUrl);
    if (kind === "lit" || kind === "dim") it.title = kind === "lit" ? "online" : "offline";
    if (url) {
      image = make("img", { alt: "" });
      image.onload = function () { fill(it, [image]); };
      image.src = local(url);
    }
    return it;
  }
  function presence(name) { return (person(name) || {}).online ? "lit" : "dim"; }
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
    document.body.className = (saved("screen") || "green") + ($("channels").firstChild ? " roomy" : "") + ($("writer").style.display === "none" ? "" : " writing") + ($("notice").style.display === "none" ? "" : " noticed");
    follow();
  }
  function same(a, b) { return a.kind === b.kind && a.source === b.source && a.target === b.target; }
  function room() { var i; for (i = 0; state && i < state.rooms.length; i++) if (state.rooms[i].id === view.target) return state.rooms[i]; return null; }
  function channels(of) { var out = [], i; for (i = 0; of && i < of.channels.length; i++) if (of.channels[i].kind !== "voice") out.push(of.channels[i]); return out; }
  function item(to, count, picture, name, about, at) { // a conversation
    return make("div", { className: "item chat" + (same(view, to) ? " on" : ""), click: function () { go(to); } }, [count ? make("span", { className: "count" }, count > 99 ? "99+" : String(count)) : null, picture,
      make("div", { className: "what" }, [make("div", { className: "top" }, [at ? make("small", {}, ago(at)) : null, shown(name)]), make("div", { className: "soft" }, shown(about) || "\u00a0")])]);
  }
  var PAGES = [["Site News", "news"], ["The Network", "network"], ["Forums", "forums"], ["Users", "users"], ["Settings", "settings"]];
  function side() {
    var user = state && state.user, all = user ? state.rooms.concat(state.conversations) : [], i, faces = [];
    for (i = 0; i < all.length; i++) if (all[i].username) faces.push(presence(all[i].username), (person(all[i].username) || {}).avatarUrl);
    unless("menu", view.kind, function () {
      var menu = [], i;
      function one(page) { return make("div", { className: "item" + (view.kind === page[1] || (page[1] === "forums" && /thread$/.test(view.kind)) ? " on" : ""), click: function () { go({ kind: page[1] }); } }, [framed(page[1]), page[0]]); }
      for (i = 0; i < PAGES.length; i++) menu.push(one(PAGES[i]));
      return menu;
    });
    unless("chats", [!state, view, user && user.username, all, faces, minute()], chats);
  }
  function chats() {
    var out = [], i, one, user = state && state.user, rooms, people;
    function unreadFirst(a, b) { return (b.unread > 0 ? 1 : 0) - (a.unread > 0 ? 1 : 0) || when(b.lastAt) - when(a.lastAt) || String(a.name).localeCompare(String(b.name)); }
    out.push(item({ kind: "chat", source: "global" }, 0, framed("global", "second"), "Global", "Everyone on MaxNet"));
    if (user) {
      rooms = state.rooms.slice().sort(unreadFirst); people = state.conversations.slice().sort(unreadFirst);
      out.push(make("div", { className: "heading" }, [icon("users"), make("span", { click: join }, "join"), "Rooms"]));
      for (i = 0; i < rooms.length; i++) { one = rooms[i]; out.push(item({ kind: "chat", source: "room", target: one.id }, one.unread, face(one.name, "", one.avatarUrl || null), one.name, one.members.length + (one.members.length === 1 ? " member" : " members"))); }
      if (!rooms.length) out.push(make("div", { className: "none soft" }, "No rooms yet. Ask a friend for a code."));
      out.push(make("div", { className: "heading" }, [icon("direct"), make("span", { title: "New message", click: function () { go({ kind: "users" }); } }, icon("plus")), "Direct"]));
      for (i = 0; i < people.length; i++) { one = people[i]; out.push(item({ kind: "chat", source: "dm", target: one.username }, one.unread, face(one.username, presence(one.username)), one.username, one.lastBody, one.lastAt)); }
      if (!people.length) out.push(make("div", { className: "none soft" }, "Quiet in here. Press + to message someone."));
    } else if (state) out.push(make("div", { className: "none soft", css: "padding-top:16px" }, "Sign in to see your private rooms and messages."));
    return out;
  }
  function openPin(pin) {
    if (pin.kind === "news") go({ kind: "news" });
    else if (pin.source === "dm") go({ kind: "chat", source: "dm", target: pin.target });
    else if (pin.source === "room" && pin.kind !== "invite") go({ kind: "chat", source: "room", target: pin.target, channel: pin.channel });
    else if (pin.source === "global") go({ kind: "chat", source: "global" });
    if (state.user && !pin.read) act({ action: "markRead", source: "notification", target: pin.id }, refresh);
  }
  var FILTERS = [["all", "All"], ["unread", "Unread"], ["news", "News"], ["dm", "DMs"], ["mention", "Mentions"], ["invite", "Invites"]], filter = "all";
  function accept(code, target, button) {
    if (button) button.disabled = true;
    act({ action: "joinRoom", code: code }, function (problem, answer) { if (button) button.disabled = false; if (problem) { notice(problem); drawn = ""; page(); return; } refresh(function () { go({ kind: "chat", source: "room", target: answer.id || target }); }); });
  }
  function pins() {
    var all = state ? state.notifications.slice() : [], out = [], unread = 0, user = state && state.user;
    all.sort(function (a, b) { return when(b.createdAt) - when(a.createdAt); });
    function pin(one) {
      var card = make("div", { className: "card" + (one.kind === "invite" ? "" : " open") }, [framed(one.kind === "news" ? "announce" : ICONS[one.kind] ? one.kind : "bell", one.kind === "mention" ? "main" : one.kind === "dm" ? "second" : ""),
        make("div", { className: "what" }, [make("b", {}, shown(one.title)), make("div", { className: "soft" }, shown(one.body)), make("small", {}, [ago(one.createdAt), one.read ? null : make("b", { className: "new", css: "display:inline;font-size:10px;margin-left:8px" }, "new")])])]);
      if (one.kind === "invite" && one.inviteCode && !one.read && user) card.appendChild(make("div", { className: "row" }, make("button", { className: "second", click: function () { accept(one.inviteCode, one.target, this); } }, "Accept invite")));
      if (one.kind !== "invite") card.onclick = function () { openPin(one); };
      return card;
    }
    for (var i = 0; i < all.length; i++) if (!all[i].read) unread++;
    unless("pins", [filter, all, user && user.username, minute()], function () {
      for (var i = 0; i < all.length && out.length < 60; i++) if (filter === "all" || (filter === "unread" ? !all[i].read : all[i].kind === filter)) out.push(pin(all[i]));
      return out.length ? out : [make("div", { className: "empty soft" }, "Nothing pinned here.")];
    });
    unless("filters", filter, function () {
      function one(it) { return make("span", { className: "pill" + (filter === it[0] ? " on" : ""), click: function () { filter = it[0]; pins(); $("pins").scrollTop = 0; } }, it[1]); }
      for (var i = 0, all = []; i < FILTERS.length; i++) all.push(one(FILTERS[i]));
      return all;
    });
    if (!user) unread = 0;
    unless("board", unread, function () { return [icon("bell"), make("h1", {}, "Pinboard"), unread ? make("span", { className: "count" }, String(unread)) : null]; });
    unless("allread", !!unread, function () { return [unread ? make("button", { click: function () { act({ action: "markAllRead" }, refresh); } }, [icon("allread"), "all read"]) : null]; });
    unless("status", online, function () { return [lamp(online), document.createTextNode(online ? "online" : "offline")]; });
    document.title = (unread ? "(" + unread + ") " : "") + "MaxNet";
    if (window.MaxNetApp) window.MaxNetApp.badge(unread);
  }
  function me() {
    var user = state && state.user;
    unless("me", [!state, user && user.username, user && (person(user.username) || {}).avatarUrl], function () {
      return !state ? [] : user ? [make("button", { className: "leave", click: function () { act({ action: "logout" }, function () { known = null; refresh(function () { go({ kind: "chat", source: "global" }); }); }); } }, [icon("out"), "Sign out"]), make("div", { className: "who" }, [face(user.username), make("br"), user.username])]
        : [make("button", { click: function () { go({ kind: "signin" }); } }, [icon("into"), "Sign in"])];
    });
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
    fill($("page"), []); fill($("tools"), []); fill($("channels"), []); $("page").scrollTop = 0;
    $("writer").style.display = "none";
    notice("");
    words.value = drafts[draftKey()] || "";
    side(); page(true);
  }
  function draftKey() { return [view.kind, view.source, view.target, view.channel, view.id].join("/"); }
  function tool(label, to) { fill($("tools"), [make("button", { click: function () { go(to); } }, label)]); $("head").className += " tooled"; }
  /** Pages have an icon and their line above the name, conversations a face and theirs below it. */
  function title(name, about, kind, url) {
    var chat = view.kind === "chat";
    fill($("title"), [document.createTextNode(shown(name))]); fill($("about"), [document.createTextNode(shown(about))]);
    $("head").className = "bar lit-bar" + (chat ? "" : " pane") + ($("tools").firstChild ? " tooled" : "");
    unless("badge", [chat, view.kind, name, kind, url], function () { return [!chat || kind === "global" ? framed(chat ? "global" : { thread: "forums", newthread: "forums", signin: "into", join: "users" }[view.kind] || view.kind, chat ? "second" : "") : face(name, kind, url)]; });
  }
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
  function invitation(invite, mine) { // an invitation to a room, in a conversation
    return make("div", { className: "asked" }, [make("small", {}, mine ? "You sent an invite" : "Room invite"), make("div", {}, (mine ? "To " : "You're invited to ") + shown(invite.roomName) + "."),
      !mine && invite.state === "waiting" && invite.code ? make("button", { className: "main", click: function () { accept(invite.code, invite.room, this); } }, "Accept invite")
        : !mine && invite.state === "joined" ? make("button", { click: function () { go({ kind: "chat", source: "room", target: invite.room }); } }, "Open room")
        : make("div", { className: "soft" }, invite.state === "joined" ? "Accepted." : invite.state === "waiting" ? "Waiting for an answer." : "This invite is no longer valid.")]);
  }
  function field(name, options) { options.id = "field-" + name; options.name = name; return make(options.rows ? "textarea" : "input", options); }

  var draw = {
    chat: function () {
      var user = state && state.user, here = room(), list = channels(here), channel = null, i, path = "messages?source=" + view.source, name, about, kind = "global", url, most = 500;
      if (view.source === "room") {
        if (!state) return;
        if (!here) { title("Room", ""); fill($("page"), [empty("That room is gone.", "You may have left it, or it was removed.")]); return; }
        for (i = 0; i < list.length; i++) if (!channel || list[i].id === view.channel) channel = list[i];
        name = here.name; about = here.description || "owned by " + here.owner; most = 2000; kind = ""; url = here.avatarUrl || null;
        if (!channel) { title(name, about); fill($("page"), [empty("Voice only.", "This room has no text channels, and voice needs a newer computer.")]); return; }
        unless("channels", [here.id, channel.id, list], function () {
          function one(it) { return make("span", { className: "pill" + (it.id === channel.id ? " on" : ""), click: function () { go({ kind: "chat", source: "room", target: here.id, channel: it.id }); } }, [icon("hash"), shown(it.name)]); }
          for (var i = 0, all = []; i < list.length; i++) all.push(one(list[i]));
          return all;
        });
        if (document.body.className.indexOf("roomy") < 0) dress();
        path += "&target=" + encodeURIComponent(here.id) + "&channel=" + encodeURIComponent(channel.id);
      } else if (view.source === "dm") {
        if (state && !user) { title(view.target, ""); fill($("page"), [empty("Messages are private.", "Sign in to read them.")]); return; }
        name = view.target; kind = presence(name); url = (person(name) || {}).avatarUrl || null; about = kind === "lit" ? "online now" : "private conversation"; most = 1000;
        path += "&target=" + encodeURIComponent(name);
      } else { name = "Global"; about = "Shared with the whole MaxNet site, live."; }
      title(name, about, kind, url);
      if (user && $("writer").style.display === "none") writer("Say something in " + name, most, function (text, done) {
        act({ action: "send", source: view.source, target: view.target || undefined, channel: channel ? channel.id : undefined, body: text }, done);
      });
      show(function (done) { call("GET", path, null, done); }, function (all) {
        var out = [], before, one, first;
        for (i = 0; i < all.length; i++) {
          one = all[i];
          first = !before || before.author !== one.author || when(one.createdAt) - when(before.createdAt) > 300000;
          out.push(make("div", { className: "message" + (first ? " first" : "") }, [first ? face(one.author) : null, first ? make("div", { className: "top" }, [make("span", { className: user && one.author === user.username ? "mine" : "" }, one.author), " ", make("small", {}, ago(one.createdAt))]) : null,
            one.roomInvite ? invitation(one.roomInvite, user && one.author === user.username) : one.body ? words(one.body) : null, picture(one.imageUrl), one.videoUrl ? make("div", { className: "soft" }, "[A video, for newer computers]") : null]));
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
          var like = make("button", { className: "start like" + (one.myLike ? " main" : ""), disabled: !(state && state.user), click: function () { like.disabled = true; change("POST", "/social/posts/" + one.id + "/like", {}, function (problem) { like.disabled = false; if (problem) notice(problem); else page(); }); } },
            [icon("heart"), String(one.likes || one.likeCount || 0)]);
          var image = one.mediaUrl || one.imageUrl, moving = String(one.mediaType || "").indexOf("video") === 0;
          return make("div", { className: "card" }, [make("div", { className: "top" }, [face(one.author, "small"), one.author + " ", make("small", {}, ago(one.createdAt))]), words(one.body || ""), moving ? make("div", { className: "soft" }, "[A video, for newer computers]") : picture(image), make("div", { className: "row" }, like)]);
        }
        for (i = 0; i < all.length; i++) out.push(post(all[i]));
        return [make("div", { className: "narrow" }, out.length ? out : [empty("The feed is quiet.", "Nothing posted yet.")])];
      });
    },
    forums: function () {
      title("Forums", "Long-form arguments welcome");
      if (state && state.user && !$("tools").firstChild) tool("New thread", { kind: "newthread" });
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
      if (!$("tools").firstChild) tool("All threads", { kind: "forums" });
      if (state && state.user && $("writer").style.display === "none") writer("Write a reply", 5000, function (text, done) { change("POST", "/forum/threads/" + view.id + "/posts", { body: text }, done); });
      show(function (done) { site("/forum/threads/" + view.id, done); }, function (data) {
        var top = data.thread || data, posts = data.posts || [], out = [], i;
        title(top.title || "Thread", "Forums");
        function said(one) { return make("div", { className: "card" }, [make("div", { className: "top" }, [face(one.author, "small"), String(one.author || "") + " ", make("small", {}, ago(one.createdAt))]), words(one.body || ""), picture(one.imageUrl)]); }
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
        list = make("div", { id: "userlist", css: "margin-top:16px" });
        fill($("page"), [make("div", { className: "narrow" }, [find, list])]);
      }
      looking = find.value.toLowerCase();
      function row(one) {
        return make("div", { className: "card someone" }, [mine && one.username !== mine ? make("button", { click: function () { go({ kind: "chat", source: "dm", target: one.username }); } }, "Message") : null,
          face(one.username, one.online ? "lit" : "dim"), make("div", { className: "what" }, [make("div", { className: "top" }, one.username + (one.isAdmin ? " (admin)" : "")), make("div", { className: "soft" }, shown(one.bio) || (one.online ? "online now" : "offline"))])]);
      }
      for (i = 0; i < all.length; i++) if (all[i].username.toLowerCase().indexOf(looking) >= 0) out.push(row(all[i]));
      unless("userlist", [looking, mine, all], function () { return out.length ? out : [empty("Nobody matches.", "Try fewer letters.")]; });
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
      var screens = [["green", "Green"], ["grey", "Grey"], ["dark", "Dark"]], now = saved("screen") || "green", row = [], i;
      function screen(one) { return make("button", { className: one[0] === now ? "main" : "", click: function () { saved("screen", one[0]); dress(); page(); } }, one[1]); }
      function option(name, about, set) { return make("div", { className: "option" }, [set ? make("div", { className: "set" }, set) : null, make("div", {}, name), make("div", { className: "soft" }, about)]); }
      function check(name) {
        var on = saved(name) === "1";
        return make("button", { className: "switch" + (on ? " main" : ""), id: "field-" + name, title: on ? "On" : "Off", click: function () { saved(name, on ? "0" : "1"); clock(); page(); } }, make("span", { css: "background:currentColor" }));
      }
      for (i = 0; i < screens.length; i++) row.push(screen(screens[i]));
      fill($("page"), [make("div", { className: "narrow", css: "max-width:576px" }, make("div", { className: "card" }, [make("h2", {}, "This computer"), make("div", { className: "soft", css: "font-size:12px;margin-bottom:12px" }, "Stored locally, just for this app."),
        option("Screen", "Green monitor, grey Windows 98, or its dark mode.", row), option("24-hour clock", "Switch the desk clock off AM/PM.", check("h24")),
        window.MaxNetApp ? option("Every message in Global", "Announce those too.", check("global")) : null,
        option("Notifications", window.MaxNetApp ? "Direct messages, mentions, invitations and news always show. The View menu has the sound, and one to try." : "These need the MaxNet app for old Macs. In a browser, the Pinboard and the window's title show what is new.")]))]);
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
  var hands = null;
  function clock() {
    var now = new Date(), h = now.getHours(), m = now.getMinutes(), s = now.getSeconds(), long = saved("h24") === "1", i, marks = [];
    function turn(it, by) { it.setAttribute("transform", "rotate(" + by + " 50 50)"); return it; }
    function hand(name, from, to, width) { return svg("line", { "class": name, x1: 50, x2: 50, y1: from, y2: to, "stroke-width": width }); }
    if (!hands) {
      hands = [hand("mark", 50, 28, 5), hand("minute", 50, 17, 3.5), hand("second-hand", 60, 13, 1.6)];
      for (i = 0; i < 12; i++) marks.push(turn(hand("mark", i % 3 ? 11 : 9, 15, i % 3 ? 1.5 : 3), i * 30));
      fill($("dial"), [svg("svg", { viewBox: "0 0 100 100", width: "100%", height: "100%" }, [svg("circle", { "class": "rim", cx: 50, cy: 50, r: 46, "stroke-width": 3 }), svg("circle", { "class": "plate", cx: 50, cy: 50, r: 38, stroke: "none" })].concat(marks, hands, [svg("circle", { "class": "rim", cx: 50, cy: 50, r: 3, "stroke-width": 2 })]))]);
    }
    turn(hands[0], (h % 12 + m / 60) * 30); turn(hands[1], (m + s / 60) * 6); turn(hands[2], s * 6);
    unless("time", [h, m, long], function () { return [document.createTextNode((long ? (h < 10 ? "0" : "") + h : (h % 12 || 12) < 10 ? "0" + (h % 12) : String(h % 12 || 12)) + ":" + (m < 10 ? "0" : "") + m + (long ? "" : h < 12 ? " AM" : " PM"))]; });
    unless("day", now.getDay(), function () { return [document.createTextNode(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][now.getDay()])]; });
    unless("date", now.toDateString(), function () { return [document.createTextNode(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][now.getMonth()] + " " + now.getDate() + ", " + now.getFullYear())]; });
  }
  function touched() { var was = idle(); lastTouched = +new Date(); if (was) { refresh(); drawn = ""; page(); } }
  document.onmousemove = document.onmousedown = document.onkeydown = touched;
  $("page").onscroll = function () { var p = $("page"); if (p.scrollHeight !== height) follow(); else atEnd = p.scrollHeight - p.scrollTop - p.clientHeight < 60; };
  $("words").onkeydown = function (event) { touched(); if (event.keyCode === 13 && !event.shiftKey && !event.isComposing && event.which !== 229) { $("writer").onsubmit(); return false; } };
  window.legacyTest = { idle: function () { lastTouched = 0; }, refresh: refresh };

  fill($("box").getElementsByTagName("button")[0], [icon("send")]); $("box").getElementsByTagName("button")[0].className = "second";
  dress(); clock(); side(); pins(); page(); refresh();
  window.onresize = follow;
  setInterval(clock, 1000);
  setInterval(refresh, 15000);
  setInterval(function () { if (view.kind === "chat" || view.kind === "network" || view.kind === "thread") page(); }, 5000);
  setInterval(watchGlobal, 10000);
}());
