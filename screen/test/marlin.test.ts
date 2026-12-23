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
        expect(out).toEqual([
            "ok T:22.00 /0.00 B:22.00 /0.00 T0:22.00 /0.00 T1:22.00 /0.00 @:0 B@:0 @0:0 @1:0",
            "X:0.00 Y:0.00 Z:0.00 E:0.00 Count X:0 Y:0 Z:0",
            "ok",
        ]);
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
        expect(out.some((l: string) => /^T:\d+\.\d\d E:0 W:\?$/.test(l))).toBe(true);
        expect(out.some((l: string) => /^ T:\d+\.\d\d \/30\.00 B:/.test(l))).toBe(true);
        out = [];
        m.process("M105");
        expect(out[0]).toMatch(/^ok T:(29|30)\.\d\d \/30\.00/);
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

    it("lists its SD card with M20, long names with L", () => {
        m.process("M20 L");
        expect(out[0]).toBe("Begin file list");
        expect(out).toContain("BENCHY~1.GCO 1566720 benchy.gcode");
        expect(out).toContain("MODELS/GEARSE~1.GCO 2938880 gear_set.gcode");
        expect(out.slice(-2)).toEqual(["End file list", "ok"]);
        out = [];
        m.process("M20");
        expect(out[1]).toBe("BENCHY~1.GCO 1566720");
        out = [];
        m.process("M22");
        m.process("M20");
        expect(out).toEqual(["echo:SD card released", "ok", "echo:No media", "ok"]);
    });

    it("prints a file: M23, M24, progress with M27 and its auto-report, Done printing file", () => {
        m.process("M27");
        m.process("M23 CALIBR~1.GCO");
        expect(out).toEqual(["Not SD printing", "ok", "echo:Now fresh file: CALIBR~1.GCO", "File opened: CALIBR~1.GCO Size: 215040", "File selected", "ok"]);
        out = [];
        m.process("M27 C");
        m.process("M24");
        m.process("M27 S2");
        vi.advanceTimersByTime(60000);
        expect(out[0]).toBe("Current file: CALIBR~1.GCO calibration_cube.gcode");
        expect(out).toContain("SD printing byte 107520/215040");
        m.process("M25"); // paused: no progress
        vi.advanceTimersByTime(10000);
        expect(out[out.length - 1]).toBe("SD printing byte 107520/215040");
        m.process("M24");
        vi.advanceTimersByTime(60000);
        expect(out).toContain("Done printing file");
        expect(out[out.length - 1]).toBe("Not SD printing");
    });

    it("aborts with M524, refuses unknown files, deletes with M30", () => {
        m.process("M23 NOPE.GCO");
        expect(out).toEqual(["echo:open failed, File: NOPE.GCO.", "ok"]);
        m.process("M23 BENCHY~1.GCO");
        m.process("M24");
        out = [];
        m.process("M30 BENCHY~1.GCO"); // printing it
        m.process("M524");
        m.process("M27");
        m.process("M30 BENCHY~1.GCO");
        expect(out).toEqual([
            "Deletion failed, File: BENCHY~1.GCO.",
            "ok",
            "echo:Print aborted",
            "ok",
            "Not SD printing",
            "ok",
            "File deleted:BENCHY~1.GCO",
            "ok",
        ]);
        out = [];
        m.process("M20");
        expect(out.some((l: string) => l.startsWith("BENCHY"))).toBe(false);
    });
});
