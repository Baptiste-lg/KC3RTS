import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const webDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const serverDirectory = resolve(webDirectory, "../server");
const pagesMode = process.argv.includes("--pages");
const pageUrl = `http://127.0.0.1:5173${pagesMode ? "/KC3RTS/" : "/"}?${new URLSearchParams({
  ...(process.env.KC3RTS_SMOKE_QUALITY === "normal" ? {} : { quality: "low" }),
  ...(pagesMode ? { seed: "12345" } : {}),
  ...(process.env.KC3RTS_METRICS_PATH ? { profile: "1" } : {}),
})}`;
const sleep = (milliseconds) => new Promise((done) => setTimeout(done, milliseconds));
const processes = [];

function start(name, command, args, cwd) {
  const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  const record = (chunk) => { output = (output + chunk.toString()).slice(-8_000); };
  child.stdout.on("data", record);
  child.stderr.on("data", record);
  processes.push({ name, child, logs: () => output });
  return child;
}

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((done) => {
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      done();
    }, 3_000);
    child.once("exit", () => {
      clearTimeout(timeout);
      done();
    });
    child.kill("SIGTERM");
  });
}

async function until(action, timeout, label) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const result = await action();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError}` : ""}`);
}

function browserExecutable() {
  const candidates = [
    process.env.KC3RTS_CHROME,
    "/usr/local/bin/chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  const found = candidates.find((candidate) => candidate && existsSync(candidate));
  if (!found) throw new Error("Chromium/Chrome not found. Set KC3RTS_CHROME to its executable.");
  return found;
}

class DevTools {
  constructor(url) {
    this.socket = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
  }

  async ready() {
    if (this.socket.readyState === WebSocket.OPEN) return;
    await new Promise((resolveOpen, rejectOpen) => {
      this.socket.addEventListener("open", resolveOpen, { once: true });
      this.socket.addEventListener("error", rejectOpen, { once: true });
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolveResult, rejectResult) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectResult(new Error(`Chrome did not respond to ${method}`));
      }, 30_000);
      this.pending.set(id, { resolve: resolveResult, reject: rejectResult, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async click(x, y, button = "left") {
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, clickCount: 1 });
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, clickCount: 1 });
  }

  async evaluate(expression) {
    const reply = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (reply.exceptionDetails) throw new Error(`Browser evaluation failed: ${expression}`);
    return reply.result.value;
  }

  close() { this.socket.close(); }
}

const STATE = `(() => ({
  mode: document.getElementById("connection")?.dataset.state,
  canvas: !!document.querySelector("#scene canvas"),
  loadingHidden: document.getElementById("loading")?.hidden,
  fallbackHidden: document.getElementById("fallback")?.hidden,
  wood: Number(document.getElementById("wood")?.textContent),
  stone: Number(document.getElementById("stone")?.textContent),
  gold: Number(document.getElementById("gold")?.textContent),
  villagers: Number(document.getElementById("villagers")?.textContent),
  enemyHp: Number(document.getElementById("enemy-hp")?.textContent),
  tick: document.getElementById("tick")?.textContent,
  notice: document.getElementById("notice")?.textContent,
  mapSeed: Number(document.getElementById("map-seed")?.textContent),
  recruitEnabled: !document.getElementById("recruit")?.disabled
}))()`;

const mapSource = await readFile(join(webDirectory, "src/game/map_generation.ts"), "utf8");
const mapModule = ts.transpileModule(mapSource, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { generateMap } = await import(`data:text/javascript;base64,${Buffer.from(mapModule).toString("base64")}`);
function woodNodes(seed) {
  return generateMap(seed).resources.filter((r) => r.kind === "wood")
    .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
}
function project(point, rect, y = 0) {
  const height = Math.max(96, 112 / (rect.width / rect.height));
  const scale = rect.height / height;
  return { x: rect.left + rect.width / 2 + point.x * scale,
    y: rect.top + rect.height / 2 + (point.z - y) * scale };
}

let profile;
let devtools;

async function checkHudLayout() {
  const failures = await devtools.evaluate(`(() => {
    const selectors = [".topbar", ".objective-panel", ".world-tools", ".command-panel", ".minimap-panel"];
    const panels = selectors.map((name) => ({ name, rect: document.querySelector(name).getBoundingClientRect() }));
    const failures = [];
    for (const { name, rect } of panels) {
      if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth + 1 || rect.bottom > innerHeight + 1) failures.push(name + " outside viewport");
    }
    for (let a = 0; a < panels.length; a++) for (let b = a + 1; b < panels.length; b++) {
      const x = panels[a], y = panels[b];
      if (Math.min(x.rect.right, y.rect.right) - Math.max(x.rect.left, y.rect.left) > 1 &&
          Math.min(x.rect.bottom, y.rect.bottom) - Math.max(x.rect.top, y.rect.top) > 1) failures.push(x.name + " overlaps " + y.name);
    }
    return failures;
  })()`);
  if (failures.length) throw new Error(`HUD layout: ${failures.join(", ")}`);
}

async function checkFieldGuide() {
  await devtools.evaluate('document.getElementById("menu-open").click()');
  const before = await devtools.evaluate('document.getElementById("tick").textContent');
  const menu = await devtools.evaluate('document.getElementById("game-menu").open');
  if (!menu) throw new Error("Field guide did not open");
  if (pagesMode) {
    await sleep(1300);
    const after = await devtools.evaluate('document.getElementById("tick").textContent');
    if (after !== before) throw new Error("Solo simulation advanced while paused");
    const counts = await devtools.evaluate('(() => { const before = document.getElementById("villagers").textContent; document.getElementById("recruit").click(); return [before, document.getElementById("villagers").textContent]; })()');
    if (counts[0] !== counts[1]) throw new Error("Paused game accepted recruitment");
  }
  await devtools.evaluate('document.getElementById("resume").click()');
  await until(async () => await devtools.evaluate('document.getElementById("tick").textContent') !== before, 10000, "simulation resume");
}


try {
  if (!pagesMode) start("Phoenix", "mix", ["run", "--no-halt"], serverDirectory);
  start("Vite", process.execPath, pagesMode
    ? ["node_modules/vite/bin/vite.js", "preview", "--base", "/KC3RTS/", "--host", "127.0.0.1", "--port", "5173", "--strictPort"]
    : ["node_modules/vite/bin/vite.js"], webDirectory);

  if (!pagesMode) {
    await until(async () => {
      const response = await fetch("http://127.0.0.1:4000/health", { signal: AbortSignal.timeout(1_000) });
      return response.ok && (await response.json()).status === "ok";
    }, 90_000, "Phoenix health endpoint");
  }
  await until(async () => {
    const response = await fetch(pageUrl, { signal: AbortSignal.timeout(1_000) });
    return response.ok;
  }, 15_000, pagesMode ? "Pages preview" : "Vite page");

  profile = await mkdtemp(join(tmpdir(), "kc3rts-browser-"));
  start("Chromium", browserExecutable(), [
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--headless",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--disable-background-networking",
    "--enable-unsafe-swiftshader",
    "--use-angle=swiftshader",
    "--remote-allow-origins=*",
    "--remote-debugging-port=0",
    "--window-size=1100,700",
    pageUrl,
  ], webDirectory);

  const port = await until(async () => {
    const contents = await readFile(join(profile, "DevToolsActivePort"), "utf8");
    return Number(contents.split("\n")[0]);
  }, 15_000, "Chromium DevTools port");
  const pages = await until(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    const entries = await response.json();
    return entries.find((entry) => entry.type === "page" && entry.url.startsWith(pageUrl));
  }, 15_000, "game browser tab");
  devtools = new DevTools(pages.webSocketDebuggerUrl);
  await devtools.ready();

  if (process.env.KC3RTS_VIEWPORT_WIDTH && process.env.KC3RTS_VIEWPORT_HEIGHT) {
    await devtools.send("Emulation.setDeviceMetricsOverride", {
      width: Number(process.env.KC3RTS_VIEWPORT_WIDTH),
      height: Number(process.env.KC3RTS_VIEWPORT_HEIGHT),
      deviceScaleFactor: 1,
      mobile: false,
    });
  }

  const initial = await until(async () => {
    const state = await devtools.evaluate(STATE);
    return state.mode === (pagesMode ? "local" : "connected") && state.canvas &&
      state.loadingHidden && state.fallbackHidden && state.recruitEnabled &&
      state.wood === 30 && state.stone === 15 && state.gold === 20 &&
      state.villagers === 3 && state.enemyHp === 250 ? state : false;
  }, process.env.KC3RTS_SMOKE_QUALITY === "normal" ? 90_000 : 60_000, "live RTS map");

  await checkHudLayout();
  await checkFieldGuide();

  if (process.env.KC3RTS_OPENING_SCREENSHOT) {
    const jpeg = /\.jpe?g$/i.test(process.env.KC3RTS_OPENING_SCREENSHOT);
    const screenshot = await devtools.send("Page.captureScreenshot", jpeg ? { format: "jpeg", quality: 80 } : { format: "png" });
    await writeFile(process.env.KC3RTS_OPENING_SCREENSHOT, Buffer.from(screenshot.data, "base64"));
  }

  if (process.env.KC3RTS_METRICS_PATH) {
    await devtools.send("Performance.enable");
    const frameIntervals = await devtools.evaluate(`new Promise((resolve) => {
      const samples = []; let previous = 0;
      const sample = (time) => {
        if (previous) samples.push(time - previous);
        previous = time;
        if (samples.length < 60) requestAnimationFrame(sample);
        else resolve(samples);
      };
      requestAnimationFrame(sample);
    })`);
    const render = await devtools.evaluate("window.__kc3rtsStats?.()");
    const performanceMetrics = await devtools.send("Performance.getMetrics");
    const values = Object.fromEntries(performanceMetrics.metrics.map((metric) => [metric.name, metric.value]));
    frameIntervals.sort((a, b) => a - b);
    await writeFile(process.env.KC3RTS_METRICS_PATH, `${JSON.stringify({
      seed: initial.mapSeed,
      quality: process.env.KC3RTS_SMOKE_QUALITY === "normal" ? "normal" : "low",
      viewport: { width: Number(process.env.KC3RTS_VIEWPORT_WIDTH) || 1100, height: Number(process.env.KC3RTS_VIEWPORT_HEIGHT) || 700, dpr: 1 },
      render,
      frameIntervalP50Ms: frameIntervals[29],
      frameIntervalP95Ms: frameIntervals[56],
      jsHeapUsedBytes: values.JSHeapUsedSize,
      jsHeapTotalBytes: values.JSHeapTotalSize,
      domNodes: values.Nodes,
    }, null, 2)}\n`);
  }

  await devtools.evaluate('document.getElementById("recruit").click()');
  const recruited = await until(async () => {
    const state = await devtools.evaluate(STATE);
    return state.villagers === initial.villagers + 1 &&
      state.wood === initial.wood - 5 && state.gold === initial.gold - 5 ? state : false;
  }, 35_000, "villager recruitment");

  const rect = await devtools.evaluate('(() => { const r = document.querySelector("#scene canvas").getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()');
  const villager = project({ x: 0, z: 3.4 }, rect, 1);
  let wood;
  for (const node of woodNodes(initial.mapSeed)) {
    const candidate = project(node, rect, 3.2);
    if (candidate.x < rect.left + 15 || candidate.x > rect.left + rect.width - 15 ||
        candidate.y < rect.top + 15 || candidate.y > rect.top + rect.height - 15) continue;
    const visible = await devtools.evaluate(`document.elementFromPoint(${candidate.x}, ${candidate.y})?.matches("#scene canvas")`);
    if (!visible) continue;
    await devtools.click(candidate.x, candidate.y);
    const label = await devtools.evaluate('document.getElementById("selection")?.textContent');
    if (label?.startsWith("Wood")) { wood = candidate; break; }
  }
  if (!wood) throw new Error("No visible wood node for browser order test");
  await devtools.click(villager.x, villager.y);
  const selected = await devtools.evaluate('document.getElementById("selection").textContent');
  if (!selected.includes("villager selected")) throw new Error(`Click selection failed: ${selected}`);
  await devtools.send("Input.dispatchMouseEvent", { type: "mousePressed", x: wood.x, y: wood.y, button: "right", buttons: 2, clickCount: 1 });
  const orderDetail = await until(async () => { const detail = await devtools.evaluate('document.getElementById("selection-detail")?.textContent'); return detail?.includes("Gathering") ? detail : false; }, 30_000, "resource gather order");
  await devtools.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: wood.x, y: wood.y, button: "right", buttons: 0, clickCount: 1 });
  if (!orderDetail) throw new Error("Gather order missing");
  const delivered = await until(async () => {
    const state = await devtools.evaluate(STATE);
    return state.wood > recruited.wood ? state : false;
  }, 90_000, "ordered wood gathering and delivery");
  await devtools.evaluate('document.getElementById("stop").click()');
  await until(async () => {
    const detail = await devtools.evaluate('document.getElementById("selection-detail")?.textContent');
    return detail?.includes("Idle") ? detail : false;
  }, 30_000, "villager stop order");
  const minimapVisible = await devtools.evaluate('(() => { const c = document.getElementById("minimap"); const r = c.getBoundingClientRect(); return r.width > 100 && r.height > 100 && !!c.getContext("2d"); })()');
  if (!minimapVisible) throw new Error("Minimap missing");

  if (process.env.KC3RTS_SMOKE_SCREENSHOT) {
    const screenshot = await devtools.send("Page.captureScreenshot", { format: "jpeg", quality: 65 });
    await writeFile(process.env.KC3RTS_SMOKE_SCREENSHOT, Buffer.from(screenshot.data, "base64"));
  }

  await checkHudLayout();
  await devtools.evaluate('document.getElementById("idle").click()');
  if (!(await devtools.evaluate('document.getElementById("selection-detail").textContent')).includes("Idle")) throw new Error("Idle shortcut did not select a free worker");
  await devtools.evaluate('document.getElementById("home").click()');
  if (!(await devtools.evaluate('document.getElementById("selection").textContent')).includes("Town center")) throw new Error("Home control did not select the town center");

  // Exercise the same explicit order button used by touch players.
  await devtools.send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", modifiers: 2 });
  await devtools.send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", modifiers: 0 });
  await devtools.evaluate('document.getElementById("order").click()');
  const destination = project({ x: -7, z: 8 }, rect);
  await devtools.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await devtools.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: destination.x, y: destination.y, id: 1 }] });
  await devtools.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await devtools.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  const stopEnabled = await until(() => devtools.evaluate('!document.getElementById("stop").disabled'), 10000, "touch order acknowledgement");
  if (!stopEnabled) throw new Error("Explicit order control did not issue a move");
  await devtools.evaluate('document.getElementById("stop").click()');

  const beforeAutonomy = await devtools.evaluate(STATE);
  await devtools.evaluate('document.getElementById("autonomy").click()');
  await until(() => devtools.evaluate('document.getElementById("autonomy").getAttribute("aria-pressed") === "true"'), 10000, "autonomy acknowledgement");
  await until(async () => {
    const state = await devtools.evaluate(STATE);
    return state.wood + state.stone + state.gold > beforeAutonomy.wood + beforeAutonomy.stone + beforeAutonomy.gold;
  }, 90000, "autonomous resource delivery");
  await devtools.evaluate('document.getElementById("stop").click()');
  await until(() => devtools.evaluate('document.getElementById("selection-detail").textContent.startsWith("0 autonomous")'), 10000, "manual stop overriding autonomy");
  await devtools.evaluate('document.getElementById("home").click()');

  const canLoseContext = await devtools.evaluate(`(() => {
    const extension = document.querySelector("#scene canvas").getContext("webgl2").getExtension("WEBGL_lose_context");
    if (!extension) return false;
    window.__smokeRestoreContext = () => extension.restoreContext();
    extension.loseContext(); return true;
  })()`);
  if (!canLoseContext) throw new Error("WebGL context-loss extension unavailable for recovery check");
  await until(() => devtools.evaluate('!document.getElementById("fallback").hidden'), 10000, "graphics interruption feedback");
  if (pagesMode) {
    const beforeLoss = await devtools.evaluate('document.getElementById("tick").textContent');
    await sleep(1200);
    if (await devtools.evaluate('document.getElementById("tick").textContent') !== beforeLoss) throw new Error("Solo simulation advanced during graphics loss");
  }
  await devtools.evaluate('window.__smokeRestoreContext()');
  await until(() => devtools.evaluate('document.getElementById("fallback").hidden'), 10000, "graphics restoration");
  await devtools.evaluate('delete window.__smokeRestoreContext');

  if (process.env.KC3RTS_UI_REVIEW_DIR) {
    const directory = resolve(webDirectory, process.env.KC3RTS_UI_REVIEW_DIR);
    await mkdir(directory, { recursive: true });
    for (const [width, height] of [[1366, 768], [1100, 550], [390, 844], [844, 390]]) {
      await devtools.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await sleep(250);
      for (const scale of ["standard", "large"]) {
        await devtools.evaluate(`(() => { const select = document.getElementById("ui-scale"); select.value = "${scale}"; select.dispatchEvent(new Event("change")); })()`);
        await checkHudLayout();
      }
      await devtools.evaluate('(() => { const select = document.getElementById("ui-scale"); select.value = "standard"; select.dispatchEvent(new Event("change")); })()');
      const screenshot = await devtools.send("Page.captureScreenshot", { format: "png" });
      await writeFile(join(directory, `settlement-seed-${initial.mapSeed}-${width}x${height}.png`), Buffer.from(screenshot.data, "base64"));
      await devtools.send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", modifiers: 2 });
      await devtools.send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", modifiers: 0 });
      await checkHudLayout();
      await devtools.evaluate('document.getElementById("home").click()');
    }
    await devtools.evaluate('document.getElementById("menu-open").click()');
    const guide = await devtools.send("Page.captureScreenshot", { format: "png" });
    await writeFile(join(directory, "field-guide.png"), Buffer.from(guide.data, "base64"));
    await devtools.evaluate('document.getElementById("resume").click()');
  }

  console.log(`Browser smoke passed: responsive HUD, field guide, pause/resume, idle/home/touch-order controls, autonomous delivery and manual override, WebGL recovery; WebGL RTS map and minimap, ${pagesMode ? "static solo mode" : "Phoenix socket"}, recruitment (${initial.villagers} → ${recruited.villagers}), ordered wood delivery (${recruited.wood} → ${delivered.wood}) and stop order.`);
} catch (error) {
  console.error(error);
  if (devtools) {
    try { console.error("Browser state:", await devtools.evaluate(STATE)); } catch { /* tab closed */ }
  }
  for (const process of processes) console.error(`${process.name} log:\n${process.logs()}`);
  process.exitCode = 1;
} finally {
  devtools?.close();
  for (const running of processes.reverse()) await stop(running.child);
  if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
}

// Node's WebSocket implementation can keep a closed DevTools connection alive.
// All child processes and temporary files have been cleaned up at this point.
process.exit(process.exitCode ?? 0);
