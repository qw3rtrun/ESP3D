/* The simulator's Marlin emulator (config/targets/marlin.js), on fake timers. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Marlin } = require("../config/targets/marlin.js");

let m: InstanceType<typeof Marlin>;
let out: string[];

beforeEach(() => {
    vi.useFakeTimers();
    m = new Marlin();
    out = [];
    m.on("line", (l: string) => out.push(l));
});
afterEach(() => {
    m.stop();
    vi.useRealTimers();
});

describe("Marlin emulator", () => {
    it("answers M105 on the ok line and M114 before ok", () => {
        m.process("M105");
        m.process("M114");
        expect(out).toEqual(["ok T:22.0 /0.0 B:22.0 /0.0 T0:22.0 /0.0 T1:22.0 /0.0 @:0 B@:0 @0:0 @1:0", "X:0.00 Y:0.00 Z:0.00 E:0.00 Count X:0 Y:0 Z:0", "ok"]);
    });

    it("drops line numbers, checksums and comments, and ignores blank lines", () => {
        m.process("N12 G1 X10 Y5*45 ; move");
        m.process("  ; just a comment");
        m.process("M114");
        expect(out).toEqual(["ok", "X:10.00 Y:5.00 Z:0.00 E:0.00 Count X:800 Y:400 Z:0", "ok"]);
    });

    it("queues commands behind a slow one, saying busy", async () => {
        m.process("G1 X50");
        m.process("G28");
        m.process("M114");
        expect(out).toEqual(["ok", "echo:busy: processing"]);
        await vi.advanceTimersByTimeAsync(2000);
        expect(out.slice(-3)).toEqual(["ok", "X:0.00 Y:0.00 Z:0.00 E:0.00 Count X:0 Y:0 Z:0", "ok"]);
    });

    it("moves relatively in G91 and keeps inside the bed", () => {
        m.process("G91");
        m.process("G1 X-5 Z300");
        m.process("M114");
        expect(out[2]).toMatch(/^X:0\.00 Y:0\.00 Z:250\.00/);
    });

    it("heats toward the target, waits with M109 and reports with M155", async () => {
        m.process("M155 S2");
        m.process("M109 S30");
        await vi.advanceTimersByTimeAsync(30000);
        expect(out).toContain("ok");
        expect(out.some((l: string) => /^T:\d+\.\d E:0 W:\?$/.test(l))).toBe(true);
        expect(out.some((l: string) => /^ T:\d+\.\d \/30\.0 B:/.test(l))).toBe(true);
        out = [];
        m.process("M105");
        expect(out[0]).toMatch(/^ok T:(29|30)\.\d \/30\.0/);
    });

    it("prevents cold extrusion", () => {
        m.process("G1 E5");
        expect(out).toEqual(["echo: cold extrusion prevented", "ok"]);
    });

    it("reports endstops at home and unknown commands", () => {
        m.process("G1 X10");
        m.process("M119");
        m.process("M999 X");
        expect(out).toEqual([
            "ok",
            "Reporting endstop status",
            "x_min: open",
            "y_min: TRIGGERED",
            "z_min: TRIGGERED",
            "filament: open",
            "ok",
            'echo:Unknown command: "M999 X"',
            "ok",
        ]);
    });
});
