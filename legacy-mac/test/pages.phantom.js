/* Runs in PhantomJS 1.9.8, whose engine is about as old as Safari 5.1. Started by pages.mjs. */
var looks = 0; // requests for what is new
var system = require("system"), given = JSON.parse(system.args[1]), web = require("webpage"), fs = require("fs");
var page, said = [], asked = [], failed = 0, now = null;
function open(cookies) {
  page = web.create();
  page.viewportSize = { width: 1680, height: 1010 }; // about a 20 to 24 inch iMac
  page.settings.userAgent = page.settings.userAgent.replace(/\(.*?\)/, "(Macintosh; Intel Mac OS X 10_6_8)");
  page.onError = function (text, where) { failed++; console.log("FAIL  an error on the page: " + text + " " + JSON.stringify(where.slice(0, 2))); };
  page.onConsoleMessage = function (text) { if (text.indexOf("APP ") === 0) said.push(JSON.parse(text.slice(4))); else console.log("      page: " + text); };
  page.onInitialized = function () { page.evaluate(function () { window.MaxNetApp = {
    notify: function (title, body, link) { console.log("APP " + JSON.stringify({ note: [title, body, link] })); }, badge: function (count) { console.log("APP " + JSON.stringify({ badge: count })); },
    picture: function (longest, most, square) { // the real app opens a panel and makes the picture small enough
      var paper = document.createElement("canvas"), pen = paper.getContext("2d"); paper.width = square ? 200 : Math.min(longest, 320); paper.height = square ? paper.width : 200;
      pen.fillStyle = "#e8b030"; pen.fillRect(0, 0, paper.width, paper.height); pen.fillStyle = "#204060"; pen.fillRect(40, 40, 120, 90);
      setTimeout(function () { window.takePicture(paper.toDataURL("image/png"), ""); }, 0);
    } }; }); };
  page.onConfirm = function (text) { asked.push(text); return true; };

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
function count(where) { return page.evaluate(function (where) { return document.querySelectorAll(where).length; }, where); }
/** Clicks something that belongs to a piece of the page with these words in it. */
function clickIn(piece, words, where, text) { page.evaluate(function () { var old = document.querySelector("[data-it]"); if (old) old.removeAttribute("data-it"); });
  var found = page.evaluate(function (piece, words) { var all = document.querySelectorAll(piece), i; for (i = 0; i < all.length; i++) if (all[i].textContent.indexOf(words) >= 0) { all[i].setAttribute("data-it", "1"); return true; } return false; }, piece, words);
  if (!found) throw new Error("No " + piece + " with " + words); click("[data-it] " + where, text); }
function press(where) { page.evaluate(function (where) { document.querySelector(where).onkeyup({}); }, where); }
/** The last picture of a conversation, once it has arrived. */
function arrived(where) { return page.evaluate(function (where) { var all = document.querySelectorAll(where || "#page .picture"), it = all[all.length - 1]; return it && it.complete && it.naturalWidth ? [it.naturalWidth, it.naturalHeight, it.src] : null; }, where || ""); }
function nameColor(name) { return page.evaluate(function (name) { var all = document.querySelectorAll("#page .message .who"), i; for (i = all.length - 1; i >= 0; i--) if (all[i].textContent === name) return all[i].style.color || "none"; return "nobody"; }, name); }
function signIn(name, password) { click("#me button"); type("#field-name", name); type("#field-password", password); click("#page button.main"); }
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
  ["", function () { page.evaluate(function (user) { var all = document.querySelectorAll("#page .card"), i; for (i = 0; i < all.length; i++) if (all[i].textContent.indexOf(", " + user) > 0) all[i].querySelector(".like").onclick(); }, given.user); }, function () { return has("1", "#page .like.main"); }, "7-network"],
  ["starts a thread", function () { click("#menu .item", "Forums"); click("#tools button"); type("#field-title", "Which iMac do you have, " + given.user); type("#field-body", "Mine is large and old."); click("#page button.main"); }, function () { return has("Mine is large and old.", "#page") && has("Which iMac", "#title"); }],
  ["replies in it", function () { type("#words", "Still works!"); click("#writer button"); }, function () { return has("Still works!", "#page"); }, "8-thread"],
  ["finds people", function () { click("#menu .item", "Users"); type("#field-find", given.friend.toLowerCase()); page.evaluate(function () { document.querySelector("#field-find").onkeyup(); }); }, function () { return page.evaluate(function () { return document.querySelectorAll("#userlist .card").length; }) === 1; }, "9-users"],
  ["opens someone's profile, and a conversation from there", function () { click("#userlist .card"); }, function () { return has("No bio yet", "#page") && has(given.friend, "#title"); }, "10-profile"],
  ["", function () { click("#page button", "Message"); }, function () { return has("are you around?", "#page"); }],
  ["a problem with a picture stays readable while the conversation refreshes", function () { page.evaluate(function () {
    var app = window.MaxNetApp; window.MaxNetApp = { picture: function () {} }; document.querySelector("#extras button").onclick(); window.MaxNetApp = app; window.takePicture("", "This Mac can't read that picture.");
  }); }, function () { return +new Date() - began > 7000 && has("can't read that picture", "#notice"); }],
  ["and goes away later", function () {}, function () { return !has("can't read that picture", "#notice"); }],
  ["sends a picture", function () { click("#extras button"); }, function () { return count("#attached img") === 1; }],
  ["", function () { type("#words", "look at this"); click("#writer button"); }, function () { return !count("#attached img") && arrived() && arrived()[0] === 320; }, "11-picture"],
  ["shows a message at once, and leaves everything else on the screen alone", function () { type("#words", "nothing should blink"); page.evaluate(function () {
    var place = document.querySelector("#page"), watch = window.watch = { lost: [], far: 0, was: document.querySelectorAll("#page .message").length };
    document.addEventListener("DOMNodeRemoved", function (event) { var it = event.target; if (it.nodeType === 1 && (place.contains(it) || (document.querySelector("#chats").contains(it) && it.querySelector("img"))) && !/waiting/.test(it.className)) watch.lost.push(it.className + ":" + it.textContent.slice(0, 40)); }, true);
    window.watching = setInterval(function () { watch.far = Math.max(watch.far, place.scrollHeight - place.scrollTop - place.clientHeight); }, 5);
    document.querySelector("#writer").onsubmit();
    watch.atOnce = place.textContent.indexOf("nothing should blink") >= 0 && !document.querySelector("#words").value;
  }); }, function () { var watch = page.evaluate(function () { return window.watch; }); if (!count("#page .message.waiting") && +new Date() - began > 7000) { page.evaluate(function () { clearInterval(window.watching); }); if (!watch.atOnce || watch.lost.length || watch.far > 2) { console.log("      " + JSON.stringify(watch)); return false; } return count("#page .message") === watch.was + 1; } return false; }],
  ["sends several in a row, in order", function () { page.evaluate(function () { var i; for (i = 1; i < 4; i++) { document.querySelector("#words").value = "row " + i; document.querySelector("#writer").onsubmit(); } }); }, function () { return !count("#page .message.waiting") && page.evaluate(function () { return document.querySelector("#page").textContent; }).indexOf("row 1row 2row 3") > 0; }],
  ["turns a phone's photo the right way up", function () { console.log("DO photo"); }, function () { return page.evaluate(function () {
    var all = document.querySelectorAll("#page .turned"), frame = all[all.length - 1], image = frame && frame.firstChild, box = image && image.getBoundingClientRect(), around = frame && frame.getBoundingClientRect();
    return !!image && frame.offsetWidth === 40 && frame.offsetHeight === 60 && /rotate\(90deg\)/.test(image.getAttribute("style")) && Math.abs(box.left - around.left) < 4 && Math.abs(box.top - around.top) < 4; }); }, "11b-upright"],
  ["also when it is opened", function () { page.evaluate(function () { var all = document.querySelectorAll("#page .turned img"); all[all.length - 1].onclick(); }); }, function () { return page.evaluate(function () { var it = document.querySelector("#whole .turned"); return !!it && it.offsetWidth === 40 && it.offsetHeight === 60; }); }, "11c-upright-large"],
  ["", function () { click("#whole"); }, function () { return !count("#whole"); }],
  ["searches the messages", function () { click("#tools button"); type("#field-search", "DUSTING"); press("#field-search"); }, function () { return has("just dusting off", "#page") && !has("are you around?", "#page") && count("#page .message") === 1; }, "12-search"],
  ["", function () { click("#tools button"); }, function () { return has("are you around?", "#page") && !count("#find input"); }],
  ["looks for GIFs", function () { click("#extras .gif"); type("#field-gif", "cat"); press("#field-gif"); }, function () { return has("not set up", "#sheet") || count(".gifs img") === 3; }, "13-gifs"],
  ["", function () { click("#sheet button", "Close"); }, function () { return !count("#sheet input"); }],
  ["starts a room", function () { click("#chats .heading span[title='Start a room']"); type("#field-name", "Beige " + given.user); type("#field-about", "For old machines"); click("#page button.main"); }, function () { return has("Beige " + given.user, "#title") && has("Beige " + given.user, "#chats") && has("For old machines", "#about"); }],
  ["renames it, gives it a picture and another channel", function () { click("#tools button[title^='Members']"); type("#field-name", "Beiger " + given.user); clickIn("#page form", "Room name", "button.main"); }, function () { return has("Beiger " + given.user, "#title") && has("Beiger " + given.user, "#looks"); }],
  ["", function () { type("#field-channel", "repairs"); clickIn("#page form", "New channel", "button.main"); click("#looks button"); }, function () { return has("repairs", "#roomchannels") && count("#looks .face img") === 1; }],
  ["looks again when something changed while it was looking", function () { looks = 0; page.onResourceRequested = function (request) { if (/desktop\/state/.test((request || {}).url)) looks++; }; page.evaluate(function () { window.legacyTest.refresh(); window.legacyTest.refresh(); window.legacyTest.refresh(); }); }, function () { return looks === 2; }],
  ["invites by name and by code", function () { type("#field-guest", given.friend); clickIn("#page form", "Invite someone", "button.main"); }, function () { return has("Invite sent to " + given.friend, "#page"); }],
  ["", function () { click("#page button", "Make a code"); }, function () { return page.evaluate(function () { return document.querySelector(".code").textContent; }).length > 15; }, "14-room"],
  ["looks after its members", function () { console.log("DO join"); }, function () { page.evaluate(function () { window.legacyTest.refresh(); }); return has(given.friend, "#members"); }],
  ["", function () { clickIn("#members .member", given.friend, "button", "Make mod"); }, function () { return has("moderator", "#members"); }],
  ["", function () { clickIn("#members .member", given.friend, "button", "Remove mod"); }, function () { return !has("moderator", "#members"); }],
  ["", function () { clickIn("#members .member", given.friend, "button", "Mute"); }, function () { return has("muted", "#members"); }, "15-members"],
  ["", function () { clickIn("#members .member", given.friend, "button", "Unmute"); }, function () { return !has("muted", "#members"); }],
  ["", function () { clickIn("#members .member", given.friend, "button", "Kick"); }, function () { return !has(given.friend, "#members"); }],
  ["writes and deletes in the new channel", function () { click("#tools button", "Back"); click("#channels .pill", "repairs"); type("#words", "delete me"); click("#writer button"); }, function () { return has("delete me", "#page .message .text") && count("#page .message .bin") === 1; }],
  ["", function () { clickIn("#page .message", "delete me", ".bin"); }, function () { return !has("delete me", "#page"); }],
  ["shows the channels again after another page", function () { click("#menu .item", "News"); click("#chats .item", "Beiger"); }, function () { return count("#channels .pill") === 2; }],
  ["leaves a room", function () { click("#chats .item", given.room + " two"); click("#tools button[title^='Members']"); click("#page button", "Leave this room"); }, function () { return has("Global", "#title") && !has(given.room + " two", "#chats"); }],
  ["reads and writes comments on the news", function () { click("#menu .item", "News"); }, function () { return count("#page .talk button") > 0; }],
  ["", function () { click("#page .talk button"); }, function () { return has("No comments yet", "#page"); }],
  ["", function () { type(".comments textarea", "Running it on 10.6.8"); click(".comments .main"); }, function () { return has("Running it on 10.6.8", ".comments"); }, "16-comments"],
  ["", function () { clickIn(".comments .option", "Running it on 10.6.8", ".bin"); }, function () { return has("No comments yet", ".comments"); }],
  ["posts a picture on The Network, and deletes the post", function () { click("#menu .item", "Network"); click("#extras button"); }, function () { return count("#attached img") === 1 && +new Date() - began > 5500; }], // the site wants a pause between posts
  ["", function () { type("#words", "a yellow one from " + given.user); click("#writer button"); }, function () { page.evaluate(function (words) { var all = document.querySelectorAll("#page .card"), i; for (i = 0; i < all.length; i++) if (all[i].textContent.indexOf(words) >= 0) all[i].setAttribute("data-mine", "1"); }, "a yellow one from " + given.user); return has("a yellow one from " + given.user, "[data-mine]") && arrived("[data-mine] .picture"); }, "17-network"],
  ["", function () { clickIn("#page .card", "a yellow one from " + given.user, ".bin"); }, function () { return !has("a yellow one from " + given.user, "#page"); }],
  ["shrinks a large picture itself in a browser", function () { page.evaluate(function () { window.theApp = window.MaxNetApp; window.MaxNetApp = null; }); click("#chats .item", given.friend); click("#extras button"); page.uploadFile("#chooser", given.output + "/large.png"); }, function () { return count("#attached img") === 1; }, "", 40],
  ["", function () { page.evaluate(function () { window.MaxNetApp = window.theApp; }); click("#writer button"); }, function () { return arrived() && arrived()[0] === 2048 && arrived()[1] === 1024; }],
  ["edits the profile", function () { click("#menu .item", "Settings"); type("#field-bio", "Collector of beige"); page.evaluate(function () { document.querySelector("#field-zone").value = "Europe/Paris"; document.querySelector("#field-prefers").value = "both"; }); clickIn("#page form", "Your profile", "button.main"); }, function () { return has("Saved.", "#mine"); }],
  ["", function () { click("#mypicture button"); }, function () { return count("#mypicture .face img") === 1; }, "18-settings"],
  ["", function () { click("#me .face"); }, function () { return has("Collector of beige", "#page") && has("Both the website and the app", "#page") && count("#page .face.big img") === 1; }, "19-own-profile"],
  ["changes the password", function () { click("#page button", "Edit profile"); type("#field-now", given.password); type("#field-next", given.password + "2"); type("#field-again", given.password + "3"); clickIn("#page form", "New password", "button.main"); }, function () { return has("not the same", "#mine"); }],
  ["", function () { type("#field-again", given.password + "2"); clickIn("#page form", "New password", "button.main"); }, function () { return has("Your password is changed", "#mine"); }],
  ["changes the screen to grey", function () { click("#menu .item", "Settings"); click("#page button", "Grey"); }, function () { return page.evaluate(function () { return document.body.className; }).indexOf("grey") === 0; }],
  ["", function () { click("#chats .item", "Global"); }, function () { return has("hello from 2009, " + given.user, "#page"); }, "20-grey"],
  ["names in chats have no color at first", function () { click("#chats .item", "Global"); }, function () { return nameColor(given.friend) === "none"; }],
  ["shows the colors of ranks once that is on", function () { click("#menu .item", "Settings"); click("#field-ranks"); click("#chats .item", "Global"); }, function () { return /^rgb/.test(nameColor(given.friend)); }, "27-ranks"],
  ["they go again when it is off", function () { click("#menu .item", "Settings"); click("#field-ranks"); click("#chats .item", "Global"); }, function () { return nameColor(given.friend) === "none"; }],
  ["changes the screen to dark, and remembers it", function () { click("#menu .item", "Settings"); click("#page button", "Dark"); page.reload(); }, function () { return page.evaluate(function () { return document.body.className; }).indexOf("dark") === 0 && has("Sign out", "#me") && has("hello from 2009, " + given.user, "#page"); }, "21-dark"],
  ["marks everything read", function () { click("#allread button"); }, function () { return !page.evaluate(function () { return document.querySelector("#allread button"); }); }],
  ["fits a small screen", function () { page.viewportSize = { width: 1024, height: 680 }; }, function () { return page.evaluate(function () { return document.querySelector("#page").offsetWidth > 330 && document.documentElement.scrollWidth <= 1024; }); }, "22-small"],
  ["has room for everything on the smallest screen", function () { page.viewportSize = { width: 820, height: 520 }; click("#chats .item", "Beiger"); }, function () { return count("#tools button") === 3 && page.evaluate(function () {
    var words = document.querySelector("#words").getBoundingClientRect(), extras = document.querySelector("#extras").getBoundingClientRect(), title = document.querySelector("#title").getBoundingClientRect(), tools = document.querySelector("#tools").getBoundingClientRect();
    return words.width > 100 && words.right <= extras.left + 1 && title.right <= tools.left + 1 && document.documentElement.scrollWidth <= 820; }); }, "23-smallest"],
  ["signs out", function () { page.viewportSize = { width: 1680, height: 1010 }; click("#me button"); }, function () { return has("Sign in", "#me") && !has(given.room, "#chats"); }],
  ["creates an account", function () { click("#me button"); click("#page button", "Create an account"); type("#field-name", "new_" + given.user); type("#field-password", given.password); type("#field-again", given.password); click("#page button.main"); }, function () { return has("new_" + given.user, "#me") && has("Global", "#title") && !has("Staff tools", "#menu"); }],
  ["shows staff their tools", function () { click("#me button"); }, function () { return has("Sign in", "#me"); }],
  ["", function () { signIn(given.admin, given.adminPassword); }, function () { return has("Staff tools", "#menu") && has(given.admin, "#me"); }],
  ["deletes a message in Global", function () { type("#words", "a slip, " + given.user); click("#writer button"); }, function () { return page.evaluate(function (words) { var all = document.querySelectorAll("#page .message"), it = all[all.length - 1]; return it.textContent.indexOf(words) >= 0 && !!it.querySelector(".bin"); }, "a slip, " + given.user); }],
  ["", function () { clickIn("#page .message", "a slip, " + given.user, ".bin"); }, function () { return !has("a slip, " + given.user, "#page"); }],
  ["posts news with a picture", function () { click("#menu .item", "News"); }, function () { return count("#tools button") === 1; }],
  ["", function () { click("#tools button"); type("#field-title", "From the iMac " + given.user); type("#field-body", "Posted in 2009"); click("#page button.start"); }, function () { return count(".thumb img") === 1; }, "24-post-news"],
  ["", function () { click("#page button.main"); }, function () { return has("From the iMac " + given.user, "#page .card h2") && arrived("#page .card:first-child .picture"); }],
  ["edits and deletes it", function () { click("#page .said button[title='Edit']"); type("#field-body", "Posted in 2010"); click("#page button.main"); }, function () { return has("Posted in 2010", "#page .card") && arrived("#page .card:first-child .picture"); }, "25-news"],
  ["", function () { click("#page .said .bin"); }, function () { return has("Old Macs welcome", "#page") && !has("From the iMac " + given.user, "#page"); }],
  ["pins a thread, then deletes a post and all of it", function () { click("#menu .item", "Forums"); }, function () { return has("have, " + given.user, "#page"); }],
  ["", function () { click("#page .card", "have, " + given.user); }, function () { return count("#tools button") === 3; }],
  ["", function () { click("#tools button[title^='Pin']"); }, function () { return count("#tools button.main") === 1; }, "26-thread"],
  ["", function () { clickIn("#page .card", "Still works!", ".bin"); }, function () { return !has("Still works!", "#page"); }],
  ["", function () { click("#tools .bin"); }, function () { return has("Forums", "#title") && count("#tools button") === 1 && !has("have, " + given.user, "#page"); }],
  ["shows what was flagged, with its chat", function () { console.log("DO flag"); click("#menu .item", "Staff"); }, function () { page.evaluate(function () { window.legacyTest.refresh(); }); return has("friend of " + given.user, "#list"); }, "27-flagged", 40],
  ["", function () { clickIn("#list .card", "friend of " + given.user, "button", "Open chat"); }, function () { return has("friend of " + given.user, "#page .flagged") && has("MaxNet for old Macs says hi", "#page"); }, "28-flag-chat"],
  ["", function () { click("#tools button"); }, function () { return has("friend of " + given.user, "#list"); }],
  ["", function () { clickIn("#list .card", "friend of " + given.user, "button", "Delete it"); }, function () { return !has("friend of " + given.user, "#list"); }],
  ["mutes and bans", function () { click("#channels .pill", "Chat mutes"); type("#field-who", "new_" + given.user); type("#field-why", "testing"); click("#page button.main"); }, function () { return has("new_" + given.user, "#list") && has("testing", "#list"); }],
  ["", function () { clickIn("#list .option", "new_" + given.user, "button", "Unmute"); }, function () { return !has("new_" + given.user, "#list"); }],
  ["", function () { click("#channels .pill", "Bans"); type("#field-who", "new_" + given.user); click("#page button.main"); }, function () { return has("new_" + given.user, "#list"); }, "29-bans"],
  ["", function () { clickIn("#list .option", "new_" + given.user, "button", "Unban"); }, function () { return !has("new_" + given.user, "#list"); }],
  ["handles a reported message", function () { console.log("DO report"); click("#channels .pill", "DM reports"); }, function () { page.evaluate(function () { window.legacyTest.refresh(); }); return has("reported by a test " + given.user, "#list"); }, "30-reports"],
  ["", function () { clickIn("#list .card", "reported by a test " + given.user, "button", "Resolve"); }, function () { return has("resolved", "#list"); }],
  ["shows what staff did", function () { click("#channels .pill", "History"); }, function () { return has("new_" + given.user, "#list"); }, "31-history"],
  ["has room for the staff's buttons too", function () { page.viewportSize = { width: 820, height: 520 }; click("#channels .pill", "Flagged"); }, function () { return has("New posts are checked", "#page") && page.evaluate(function () { var all = document.querySelectorAll("#menu .item"), i; for (i = 0; i < all.length; i++) if (all[i].scrollWidth > all[i].clientWidth || Math.abs(all[i].offsetTop - all[0].offsetTop) > 1) return false; return i === 6; }); }, "32-smallest-staff"],
  ["asks before it deletes", function () {}, function () { return ["Remove " + given.friend + " from this room?", "Leave ", "Delete your comment?", "Delete this message from " + given.user + "?", "Delete the news post", "Delete the thread", "Ban new_"].every(function (words) { return asked.some(function (one) { return one.indexOf(words) === 0; }); }); }]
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
