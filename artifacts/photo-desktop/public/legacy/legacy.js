/* MaxNet for old browsers. Written the old way on purpose: see the note in index.html.
   The app for old Macs (legacy-mac/) adds window.MaxNetApp, for notifications and for choosing pictures. */
(function () {
  "use strict";
  var API = "/companion/api/desktop/", SITE = "https://moonbat.ddns.net";
  var state = null, view = { kind: "chat", source: "global" }, online = false;
  var lastTouched = +new Date(), drawn = "", drafts = {}, asked = 0, known = null, globalSeen = null;
  var may = {}, mayFor = "", mayAt = 0; // what the signed-in person may do as staff; the site checks every action itself
  var $ = function (id) { return document.getElementById(id); };

  /* ---- small helpers ---- */

  function make(tag, options, inside) { // a button's type can only be set as an attribute in engines this old
    var it = document.createElement(tag), name, i;
    options = options || {};
    for (name in options) if (options.hasOwnProperty(name)) {
      if (name === "click") it.onclick = options[name];
      else if (name === "css") it.style.cssText = options[name];
      else if (name in it && name !== "maxlength" && !(tag === "button" && name === "type")) it[name] = options[name];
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
  /** Like fill, but what is there already stays where it is. Taking a picture out and putting it back makes old browsers blink and lose their place. */
  function settle(place, inside) {
    var i, at = place.firstChild, next;
    for (i = 0; i < inside.length; i++) if (inside[i]) inside[i].stays = true;
    while (at) { next = at.nextSibling; if (!at.stays) place.removeChild(at); at = next; }
    at = place.firstChild;
    for (i = 0; i < inside.length; i++) if (inside[i]) {
      inside[i].stays = false;
      if (inside[i] === at) at = at.nextSibling; else place.insertBefore(inside[i], at);
    }
  }
  var kept = {};
  /** For one drawing of a list: gives back the piece made last time when nothing about it changed. */
  function keeper(list) {
    var old = kept[list] || {}, now = kept[list] = {};
    return function (key, build) { key = JSON.stringify(key); return (now[key] = now[key] || old[key] || build()); };
  }
  function unless(place, key, build) { // draws only what changed: pictures blink when they are drawn again
    key = JSON.stringify(key);
    if ($(place).drawnFrom === key) return;
    $(place).drawnFrom = key; settle($(place), build());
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
    back: ["m12 19-7-7 7-7","M19 12H5"],
    shield: ["M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z","m9 12 2 2 4-4"],
    search: ["m21 21-4.34-4.34","o11,11,8"],
    image: ["M16 5h6","M19 2v6","M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5","m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21","o9,9,2"],
    bin: ["M10 11v6","M14 11v6","M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6","M3 6h18","M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
    pin: ["M12 17v5","M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"],
    pencil: ["M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z","m15 5 4 4"],
    close: ["M18 6 6 18","m6 6 12 12"],
    person: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2","o9,7,4","M19 8L19 14","M22 11L16 11"]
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
  /* A phone saves a photo as the camera saw it, with a note saying which way is up. Browsers this old don't read the note. */
  var turns = {}, upright = null;
  function ownTurn(then) { // newer browsers turn the picture themselves, which a tiny one shows: it lies on its side
    if (upright !== null) { then(upright); return; }
    var it = new Image();
    it.onload = it.onerror = function () { upright = it.width < it.height; then(upright); };
    it.src = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAFA3PEY8MlBGQUZaVVBfeMiCeG5uePWvuZHI////////////////////////////////////////////////////2wBDAVVaWnhpeOuCguv/////////////////////////////////////////////////////////////////////////wAARCAABAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/ALQAf//Z";
  }
  function noted(text) {
    var start = text.indexOf("Exif\0\0") + 6, little = text.charAt(start) === "I", at, count, i;
    function number(at, bytes) { var all = 0, i; for (i = 0; i < bytes; i++) all = all * 256 + (text.charCodeAt(at + (little ? bytes - 1 - i : i)) & 255); return all; }
    if (start < 6) return 1;
    at = start + number(start + 4, 4); count = number(at, 2);
    for (i = 0; i < count && at + 14 <= text.length; i++, at += 12) if (number(at + 2, 2) === 274) return number(at + 10, 2);
    return 1;
  }
  function turnOf(src, then) {
    if (/^(data|blob):|[?&]url=/.test(src)) return;
    if (turns[src]) { then(turns[src]); return; }
    ownTurn(function (does) {
      if (does) return;
      var ask = new XMLHttpRequest();
      ask.open("GET", src, true);
      if (ask.overrideMimeType) ask.overrideMimeType("text/plain; charset=x-user-defined");
      ask.setRequestHeader("Range", "bytes=0-8191");
      ask.onreadystatechange = function () {
        if (ask.readyState !== 4 || (ask.status !== 200 && ask.status !== 206)) return;
        try { turns[src] = noted(ask.responseText.slice(0, 8192)); } catch (problem) { turns[src] = 1; }
        then(turns[src]);
      };
      ask.send(null);
    });
  }
  /** Turns a picture that has loaded, in a frame of the size it then has. */
  function turn(image, wide, high, then) {
    var tall = image.naturalHeight, broad = image.naturalWidth, src = image.src;
    if (image.turned || !broad) return;
    turnOf(src, function (note) {
      if (!(note > 1 && note < 9) || image.turned || !image.parentNode || image.src !== src) return;
      var side = note > 4, angle = note === 3 || note === 4 ? 180 : note === 6 || note === 7 ? 90 : note === 5 || note === 8 ? 270 : 0, mirrored = note === 2 || note === 4 || note === 5 || note === 7;
      var scale = Math.min(1, wide() / (side ? tall : broad), high / (side ? broad : tall)), w = Math.round(broad * scale), h = Math.round(tall * scale), how = "rotate(" + angle + "deg)" + (mirrored ? " scaleX(-1)" : "");
      var frame = make("span", { className: "turned", css: "width:" + (side ? h : w) + "px;height:" + (side ? w : h) + "px" });
      image.turned = true;
      image.parentNode.replaceChild(frame, image); frame.appendChild(image);
      image.style.cssText = "width:" + w + "px;height:" + h + "px;left:" + ((side ? h : w) - w) / 2 + "px;top:" + ((side ? w : h) - h) / 2 + "px;-webkit-transform:" + how + ";-moz-transform:" + how + ";transform:" + how;
      if (then) then();
    });
  }
  function whole(src) {
    var image = make("img", {}), it = make("div", { id: "whole", click: function () { document.body.removeChild(it); } }, image);
    document.body.appendChild(it);
    image.onload = function () { turn(image, function () { return it.offsetWidth; }, it.offsetHeight); };
    image.src = src;
  }
  function picture(url) {
    if (!url) return null;
    // Old Macs can't reach KLIPY, whose GIFs come through the site for them.
    var it = make("img", { className: "picture", src: /^https:\/\/static\.klipy\.com\//.test(url) ? API + "gif?url=" + encodeURIComponent(url) : local(url), alt: "" });
    it.onclick = function () { whole(it.src); };
    it.onload = function () { follow(); turn(it, function () { return (it.parentNode.offsetWidth || 400) - 4; }, 260, follow); };
    it.onerror = function () { if (it.parentNode) it.parentNode.replaceChild(make("div", { className: "soft" }, "[A picture this computer can't show]"), it); };
    return it;
  }
  function person(name) {
    var all = state ? state.users : [], i;
    if (state && state.user && state.user.username === name) return state.user; // knows a new picture first
    for (i = 0; i < all.length; i++) if (all[i].username === name) return all[i];
    return null;
  }
  function visit(name) { return function (event) { if (event && event.stopPropagation) event.stopPropagation(); go({ kind: "profile", target: name }); }; }
  function who(name, className, color) { return make("span", { className: "who " + (className || ""), title: "Open the profile of " + name, click: visit(name), css: color ? "color:" + color + (saved("screen") === "grey" || saved("screen") === "dark" ? "" : ";text-shadow:0 0 6px rgba(" + [1, 3, 5].map(function (at) { return parseInt(color.slice(at, at + 2), 16); }).join() + ",.38)") : "" }, name); }
  function rankColor(name) { // for names in chats, while that is switched on
    var color = saved("ranks") === "1" && (person(name) || {}).rankColor;
    return color ? saved("screen") === "grey" ? color.light : color.dark : "";
  }
  function facing(name, kind) { var it = face(name, kind); it.className += " open"; it.onclick = visit(name); return it; }
  function initials(name) {
    var parts = String(name || "").replace(/[^a-zA-Z0-9 _\-]/g, "").split(/[ _\-]+/), out = [], i;
    for (i = 0; i < parts.length; i++) if (parts[i]) out.push(parts[i]);
    return (out.length > 1 ? out[0].charAt(0) + out[1].charAt(0) : String(name || "?").slice(0, 2)).toUpperCase();
  }
  var loaded = {}; // pictures this page has shown before, which need no initials in their place
  function face(name, kind, url) { // kind: "small", or "lit" and "dim" for who is online and who isn't
    var who = url === undefined ? person(name) : null, it = make("span", { className: "face " + (kind || "") }, initials(name)), image;
    url = url || (who && who.avatarUrl);
    if (kind === "lit" || kind === "dim") it.title = kind === "lit" ? "online" : "offline";
    if (url) {
      image = make("img", { alt: "" });
      image.onload = function () { loaded[url] = true; if (image.parentNode !== it) fill(it, [image]); };
      image.src = local(url);
      if (loaded[url]) fill(it, [image]);
    }
    return it;
  }
  function presence(name) { return (person(name) || {}).online ? "lit" : "dim"; }
  function lamp(lit) { return make("span", { className: "lamp" + (lit ? " lit" : "") }); }
  function idle() { return +new Date() - lastTouched > 5 * 60000; }

  function call(method, path, data, done) {
    var ask = new XMLHttpRequest(), over = false;
    var finish = function (problem, answer) { if (over) return; over = true; clearTimeout(limit); done(problem, answer); };
    var text = data ? JSON.stringify(data) : null, limit = setTimeout(function () { finish("MaxNet took too long to answer."); ask.abort(); }, text && text.length > 1e5 ? 300000 : 30000); // pictures take a while
    ask.open(method, path.charAt(0) === "/" ? path : API + path, true);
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
    ask.send(text);
  }
  function act(data, done) { call("POST", "action", data, done || function () {}); }
  function site(path, done) { call("GET", "site?path=" + encodeURIComponent(path), null, done); }
  function change(method, path, payload, done) { call("POST", "site", { method: method, path: path, payload: payload }, done); }
  var noticed = 0; // until when what it says should stay readable
  function notice(text, passing) { // passing: about the connection, so the next answer takes it away
    noticed = text && !passing ? +new Date() + 10000 : 0;
    $("notice").style.display = text ? "block" : "none";
    fill($("notice"), [document.createTextNode(text || "")]);
    dress();
  }

  /* ---- choosing pictures ---- */

  var chosen = null;
  window.takePicture = function (url, problem) { var done = chosen; chosen = null; if (done && (url || problem)) done(url ? null : problem, url); };
  /** Asks for a picture and gives back its data: address, at most `longest` across and `most` long. The app does it itself: its engine can't read files. */
  function choose(longest, most, square, done) {
    var app = window.MaxNetApp, input;
    function give(url, problem) { if (chosen === done) window.takePicture(url, problem); } // unless another one was asked for since
    chosen = done;
    if (app) {
      if (app.picture) app.picture(longest, most, square); else window.takePicture("", "Sending pictures needs the newest version of this app. Download it again from the MaxNet site.");
      return;
    }
    if (!window.FileReader) { window.takePicture("", "This browser is too old to send pictures. The MaxNet app for old Macs can."); return; }
    if ($("chooser")) document.body.removeChild($("chooser"));
    input = make("input", { type: "file", id: "chooser", accept: "image/png,image/jpeg,image/gif", css: "position:absolute;left:-999px;top:0;width:9px" });
    input.onchange = function () {
      var file = input.files[0], reader = new FileReader();
      if (!file) return;
      reader.onerror = function () { give("", "That picture could not be read."); };
      reader.onload = function () { shrink(String(reader.result), longest, most, square, give); };
      reader.readAsDataURL(file);
    };
    document.body.appendChild(input); input.click();
  }
  function shrink(url, longest, most, square, give) {
    var image = new Image();
    image.onerror = function () { give("", "This browser can't read that picture. Try a JPEG or PNG."); };
    image.onload = function () {
      var w = image.width, h = image.height, side = Math.min(w, h), size = longest, paper = document.createElement("canvas"), pen = paper.getContext("2d"), scale, made;
      if (url.length <= most && /^data:image\/(png|jpeg|gif);/.test(url) && (/^data:image\/gif/.test(url) || (Math.max(w, h) <= longest && (!square || w === h)))) { give(url, ""); return; }
      if (/^data:image\/gif/.test(url)) { give("", "That GIF is too large to send. Choose a smaller one."); return; }
      do {
        scale = Math.min(1, size / (square ? side : Math.max(w, h)));
        paper.width = Math.max(1, Math.round((square ? side : w) * scale)); paper.height = Math.max(1, Math.round((square ? side : h) * scale));
        pen.fillStyle = "#fff"; pen.fillRect(0, 0, paper.width, paper.height);
        pen.drawImage(image, (paper.width - w * scale) / 2, (paper.height - h * scale) / 2, w * scale, h * scale);
        made = paper.toDataURL("image/jpeg", 0.85); size = size * 0.75;
      } while (made.length > most && size > 100);
      give(made.length > most ? "" : made, "That picture could not be made ready to send.");
    };
    image.src = url;
  }

  /* ---- the frame around the page ---- */

  function dress() {
    document.body.className = (saved("screen") || "green") + ($("channels").firstChild ? " roomy" : "") + ($("writer").style.display === "none" ? "" : " writing") + ($("notice").style.display === "none" ? "" : " noticed") + ($("attached").firstChild ? " attaching" : "");
    follow();
  }
  function same(a, b) { return a.kind === b.kind && a.source === b.source && a.target === b.target; }
  function room() { var i; for (i = 0; state && i < state.rooms.length; i++) if (state.rooms[i].id === view.target) return state.rooms[i]; return null; }
  function channels(of) { var out = [], i; for (i = 0; of && i < of.channels.length; i++) if (of.channels[i].kind !== "voice") out.push(of.channels[i]); return out; }
  function item(to, count, picture, name, about, at) { // a conversation
    return make("div", { className: "item chat" + (same(view, to) ? " on" : ""), click: function () { go(to); } }, [count ? make("span", { className: "count" }, count > 99 ? "99+" : String(count)) : null, picture,
      make("div", { className: "what" }, [make("div", { className: "top" }, [at ? make("small", {}, ago(at)) : null, shown(name)]), make("div", { className: "soft" }, shown(about) || "\u00a0")])]);
  }
  var PAGES = [["Site News", "news"], ["The Network", "network"], ["Forums", "forums"], ["Users", "users"], ["Settings", "settings"]], STAFF = ["Staff tools", "moderation"];
  var ON = { thread: "forums", newthread: "forums", editnews: "news", profile: "users", flagchat: "moderation" }; // which button a page belongs to
  function side() {
    var user = state && state.user, all = user ? state.rooms.concat(state.conversations) : [], i, faces = [];
    for (i = 0; i < all.length; i++) if (all[i].username) faces.push(presence(all[i].username), (person(all[i].username) || {}).avatarUrl);
    unless("menu", [view.kind, !!(user && may.canOpen)], function () {
      var menu = [], i, all = user && may.canOpen ? PAGES.concat([STAFF]) : PAGES, on = ON[view.kind] || view.kind;
      function one(page) { return make("div", { className: "item" + (on === page[1] ? " on" : "") + (all.length > 5 ? " tight" : ""), css: "width:" + 100 / all.length + "%", click: function () { go({ kind: page[1] }); } }, [framed(page[1] === "moderation" ? "shield" : page[1]), page[0]]); }
      for (i = 0; i < all.length; i++) menu.push(one(all[i]));
      return menu;
    });
    unless("chats", [!state, view, user && user.username, all, faces, minute()], chats);
  }
  function chats() {
    var out = [], i, one, user = state && state.user, rooms, people, keep = keeper("chats");
    function chat(to, count, kind, name, about, at, url) { // kind: who is online, for people
      return keep([to, same(view, to), count, kind, name, about, at && ago(at), url], function () { return item(to, count, face(name, kind, url), name, about, at); });
    }
    function unreadFirst(a, b) { return (b.unread > 0 ? 1 : 0) - (a.unread > 0 ? 1 : 0) || when(b.lastAt) - when(a.lastAt) || String(a.name).localeCompare(String(b.name)); }
    out.push(item({ kind: "chat", source: "global" }, 0, framed("global", "second"), "Global", "Everyone on MaxNet"));
    if (user) {
      rooms = state.rooms.slice().sort(unreadFirst); people = state.conversations.slice().sort(unreadFirst);
      out.push(make("div", { className: "heading" }, [icon("users"), make("span", { title: "Start a room", click: function () { go({ kind: "newroom" }); } }, icon("plus")), make("span", { click: join }, "join"), "Rooms"]));
      for (i = 0; i < rooms.length; i++) { one = rooms[i]; out.push(chat({ kind: "chat", source: "room", target: one.id }, one.unread, "", one.name, one.members.length + (one.members.length === 1 ? " member" : " members"), null, one.avatarUrl || null)); }
      if (!rooms.length) out.push(make("div", { className: "none soft" }, "No rooms yet. Press + to start one, or join with a code."));
      out.push(make("div", { className: "heading" }, [icon("direct"), make("span", { title: "New message", click: function () { go({ kind: "users" }); } }, icon("plus")), "Direct"]));
      for (i = 0; i < people.length; i++) { one = people[i]; out.push(chat({ kind: "chat", source: "dm", target: one.username }, one.unread, presence(one.username), one.username, one.lastBody, one.lastAt, (person(one.username) || {}).avatarUrl || null)); }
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
      var keep = keeper("pins");
      function kept(one) { return keep([one, user && user.username, ago(one.createdAt)], function () { return pin(one); }); }
      for (var i = 0; i < all.length && out.length < 60; i++) if (filter === "all" || (filter === "unread" ? !all[i].read : all[i].kind === filter)) out.push(kept(all[i]));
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
      return !state ? [] : user ? [make("button", { className: "leave", click: function () { act({ action: "logout" }, function () { known = null; refresh(function () { go({ kind: "chat", source: "global" }); }); }); } }, [icon("out"), "Sign out"]), make("div", { className: "me" }, [facing(user.username), make("br"), user.username])]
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
  var aim = null; // something to keep in view until somebody scrolls
  function follow() { // stays at the newest message, also when pictures above it arrive later
    var place = $("page");
    if (aim && aim.parentNode) place.scrollTop += aim.getBoundingClientRect().top - place.getBoundingClientRect().top - 100;
    if (view.kind === "chat" && atEnd) place.scrollTop = 1e7;
    height = place.scrollHeight;
  }
  var before = null, latest = null, finding = null;
  function go(to) {
    var words = $("words");
    drafts[draftKey()] = words.value;
    if (draftKey(to) !== draftKey()) before = view;
    view = to; drawn = ""; atEnd = true; asked++; opened = null; lastRead = 0; latest = null; finding = null; chosen = null; aim = null; kept.page = null;
    fill($("page"), []); wipe("tools"); edge(); wipe("channels"); open("find", []); open("sheet", []); attach(null); $("page").scrollTop = 0; there = [];
    $("writer").style.display = "none";
    notice("");
    words.value = drafts[draftKey()] || "";
    side(); page(true);
  }
  function draftKey(of) { of = of || view; return [of.kind, of.source, of.target, of.channel, of.id].join("/"); }
  function wipe(place) { fill($(place), []); $(place).drawnFrom = null; }
  function open(place, inside) { fill($(place), inside); $(place).style.display = inside.length ? "block" : "none"; } // ":empty" isn't looked at again in engines this old
  function tools(key, build) { unless("tools", key, build); $("head").className = $("head").className.replace(" tooled", "") + ($("tools").firstChild ? " tooled" : ""); edge(); }
  function edge() { $("title").style.right = $("about").style.right = $("tools").firstChild ? $("tools").offsetWidth + 24 + "px" : ""; } // the name gets what the buttons leave
  function press(label, does, className, options) { options = options || {}; options.type = "button"; options.className = className || ""; options.click = does; return make("button", options, label); }
  function small(name, hint, does, className) { return press(icon(name), does, "small " + (className || ""), { title: hint, "aria-label": hint }); }
  function link(label, to) { return press(label, function () { go(to); }); }
  function back() { var to = before && before.kind !== view.kind ? before : { kind: "chat", source: "global" }; return press("Back", function () { go(to); }); }
  function say(place, text) { fill(place, text ? [document.createTextNode(text)] : []); }
  /** A bin that asks first. */
  function bin(what, erase, after) {
    var it = small("bin", "Delete " + what, function (event) {
      if (event && event.stopPropagation) event.stopPropagation();
      if (!window.confirm("Delete " + what + "? This can't be undone.")) return;
      it.disabled = true;
      erase(function (problem) { it.disabled = false; if (problem) { notice(problem); return; } if (after) after(); else { drawn = ""; page(); } });
    }, "bin");
    return it;
  }
  function gone(path) { return function (done) { change("DELETE", path, {}, done); }; }
  /** A form with one thing to do. `send` gets the answer to give: a problem, or nothing when it worked. */
  function form(inside, label, send, css, more) {
    var error = make("div", { className: "error" }), button = make("button", { type: "submit", className: "main" }, label);
    var it = make("form", { className: "card", css: css || "" }, inside.concat([error, make("div", { className: "row" }, [button].concat(more || []))]));
    it.onsubmit = function () {
      if (button.disabled) return false;
      button.disabled = true; say(error, "");
      send(function (problem, good) { button.disabled = false; say(error, problem || good); error.className = "error" + (problem ? "" : " good"); });
      return false;
    };
    return it;
  }
  function named(label, control) { return make("div", {}, [make("label", {}, label), control]); }
  var LITTLE = "max-width:420px;margin:30px auto";
  /** Pages have an icon and their line above the name, conversations a face and theirs below it. */
  function title(name, about, kind, url) {
    var chat = view.kind === "chat", look = "bar lit-bar" + (chat ? "" : " pane") + ($("tools").firstChild ? " tooled" : "");
    unless("title", name, function () { return [document.createTextNode(shown(name))]; }); unless("about", about, function () { return [document.createTextNode(shown(about))]; });
    if ($("head").className !== look) $("head").className = look;
    unless("badge", [chat, view.kind, name, kind, url], function () { return [!chat || kind === "global" ? framed(chat ? "global" : { signin: "into", signup: "into", join: "users", newroom: "users", room: "users", moderation: "shield", flagchat: "shield" }[view.kind] || ON[view.kind] || view.kind, chat ? "second" : "") : face(name, kind, url)]; });
  }
  var attached = null; // { media: a picture's data: address } or { gif, preview, title }
  function attach(it) {
    attached = it;
    unless("attached", it && [it.gif || it.media.length, +new Date()], function () { return it ? [small("close", "Remove", function () { attach(null); }), make("img", { src: it.media || it.preview, alt: "" }), make("div", { className: "soft" }, it.title)] : []; });
    dress();
  }
  function pick() { choose(2048, view.kind === "thread" ? 2900000 : 4190000, false, function (problem, url) { if (problem) notice(problem); else { notice(""); attach({ media: url, title: "A picture to send" }); } }); }
  function gifs() { // looks for GIFs on KLIPY
    if ($("sheet").firstChild) { open("sheet", []); return; }
    var find = field("gif", { type: "text", placeholder: "Search GIFs" }), found = make("div", { className: "gifs" }), turn = 0, timer = null;
    function tell(big, small) { fill(found, [empty(big, small)]); }
    function one(gif) { return make("img", { src: API + "gif?url=" + encodeURIComponent(gif.preview), alt: gif.title, title: gif.title, click: function () { open("sheet", []); attach({ gif: gif.url, preview: this.src, title: gif.title }); $("words").focus(); } }); }
    function look() {
      var mine = ++turn;
      if (!find.value.replace(/\s/g, "")) { fill(found, []); return; }
      call("GET", "gifs?q=" + encodeURIComponent(find.value), null, function (problem, all) {
        if (mine !== turn) return;
        if (problem || !all.length) { tell(problem ? "No GIFs." : "Nothing found.", problem || "Try another word."); return; }
        for (var i = 0, out = []; i < all.length; i++) out.push(one(all[i]));
        fill(found, out);
      });
    }
    find.onkeyup = function () { clearTimeout(timer); timer = setTimeout(look, 500); };
    open("sheet", [make("div", { className: "row" }, [press("Close", function () { open("sheet", []); }), make("div", { css: "overflow:hidden" }, find)]), found, make("div", { className: "soft" }, "GIFs by KLIPY")]);
    find.focus();
  }
  /* Messages are shown before the site has them, and go out one after the other. */
  var waiting = [], sending = false, sent = 0;
  function post(text, more, to, known) {
    waiting.push({ id: "waiting-" + (++sent), key: draftKey(), to: to, text: text, more: more, known: known, author: state.user.username, at: new Date().toISOString(), problem: "" });
    atEnd = true; deliver(); if (latest) latest();
  }
  function deliver() {
    var i, one = null;
    for (i = 0; i < waiting.length && !one; i++) if (!waiting[i].problem && !waiting[i].gone) one = waiting[i];
    if (sending || !one) return;
    if (!state.user || state.user.username !== one.author) { drop(one); deliver(); return; } // signed out meanwhile
    sending = true;
    act({ action: "send", source: one.to.source, target: one.to.target, channel: one.to.channel, body: one.text, mediaDataUrl: one.more.media, gifUrl: one.more.gif }, function (problem) {
      var soon = /^Please wait (\d+)s before sending/.exec(problem || ""); // Global has a short pause between messages
      if (soon) { setTimeout(function () { sending = false; deliver(); }, soon[1] * 1000); return; }
      sending = false; one.problem = problem || ""; one.gone = problem ? 0 : +new Date(); deliver();
      if (one.key !== draftKey()) { if (!problem) drop(one); } else if (problem) { if (latest) latest(); } else page();
    });
  }
  function queued() { var out = [], i; for (i = 0; i < waiting.length; i++) out.push(waiting[i].id, waiting[i].problem); return out; }
  var ours = {}; // pictures sent from here, which needn't be fetched again
  function drop(one) { var left = [], i; for (i = 0; i < waiting.length; i++) if (waiting[i] !== one) left.push(waiting[i]); waiting = left; }
  /** What the site doesn't have yet. A message is there once one from the same person arrived that wasn't there before. */
  function unsent(all) {
    var out = [], taken = {}, i, j, one, found, mine = [], id;
    for (i = 0; i < waiting.length; i++) if (waiting[i].key === draftKey() && state.user && waiting[i].author === state.user.username) mine.push(waiting[i]);
    for (i = 0; i < mine.length; i++) {
      one = mine[i]; found = null;
      for (j = 0; j < all.length && !found && !one.problem; j++) if (all[j].author === one.author && !one.known[all[j].id] && !taken[all[j].id]) found = all[j].id;
      if (found) { taken[found] = true; if (one.more.media) ours[found] = one.more.media; }
      if (found && one.gone) { drop(one); for (id = 0; id < waiting.length; id++) waiting[id].known[found] = true; }
      else if (one.gone && +new Date() - one.gone > 15000) drop(one); // somebody deleted it at once
      else if (!found) out.push(one);
    }
    return out;
  }
  function writer(hint, most, send, extras, quick) { // extras: 1 for pictures, 2 for GIFs as well; quick: doesn't wait for the site
    unless("extras", extras || 0, function () { return [extras ? small("image", "Send a picture", pick) : null, extras > 1 ? press("GIF", gifs, "small gif", { title: "Search GIFs" }) : null]; });
    $("box").className = "extras" + (extras || 0);
    $("writer").style.display = "block"; dress();
    var words = $("words"), button = $("writer").getElementsByTagName("button")[0];
    words.placeholder = hint; words.setAttribute("maxlength", most);
    $("writer").onsubmit = function () {
      var text = words.value.replace(/^\s+|\s+$/g, "").slice(0, most), key = draftKey();
      if ((!text && !attached) || button.disabled) return false;
      if (quick) { send(text, null, attached || {}); drafts[key] = ""; words.value = ""; if ($("notice").style.display !== "none") notice(""); if (attached) attach(null); return false; }
      button.disabled = true;
      send(text, function (problem) {
        button.disabled = false;
        if (problem) { notice(problem); return; }
        drafts[key] = "";
        if (key === draftKey()) { words.value = ""; atEnd = true; notice(""); attach(null); page(); }
      }, attached || {});
      return false;
    };
  }
  function empty(big, small) { return make("div", { className: "empty" }, [make("h2", {}, big), make("div", { className: "soft" }, small)]); }
  /** Asks for something and draws it, unless another page was opened meanwhile or nothing changed. */
  function show(ask, draw) {
    var turn = asked, can = may; // what `draw` was made for
    ask(function (problem, answer) {
      if (turn !== asked) return;
      if (problem === "password required") { locked(); return; }
      if (problem) { if (!drawn) fill($("page"), [empty("No answer.", problem)]); else if (+new Date() > noticed) notice(problem, true); return; }
      if (drawn && $("notice").style.display !== "none" && +new Date() > noticed) notice("");
      latest = function () {
        var now = JSON.stringify([answer, can, finding, queued()]) + minute(), place = $("page"), top = place.scrollTop, mark = place.firstChild, from;
        if (now === drawn) return;
        while (mark && mark.offsetTop + mark.offsetHeight <= top) mark = mark.nextSibling; // what somebody reading older messages is looking at
        from = mark ? mark.offsetTop : 0;
        drawn = now; settle(place, draw(answer));
        place.scrollTop = mark && mark.parentNode === place ? top + mark.offsetTop - from : top;
        follow();
      };
      latest();
    });
  }
  function locked() {
    if (drawn === "form") return;
    drawn = "form"; $("writer").style.display = "none"; dress();
    var password = field("password", { type: "password" });
    fill($("page"), [form([make("h2", {}, "This thread is locked"), named("Password", password)], "Unlock", function (done) {
      change("POST", "/forum/threads/" + view.id + "/unlock", { password: password.value }, function (problem) { if (problem) done(problem); else go(view); });
    }, LITTLE)]); password.focus();
  }
  function invitation(invite, mine) { // an invitation to a room, in a conversation
    return make("div", { className: "asked" }, [make("small", {}, mine ? "You sent an invite" : "Room invite"), make("div", {}, (mine ? "To " : "You're invited to ") + shown(invite.roomName) + "."),
      !mine && invite.state === "waiting" && invite.code ? make("button", { className: "main", click: function () { accept(invite.code, invite.room, this); } }, "Accept invite")
        : !mine && invite.state === "joined" ? make("button", { click: function () { go({ kind: "chat", source: "room", target: invite.room }); } }, "Open room")
        : make("div", { className: "soft" }, invite.state === "joined" ? "Accepted." : invite.state === "waiting" ? "Waiting for an answer." : "This invite is no longer valid.")]);
  }
  function field(name, options) { options.id = "field-" + name; options.name = name; return make(options.rows ? "textarea" : "input", options); }
  function select(name, options, now) { // options: [value, label]
    var it = make("select", { id: "field-" + name }), i;
    for (i = 0; i < options.length; i++) it.appendChild(make("option", { value: options[i][0] }, options[i][1]));
    it.value = now;
    return it;
  }
  function has(list, name) { for (var i = 0; i < list.length; i++) if (list[i].toLowerCase() === String(name).toLowerCase()) return true; return false; }
  function runs(here) { return !!here && !!state.user && has([here.owner].concat(here.moderators), state.user.username); } // owns the room or moderates it
  function member(name, inside) { return make("div", { className: "option member" }, [make("div", { className: "set" }, inside), facing(name, "small"), who(name)]); }

  var draw = {
    chat: function () {
      var user = state && state.user, here = room(), list = channels(here), channel = null, i, path = "messages?source=" + view.source, name, about, kind = "global", url, most = 500, canDelete = view.source === "global" && !!may.canDeleteMessages, keep;
      if (view.source === "room") {
        if (!state) return;
        if (!here) { title("Room", ""); fill($("page"), [empty("That room is gone.", "You may have left it, or it was removed.")]); return; }
        for (i = 0; i < list.length; i++) if (!channel || list[i].id === view.channel) channel = list[i];
        name = here.name; about = here.description || "owned by " + here.owner; most = 2000; kind = ""; url = here.avatarUrl || null; canDelete = !!user && (user.isAdmin || runs(here));
        if (!channel) tools([here.id], function () { return [link("Room", { kind: "room", target: here.id })]; });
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
      tools([view, finding !== null], function () {
        if (finding !== null) return [small("close", "Stop searching", look)];
        return [small("search", "Search messages", look), here ? small("person", "Invite to this room", function () { go({ kind: "room", target: here.id, invite: true }); }) : null, here ? small("users", "Members and settings of this room", function () { go({ kind: "room", target: here.id }); }) : null,
          view.source === "dm" ? small("users", "Profile", visit(view.target)) : null];
      });
      if (user && $("writer").style.display === "none") writer("Say something in " + name, most, function (text, done, more) {
        var known = {}, i; for (i = 0; i < there.length; i++) known[there[i].id] = true;
        post(text, more, { source: view.source, target: view.target || undefined, channel: channel ? channel.id : undefined }, known);
      }, 2, true);
      function erase(one) { return bin("this message from " + one.author, view.source === "global" ? gone("/chat/" + one.id) : function (done) { act({ action: "deleteMessage", source: "room", target: here.id, channel: channel.id, messageId: one.id }, done); }); }
      function message(one, first) {
        var mine = !!user && one.author === user.username, it = keep([one, first, canDelete, mine, first && (person(one.author) || {}).avatarUrl, first && [saved("screen"), rankColor(one.author)]], function () {
          var age = first ? make("small", {}, "") : null;
          var made = make("div", { className: "message" + (first ? " first" : "") }, [canDelete ? erase(one) : null, first ? facing(one.author) : null, first ? make("div", { className: "top" }, [who(one.author, mine ? "mine" : "", rankColor(one.author)), " ", age]) : null,
            one.roomInvite ? invitation(one.roomInvite, mine) : one.body ? words(one.body) : null, picture(one.imageUrl && ours[one.id] || one.imageUrl), one.videoUrl ? make("div", { className: "soft" }, "[A video, for newer computers]") : null]);
          made.age = age;
          return made;
        });
        if (it.age && it.age.said !== ago(one.createdAt)) { it.age.said = ago(one.createdAt); say(it.age, it.age.said); }
        return it;
      }
      function unsaid(one, first) {
        return keep([one.id, first, one.problem, first && [saved("screen"), rankColor(one.author)]], function () {
          return make("div", { className: "message waiting" + (first ? " first" : "") }, [first ? facing(one.author) : null, first ? make("div", { className: "top" }, [who(one.author, "mine", rankColor(one.author)), " ", make("small", {}, "just now")]) : null, one.text ? words(one.text) : null,
            one.more.media || one.more.gif ? picture(one.more.media || one.more.gif) : null,
            one.problem ? make("div", { className: "error" }, ["Not sent. " + one.problem + " ", press("Try again", function () { one.problem = ""; deliver(); latest(); }), " ", press("Discard", function () { drop(one); latest(); })]) : null]);
        });
      }
      show(function (done) { call("GET", path, null, done); }, function (all) {
        var out = [], before, one, first, looking = (finding || "").toLowerCase(), shownToo = [], late = unsent(all);
        there = all; keep = keeper("page");
        if (looking) {
          for (i = 0; i < all.length; i++) if ((all[i].author + "\n" + all[i].body).toLowerCase().indexOf(looking) >= 0) shownToo.push(all[i]);
          all = shownToo;
          if (!all.length) return [empty("No matches.", "Try another word.")];
        }
        for (i = 0; i < all.length; i++) {
          one = all[i];
          first = !before || before.author !== one.author || when(one.createdAt) - when(before.createdAt) > 300000;
          out.push(message(one, first));
          before = one;
        }
        for (i = 0; i < late.length && !looking; i++) {
          one = late[i];
          first = !before || before.author !== one.author || when(one.at) - when(before.createdAt) > 300000;
          out.push(unsaid(one, first));
          before = { author: one.author, createdAt: one.at };
        }
        read(channel);
        if (out.length) out.push(keep("end", function () { return make("div", { className: "end" }); }));
        return out.length ? out : [empty("Blank page.", "Nobody has said anything here yet. Be first.")];
      });
    },
    news: function () {
      title("Site News", "From the front desk");
      if (!state) return;
      var user = state.user, from = JSON.stringify([state.news, may, user && user.username]), turn = asked, boxes = $("page").getElementsByTagName("textarea"), i;
      tools([!!user && !!may.canPostNews], function () { return [user && may.canPostNews ? link("Post news", { kind: "editnews" }) : null]; });
      if (drawn === from) return;
      for (i = 0; i < boxes.length; i++) if (boxes[i].value) return; // someone is writing a comment
      drawn = from;
      function one(it, whole) {
        var i, inside = [make("h2", {}, shown(it.title || "Site news")), words(it.body), make("div", { className: "row said" }, [
          user && (user.isAdmin || user.username === it.author) ? bin("the news post \"" + (it.title || "Site news") + "\"", gone("/news/" + it.id), again) : null,
          // Saving without the pictures loaded would remove them.
          whole && user && (user.isAdmin || user.username === it.author) ? small("pencil", "Edit", function () { go({ kind: "editnews", id: it.id }); }) : null,
          make("small", {}, [who(it.author), " - " + ago(it.createdAt)])])];
        for (i = 0; it.images && i < it.images.length; i++) inside.splice(2 + i, 0, picture(it.images[i]));
        inside.push(comments(it.id));
        return make("div", { className: "card" }, inside);
      }
      function again() { drawn = ""; refresh(); }
      site("/news", function (problem, all) { // the state has only the words
        var out = [], i;
        if (turn !== asked) return;
        allNews = problem ? null : all;
        if (problem) all = state.news;
        for (i = 0; i < all.length; i++) out.push(one(all[i], !problem));
        fill($("page"), [make("div", { className: "narrow" }, out.length ? out : [empty("No news.", "Nothing has been announced yet.")])]);
      });
    },
    editnews: function () {
      if (drawn) return;
      if (!state) { title("Site news", ""); return; }
      if (!state.user || !(view.id ? state.user : may.canPostNews)) { title("Site news", ""); fill($("page"), [empty("Not for you.", "Only staff can post news.")]); return; }
      var old = null, i, images, row = make("div", { className: "thumbs" }), more;
      for (i = 0; view.id && allNews && i < allNews.length; i++) if (String(allNews[i].id) === String(view.id)) old = allNews[i];
      if (view.id && !old) { go({ kind: "news" }); return; }
      drawn = "form"; images = old ? old.images.slice() : [];
      title(old ? "Edit news" : "Post news", "From the front desk");
      function thumbs() {
        var out = [], i;
        function one(at) { return make("span", { className: "thumb" }, [make("img", { src: images[at], alt: "" }), small("close", "Remove this picture", function () { images.splice(at, 1); thumbs(); })]); }
        for (i = 0; i < images.length; i++) out.push(one(i));
        fill(row, out); say(more, "Add a picture (" + images.length + "/8)"); more.disabled = images.length >= 8;
      }
      var name = field("title", { type: "text", maxlength: 200, value: old ? old.title : "" }), body = field("body", { rows: 12, maxlength: 20000, value: old ? old.body : "" }), turn = asked;
      more = press("", function () { choose(1000, 800000, false, function (problem, url) { if (turn !== asked) return; notice(problem || ""); if (url) { images.push(url); thumbs(); } }); }, "start");
      thumbs();
      fill($("page"), [make("div", { className: "narrow" }, form([named("Headline", name), named("What's the news?", body), row], old ? "Save" : "Post it", function (done) {
        if (!name.value && !body.value && !images.length) { done("Write something first."); return; }
        change(old ? "PATCH" : "POST", "/news" + (old ? "/" + old.id : ""), { title: name.value, body: body.value, images: images }, function (problem) { done(problem); if (!problem) refresh(function () { go({ kind: "news" }); }); });
      }, "", [link("Cancel", { kind: "news" }), more]))]);
      name.focus();
    },
    network: function () {
      title("The Network", "The MaxNet social feed");
      if (state && state.user && $("writer").style.display === "none") writer("What's going on?", 500, function (text, done, more) { change("POST", "/social/posts", { body: text, mediaDataUrl: more.media }, done); }, 1);
      show(function (done) { site("/social/feed", done); }, function (data) {
        var all = data instanceof Array ? data : data.posts || [], out = [], i;
        function post(one) {
          var like = make("button", { className: "start like" + (one.myLike ? " main" : ""), disabled: !(state && state.user), click: function () { like.disabled = true; change("POST", "/social/posts/" + one.id + "/like", {}, function (problem) { like.disabled = false; if (problem) notice(problem); else page(); }); } },
            [icon("heart"), String(one.likes || one.likeCount || 0)]);
          var image = one.mediaUrl || one.imageUrl, moving = String(one.mediaType || "").indexOf("video") === 0;
          return make("div", { className: "card" }, [state && state.user && (state.user.isAdmin || state.user.username === one.author) ? bin("this post from " + one.author, gone("/social/posts/" + one.id)) : null, make("div", { className: "top" }, [facing(one.author, "small"), who(one.author), " ", make("small", {}, ago(one.createdAt))]), words(one.body || ""), moving ? make("div", { className: "soft" }, "[A video, for newer computers]") : picture(image), make("div", { className: "row" }, like)]);
        }
        for (i = 0; i < all.length; i++) out.push(post(all[i]));
        return [make("div", { className: "narrow" }, out.length ? out : [empty("The feed is quiet.", "Nothing posted yet.")])];
      });
    },
    forums: function () {
      title("Forums", "Long-form arguments welcome");
      tools([!!(state && state.user)], function () { return [state && state.user ? link("New thread", { kind: "newthread" }) : null]; });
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
      if (state && state.user && $("writer").style.display === "none") writer("Write a reply", 2000, function (text, done, more) { change("POST", "/forum/threads/" + view.id + "/posts", { body: text, imageUrl: more.media }, done); }, 1);
      show(function (done) { site("/forum/threads/" + view.id, done); }, function (data) {
        var top = data.thread || data, posts = data.posts || [], out = [], i;
        var admin = !!(state && state.user && state.user.isAdmin), path = "/forum/threads/" + view.id;
        title(top.title || "Thread", "Forums");
        tools([admin, may.canDeleteMessages, top.pinned], function () {
          return [link("All", { kind: "forums" }), admin ? small("pin", top.pinned ? "Unpin" : "Pin to the top", function () { change("PATCH", path + "/pin", { pinned: !top.pinned }, function (problem) { if (problem) notice(problem); page(); }); }, top.pinned ? "main" : "") : null,
            may.canDeleteMessages ? bin("the thread \"" + top.title + "\" and its replies", gone(path), function () { go({ kind: "forums" }); }) : null];
        });
        function said(one, post) { return make("div", { className: "card" }, [post && may.canDeleteMessages ? bin("this post from " + one.author, gone("/forum/posts/" + one.id)) : null, make("div", { className: "top" }, [facing(one.author, "small"), who(String(one.author || "")), " ", make("small", {}, ago(one.createdAt))]), words(one.body || ""), picture(one.imageUrl)]); }
        if (top.body) out.push(said(top));
        for (i = 0; i < posts.length; i++) out.push(said(posts[i], true));
        return [make("div", { className: "narrow" }, out.length ? out : [empty("No replies yet.", "Be the first.")])];
      });
    },
    newthread: function () {
      title("New thread", "Forums");
      if (drawn) return;
      drawn = "form";
      var name = field("title", { type: "text", maxlength: 120 }), body = field("body", { rows: 10, maxlength: 2000 });
      fill($("page"), [make("div", { className: "narrow" }, form([named("Title", name), named("What you want to say", body)], "Post it", function (done) {
        if (!name.value || !body.value) { done("Fill in both."); return; }
        change("POST", "/forum/threads", { title: name.value, body: body.value }, function (problem, made) { done(problem); if (!problem) go(made.id ? { kind: "thread", id: made.id } : { kind: "forums" }); });
      }, "", [link("Cancel", { kind: "forums" })]))]); name.focus();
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
        return make("div", { className: "card open someone", click: visit(one.username) }, [mine && one.username !== mine ? make("button", { click: function (event) { event.stopPropagation(); go({ kind: "chat", source: "dm", target: one.username }); } }, "Message") : null,
          face(one.username, one.online ? "lit" : "dim"), make("div", { className: "what" }, [make("div", { className: "top" }, one.username + (one.isAdmin ? " (admin)" : "")), make("div", { className: "soft" }, shown(one.bio) || (one.online ? "online now" : "offline"))])]);
      }
      for (i = 0; i < all.length; i++) if (all[i].username.toLowerCase().indexOf(looking) >= 0) out.push(row(all[i]));
      unless("userlist", [looking, mine, all], function () { return out.length ? out : [empty("Nobody matches.", "Try fewer letters.")]; });
    },
    signin: function () {
      title("Sign in", "With your MaxNet account");
      if (drawn) return;
      drawn = "form";
      var name = field("name", { type: "text" }), password = field("password", { type: "password" });
      fill($("page"), [form([named("Username", name), named("Password", password)], "Sign in", function (done) {
        act({ action: "login", username: name.value, password: password.value }, function (problem) { done(problem); if (!problem) arrive(); });
      }, LITTLE, [press("Create an account", function () { go({ kind: "signup" }); }, "start")])]); name.focus();
    },
    signup: function () {
      title("Create an account", "One account for all of MaxNet");
      if (drawn) return;
      drawn = "form";
      var name = field("name", { type: "text", maxlength: 32 }), password = field("password", { type: "password", maxlength: 128 }), twice = field("again", { type: "password", maxlength: 128 });
      fill($("page"), [form([named("Username", name), named("Password", password), named("Password again", twice)], "Create it", function (done) {
        if (password.value !== twice.value) { done("The passwords are not the same."); return; }
        call("GET", "/api/auth/me", null, function (problem) { // introduces this computer first, as the site's own pages do
          if (problem) { done(problem); return; }
          call("POST", "/api/auth/signup", { username: name.value, password: password.value }, function (problem) { done(problem); if (!problem) arrive(); });
        });
      }, LITTLE, [press("I have an account", function () { go({ kind: "signin" }); }, "start")])]); name.focus();
    },
    profile: function () {
      title(view.target, "Profile");
      tools(before && before.kind, function () { return [back()]; });
      show(function (done) { site("/users/" + encodeURIComponent(view.target), done); }, function (data) {
        var one = data.user, me = state && state.user && state.user.username, image, url = one && one.avatarUrl;
        if (!one) return [empty("Nobody by that name.", "The account may have been renamed or removed.")];
        image = face(one.username, "big" + (presence(one.username) === "lit" ? " lit" : ""), url || null);
        if (url) { image.className += " open"; image.title = "See it large"; image.onclick = function () { whole(local(url)); }; }
        return [make("div", { className: "narrow", css: "max-width:576px" }, make("div", { className: "card" }, [make("div", { className: "person" }, [image, make("div", { className: "what" }, [make("h2", {}, one.username),
            make("div", { className: "soft" }, (one.isAdmin ? "Admin" : one.rank ? shown(one.rank) : "MaxNet member") + (presence(one.username) === "lit" ? ", online now" : one.lastSeen ? ", last here " + ago(one.lastSeen) : ""))])]),
          make("label", {}, "Bio"), words(one.bio || "No bio yet."), make("label", {}, "Prefers"), make("div", {}, { website: "The website", companion_app: "The companion app", both: "Both the website and the app" }[one.servicePreference] || "Not set"),
          me ? make("div", { className: "row" }, me === one.username ? link("Edit profile", { kind: "settings" }) : [press("Message", function () { go({ kind: "chat", source: "dm", target: one.username }); }, "main"),
            may.canBan ? link("Ban", { kind: "moderation", tab: "bans", name: one.username }) : null, may.canViewChatMutes ? link("Mute", { kind: "moderation", tab: "mutes", name: one.username }) : null]) : null]))];
      });
    },
    newroom: function () {
      title("Start a room", "Only people you invite can get in");
      if (drawn) return;
      drawn = "form";
      var name = field("name", { type: "text", maxlength: 80 }), about = field("about", { rows: 3, maxlength: 280 });
      fill($("page"), [form([named("Room name", name), named("What is it for? (optional)", about)], "Create room", function (done) {
        if (!name.value) { done("Give it a name."); return; }
        act({ action: "createRoom", name: name.value, description: about.value }, function (problem, made) { done(problem); if (!problem) refresh(function () { go({ kind: "chat", source: "room", target: made.id }); }); });
      }, LITTLE)]); name.focus();
    },
    room: function () { // everything about one room
      var here = room(), user = state && state.user, owner, invited, name;
      if (!state) return;
      if (!here || !user) { drawn = ""; wipe("tools"); title("Room", ""); fill($("page"), [empty("That room is gone.", "You may have left it, or it was removed.")]); return; }
      owner = has([here.owner], user.username);
      title(here.name, "Room, owned by " + here.owner);
      tools(here.id, function () { return [link("Back", { kind: "chat", source: "room", target: here.id })]; });
      function does(data, sure) { // an action on this room
        return function () { if (sure && !window.confirm(sure)) return; data.target = here.id; act(data, function (problem) { notice(problem || ""); refresh(); }); };
      }
      if (drawn !== "form") {
        drawn = "form"; invited = make("div", { className: "code", css: "display:none" }); var guest = field("guest", { type: "text", maxlength: 64, placeholder: "Username" }), channel = field("channel", { type: "text", maxlength: 80, placeholder: "channel-name" });
        name = field("name", { type: "text", maxlength: 80, value: here.name });
        fill($("page"), [make("div", { className: "narrow" }, [make("div", { className: "card person", id: "looks" }),
          form([make("h2", {}, "Invite someone"), make("div", { className: "soft" }, "They get it as a direct message, with a button to join. A code works for anyone, for a week."), named("Username", guest), invited], "Send invite", function (done) {
            if (!guest.value) { done("Type a username, or make a code."); return; }
            act({ action: "invite", target: here.id, username: guest.value }, function (problem, answer) { if (!problem) guest.value = ""; done(problem, "Invite sent to " + (answer && answer.id) + "."); });
          }, "", [press("Make a code", function () { act({ action: "invite", target: here.id }, function (problem, answer) { invited.style.display = "block"; say(invited, problem || answer.code); }); }, "start")]),
          owner ? form([make("h2", {}, "Name"), named("Room name", name)], "Save name", function (done) {
            if (!name.value) { done("Give it a name."); return; }
            act({ action: "renameRoom", target: here.id, name: name.value }, function (problem) { done(problem, "Saved."); refresh(); });
          }) : null,
          owner ? form([make("h2", {}, "Channels"), make("div", { id: "roomchannels" }), named("New channel", channel)], "Add text channel", function (done) { add("text", done); }, "", [press("Add voice channel", function () { add("voice", notice); })]) : null,
          make("div", { className: "card" }, [make("h2", {}, "Members"), make("div", { id: "members" })]),
          owner ? null : make("div", { className: "row" }, press("Leave this room", function () {
            if (window.confirm("Leave " + here.name + "? You need a new invite to come back.")) act({ action: "leaveRoom", target: here.id }, function (problem) { if (problem) notice(problem); else refresh(function () { go({ kind: "chat", source: "global" }); }); });
          }, "bad"))])]);
        if (view.invite) guest.focus();
      }
      function add(kind, done) {
        var it = $("field-channel");
        if (!it.value) { done("Give the channel a name."); return; }
        act({ action: "createChannel", target: here.id, name: it.value, kind: kind }, function (problem) { if (!problem) it.value = ""; done(problem || ""); refresh(); });
      }
      unless("looks", [here.name, here.avatarUrl, here.members.length], function () {
        return [face(here.name, "big", here.avatarUrl || null), make("div", { className: "what" }, [make("h2", {}, shown(here.name)), make("div", { className: "soft" }, shown(here.description) || here.members.length + (here.members.length === 1 ? " member" : " members")),
          owner ? make("div", { className: "row" }, [press("Change picture", function () { var turn = asked; choose(512, 1500000, true, function (problem, url) { if (turn !== asked) return; if (problem) notice(problem); else does({ action: "setRoomAvatar", mediaDataUrl: url })(); }); }, "start"),
            here.avatarUrl ? press("Remove", does({ action: "setRoomAvatar", remove: true }), "start") : null]) : null])];
      });
      if ($("roomchannels")) unless("roomchannels", here.channels, function () { for (var i = 0, out = []; i < here.channels.length; i++) out.push(make("span", { className: "pill still" }, [icon(here.channels[i].kind === "voice" ? "announce" : "hash"), shown(here.channels[i].name)])); return out; });
      unless("members", [here.members, here.moderators, here.mutedMembers, here.owner, user.username], function () {
        var out = [], i;
        function one(name) {
          var boss = has([here.owner], name), mod = has(here.moderators, name), quiet = has(here.mutedMembers, name), inside = [];
          if (boss || mod || quiet) inside.push(make("small", {}, boss ? "owner" : mod ? quiet ? "moderator, muted" : "moderator" : "muted"));
          if (owner && !boss) inside.push(press(mod ? "Remove mod" : "Make mod", does({ action: "setRoomModerator", username: name, enabled: !mod })));
          if (runs(here) && !boss && !mod) {
            inside.push(press(quiet ? "Unmute" : "Mute", does({ action: "moderateRoomMember", username: name, moderationAction: quiet ? "unmute" : "mute" })));
            inside.push(press("Kick", does({ action: "moderateRoomMember", username: name, moderationAction: "kick" }, "Remove " + name + " from this room? They can come back if invited again."), "bad"));
          }
          return member(name, inside);
        }
        for (i = 0; i < here.members.length; i++) out.push(one(here.members[i]));
        return out;
      });
    },
    moderation: function () {
      var user = state && state.user, tabs = [], i, tab = null, path, build;
      if (!state) return;
      if (user && user.isAdmin) tabs.push(["flags", "Flagged"]);
      if (user && may.canBan) tabs.push(["bans", "Bans"]);
      if (user && may.canViewChatMutes) tabs.push(["mutes", "Chat mutes"]);
      if (user && may.canReviewDmReports) tabs.push(["reports", "DM reports"]);
      if (user && may.canViewAudit) tabs.push(["history", "History"]);
      for (i = 0; i < tabs.length; i++) if (tabs[i][0] === view.tab) tab = view.tab;
      tab = tab || (tabs[0] && tabs[0][0]);
      title("Staff tools", "Changes apply to the whole site");
      if (!tab) { fill($("page"), [empty("Staff only.", "This needs moderation permissions.")]); return; }
      unless("channels", [tabs, tab], function () {
        function one(it) { return make("span", { className: "pill" + (it[0] === tab ? " on" : ""), click: function () { go({ kind: "moderation", tab: it[0] }); } }, it[1]); }
        for (var i = 0, all = []; i < tabs.length; i++) all.push(one(tabs[i]));
        return all;
      });
      if (document.body.className.indexOf("roomy") < 0) dress();
      if (!drawn) { drawn = "form"; fill($("page"), [make("div", { className: "narrow" }, [tab === "bans" || tab === "mutes" ? punish(tab) : tab === "flags" ? make("div", { className: "card soft" }, "New posts are checked for certain words. The checks can be wrong, and nothing happens until you choose it.") : null, make("div", { id: "list" })])]); }
      build = { flags: flag, bans: function (one) { return punished(one, "bans", one.bannedBy); }, mutes: function (one) { return punished(one, "mutes", one.mutedBy); }, reports: report, history: function (one) {
        return make("div", { className: "option" }, [make("b", {}, shown(one.action)), " ", make("small", {}, shown(one.area) + ", " + ago(one.createdAt)), make("div", {}, one.actor + (one.target ? " > " + shown(one.target) : "")), one.body ? words(one.body, "soft") : null]); } }[tab];
      path = { flags: "/api/moderation/panel/flags?status=open", bans: "/bans", mutes: "/chat-mutes", reports: "/dms/moderation/reports", history: "/audit" }[tab];
      var turn = asked, take = function (problem, all) {
        if (turn !== asked || !$("list")) return;
        if (problem) { if (!$("list").firstChild) fill($("list"), [empty("No answer.", problem)]); else notice(problem); return; }
        unless("list", [all, minute()], function () {
          for (var i = 0, out = []; i < all.length && i < 200; i++) out.push(build(all[i]));
          if (!out.length) return [empty(tab === "flags" ? "All quiet." : "Nothing here.", { flags: "Nothing needs a look.", bans: "No accounts are banned.", mutes: "Nobody is muted.", reports: "There are no reports.", history: "Nothing has been done yet." }[tab])];
          return tab === "flags" || tab === "reports" ? out : [make("div", { className: "card" }, out)];
        });
      };
      if (tab === "flags") call("GET", path, null, take);
      else if (tab === "bans" && !may.canViewBans) fill($("list"), [make("div", { className: "none soft" }, "Only admins see the list. You can lift a ban by typing the username.")]);
      else site(path, take);
    },
    flagchat: function () { // the conversation around something flagged
      title(view.label || "Chat", view.hidden ? "Private: opening it is noted in History" : "The chat around a flag");
      tools(1, function () { return [link("Back", { kind: "moderation", tab: "flags" })]; });
      if (drawn) return;
      drawn = "form";
      var path = "/api/moderation/panel/flags/" + view.id + "/chat", items = [], turn = asked, older = press("Show older", function () { load("?before=" + items[0].id); }), newer = press("Show newer", function () { load("?after=" + items[items.length - 1].id); }), list = make("div", {});
      function line(one) {
        return make("div", { className: "option" + (one.flagged ? " flagged" : "") }, [one.remove ? bin("this message from " + one.author, function (done) { takeDown(one, one.id, done); }, function () { for (var i = 0; i < items.length; i++) if (items[i] === one) { items.splice(i, 1); break; } paint(); }) : null,
          one.unverified ? make("b", {}, one.author) : who(one.author), " ", make("small", {}, ago(one.at)), words(one.body), picture(one.picture)]);
      }
      function paint() { for (var i = 0, out = []; i < items.length; i++) out.push(line(items[i])); fill(list, out.length ? out : [empty("Nothing left.", "This chat is empty now.")]); }
      function load(more) {
        call("GET", path + more, null, function (problem, data) {
          if (turn !== asked) return;
          if (problem) { notice(problem); return; }
          items = more.indexOf("before") > 0 ? data.items.concat(items) : items.concat(data.items);
          if (more.indexOf("after") < 0) older.style.display = data.older ? "" : "none";
          if (more.indexOf("before") < 0) newer.style.display = data.newer ? "" : "none";
          paint();
          if (!more) { var all = list.childNodes, i; for (i = 0; i < all.length; i++) if (all[i].className.indexOf("flagged") > 0) aim = all[i]; follow(); }
        });
      }
      older.style.display = newer.style.display = "none";
      fill($("page"), [make("div", { className: "narrow" }, make("div", { className: "card" }, [older, list, newer]))]); load("");
    },
    settings: function () {
      var user = state && state.user;
      title("Settings", user ? "You, and this computer" : "Kept on this computer");
      if (!drawn) { drawn = "form"; fill($("page"), [make("div", { className: "narrow", css: "max-width:576px" }, [make("div", { id: "mine" }), make("div", { id: "computer", className: "card" })])]); }
      unless("mine", [user && user.username], function () { return user ? mine(user) : []; });
      if (user) unless("mypicture", [user.username, user.avatarUrl], function () {
        function save(url) { change("PATCH", "/auth/profile", { avatarUrl: url }, function (problem) { notice(problem || ""); refresh(); }); }
        return [face(user.username, "big", user.avatarUrl || null), make("div", { className: "what" }, [make("h2", {}, user.username), make("div", { className: "row" }, [
          press("Change picture", function () { var turn = asked; choose(384, 390000, true, function (problem, url) { if (turn !== asked) return; if (problem) notice(problem); else save(url); }); }, "start"),
          user.avatarUrl ? press("Remove", function () { save(null); }, "start") : null])])];
      });
      computer();
    }
  };
  var ZONES = ("Pacific/Honolulu America/Anchorage America/Los_Angeles America/Phoenix America/Denver America/Chicago America/Mexico_City America/New_York America/Toronto America/Halifax America/St_Johns America/Puerto_Rico America/Bogota America/Lima America/Caracas America/Santiago America/Argentina/Buenos_Aires America/Sao_Paulo Atlantic/Azores UTC " +
    "Europe/London Europe/Dublin Europe/Lisbon Europe/Paris Europe/Berlin Europe/Amsterdam Europe/Madrid Europe/Rome Europe/Stockholm Europe/Warsaw Europe/Athens Europe/Helsinki Europe/Kyiv Europe/Istanbul Europe/Moscow Africa/Casablanca Africa/Lagos Africa/Cairo Africa/Johannesburg Africa/Nairobi " +
    "Asia/Jerusalem Asia/Riyadh Asia/Dubai Asia/Tehran Asia/Karachi Asia/Kolkata Asia/Dhaka Asia/Bangkok Asia/Jakarta Asia/Singapore Asia/Manila Asia/Hong_Kong Asia/Shanghai Asia/Taipei Asia/Seoul Asia/Tokyo Australia/Perth Australia/Adelaide Australia/Brisbane Australia/Sydney Pacific/Auckland").split(" ");
  function mine(user) { // the account, in Settings
    var bio = field("bio", { rows: 3, maxlength: 280, value: user.bio || "" }), likes = select("prefers", [["", "Not set"], ["website", "Website"], ["companion_app", "Companion app"], ["both", "Both"]], user.servicePreference || ""),
      zones = [["", "Not set"]], i, zone, now = field("now", { type: "password", maxlength: 128 }), next = field("next", { type: "password", maxlength: 128 }), twice = field("again", { type: "password", maxlength: 128 });
    if (user.timeZone && !has(ZONES, user.timeZone)) zones.push([user.timeZone, user.timeZone.replace(/_/g, " ")]);
    for (i = 0; i < ZONES.length; i++) zones.push([ZONES[i], ZONES[i].replace(/_/g, " ")]);
    zone = select("zone", zones, user.timeZone || "");
    return [make("div", { id: "mypicture", className: "card person" }),
      form([make("h2", {}, "Your profile"), named("Bio", bio), named("Preferred MaxNet service", likes), named("Time zone", zone)], "Save profile", function (done) {
        change("PATCH", "/auth/profile", { bio: bio.value, timeZone: zone.value || null, servicePreference: likes.value || null }, function (problem) { done(problem, "Saved."); refresh(); });
      }),
      form([make("h2", {}, "Password"), named("Password now", now), named("New password", next), named("New password again", twice)], "Change password", function (done) {
        if (next.value !== twice.value) { done("The new passwords are not the same."); return; }
        change("PATCH", "/auth/password", { currentPassword: now.value, newPassword: next.value }, function (problem) { if (!problem) now.value = next.value = twice.value = ""; done(problem, "Your password is changed."); });
      })];
  }
  function computer() { // this computer, in Settings
    var screens = [["green", "Green"], ["grey", "Grey"], ["dark", "Dark"]], now = saved("screen") || "green", row = [], i;
    function screen(one) { return make("button", { className: one[0] === now ? "main" : "", click: function () { saved("screen", one[0]); dress(); page(); } }, one[1]); }
    function option(name, about, set) { return make("div", { className: "option" }, [set ? make("div", { className: "set" }, set) : null, make("div", {}, name), make("div", { className: "soft" }, about)]); }
    function check(name) {
      var on = saved(name) === "1";
      return make("button", { className: "switch" + (on ? " main" : ""), id: "field-" + name, title: on ? "On" : "Off", click: function () { saved(name, on ? "0" : "1"); clock(); page(); } }, make("span", { css: "background:currentColor" }));
    }
    for (i = 0; i < screens.length; i++) row.push(screen(screens[i]));
    unless("computer", [now, saved("h24"), saved("ranks"), saved("global")], function () {
      return [make("h2", {}, "This computer"), make("div", { className: "soft", css: "font-size:12px;margin-bottom:12px" }, "Stored locally, just for this app."),
        option("Screen", "Green monitor, grey Windows 98, or its dark mode.", row), option("24-hour clock", "Switch the desk clock off AM/PM.", check("h24")),
        option("Rank colors", "Show names in chats in the color of their rank.", check("ranks")),
        window.MaxNetApp ? option("Every message in Global", "Announce those too.", check("global")) : null,
        option("Notifications", window.MaxNetApp ? "Direct messages, mentions, invitations and news always show. The View menu has the sound, and one to try." : "These need the MaxNet app for old Macs. In a browser, the Pinboard and the window's title show what is new.")];
    });
  }
  function arrive() { known = null; refresh(function () { if (/^sign/.test(view.kind)) go({ kind: "chat", source: "global" }); }); }
  function look() { // searches the messages of this conversation
    if (finding !== null) { finding = null; open("find", []); }
    else {
      finding = "";
      var find = field("search", { type: "text", placeholder: "Search messages" });
      find.onkeyup = function (event) { if (event && event.keyCode === 27) { look(); return; } if (find.value === finding) return; finding = find.value; atEnd = true; if (latest) latest(); };
      open("find", [find]); find.focus();
    }
    if (latest) latest();
    page();
  }

  /* ---- comments on the news ---- */

  var allNews = null;
  function comments(id) {
    var path = "/news/" + id + "/comments", place = make("div", { className: "comments" }), list = make("div", {}), open = false, user = state.user, box, button = press("Comments", function () {
      open = !open; say(button, open ? "Hide comments" : "Comments"); fill(place, open ? [list, user ? write() : make("div", { className: "soft" }, "Sign in to write one.")] : []); if (open) load();
    }, "like");
    function load() {
      site(path, function (problem, all) {
        var out = [], i;
        if (problem) { fill(list, [make("div", { className: "error" }, problem)]); return; }
        function one(it) {
          return make("div", { className: "option" }, [user && (user.isAdmin || user.username === it.author) ? bin(user.username === it.author ? "your comment" : "this comment from " + it.author, gone("/news/comments/" + it.id), load) : null,
            facing(it.author, "small"), who(it.author), " ", make("small", {}, ago(it.createdAt)), words(it.body)]);
        }
        for (i = 0; i < all.length; i++) out.push(one(all[i]));
        if (open) say(button, "Hide comments (" + all.length + ")");
        fill(list, out.length ? out : [make("div", { className: "none soft" }, "No comments yet. Start the conversation.")]);
      });
    }
    function write() {
      box = make("textarea", { rows: 2, maxlength: 2000, placeholder: "Write a comment" });
      var it = form([box], "Comment", function (done) {
        if (!box.value.replace(/\s/g, "")) { done("Write a comment first."); return; }
        change("POST", path, { body: box.value }, function (problem) { done(problem); if (!problem) { box.value = ""; load(); } });
      });
      it.className = "write"; return it;
    }
    return make("div", { className: "talk" }, [button, place]);
  }

  /* ---- staff ---- */

  function takeDown(one, id, done) { // something that is already gone counts as taken down
    call("DELETE", "/api" + one.remove, null, function (problem) {
      if (problem && !/gone|not found/i.test(problem)) { done(problem); return; }
      call("POST", "/api/moderation/panel/review", { source: one.source, itemId: id, status: "removed" }, done);
    });
  }
  function told(problem) { notice(problem || ""); page(); }
  function flag(one) {
    var i, why = [], buttons = [];
    function close(status) { return function () { this.disabled = true; call("POST", "/api/moderation/panel/review", { flag: one.id, status: status }, told); }; }
    for (i = 0; i < one.reasons.length; i++) why.push(one.reasons[i].label + (one.reasons[i].rule === "reported" ? " (" + one.reasons[i].match + ")" : ""));
    buttons.push(press("It's fine", close("dismissed")), press("Dealt with", close("handled")));
    if (one.remove) buttons.push(press("Delete it", function () { if (window.confirm({ thread: "Delete this whole topic, with every reply?", page: "Delete all of " + one.author + "'s personal page?", bio: "Clear " + one.author + "'s bio?" }[one.source] || "Delete this for everyone?")) takeDown(one, one.itemId, told); }, "bad start"));
    if (one.hasChat) buttons.push(press("Open chat", function () { go({ kind: "flagchat", id: one.id, label: one.label + (one.place ? ": " + one.place : ""), hidden: one["private"] }); }, "start"));
    if (!one.unverified) buttons.push(press(one.banned ? "Unban" : "Ban", function () { go({ kind: "moderation", tab: "bans", name: one.author }); }, "start"), press(one.muted ? "Unmute" : "Mute", function () { go({ kind: "moderation", tab: "mutes", name: one.author }); }, "start"));
    return make("div", { className: "card" + (one.severity > 2 ? " urgent" : "") }, [make("small", {}, ["", "Look", "Serious", "Urgent"][one.severity] + " - " + one.label + (one.place ? ": " + one.place : "") + (one["private"] ? " (private)" : "") + " - " + ago(one.createdAt)), make("h2", {}, why.join(", ")),
      make("div", {}, [one.unverified ? make("b", {}, one.author + " (name not checked)") : who(one.author), one.banned ? " (banned)" : "", one.muted ? " (muted)" : ""]), one.body ? words(one.body) : null, make("div", { className: "row" }, buttons)]);
  }
  function report(one) {
    var buttons = [], said = one.message;
    function set(status) { return function () { change("PATCH", "/dms/moderation/reports/" + one.id, { status: status }, told); }; }
    if (one.status !== "resolved") buttons.push(press("Resolve", set("resolved")));
    if (one.status !== "dismissed") buttons.push(press("Dismiss", set("dismissed")));
    if (said) buttons.push(press("Delete message", function () { if (window.confirm("Delete this message from " + said.fromUser + "?")) change("DELETE", "/dms/moderation/messages/" + one.messageId, {}, told); }, "bad start"));
    return make("div", { className: "card" }, [make("small", {}, "Report " + one.id + ", " + one.status + ", " + ago(one.createdAt)), make("div", {}, one.reporter + ": " + shown(one.reason || "no reason given")),
      said ? make("div", { className: "asked" }, [make("b", {}, said.fromUser + " > " + said.toUser), words(said.body || "[no words]")]) : make("div", { className: "soft" }, "The message was removed."), make("div", { className: "row" }, buttons)]);
  }
  function punish(tab) { // bans or mutes someone
    var ban = tab === "bans", path = ban ? "/bans" : "/chat-mutes", name = field("who", { type: "text", maxlength: 32, value: view.name || "" }), why = field("why", { type: "text", maxlength: 200 });
    return form([make("h2", {}, ban ? "Ban an account" : "Mute someone in chat"), named("Username", name), named("Reason (optional, they may see it)", why)], ban ? "Ban" : "Mute", function (done) {
      if (!name.value) { done("Type a username."); return; }
      if (!window.confirm(ban ? "Ban " + name.value + " from MaxNet?" : "Stop " + name.value + " from writing in the chatroom?")) { done(""); return; }
      change("POST", path, { username: name.value, reason: why.value }, function (problem) { done(problem, "Done."); if (!problem) { name.value = why.value = ""; page(); } });
    }, "", [press(ban ? "Lift a ban" : "Lift a mute", function () { if (name.value) lift(tab, name.value); })]);
  }
  function lift(tab, name) { if (window.confirm(tab === "bans" ? "Lift the ban on " + name + "?" : "Let " + name + " write in the chatroom again?")) change("DELETE", (tab === "bans" ? "/bans/" : "/chat-mutes/") + encodeURIComponent(name), {}, told); }
  function punished(one, tab, by) {
    return make("div", { className: "option" }, [make("div", { className: "set" }, press(tab === "bans" ? "Unban" : "Unmute", function () { lift(tab, one.username); })), who(one.username), make("div", { className: "soft" }, (by ? "by " + by + ", " : "") + (one.reason ? shown(one.reason) + ", " : "") + ago(one.createdAt))]);
  }
  function learn() { // asks what this person may do as staff
    var name = state.user ? state.user.username : "";
    if (name !== mayFor) { may = {}; mayFor = name; mayAt = 0; }
    if (!name || +new Date() - mayAt < 60000) return;
    mayAt = +new Date();
    site("/moderation/capabilities", function (problem, answer) {
      if (problem || mayFor !== name || JSON.stringify(answer) === JSON.stringify(may)) return;
      may = answer; side(); if (view.kind !== "editnews" || !drawn) page();
    });
  }
  function page() { draw[view.kind](); }
  var opened = null, lastRead = 0, there = []; // the messages of the conversation that is open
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
    var code = field("code", { type: "text" });
    fill($("page"), [form([named("Invite code", code)], "Join", function (done) {
      act({ action: "joinRoom", code: code.value.replace(/\s/g, "") }, function (problem, answer) { done(problem); if (!problem) refresh(function () { go({ kind: "chat", source: "room", target: answer.id }); }); });
    }, LITTLE)]); code.focus();
  };

  /* ---- keeping up to date ---- */

  var refreshing = false, again = false, then = [];
  function refresh(done) {
    if (typeof done === "function") then.push(done);
    if (refreshing) { again = true; return; } // the answer on its way may be from before the change
    refreshing = true; again = false;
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
        learn();
      }
      side(); pins(); me();
      if (!before && state) page();
      else if (/^(news|users|room|settings|moderation)$/.test(view.kind)) page();
      if (!problem && drawn) read(opened);
      for (i = 0; i < waiting.length; i++) waiting[i]();
      if (again || then.length) refresh();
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
  $("page").onmousewheel = $("page").onmousedown = function () { aim = null; };
  $("page").onscroll = function () { var p = $("page"); if (p.scrollHeight !== height) follow(); else atEnd = p.scrollHeight - p.scrollTop - p.clientHeight < 60; };
  $("words").onkeydown = function (event) { touched(); if (event.keyCode === 13 && !event.shiftKey && !event.isComposing && event.which !== 229) { $("writer").onsubmit(); return false; } };
  window.legacyTest = { idle: function () { lastTouched = 0; }, refresh: refresh };

  fill($("box").getElementsByTagName("button")[0], [icon("send")]); $("box").getElementsByTagName("button")[0].className = "second";
  dress(); clock(); side(); pins(); page(); refresh();
  window.onresize = function () { edge(); follow(); };
  setInterval(clock, 1000);
  setInterval(refresh, 15000);
  setInterval(function () { if (view.kind === "chat" || view.kind === "network" || view.kind === "thread") page(); }, 3000);
  setInterval(watchGlobal, 10000);
}());
