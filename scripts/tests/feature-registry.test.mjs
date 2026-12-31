import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const root = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const parse = (text) => ts.createSourceFile("source.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function nodes(node, predicate) {
  const found = [];
  function visit(child) {
    if (predicate(child)) found.push(child);
    ts.forEachChild(child, visit);
  }
  visit(node);
  return found;
}
function property(object, name) {
  return object.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === name)?.initializer;
}
const literal = (node) => node && ts.isStringLiteral(node) ? node.text : undefined;
const registryPath = "lib/feature-registry/src/index.ts";
const registrySource = read(registryPath);
// Execute only this dependency-free module, without loading a database, UI,
// application server, environment variables, or generated app bundles.
async function loadRegistry(source) {
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}
const registry = await loadRegistry(registrySource);
const {
  ARCHIVABLE_FEATURES,
  PROTECTED_LAUNCHER_IDS,
  API_DISABLED_FEATURES,
  HIDDEN_LAUNCHER_FEATURES,
  isArchivableFeatureId,
  isApiFeatureDisabled,
  isFeatureHiddenFromLaunchers,
  cleanArchivedFeatures,
} = registry;
const featureIds = new Set(ARCHIVABLE_FEATURES.map((f) => f.id));
const apiDisabledFeatureIds = new Set(API_DISABLED_FEATURES);
const hiddenLauncherFeatureIds = new Set(HIDDEN_LAUNCHER_FEATURES);
const activeFeatureIds = new Set([...featureIds].filter((id) => !hiddenLauncherFeatureIds.has(id)));
const gamesInsideGamesManager = new Set([
  "chess", "blackjack", "flappy", "geometry", "poker", "eaglercraft", "newcp",
  "terraria", "gettingoverit", "pvz", "webfishing", "undertale",
]);
const directLauncherFeatureIds = new Set([...activeFeatureIds].filter((id) => !gamesInsideGamesManager.has(id)));
const protectedIds = new Set(PROTECTED_LAUNCHER_IDS);
const desktop = parse(read("artifacts/photo-desktop/src/components/Taskbar.tsx"));
const mobile = parse(read("artifacts/photo-desktop/src/components/MobileShell.tsx"));
// Run the real app list with its UI, store and network imports replaced, so the
// checks see what My Computer and the desktop shortcuts would actually show.
function loadDesktopApps() {
  const state = { user: null, siteSettings: { archivedFeatures: [] } };
  let approved = [];
  const load = (path, modules) => {
    const { outputText } = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const module = { exports: {} };
    new Function("require", "module", "exports", outputText)((name) => {
      assert.ok(Object.hasOwn(modules, name), `Unexpected import in ${path}: ${name}`);
      return modules[name];
    }, module, module.exports);
    return module.exports;
  };
  const lib = "artifacts/photo-desktop/src/lib/";
  const apps = load(`${lib}desktop-apps.ts`, {
    react: { useEffect() {}, useMemo: (make) => make(), useState: () => [approved, () => {}] },
    "@workspace/feature-registry": registry,
    "./api": {},
    "./auth-store": { useAuth: (select) => select(state) },
    "./game-ports": load(`${lib}game-ports.ts`, {}),
    "./pixel-icons": { cartridge: () => "game", windowIcon: () => "app" },
    "../store": {},
  });
  return {
    ...apps,
    /** Everything My Computer lists for this person. */
    listed({ archived = [], isAdmin = false, approvedPorts = [] } = {}) {
      state.user = isAdmin ? { isAdmin } : null;
      state.siteSettings.archivedFeatures = archived;
      approved = approvedPorts;
      return apps.useDesktopApps();
    },
  };
}
const desktopApps = loadDesktopApps();
const portedGameIds = desktopApps.GAMES.filter((game) => game.gameId).map((game) => game.id);
const variable = (source, name) => nodes(source, ts.isVariableDeclaration).find((n) => n.name.getText() === name);
const compact = (node) => node.getText().replace(/\s+/g, "");
const inside = (node, ancestor) => {
  for (let at = node; at; at = at.parent) if (at === ancestor) return true;
  return false;
};
// The cascading Start menu, and the helper that builds its archivable entries.
const cascade = variable(desktop, "startMenu");
const cascadeApp = variable(desktop, "app");
const functions = new Map(nodes(desktop, ts.isFunctionDeclaration).filter((n) => n.name).map((n) => [n.name.text, n]));

function launchTypes(action) {
  const types = new Set();
  const seen = new Set();
  function inspect(node) {
    for (const prop of nodes(node, ts.isPropertyAssignment)) {
      if (prop.name.getText() === "type" && literal(prop.initializer)) types.add(literal(prop.initializer));
    }
    // openApp('<id>') opens whatever window lib/desktop-apps holds under that ID.
    for (const call of nodes(node, ts.isCallExpression)) {
      if (call.expression.getText() !== "openApp") continue;
      const id = literal(call.arguments[0]);
      assert.ok(id, `openApp needs a literal ID: ${call.getText()}`);
      let window;
      try { window = desktopApps.appWindow(id); } catch { assert.fail(`openApp has no such app: ${id}`); }
      types.add(window.type);
    }
    // Resolve named handlers (Planner, Chat, Playlists), not just inline open().
    for (const id of nodes(node, ts.isIdentifier)) {
      const fn = functions.get(id.text);
      if (fn && !seen.has(id.text)) {
        seen.add(id.text);
        inspect(fn.body);
      }
    }
  }
  inspect(action);
  return [...types];
}
function checkDesktopEntry(entry) {
  const feature = literal(property(entry, "feature"));
  const protectedEntry = property(entry, "protected")?.kind === ts.SyntaxKind.TrueKeyword;
  const types = launchTypes(property(entry, "act"));
  if (feature) {
    assert.ok(featureIds.has(feature), `Unregistered desktop feature: ${feature}`);
    assert.equal(protectedEntry, false, `${feature} cannot also be protected`);
    assert.deepEqual(types, [feature], `Desktop archive ID does not match launch target: ${feature}`);
  } else {
    assert.ok(protectedEntry, `Desktop entry is missing archive metadata: ${entry.getText()}`);
    for (const type of types) assert.ok(protectedIds.has(type), `Public launcher incorrectly protected: ${type}`);
    if (types.length === 0) {
      // Explicit non-window actions; don't let a new window silently bypass the check.
      const calls = nodes(property(entry, "act"), ts.isCallExpression).map((n) => n.expression.getText());
      assert.ok(calls.some((name) => name === "resetState" || name === "turnOnNotifications" || name === "setDesktopDownloadOpen"), "Unknown protected action");
    }
  }
  return feature;
}
// What the cascading menu may do besides launching windows.
const cascadeActions = new Set(["go", "shortcutPath", "openApp", "resetState", "turnOnNotifications", "logout", "setStartOpen", "setLoginOpen", "setDesktopDownloadOpen"]);
/** Checks a cascading menu and returns the archivable features it launches. */
function checkCascade(menu) {
  // Admin Tools reuses the starred entries, all of them protected (checked below).
  const adminRows = nodes(menu, ts.isCallExpression).filter((n) => compact(n).startsWith(
    "[...gameItems,...settingsItems].filter((item)=>item.label.startsWith('★')).map("));
  for (const list of nodes(menu, ts.isIdentifier).filter((n) => /Items?$/.test(n.text))) {
    assert.ok(adminRows.some((rows) => inside(list, rows)), `Start menu entries bypass their archive guard: ${list.parent.getText()}`);
  }
  for (const entry of nodes(menu, ts.isObjectLiteralExpression)) {
    if (entry.properties.some((p) => ts.isShorthandPropertyAssignment(p) || ts.isSpreadAssignment(p) || ts.isMethodDeclaration(p))) {
      assert.fail(`Unrecognized Start menu entry: ${entry.getText()}`);
    }
    const act = property(entry, "act");
    if (!act) {
      assert.ok(property(entry, "items"), `Unrecognized Start menu entry: ${entry.getText()}`);
      continue;
    }
    if (act.getText() === "item.act" && adminRows.some((rows) => inside(entry, rows))) continue;
    for (const type of launchTypes(act)) {
      assert.ok(protectedIds.has(type), `Start menu launcher is missing its archive guard: ${type}`);
    }
    const calls = nodes(act, ts.isCallExpression).map((n) => n.expression.getText());
    assert.ok(calls.length > 0 && calls.every((name) => cascadeActions.has(name)), `Unknown Start menu action: ${act.getText()}`);
  }
  const covered = new Set();
  for (const call of nodes(menu, ts.isCallExpression).filter((n) => n.expression.getText() === "app")) {
    const feature = literal(call.arguments[0]);
    assert.ok(featureIds.has(feature), `Unregistered Start menu feature: ${call.getText()}`);
    covered.add(feature);
  }
  return covered;
}
function checkMobileEntry(entry) {
  const type = literal(property(entry, "type"));
  assert.ok(featureIds.has(type) || protectedIds.has(type), `Unclassified mobile launcher: ${type}`);
  return type;
}

test("registry stays browser-safe and contains unique, valid presentation metadata", () => {
  assert.equal(nodes(parse(registrySource), ts.isImportDeclaration).length, 0);
  assert.equal(nodes(parse(registrySource), ts.isCallExpression).filter((n) => n.expression.getText() === "require").length, 0);
  const manifest = JSON.parse(read("lib/feature-registry/package.json"));
  assert.deepEqual(manifest.dependencies ?? {}, {});
  assert.equal(featureIds.size, ARCHIVABLE_FEATURES.length);
  assert.equal(protectedIds.size, PROTECTED_LAUNCHER_IDS.length);
  for (const feature of ARCHIVABLE_FEATURES) {
    assert.ok(feature.name.trim());
    assert.ok(["Info", "Games", "Social", "Tools"].includes(feature.category));
    assert.equal(protectedIds.has(feature.id), false);
  }
});

test("validation accepts every registry ID and rejects protected, unknown, and malformed values", () => {
  for (const id of featureIds) assert.equal(isArchivableFeatureId(id), true);
  for (const id of [...protectedIds, "photo", "gallery", "userpage", "__proto__", "constructor", "unknown", "", null, 1, {}]) {
    assert.equal(isArchivableFeatureId(id), false);
  }
  assert.deepEqual(cleanArchivedFeatures(["planner", null, "settings", "planner", "unknown", "text", 3]), ["planner", "text"]);
  for (const invalid of [null, {}, "planner", 1]) assert.deepEqual(cleanArchivedFeatures(invalid), []);
});

test("Cafe stays hidden from launchers while its API remains enabled", () => {
  assert.ok(featureIds.has("cafe"), "Cafe remains registered for feature metadata");
  assert.deepEqual(HIDDEN_LAUNCHER_FEATURES, ["cafe"]);
  assert.equal(isFeatureHiddenFromLaunchers("cafe"), true);
  assert.equal(isFeatureHiddenFromLaunchers("chat"), false);
  assert.equal(isApiFeatureDisabled("cafe"), false);
  for (const id of apiDisabledFeatureIds) {
    assert.ok(featureIds.has(id), `API-disabled feature must remain registered: ${id}`);
    assert.equal(isApiFeatureDisabled(id), true);
  }

  const featureGuard = read("artifacts/api-server/src/lib/feature-guards.ts");
  assert.match(featureGuard, /isApiFeatureDisabled\(feature\)/);
  for (const route of [
    "artifacts/api-server/src/routes/cafe.ts",
    "artifacts/api-server/src/routes/cafe-rooms.ts",
    "artifacts/api-server/src/routes/cafe-objects.ts",
  ]) {
    assert.match(read(route), /requireEnabledFeature\("cafe"\)/);
  }
});

test("desktop category entries and pushed administration actions have matching archive metadata", () => {
  assert.equal(variable(desktop, "openApp").initializer.getText(), "(type: string) => open(appWindow(type))");
  // The cascading menu has its own check; every other entry belongs here.
  const entries = nodes(desktop, ts.isObjectLiteralExpression).filter((n) =>
    property(n, "label") && property(n, "act") && !inside(n, cascade));
  assert.ok(entries.length > 0);
  for (const entry of entries.filter((n) => literal(property(n, "label"))?.startsWith("★"))) {
    assert.equal(property(entry, "protected")?.kind, ts.SyntaxKind.TrueKeyword, `Admin Tools would show it unguarded: ${entry.getText()}`);
  }
  const covered = new Set(entries.map(checkDesktopEntry).filter(Boolean));
  assert.deepEqual(covered, directLauncherFeatureIds, "Every directly launched feature must have a desktop entry");
  assert.ok(compact(variable(desktop, "categoryMenus")).includes(
    "items:category.items.filter(item=>!item.feature||!archivedFeatures.has(item.feature))"), "Category menus must hide archived entries");
});

test("cascading Start menu hides archived features and covers the registry", () => {
  assert.equal(compact(variable(desktop, "archivedFeatures").initializer), "newSet(siteSettings.archivedFeatures||[])");
  // app() is the only way in for an archivable feature, and returns nothing once it is archived.
  const [find, result] = cascadeApp.initializer.body.statements;
  assert.equal(compact(find), "constitem=everyItem.find((candidate)=>candidate.feature===feature);");
  assert.ok(ts.isReturnStatement(result) && ts.isConditionalExpression(result.expression));
  assert.equal(compact(result.expression.condition), "item&&!archivedFeatures.has(feature)");
  assert.match(compact(result.expression.whenTrue), /act:item\.act,/);
  assert.equal(compact(result.expression.whenFalse), "[]");
  assert.deepEqual(checkCascade(cascade.initializer), directLauncherFeatureIds, "Every directly launched feature must be in the cascading menu");
});

test("My Computer and desktop shortcuts classify every app and hide archived ones", () => {
  const everything = { isAdmin: true, approvedPorts: portedGameIds };
  const typesOf = (options) => new Set(desktopApps.listed(options).map((item) => item.window.type));
  const all = typesOf(everything);
  for (const type of all) {
    assert.ok(featureIds.has(type) || protectedIds.has(type) || type === "portedgame", `Unclassified My Computer app: ${type}`);
  }
  assert.deepEqual(new Set([...all].filter((type) => featureIds.has(type))), activeFeatureIds, "Every feature must be in My Computer");
  assert.ok(protectedIds.has(desktopApps.MY_COMPUTER.window.type));
  for (const feature of activeFeatureIds) {
    const expected = new Set(all);
    expected.delete(feature);
    // Ported games have no archive ID of their own and go with the Games Manager.
    if (feature === "gamesmanager") expected.delete("portedgame");
    assert.deepEqual(typesOf({ ...everything, archived: [feature] }), expected, `Archiving ${feature} must hide it, and only it`);
  }
  assert.deepEqual(typesOf({ ...everything, archived: [...activeFeatureIds, ...protectedIds] }),
    new Set([...all].filter((type) => protectedIds.has(type))), "Protected apps cannot be archived");
  assert.deepEqual([...typesOf()].filter((type) => protectedIds.has(type)), ["settings"], "Admin tools are for administrators");
  assert.equal(typesOf().has("portedgame"), false, "Unapproved ports are for administrators");

  // Both places show that list and nothing else.
  for (const [name, imports] of [["MyComputer", "{APP_FOLDERS,launchApp,useDesktopApps}"], ["DesktopIcons", "{launchApp,MY_COMPUTER,useDesktopApps}"]]) {
    const source = parse(read(`artifacts/photo-desktop/src/components/${name}.tsx`));
    const from = nodes(source, ts.isImportDeclaration).find((n) => literal(n.moduleSpecifier) === "../lib/desktop-apps");
    assert.equal(compact(from.importClause), imports);
    assert.equal(compact(variable(source, "apps").initializer), "useDesktopApps()");
    assert.equal(nodes(source, ts.isIdentifier).some((n) => n.text === "addWindow"), false, `${name} must open windows with launchApp`);
  }
});

test("Games Manager covers its games and hides archived ones", () => {
  const options = { approved: portedGameIds, isAdmin: false };
  const typesOf = (archived) => new Set(desktopApps.availableGames({ ...options, archived }).map((game) => game.type));
  assert.deepEqual(typesOf([]), new Set([...gamesInsideGamesManager, "portedgame"]));
  for (const feature of gamesInsideGamesManager) {
    const expected = typesOf([]);
    expected.delete(feature);
    assert.deepEqual(typesOf([feature]), expected, `Archiving ${feature} must hide it in the Games Manager`);
  }
  const manager = parse(read("artifacts/photo-desktop/src/components/GamesManager.tsx"));
  assert.equal(compact(variable(manager, "archived").initializer), "useAuth(state=>state.siteSettings.archivedFeatures)");
  assert.equal(compact(variable(manager, "games").initializer),
    "useMemo(()=>availableGames({archived,approved,isAdmin:!!user?.isAdmin}),[archived,approved,user?.isAdmin])");
  assert.ok(compact(variable(manager, "visibleGames").initializer).startsWith("games.filter("));
  // The full list is only for looking up the game whose icon is being changed.
  const fullList = nodes(manager, ts.isIdentifier).filter((n) => n.text === "GAMES" && !ts.isImportSpecifier(n.parent));
  assert.deepEqual(fullList.map((n) => compact(n.parent.parent)), ["GAMES.find(game=>game.id===editing)"]);
});

test("mobile launcher entries are classified and cover the registry", () => {
  const apps = nodes(mobile, ts.isVariableDeclaration).find((n) => n.name.getText() === "APPS");
  assert.ok(apps && ts.isArrayLiteralExpression(apps.initializer));
  const covered = new Set(apps.initializer.elements.map(checkMobileEntry).filter((id) => featureIds.has(id)));
  assert.deepEqual(covered, directLauncherFeatureIds, "Every directly launched feature must have a mobile web entry");
});

test("pinned desktop window shortcuts have archive guards matching their launch targets", () => {
  // Scope is the Start menu, not taskbar presence chips, notification actions,
  // or controls for restoring already-open windows.
  // Current themes render the cascading menu checked above; legacy ones have pins.
  const panels = new Map(nodes(desktop, ts.isJsxExpression)
    .filter((n) => n.expression && ts.isBinaryExpression(n.expression) && /\bstartOpen\b/.test(n.expression.left.getText()))
    .map((n) => [n.expression.left.getText(), n.expression]));
  assert.deepEqual([...panels.keys()], ["startOpen && !legacy", "startOpen && legacy"], "Unchecked Start menu");
  assert.match(panels.get("startOpen && !legacy").right.getText(), /^<StartMenu list=\{startMenu\} /);
  const startMenu = panels.get("startOpen && legacy");
  const buttons = nodes(startMenu.right, ts.isJsxElement).filter((n) => n.openingElement.tagName.getText() === "button");
  let checked = 0;
  for (const button of buttons) {
    const click = button.openingElement.attributes.properties.find((n) => n.name?.getText() === "onClick");
    if (!click?.initializer || !ts.isJsxExpression(click.initializer) || !click.initializer.expression) continue;
    const types = launchTypes(click.initializer.expression);
    if (!types.length) continue;
    const guard = button.parent;
    assert.ok(ts.isBinaryExpression(guard) && guard.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken,
      `Pinned window launcher is missing its archive guard: ${click.getText()} (${types.join(", ")})`);
    for (const type of types) {
      assert.ok(featureIds.has(type));
      assert.equal(guard.left.getText(), `!archivedFeatures.has("${type}")`);
    }
    checked++;
  }
  assert.ok(checked >= 2);
});

test("drift detectors reject forgotten registry entries, missing metadata, mismatches, and protected public features", () => {
  const object = (source) => nodes(parse(`const item = ${source}`), ts.isObjectLiteralExpression)[0];
  assert.throws(() => checkMobileEntry(object(`{ type: "futurefeature" }`)), /Unclassified/);
  assert.throws(() => checkDesktopEntry(object(`{ label: "New", act: () => open({ type: "planner" }) }`)), /missing archive metadata/);
  assert.throws(() => checkDesktopEntry(object(`{ feature: "futurefeature", act: () => open({ type: "futurefeature" }) }`)), /Unregistered/);
  assert.throws(() => checkDesktopEntry(object(`{ feature: "news", act: () => open({ type: "planner" }) }`)), /does not match/);
  assert.throws(() => checkDesktopEntry(object(`{ protected: true, act: () => open({ type: "planner" }) }`)), /incorrectly protected/);
  assert.throws(() => checkDesktopEntry(object(`{ feature: "news", act: () => openApp("planner") }`)), /does not match/);
  assert.throws(() => checkDesktopEntry(object(`{ protected: true, act: () => openApp("planner") }`)), /incorrectly protected/);
  assert.throws(() => checkDesktopEntry(object(`{ feature: "news", act: () => openApp("futurefeature") }`)), /no such app/);
  assert.throws(() => checkDesktopEntry(object(`{ feature: "news", act: () => openApp(id) }`)), /literal ID/);

  const menu = (source) => parse(`const menu = ${source}`);
  assert.throws(() => checkCascade(menu(`[...app("futurefeature", "New")]`)), /Unregistered/);
  assert.throws(() => checkCascade(menu(`[{ label: "News", act: () => openApp("news") }]`)), /missing its archive guard/);
  assert.throws(() => checkCascade(menu(`[{ label: "Chat", act: openChat }]`)), /missing its archive guard/);
  assert.throws(() => checkCascade(menu(`[{ label: "New", act: () => openSomething() }]`)), /Unknown Start menu action/);
  assert.throws(() => checkCascade(menu(`[...socialItems]`)), /bypass their archive guard/);
});

test("saved WindowType IDs remain intact and every window type has an explicit classification", () => {
  const store = parse(read("artifacts/photo-desktop/src/store.ts"));
  const windowType = nodes(store, ts.isTypeAliasDeclaration).find((n) => n.name.text === "WindowType");
  const ids = new Set(nodes(windowType, ts.isStringLiteral).map((n) => n.text));
  const savedIds = "photo gallery text link youtube drawing maxpaint chat visits guestbook sharedphotos forum blackjack flappy geometry poker music polls chess eaglercraft cafe dms browser userpage ranksadmin userlist mypage settings sitesettings iplookup news diagnostics sitebackup accountadmin planner personalplaylists featurearchive themelab mycomputer".split(" ");
  for (const id of savedIds) assert.ok(ids.has(id), `Persisted WindowType ID removed: ${id}`);
  for (const id of "settings ranksadmin accountadmin sitesettings featurearchive themelab sitebackup diagnostics iplookup mycomputer".split(" ")) {
    assert.ok(protectedIds.has(id), `Administration/settings protection removed: ${id}`);
    assert.equal(featureIds.has(id), false);
  }
  // Contextual windows are opened from content, not either site launcher.
  const contextualIds = new Set(["photo", "gallery", "userpage", "portedgame"]);
  assert.deepEqual(ids, new Set([...featureIds, ...protectedIds, ...contextualIds]));
});

test("panel and server consume the same registry, including a newly registered feature", async () => {
  const catalog = read("artifacts/photo-desktop/src/lib/feature-catalog.ts");
  assert.match(catalog, /export \{ ARCHIVABLE_FEATURES as FEATURE_CATALOG \} from "@workspace\/feature-registry"/);
  const server = read("artifacts/api-server/src/routes/site-settings.ts");
  assert.match(server, /import \{ cleanArchivedFeatures, isArchivableFeatureId \} from "@workspace\/feature-registry"/);
  assert.match(server, /if \(!isArchivableFeatureId\(featureId\) \|\| typeof req.body\?\.archived !== "boolean"\)/);
  const extended = await loadRegistry(registrySource.replace(
    "export const ARCHIVABLE_FEATURES = [",
    'export const ARCHIVABLE_FEATURES = [\n { id: "futurefeature", name: "Future Feature", category: "Tools" },',
  ));
  assert.ok(extended.ARCHIVABLE_FEATURES.some((f) => f.id === "futurefeature"));
  assert.equal(extended.isArchivableFeatureId("futurefeature"), true);
  assert.deepEqual(extended.cleanArchivedFeatures(["futurefeature"]), ["futurefeature"]);
});
