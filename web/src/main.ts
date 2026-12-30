import "./style.css";
import { GameConnection, type GameClient, type GameConnectionStatus, type CommandOutcome } from "./game/connection";
import { LocalGameConnection } from "./game/local_connection";
import type { GameCommand, GroundPoint, WorldSnapshot } from "./game/protocol";
import { RECRUIT_COST, TOWN_CENTER_COST, TICKS_PER_SECOND } from "./game/action_rules";
import { WorldView, type MapHit } from "./scene/world_view";
import { Minimap } from "./scene/minimap";
import { describeSelection, nextIdleVillager, resourceShortfall, type InspectedTarget } from "./ui/selection";

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing interface element: ${id}`);
  return found as T;
}
const sceneMount = element<HTMLDivElement>("scene");
const menu = element<HTMLDialogElement>("game-menu");
const recruitButton = element<HTMLButtonElement>("recruit");
const buildButton = element<HTMLButtonElement>("build");
const stopButton = element<HTMLButtonElement>("stop");
const autonomyButton = element<HTMLButtonElement>("autonomy");
const orderButton = element<HTMLButtonElement>("order");
const idleButton = element<HTMLButtonElement>("idle");
const notice = element<HTMLElement>("notice");
const loading = element<HTMLElement>("loading"), fallback = element<HTMLElement>("fallback");
const quality = element<HTMLSelectElement>("quality"), uiScale = element<HTMLSelectElement>("ui-scale");
recruitButton.querySelector("small")!.textContent = `${RECRUIT_COST.wood} wood · ${RECRUIT_COST.gold} gold`;
buildButton.querySelector("small")!.textContent = `${TOWN_CENTER_COST.wood} wood · ${TOWN_CENTER_COST.stone} stone`;
const localMode = import.meta.env.VITE_KC3RTS_MODE === "local";
let view: WorldView | null = null, world: WorldSnapshot | null = null;
let status: GameConnectionStatus = "connecting", graphicsFailed = false;
let placing = false, ordering = false, noticeTimer = 0;
let selectedBuilding: number | null = 1, selectedInfo: InspectedTarget = null;
const selectedVillagers = new Set<number>();
const controlGroups = new Map<number, number[]>();
let lastGroup = 0, lastGroupTime = 0, lastIdle: number | null = null;
const minimap = new Minimap(element<HTMLCanvasElement>("minimap"), (point) => { view?.focus(point); drawMinimap(); });
const statusLabels: Record<GameConnectionStatus, string> = {
  connecting: "Connecting…", connected: "Server game", local: "Solo game", offline: "Server offline", expired: "Match unavailable", incompatible: "Incompatible version",
};
const errors: Record<string, string> = {
  insufficient_resources: "Not enough resources.", invalid_location: "Site too close to an obstacle or outside the map.",
  invalid_target: "Target unavailable.", invalid_selection: "Select a living villager.", invalid_building: "Select a completed town center.",
  offline: "Connection lost. Orders are unavailable until the server reconnects.", paused: "Resume the game to issue orders.",
  rate_limited: "Too many orders. Try again in a moment.", match_limit: "The server is full. Try again later.",
  match_unavailable: "This match is unavailable. Reload to start a new one.", game_over: "The game has ended.", timeout: "The order was not confirmed. Check the game before retrying.",
};
function preference(key: string): string | null {
  try { return localStorage.getItem(`kc3rts-${key}`); } catch { return null; }
}
function savePreference(key: string, value: string): void {
  try { localStorage.setItem(`kc3rts-${key}`, value); } catch { /* Settings still apply for this visit. */ }
}
quality.value = (new URLSearchParams(location.search).get("quality") ?? preference("quality")) === "low" ? "low" : "normal";
uiScale.value = preference("ui-scale") === "large" ? "large" : "standard";
document.querySelector<HTMLElement>(".game-shell")!.dataset.uiScale = uiScale.value;
if (new URLSearchParams(location.search).has("profile")) {
  (window as Window & { __kc3rtsStats?: () => ReturnType<WorldView["getRenderInfo"]> | null }).__kc3rtsStats = () => view?.getRenderInfo() ?? null;
}
function drawMinimap(): void { if (world && view) minimap.draw(world, view.getFocus(), view.getViewport()); }
function canCommand(): boolean {
  return !graphicsFailed && !menu.open && !document.hidden && (status === "local" || status === "connected") && world?.outcome === "playing";
}
function showNotice(message: string, error = false): void {
  window.clearTimeout(noticeTimer);
  notice.textContent = message; notice.dataset.error = String(error);
  noticeTimer = window.setTimeout(() => {
    notice.textContent = "I · idle villager    Home · town center    Esc · field guide";
    notice.dataset.error = "false";
  }, 7_000);
}
function updateControls(): void {
  const selection = describeSelection(world, selectedVillagers, selectedBuilding, selectedInfo);
  element("reconnect").hidden = localMode || status === "connected" || status === "connecting";
  const ready = canCommand();
  const stockpile = world?.stockpile ?? { wood: 0, stone: 0, gold: 0 };
  const recruitMissing = resourceShortfall(stockpile, RECRUIT_COST);
  const buildMissing = resourceShortfall(stockpile, TOWN_CENTER_COST);
  recruitButton.hidden = !selection.center;
  recruitButton.disabled = !ready || !selection.center || !!recruitMissing;
  recruitButton.title = recruitMissing || "Recruit a villager (V)";
  buildButton.hidden = stopButton.hidden = orderButton.hidden = selection.units.length === 0;
  buildButton.disabled = !ready || selection.units.length === 0 || !!buildMissing;
  buildButton.title = buildMissing || "Place a town center (B)";
  stopButton.disabled = !ready || !selection.units.some((v) => v.order !== null || v.autonomous);
  const workers = selection.units.length ? selection.units : world?.villagers.filter((v) => v.hp > 0) ?? [];
  const autonomous = workers.filter((v) => v.autonomous).length;
  autonomyButton.disabled = !ready || workers.length === 0;
  autonomyButton.setAttribute("aria-pressed", String(workers.length > 0 && autonomous === workers.length));
  autonomyButton.title = `Toggle automatic work for ${selection.units.length ? "selected" : "all"} villagers (L)`;
  element("autonomy-detail").textContent = `${selection.units.length ? "Selected" : "All villagers"} · ${autonomous ? `${autonomous}/${workers.length} on` : "off"}`;
  orderButton.disabled = !ready || selection.units.length === 0;
  buildButton.setAttribute("aria-pressed", String(placing));
  orderButton.setAttribute("aria-pressed", String(ordering));
  element("selection").textContent = selection.title;
  element("selection-detail").textContent = selection.detail;
  element("command-help").textContent = selection.help;
  const meter = element("selection-meter");
  meter.hidden = selection.progress === null;
  meter.setAttribute("aria-label", selection.progressLabel || "Selection health");
  meter.setAttribute("aria-valuenow", String(Math.round(selection.progress ?? 0)));
  element("selection-health").style.width = `${selection.progress ?? 0}%`;
  element("action-hint").textContent = placing ? "Tap open ground. Escape cancels."
    : ordering ? "Tap a destination, resource or target."
    : selection.center ? recruitMissing : selection.units.length ? buildMissing : "";
  const idle = world?.villagers.filter((v) => v.hp > 0 && v.order === null).length ?? 0;
  element("idle-count").textContent = String(idle);
  idleButton.disabled = idle === 0 || menu.open;
  view?.select(selectedVillagers, selectedBuilding);
  view?.setPlacing(placing);
  view?.setOrdering(ordering);
}
function syncActivity(): void {
  if (connection instanceof LocalGameConnection) connection.setPaused(menu.open || document.hidden || graphicsFailed);
  view?.setInteractionEnabled(!menu.open && !document.hidden && !graphicsFailed);
  view?.setPaused((localMode && (menu.open || document.hidden)) || graphicsFailed);
  updateControls();
}
function openMenu(): void {
  placing = false; ordering = false;
  const finished = world && world.outcome !== "playing";
  element("menu-title").textContent = finished ? world!.outcome === "victory" ? "The settlement prevails" : "The settlement has fallen" : "The settlement";
  element("menu-status").textContent = finished ? "Match complete." : localMode ? "Solo game paused. Take your time." : "Server game continues while this menu is open.";
  const summary = element("result-summary");
  summary.hidden = !finished;
  if (finished) summary.textContent = `Map ${world!.seed} · ${element("tick").textContent} · ${world!.villagers.length} villagers · ${world!.stockpile.wood} wood, ${world!.stockpile.stone} stone, ${world!.stockpile.gold} gold`;
  element("resume").textContent = finished ? "Inspect the map" : "Return to settlement";
  element("restart").hidden = element("new-map").hidden = !localMode;
  if (!menu.open) menu.showModal();
  syncActivity();
}
function graphicsLost(message = "The graphics context was lost. Waiting for the browser to restore it."): void {
  graphicsFailed = true; loading.hidden = true; fallback.hidden = false;
  element("fallback-detail").textContent = `${message}${localMode ? " Your solo game is paused." : " The server game continues."}`;
  syncActivity();
}
function onSnapshot(snapshot: WorldSnapshot): void {
  const previousOutcome = world?.outcome;
  if (world && world.seed !== snapshot.seed) {
    view?.dispose(); view = null;
    selectedVillagers.clear(); controlGroups.clear();
    selectedBuilding = snapshot.buildings.find((b) => b.owner === "player")?.id ?? null;
    selectedInfo = null; placing = false; ordering = false;
  }
  world = snapshot;
  for (const id of selectedVillagers) if (!snapshot.villagers.some((v) => v.id === id && v.hp > 0)) selectedVillagers.delete(id);
  if (selectedBuilding !== null && !snapshot.buildings.some((b) => b.id === selectedBuilding && b.hp > 0)) selectedBuilding = null;
  element("map-seed").textContent = String(snapshot.seed);
  for (const kind of ["wood", "stone", "gold"] as const) element(kind).textContent = String(snapshot.stockpile[kind]);
  element("villagers").textContent = String(snapshot.villagers.length);
  const enemy = snapshot.buildings.find((b) => b.owner === "enemy" && b.hp > 0);
  element("enemy-hp").textContent = String(enemy?.hp ?? 0);
  element("enemy-health").style.width = `${enemy ? enemy.hp / enemy.max_hp * 100 : 0}%`;
  const seconds = Math.floor(snapshot.tick / TICKS_PER_SECOND);
  element("tick").textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  if (graphicsFailed) return;
  try {
    if (view) view.update(snapshot);
    else {
      view = new WorldView(sceneMount, snapshot, actions);
      view.setQuality(quality.value === "low");
      loading.hidden = true;
      syncActivity();
      showNotice("Auto work lets your village gather and build. Select a worker to give direct orders.");
    }
    updateControls(); drawMinimap();
    if (snapshot.outcome !== "playing" && previousOutcome !== snapshot.outcome) openMenu();
  } catch (error) {
    console.error(error);
    graphicsLost("The map could not be drawn. Enable WebGL and reload to try again.");
  }
}
function onStatus(next: GameConnectionStatus): void {
  status = next;
  element("connection").dataset.state = next;
  element("connection-label").textContent = statusLabels[next];
  if (["offline", "expired", "incompatible"].includes(next)) {
    placing = false; ordering = false;
    element("loading-detail").textContent = next === "incompatible" ? "The server uses a different game version. Reload after updating." : "The game server is unavailable. Check that Phoenix is running, then try again.";
    element("loading-retry").hidden = false;
    if (world) showNotice(errors[next === "expired" ? "match_unavailable" : "offline"], true);
  }
  updateControls();
}
function onCommand(outcome: CommandOutcome): void {
  if (!outcome.ok) showNotice(errors[outcome.reason] ?? `Order rejected (${outcome.reason}).`, true);
}
const requestedSeed = Number(new URLSearchParams(location.search).get("seed"));
const localSeed = Number.isSafeInteger(requestedSeed) && requestedSeed > 0 ? requestedSeed : undefined;
const connection: GameClient = localMode ? new LocalGameConnection({ onSnapshot, onStatus, onCommand }, localSeed) : new GameConnection({ onSnapshot, onStatus, onCommand });
function send(command: GameCommand): void { if (canCommand()) connection.command(command); }
function selectUnits(ids: number[], additive = false): void {
  if (!additive) selectedVillagers.clear();
  ids.forEach((id) => selectedVillagers.add(id));
  selectedBuilding = null; selectedInfo = null; placing = false; ordering = false;
  updateControls();
}
const actions = {
  select(hit: MapHit, additive: boolean): void {
    if (ordering) { view?.issueOrder(hit); return; }
    if (hit.kind === "villager") {
      if (!additive) selectedVillagers.clear();
      if (additive && selectedVillagers.has(hit.id)) selectedVillagers.delete(hit.id); else selectedVillagers.add(hit.id);
      selectedBuilding = null; selectedInfo = null;
    } else if (hit.kind === "building" && world?.buildings.some((b) => b.id === hit.id && b.owner === "player")) {
      selectedVillagers.clear(); selectedBuilding = hit.id; selectedInfo = null;
    } else if (hit.kind === "resource" || hit.kind === "building") {
      selectedVillagers.clear(); selectedBuilding = null; selectedInfo = { kind: hit.kind === "resource" ? "resource" : "enemy", id: hit.id };
    } else if (!additive) { selectedVillagers.clear(); selectedBuilding = null; selectedInfo = null; }
    placing = false; updateControls();
  },
  selectArea(ids: number[], additive: boolean): void { selectUnits(ids, additive); },
  order(hit: MapHit): boolean {
    placing = false; ordering = false; updateControls();
    if (!selectedVillagers.size || !canCommand()) return false;
    const villager_ids = [...selectedVillagers];
    if (hit.kind === "resource") send({ type: "order", villager_ids, order: { kind: "gather", id: hit.id } });
    else if (hit.kind === "building") {
      const b = world?.buildings.find((item) => item.id === hit.id && item.hp > 0);
      if (b?.owner === "enemy") send({ type: "order", villager_ids, order: { kind: "attack", id: b.id } });
      else if (b && b.progress < 100) send({ type: "order", villager_ids, order: { kind: "build", id: b.id } });
      else if (b) send({ type: "order", villager_ids, order: { kind: "move", x: b.x + 4, z: b.z } });
      else return false;
    } else if (hit.kind === "ground") send({ type: "order", villager_ids, order: { kind: "move", ...hit.point } });
    else return false;
    return true;
  },
  place(point: GroundPoint): void {
    if (!placing || !canCommand()) return;
    placing = false; updateControls(); send({ type: "build", villager_ids: [...selectedVillagers], ...point });
  },
  isPlacing: (): boolean => placing,
  cameraChanged: drawMinimap,
  contextLost: (): void => graphicsLost(),
  contextRestored: (): void => {
    graphicsFailed = false; fallback.hidden = true;
    if (world) view?.update(world);
    syncActivity();
    if (world && world.outcome !== "playing") openMenu();
    showNotice("Graphics restored. Your settlement is ready.");
  },
};
function home(): void {
  const center = world?.buildings.find((b) => b.owner === "player" && b.hp > 0 && b.progress === 100)
    ?? world?.buildings.find((b) => b.owner === "player" && b.hp > 0);
  if (!center) return;
  selectedVillagers.clear(); selectedBuilding = center.id; selectedInfo = null; placing = false; ordering = false;
  view?.focus(center); updateControls();
}
function idle(): void {
  if (!world) return;
  const unit = nextIdleVillager(world.villagers, lastIdle);
  if (!unit) { showNotice("All villagers have orders."); return; }
  lastIdle = unit.id; selectUnits([unit.id]); view?.focus(unit);
}
function toggleBuild(): void {
  if (buildButton.disabled) return;
  placing = !placing; ordering = false; updateControls();
  if (placing) showNotice("Place the town center on open ground. Escape cancels.");
}
function toggleOrder(): void {
  if (orderButton.disabled) return;
  ordering = !ordering; placing = false; updateControls();
}
recruitButton.addEventListener("click", () => {
  const center = describeSelection(world, selectedVillagers, selectedBuilding, selectedInfo).center;
  if (center) send({ type: "spawn_villager", building_id: center.id });
});
stopButton.addEventListener("click", () => {
  if (selectedVillagers.size) { placing = false; ordering = false; send({ type: "stop", villager_ids: [...selectedVillagers] }); updateControls(); }
});
autonomyButton.addEventListener("click", () => {
  if (!world || !canCommand()) return;
  const workers = world.villagers.filter((v) => v.hp > 0 && (!selectedVillagers.size || selectedVillagers.has(v.id)));
  const enabled = !workers.every((v) => v.autonomous);
  placing = false; ordering = false;
  send({ type: "autonomy", villager_ids: workers.map((v) => v.id), enabled });
  showNotice(enabled ? "Villagers will gather, deliver and help build. A manual order takes control." : "Automatic work stopped. Carried goods are kept.");
  updateControls();
});
buildButton.addEventListener("click", toggleBuild);
orderButton.addEventListener("click", toggleOrder);
element("home").addEventListener("click", home);
idleButton.addEventListener("click", idle);
element("zoom-in").addEventListener("click", () => view?.zoomBy(1.2));
element("zoom-out").addEventListener("click", () => view?.zoomBy(1 / 1.2));
element("menu-open").addEventListener("click", openMenu);
element("menu-close").addEventListener("click", () => menu.close());
element("resume").addEventListener("click", () => menu.close());
element("reconnect").addEventListener("click", () => {
  connection.disconnect(); connection.connect(); menu.close();
});
menu.addEventListener("close", syncActivity);
quality.addEventListener("change", () => { view?.setQuality(quality.value === "low"); savePreference("quality", quality.value); });
uiScale.addEventListener("change", () => {
  document.querySelector<HTMLElement>(".game-shell")!.dataset.uiScale = uiScale.value;
  savePreference("ui-scale", uiScale.value);
});
function restart(sameMap: boolean): void {
  if (!localMode || !world) return;
  const url = new URL(location.href);
  if (sameMap) url.searchParams.set("seed", String(world.seed)); else url.searchParams.delete("seed");
  // A full navigation releases WebGL resources and starts exactly one new simulation.
  location.assign(url.href);
}
element("restart").addEventListener("click", () => restart(true));
element("new-map").addEventListener("click", () => restart(false));
element("reload").addEventListener("click", () => location.reload());
element("loading-retry").addEventListener("click", () => location.reload());
const loadingTimer = window.setTimeout(() => {
  if (!loading.hidden) { element("loading-detail").textContent = "Still waiting for the game. Check your connection or try again."; element("loading-retry").hidden = false; }
}, 15_000);
const visibilityChanged = (): void => {
  // Returning from another tab leaves solo paused until the player resumes.
  if (document.hidden && localMode && world && !menu.open && world.outcome === "playing") openMenu();
  syncActivity();
};
document.addEventListener("visibilitychange", visibilityChanged);
const keyDown = (e: KeyboardEvent): void => {
  if (e.altKey || e.metaKey || e.repeat || menu.open || (e.target instanceof Element && e.target.closest("input, select, textarea, [contenteditable=true]"))) return;
  if (e.code === "Escape") {
    e.preventDefault();
    if (placing || ordering) { placing = false; ordering = false; updateControls(); }
    else if (selectedVillagers.size || selectedBuilding !== null || selectedInfo) { selectedVillagers.clear(); selectedBuilding = null; selectedInfo = null; updateControls(); }
    else openMenu();
    return;
  }
  const digit = /^Digit([1-9])$/.exec(e.code);
  if (digit) {
    const number = Number(digit[1]);
    if (e.ctrlKey) {
      e.preventDefault();
      if (selectedVillagers.size) { controlGroups.set(number, [...selectedVillagers]); showNotice(`Group ${number} saved.`); }
    } else if (!e.shiftKey) {
      const ids = controlGroups.get(number)?.filter((id) => world?.villagers.some((v) => v.id === id && v.hp > 0)) ?? [];
      if (ids.length) {
        selectUnits(ids);
        if (lastGroup === number && performance.now() - lastGroupTime < 450) {
          const units = world!.villagers.filter((v) => selectedVillagers.has(v.id));
          view?.focus({ x: units.reduce((sum, v) => sum + v.x, 0) / units.length, z: units.reduce((sum, v) => sum + v.z, 0) / units.length });
        }
        lastGroup = number; lastGroupTime = performance.now();
      } else showNotice(`Group ${number} is empty. Select villagers and press Ctrl+${number} to save it.`);
    }
    return;
  }
  if (e.ctrlKey && e.code === "KeyA" && world) { e.preventDefault(); selectUnits(world.villagers.filter((v) => v.hp > 0).map((v) => v.id)); return; }
  if (e.ctrlKey) return;
  if (e.code === "Home") { e.preventDefault(); home(); }
  if (e.code === "KeyI") { e.preventDefault(); idle(); }
  if (e.code === "KeyB") toggleBuild();
  if (e.code === "KeyO") toggleOrder();
  if (e.code === "KeyV" && !recruitButton.disabled) recruitButton.click();
  if (e.code === "KeyX" && !stopButton.disabled) stopButton.click();
  if (e.code === "KeyL" && !autonomyButton.disabled) autonomyButton.click();
};
window.addEventListener("keydown", keyDown);
connection.connect();
if (import.meta.hot) import.meta.hot.dispose(() => {
  window.clearTimeout(noticeTimer); window.clearTimeout(loadingTimer);
  window.removeEventListener("keydown", keyDown); document.removeEventListener("visibilitychange", visibilityChanged);
  connection.disconnect(); view?.dispose(); minimap.dispose();
});
