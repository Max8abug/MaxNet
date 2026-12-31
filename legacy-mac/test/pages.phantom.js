/* Runs in PhantomJS 1.9.8, whose engine is about as old as Safari 5.1. Started by pages.mjs. */
var system = require("system"), given = JSON.parse(system.args[1]), web = require("webpage"), fs = require("fs");
var page, said = [], failed = 0, now = null;
function open(cookies) {
  page = web.create();
  page.viewportSize = { width: 1680, height: 1010 }; // about a 20 to 24 inch iMac
  page.settings.userAgent = page.settings.userAgent.replace(/\(.*?\)/, "(Macintosh; Intel Mac OS X 10_6_8)");
  page.onError = function (text, where) { failed++; console.log("FAIL  an error on the page: " + text + " " + JSON.stringify(where.slice(0, 2))); };
  page.onConsoleMessage = function (text) { if (text.indexOf("APP ") === 0) said.push(JSON.parse(text.slice(4))); else console.log("      page: " + text); };
  page.onInitialized = function () { page.evaluate(function () { window.MaxNetApp = {
    notify: function (title, body, link) { console.log("APP " + JSON.stringify({ note: [title, body, link] })); }, badge: function (count) { console.log("APP " + JSON.stringify({ badge: count })); } }; }); };
  page.open(given.site + "/legacy/index.html");
}
function has(text, where) { return page.evaluate(function (text, where) { return !!document.querySelector(where) && document.querySelector(where).textContent.indexOf(text) >= 0; }, text, where || "body"); }
function click(where, text) {
  var ok = page.evaluate(function (where, text) {
    var all = document.querySelectorAll(where), i, it;
    for (i = 0; i < all.length; i++) if (!text || all[i].textContent.indexOf(text) >= 0) { it = document.createEvent("MouseEvents"); it.initMouseEvent("click", true, true, window, 1, 0, 0, 0, 0, false, false, false, false, 0, null); all[i].dispatchEvent(it); return true; }
    return false;
  }, where, text || "");
  if (!ok) throw new Error("Nothing to click: " + where + " " + (text || ""));
}
function type(where, text) { page.evaluate(function (where, text) { document.querySelector(where).value = text; }, where, text); }
function picture(name) { page.render(given.output + "/" + name + ".png"); }
/** Each step is something to do, then something to wait for. */
var steps = [
  ["a guest reads Global", function () { open(); }, function () { return has("MaxNet for old Macs says hi", "#page") && has("online", "#status") && has("Sign in", "#me"); }, "1-guest"],
  ["wrong passwords are explained", function () { click("#me button"); type("#field-name", given.user); type("#field-password", "wrong-password"); click("#page button"); }, function () { return !!page.evaluate(function () { return document.querySelector(".error").textContent; }); }, "2-sign-in"],
  ["signs in", function () { type("#field-password", given.password); click("#page button"); }, function () { return has("Sign out", "#me") && has(given.room, "#chats") && has(given.friend, "#chats"); }],
  ["news that came earlier is not announced again on the first visit", function () {}, function () { return !said.some(function (one) { return one.note; }) && said.some(function (one) { return one.badge > 0; }); }],
  ["writes in Global", function () { type("#words", "hello from 2009, " + given.user); click("#writer button"); }, function () { return has("hello from 2009, " + given.user, "#page") && page.evaluate(function () { return document.querySelector("#words").value; }) === ""; }, "3-global"],
  ["shows the newest message", function () {}, function () { return page.evaluate(function () { var p = document.querySelector("#page"), all = p.querySelectorAll(".message"); return all[all.length - 1].getBoundingClientRect().bottom <= p.getBoundingClientRect().bottom - 10; }); }],
  ["opens a conversation and marks it read", function () { click("#chats .item", given.friend); }, function () { return has("are you around?", "#page") && !page.evaluate(function () { return document.querySelector("#chats .on .count"); }); }, "4-conversation"],
  ["answers", function () { type("#words", "just dusting off the iMac"); click("#writer button"); }, function () { return has("just dusting off", "#page"); }],
  ["opens a room", function () { click("#chats .item", given.room); }, function () { return has("welcome to the room", "#page") && has("general", ".bar"); }, "5-room"],
  ["announces what is new while nobody is there", function () { said = []; page.evaluate(function () { window.legacyTest.idle(); }); console.log("DO message"); }, function () {
    page.evaluate(function () { window.legacyTest.refresh(); }); return said.some(function (one) { return one.note && one.note[0].indexOf(given.friend) === 0 && one.note[1] === "ping from the friend"; }); }],
  ["does so once", function () { now = said.filter(function (one) { return one.note; }).length; page.evaluate(function () { window.legacyTest.refresh(); }); }, function () { return +new Date() - began > 3000 && said.filter(function (one) { return one.note; }).length === now; }],
  ["does not make its owner look online", function () { console.log("DO away"); }, function () { return fs.exists(given.output + "/away-ok"); }],
  ["clicking the notification opens the conversation", function () { var link = said.filter(function (one) { return one.note; })[0].note[2]; page.evaluate(function (link) { window.openLink(link); }, link); }, function () { return has("ping from the friend", "#page") && has(given.friend, "#title"); }],
  ["accepts an invitation in the conversation", function () { console.log("DO invite"); }, function () { if (!has("Accept invite", "#page .asked")) return false; click("#page .asked button"); return true; }],
  ["", function () {}, function () { return has(given.room + " two", "#title") && has(given.room + " two", "#chats"); }],
  ["shows who is online with a lit frame", function () { page.evaluate(function () { window.legacyTest.refresh(); }); }, function () { return page.evaluate(function (friend) { var all = document.querySelectorAll("#chats .chat"), i; for (i = 0; i < all.length; i++) if (all[i].textContent.indexOf(friend) >= 0) return !!all[i].querySelector(".face.lit"); return false; }, given.friend); }, "", 40], // the site looks who is online every 30 seconds
  ["reads the news", function () { click("#menu .item", "News"); }, function () { return has("Site News", "#title") && has("Old Macs welcome", "#page"); }, "6-news"],
  ["posts on The Network and likes it", function () { click("#menu .item", "Network"); type("#words", "posting from Snow Leopard, " + given.user); click("#writer button"); }, function () { return has("posting from Snow Leopard, " + given.user, "#page"); }],
  ["", function () { page.evaluate(function (user) { var all = document.querySelectorAll("#page .card"), i; for (i = 0; i < all.length; i++) if (all[i].textContent.indexOf(", " + user) > 0) all[i].querySelector("button").onclick(); }, given.user); }, function () { return has("1", "#page .like.main"); }, "7-network"],
  ["starts a thread", function () { click("#menu .item", "Forums"); click("#tools button"); type("#field-title", "Which iMac do you have?"); type("#field-body", "Mine is large and old."); click("#page button.main"); }, function () { return has("Mine is large and old.", "#page") && has("Which iMac", "#title"); }],
  ["replies in it", function () { type("#words", "Still works!"); click("#writer button"); }, function () { return has("Still works!", "#page"); }, "8-thread"],
  ["finds people", function () { click("#menu .item", "Users"); type("#field-find", given.friend.toLowerCase()); page.evaluate(function () { document.querySelector("#field-find").onkeyup(); }); }, function () { return page.evaluate(function () { return document.querySelectorAll("#userlist .card").length; }) === 1; }, "9-users"],
  ["changes the screen to grey", function () { click("#menu .item", "Settings"); click("#page button", "Grey"); }, function () { return page.evaluate(function () { return document.body.className; }).indexOf("grey") === 0; }],
  ["", function () { click("#chats .item", "Global"); }, function () { return has("hello from 2009, " + given.user, "#page"); }, "10-grey"],
  ["changes the screen to dark, and remembers it", function () { click("#menu .item", "Settings"); click("#page button", "Dark"); page.reload(); }, function () { return page.evaluate(function () { return document.body.className; }).indexOf("dark") === 0 && has("Sign out", "#me") && has("hello from 2009, " + given.user, "#page"); }, "11-dark"],
  ["marks everything read", function () { click("#allread button"); }, function () { return !page.evaluate(function () { return document.querySelector("#allread button"); }); }],
  ["fits a small screen", function () { page.viewportSize = { width: 1024, height: 680 }; }, function () { return page.evaluate(function () { return document.querySelector("#page").offsetWidth > 330 && document.documentElement.scrollWidth <= 1024; }); }, "12-small"],
  ["signs out", function () { click("#me button"); }, function () { return has("Sign in", "#me") && !has(given.room, "#chats"); }]
];
var at = 0, began;
function next() {
  if (at === steps.length) { console.log(failed + " failed"); phantom.exit(failed ? 1 : 0); return; }
  var step = steps[at++]; began = +new Date();
  try { step[1](); } catch (error) { failed++; console.log("FAIL  " + step[0] + ": " + error.message); next(); return; }
  (function look() {
    var done = false;
    try { done = step[2](); } catch (error) { /* not there yet */ }
    if (done) { if (step[0]) console.log("ok    " + step[0]); if (step[3]) picture(step[3]); setTimeout(next, 50); }
    else if (+new Date() - began > (step[4] || 12) * 1000) { failed++; console.log(page.evaluate(function () { var p = document.querySelector("#page"); return "      " + document.querySelector("#notice").textContent + " " + [p.scrollTop, p.scrollHeight, p.clientHeight, p.getBoundingClientRect().bottom, p.lastChild.getBoundingClientRect().bottom, p.lastChild.className] + " ..." + p.textContent.slice(-160); })); console.log("FAIL  " + (step[0] || steps[at - 2][0]) + ": timed out"); picture("fail-" + at); next(); }
    else setTimeout(look, 150);
  }());
}
next();
