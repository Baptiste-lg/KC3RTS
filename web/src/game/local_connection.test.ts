import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorldSnapshot } from "./protocol";
import { LocalGameConnection } from "./local_connection";
afterEach(() => vi.useRealTimers());
describe("LocalGameConnection", () => {
  it("accepts a fixed seed for reproducible solo maps", () => {
    vi.useFakeTimers(); const snapshots: WorldSnapshot[] = [];
    const game = new LocalGameConnection({ onSnapshot: (s) => snapshots.push(s), onStatus: () => undefined, onCommand: () => undefined }, 12345);
    game.connect();
    expect(snapshots[0].seed).toBe(12345);
    game.disconnect();
  });
  it("starts villagers and executes player orders", () => {
    vi.useFakeTimers(); const snapshots: WorldSnapshot[] = []; const outcomes: boolean[] = [];
    const game = new LocalGameConnection({ onSnapshot: (s) => snapshots.push(s), onStatus: () => undefined, onCommand: (o) => outcomes.push(o.ok) });
    game.connect(); expect(snapshots[0].villagers).toHaveLength(3);
    const resource = snapshots[0].resources[0];
    game.command({ type: "order", villager_ids: [1], order: { kind: "gather", id: resource.id } });
    vi.advanceTimersByTime(60_000);
    expect(outcomes).toEqual([true]);
    expect(snapshots.at(-1)!.stockpile[resource.kind]).toBeGreaterThan(snapshots[0].stockpile[resource.kind]);
    game.disconnect();
  });
});

describe("solo pause lifecycle", () => {
  it("freezes ticks and commands, then resumes without catching up elapsed pause time", () => {
    vi.useFakeTimers();
    const snapshots: WorldSnapshot[] = [];
    const onCommand = vi.fn();
    const game = new LocalGameConnection({ onSnapshot: (s) => snapshots.push(s), onStatus: vi.fn(), onCommand }, 12345);
    game.connect(); game.connect();
    vi.advanceTimersByTime(100);
    const before = snapshots.at(-1)!;
    game.setPaused(true);
    vi.advanceTimersByTime(10_000);
    game.command({ type: "spawn_villager", building_id: 1 });
    expect(onCommand).toHaveBeenLastCalledWith({ ok: false, reason: "paused" });
    expect(snapshots.at(-1)).toBe(before);
    game.setPaused(false);
    vi.advanceTimersByTime(100);
    expect(snapshots.at(-1)!.tick).toBe(before.tick + 1);
    game.command({ type: "spawn_villager", building_id: 1 });
    expect(snapshots.at(-1)!.villagers).toHaveLength(4);
    game.disconnect();
    const count = snapshots.length;
    vi.advanceTimersByTime(1000);
    expect(snapshots).toHaveLength(count);
    game.command({ type: "stop", villager_ids: [1] });
    expect(onCommand).toHaveBeenLastCalledWith({ ok: false, reason: "offline" });
  });
  it("resets pause on a fresh connection and propagates command rejection", () => {
    vi.useFakeTimers();
    const onSnapshot = vi.fn(), onCommand = vi.fn();
    const game = new LocalGameConnection({ onSnapshot, onStatus: vi.fn(), onCommand }, 12345);
    game.connect(); game.setPaused(true); game.disconnect(); game.connect();
    vi.advanceTimersByTime(100);
    expect(onSnapshot.mock.lastCall![0].tick).toBe(1);
    game.command({ type: "spawn_villager", building_id: 999 });
    expect(onCommand).toHaveBeenLastCalledWith({ ok: false, reason: "invalid_building" });
    game.disconnect(); game.disconnect();
  });
});
