/*
 * The printer model: the console log fed by the printer link, state changes,
 * the G-code each action emits, and the one-second simulation (heaters, print
 * progress) the pages not yet wired still use.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { link, QUEUE_MAX } from "../src/core/link";
import { FileEntry, HISTORY_LENGTH, OPTIONS_KEY, parsePosition, parseTemps, Printer, TEMP_INTERVAL } from "../src/core/printer";
import { connectPrinter, printerSays, sentLines } from "./helpers";
import { FakeSocket } from "./mocks";

let p: Printer;
let sent: () => string[];

beforeEach(() => {
    p = new Printer();
    const spy = vi.spyOn(p, "send");
    sent = () => sentLines(spy.mock.calls);
});

const sec = (n = 1) => vi.advanceTimersByTime(n * 1000);
/** n-th newest console line */
const last = (n = 1) => p.log[p.log.length - n];
const file = (name: string) => p.storage.sd.find((f) => f.name === name)!;

describe("console log", () => {
    // The shared link, played by FakeSocket; this printer listens to it.
    let off: () => void;
    beforeEach(async () => {
        off = p.attachLink();
        await connectPrinter();
    });
    afterEach(() => off());

    it("upper-cases the code, trims, logs and sends the command", () => {
        p.send("  m23 Benchy.gco ");
        expect(last()).toEqual({ text: ">>> M23 Benchy.gco", kind: "cmd" });
        expect(FakeSocket.last().sent).toEqual(["M23 Benchy.gco\n"]);
    });

    it("ignores empty commands", () => {
        p.send("   ");
        expect(p.log).toEqual([]);
        expect(FakeSocket.last().sent).toEqual([]);
    });

    it("logs the printer's lines, errors and triggered switches as warnings", () => {
        printerSays("ok T:20.0 /0.0", "Error:Printer halted", "x_min: TRIGGERED", "y_min: open", "!! cold extrusion");
        expect(p.log).toEqual([
            { text: "ok T:20.0 /0.0", kind: "ok" },
            { text: "Error:Printer halted", kind: "warn" },
            { text: "x_min: TRIGGERED", kind: "warn" },
            { text: "y_min: open", kind: "ok" },
            { text: "!! cold extrusion", kind: "warn" },
        ]);
    });

    it("says why a command was not sent", () => {
        link.stop();
        p.send("G28");
        expect(last()).toEqual({ text: "Not sent: offline mode, connect the printer first", kind: "warn" });
    });

    it("keeps only the newest 18 lines and can be cleared", () => {
        for (let i = 0; i < 20; i++) printerSays(`echo:${i}`);
        expect(p.log).toHaveLength(18);
        expect(last().text).toBe("echo:19");
        p.clearLog();
        expect(p.log).toEqual([]);
    });

    it("notifies subscribers until they unsubscribe", () => {
        const fn = vi.fn();
        const unsubscribe = p.subscribe(fn);
        printerSays("ok");
        expect(fn).toHaveBeenCalledTimes(1);
        unsubscribe();
        printerSays("ok");
        expect(fn).toHaveBeenCalledTimes(1);
    });
});

describe("why a command was not sent", () => {
    it("depends on the link state", async () => {
        const reason = () => {
            p.send("G28");
            return last().text;
        };
        expect(reason()).toBe("Not sent: offline mode, connect the printer first");
        link.start();
        await vi.advanceTimersByTimeAsync(0);
        FakeSocket.last().drop();
        expect(reason()).toBe("Not sent: printer not connected");
        link.stop();
        await connectPrinter("Welcome to ESP3D V3.0.0, please enter a command with credentials.\n");
        expect(reason()).toBe("Not sent: log in to use the printer");
        printerSays("error: another client is already connected");
        expect(reason()).toBe("Not sent: another client is using the printer link");
    });

    it("stops a sequence at the first command that cannot leave", () => {
        link.stop();
        p.jog("x", 10);
        expect(p.log.map((l) => l.text)).toEqual([">>> G91", "Not sent: offline mode, connect the printer first"]);
    });

    it("says when too many commands are waiting", async () => {
        await connectPrinter();
        for (let i = 0; i <= QUEUE_MAX; i++) link.send("G4 P1");
        expect((p.send("G28"), last().text)).toBe("Not sent: too many commands waiting");
    });
});

describe("temperatures from the printer", () => {
    let off: () => void;
    beforeEach(() => {
        off = p.attachLink();
    });
    afterEach(() => off());

    it("parses reports, M105 answers and M109 / M190 waits", () => {
        expect(parseTemps(" T:200.4 /200.0 B:59.8 /60.0 T0:200.4 /200.0 T1:25.0 /0.0 @:127 B@:0 @0:127 @1:0")).toEqual({
            e0: { current: 200.4, target: 200 },
            e1: { current: 25, target: 0 },
            bed: { current: 59.8, target: 60 },
        });
        expect(parseTemps("ok T:21.5 /0.0 B:21.0 /0.0 @:0 B@:0")).toEqual({ e0: { current: 21.5, target: 0 }, bed: { current: 21, target: 0 } });
        expect(parseTemps("T:198.2 E:1 W:?")).toEqual({ e1: { current: 198.2 } });
        expect(parseTemps("T:25.0 E:0 B:58.3")).toEqual({ e0: { current: 25 }, bed: { current: 58.3 } });
        expect(parseTemps("X:0.00 Y:0.00 Z:0.00 E:0.00 Count X:0 Y:0 Z:0")).toBeNull();
        expect(parseTemps("Cap:AUTOREPORT_TEMP:1")).toBeNull();
    });

    it("asks for reports on connect, reads them and keeps them out of the log", async () => {
        const ws = await connectPrinter();
        expect(p.tempsKnown).toBe(false);
        printerSays(" T:180.0 /200.0 B:50.0 /60.0 T0:180.0 /200.0 T1:25.0 /0.0 @:127 B@:0");
        expect(p.tempsKnown).toBe(true);
        expect(p.heaters.e0).toEqual({ current: 180, target: 200 });
        expect(p.heaters.bed).toEqual({ current: 50, target: 60 });
        expect(p.log).toEqual([]);
        expect(p.isHeating()).toBe(true);
        expect(ws.sent).toEqual([]); // M155 S2 was sent and answered by connectPrinter
    });

    it("sends M155 on connect and hides its ok", async () => {
        link.start();
        await vi.advanceTimersByTimeAsync(0);
        const ws = FakeSocket.last();
        ws.receive("Welcome to ESP3D V3.0.0.\n");
        expect(ws.sent).toEqual([`M155 S${TEMP_INTERVAL}\n`]);
        ws.receive("ok\n");
        expect(p.log).toEqual([]);
    });

    it("keeps a target just set while the printer has not seen it yet", async () => {
        await connectPrinter();
        p.setTarget("e0", 210);
        printerSays(" T:25.0 /0.0 B:24.0 /0.0");
        expect(p.heaters.e0).toEqual({ current: 25, target: 210 });
        sec(3);
        printerSays(" T:26.0 /0.0 B:24.0 /0.0");
        expect(p.heaters.e0.target).toBe(0); // set elsewhere since: the printer wins
    });

    it("logs M105 typed in the console and the M109 wait lines", async () => {
        await connectPrinter();
        p.send("M105");
        printerSays("ok T:30.0 /0.0 B:24.0 /0.0");
        p.send("M109 S200");
        printerSays("T:198.2 E:0 W:?", "ok");
        expect(p.log.map((l) => l.text)).toEqual([">>> M105", "ok T:30.0 /0.0 B:24.0 /0.0", ">>> M109 S200", "T:198.2 E:0 W:?", "ok"]);
        expect(p.heaters.e0.current).toBe(198.2);
    });

    it("polls M105 quietly when the printer sends no reports", async () => {
        const ws = await connectPrinter();
        sec(TEMP_INTERVAL + 1);
        expect(ws.sent).toEqual([]);
        sec(1);
        expect(ws.sent).toEqual(["M105\n"]);
        printerSays("ok T:40.0 /0.0 B:24.0 /0.0");
        expect(p.heaters.e0.current).toBe(40);
        expect(p.log).toEqual([]);
    });

    it("stops polling once reports come", async () => {
        const ws = await connectPrinter();
        printerSays(" T:26.0 /0.0 B:24.0 /0.0");
        sec(10);
        expect(ws.sent).toEqual([]);
    });

    it("forgets the temperatures when the link drops", async () => {
        const ws = await connectPrinter();
        printerSays(" T:26.0 /0.0 B:24.0 /0.0");
        ws.drop();
        expect(p.tempsKnown).toBe(false);
    });
});

describe("heaters", () => {
    it("sets targets with M104 / M140 and remembers them", () => {
        p.setTarget("e0", 215.4);
        p.setTarget("e1", 190);
        p.setTarget("bed", 70);
        expect(sent()).toEqual(["M104 S215 T0", "M104 S190 T1", "M140 S70"]);
        expect(p.heaters.e0.target).toBe(215);
        expect(p.heatMemory).toEqual({ e0: 215, e1: 190, bed: 70 });
    });

    it("clamps targets to the heater limits", () => {
        p.setTarget("e0", 400);
        p.setTarget("bed", -5);
        expect(p.heaters.e0.target).toBe(300);
        expect(p.heaters.bed.target).toBe(0);
    });

    it("switching off keeps the remembered target for switching on again", () => {
        p.setTarget("bed", 80);
        p.setHeaterOn("bed", false);
        expect(p.heaters.bed.target).toBe(0);
        expect(p.heatMemory.bed).toBe(80);
        p.setHeaterOn("bed", true);
        expect(p.heaters.bed.target).toBe(80);
    });

    it("setMemory changes the remembered target only, within limits", () => {
        p.setMemory("bed", 500);
        expect(p.heatMemory.bed).toBe(120);
        expect(p.heaters.bed.target).toBe(0);
        expect(sent()).toEqual([]);
    });

    it("coolDown switches every heater off", () => {
        p.setTarget("e0", 200);
        p.coolDown();
        expect(sent().slice(-3)).toEqual(["M104 S0 T0", "M104 S0 T1", "M140 S0"]);
        expect(p.isHeating()).toBe(false);
    });

    it("is heating while a heater is more than 2Â° below its target", () => {
        p.setTarget("e0", 200);
        expect(p.isHeating()).toBe(true);
        p.heaters.e0.current = 198.5;
        expect(p.isHeating()).toBe(false);
    });

    it("keeps five minutes of real readings, and none while the printer is away", async () => {
        const off = p.attachLink();
        sec(10);
        expect(p.history.e0).toEqual([]);
        const ws = await connectPrinter();
        printerSays(" T:180.0 /200.0 B:50.0 /60.0 T0:180.0 /200.0 T1:25.0 /0.0");
        sec(3);
        expect(p.history.e0).toEqual([180, 180, 180]);
        sec(HISTORY_LENGTH);
        expect(p.history.bed).toHaveLength(HISTORY_LENGTH);
        ws.drop();
        expect(p.history.bed).toEqual([]);
        off();
    });

    it("counts the nozzles from the reports and cools only those", async () => {
        const off = p.attachLink();
        await connectPrinter();
        expect(p.extruders).toBe(2);
        printerSays(" T:21.0 /0.0 B:20.0 /0.0 @:0 B@:0");
        expect(p.extruders).toBe(1);
        expect(p.nozzles()).toEqual(["e0"]);
        p.coolDown();
        expect(sent()).toEqual(["M104 S0 T0", "M140 S0"]);
        printerSays("T:198.2 E:0 W:?"); // a wait line says nothing about the count
        expect(p.extruders).toBe(1);
        printerSays(" T:21.0 /0.0 B:20.0 /0.0 T0:21.0 /0.0 T1:22.0 /0.0 @:0");
        expect(p.extruders).toBe(2);
        off();
    });

    it("takes the targets of a printer that is already heating as the ones to remember", async () => {
        const off = p.attachLink();
        await connectPrinter();
        printerSays(" T:150.0 /215.0 B:40.0 /70.0 T0:150.0 /215.0 T1:22.0 /0.0");
        expect(p.heatMemory).toEqual({ e0: 215, e1: 200, bed: 70 });
        off();
    });
});

describe("motion", () => {
    it("homes all axes, XY or Z, and leaves the position to the printer", () => {
        p.pos = { x: 10, y: 20, z: 30 };
        p.home("Z");
        p.home("X Y");
        p.home();
        expect(sent()).toEqual(["G28 Z", "G28 X Y", "G28"]);
        expect(p.pos).toEqual({ x: 10, y: 20, z: 30 }); // until the printer answers M114
    });

    it("jogs in relative mode", () => {
        p.jog("x", 10);
        p.jog("z", 0.1);
        p.jog("y", -50);
        expect(sent()).toEqual(["G91", "G1 X10 F3000", "G90", "G91", "G1 Z0.1 F600", "G90", "G91", "G1 Y-50 F3000", "G90"]);
    });

    it("parses positions", () => {
        expect(parsePosition("X:10.00 Y:-2.50 Z:0.20 E:3.00 Count X:800 Y:-200 Z:80")).toEqual({ x: 10, y: -2.5, z: 0.2 });
        expect(parsePosition("X:0 Y:0 Z:0")).toEqual({ x: 0, y: 0, z: 0 });
        expect(parsePosition("echo:  M92 X80.00 Y80.00 Z400.00 E93.00")).toBeNull();
        expect(parsePosition("ok")).toBeNull();
    });

    it("reads the position from M114 after a move; its own M114 stays out of the log", async () => {
        const off = p.attachLink();
        const ws = await connectPrinter();
        p.jog("x", 10);
        for (const reply of [["ok"], ["ok"], ["ok"], ["X:10.00 Y:0.00 Z:0.00 E:0.00 Count X:800 Y:0 Z:0", "ok"]]) printerSays(...reply);
        expect(ws.sent).toEqual(["G91\n", "G1 X10 F3000\n", "G90\n", "M114\n"]);
        expect(p.pos).toEqual({ x: 10, y: 0, z: 0 });
        expect(p.posKnown).toBe(true);
        expect(p.log.map((l) => l.text)).toEqual([">>> G91", ">>> G1 X10 F3000", ">>> G90", "ok", "ok", "ok"]);
        ws.drop();
        expect(p.posKnown).toBe(false);
        off();
    });


    describe("endstops from M119", () => {
        let off: () => void;
        beforeEach(() => {
            off = p.attachLink();
        });
        afterEach(() => off());
        const REPORT_M119 = ["Reporting endstop status", "x_min: TRIGGERED", "y_min: open", "z_min: open", "z_max: open", "filament1: open", "filament2: TRIGGERED", "ok"];

        it("polls quietly and reads the switches that are fitted", async () => {
            const ws = await connectPrinter();
            p.pollEndstops();
            expect(ws.sent).toEqual(["M119\n"]);
            printerSays(...REPORT_M119);
            expect(p.switches).toEqual({
                axes: { x: [true, null], y: [false, null], z: [false, false] },
                runout: [false, true],
            });
            expect(p.log).toEqual([]);
        });

        it("reads a single runout sensor and keeps a console M119 in the log", async () => {
            await connectPrinter();
            p.send("M119");
            printerSays("Reporting endstop status", "x_min: open", "y_min: open", "z_min: TRIGGERED", "filament: open", "ok");
            expect(p.switches!.runout).toEqual([false]);
            expect(p.switches!.axes.z).toEqual([true, null]);
            expect(p.log.map((l) => l.text)).toEqual([">>> M119", "Reporting endstop status", "x_min: open", "y_min: open", "z_min: TRIGGERED", "filament: open", "ok"]);
        });

        it("does not poll again before the last report came", async () => {
            const ws = await connectPrinter();
            p.pollEndstops();
            p.pollEndstops();
            expect(ws.sent).toEqual(["M119\n"]);
            printerSays(...REPORT_M119);
            p.pollEndstops();
            expect(ws.sent).toEqual(["M119\n", "M119\n"]);
        });

        it("forgets the switches when the link drops", async () => {
            const ws = await connectPrinter();
            p.pollEndstops();
            printerSays(...REPORT_M119);
            ws.drop();
            expect(p.switches).toBeNull();
        });
    });
});

describe("filament", () => {
    it("allows extrusion only above the firmware's limit (170Â° until M302 says), with a known temperature", () => {
        p.heaters.e1.current = 200;
        expect(p.canExtrude("e1")).toBe(false); // no reading yet
        p.tempsKnown = true;
        p.heaters.e1.current = 169;
        expect(p.canExtrude("e1")).toBe(false);
        p.heaters.e1.current = 170;
        expect(p.canExtrude("e1")).toBe(true);
    });

    it("reads the limit from M302, asked for quietly on connect", async () => {
        const off = p.attachLink();
        link.start();
        await vi.advanceTimersByTimeAsync(0);
        const ws = FakeSocket.last();
        ws.receive("Welcome to ESP3D V3.0.0.\n");
        ws.receive("ok\n"); // M155
        expect(ws.sent).toEqual(["M155 S2\n", "M302\n"]);
        ws.receive("echo:Cold extrudes are disabled (min temp 185C)\nok\n");
        expect(p.machine.extrudeMinTemp).toBe(185);
        expect(p.log).toEqual([]);
        // M211 (Marlin 2.1 format): read, not logged
        printerSays("  M211 S1 ; ON", "  Min:  X0.00 Y0.00 Z0.00   Max:  X200.00 Y210.00 Z180.00", "ok P15 B3");
        expect(p.machine.buildSize).toEqual({ x: 200, y: 210, z: 180 });
        expect(p.log).toEqual([]);
        // the same query typed in the console is logged
        p.send("M302 P1");
        printerSays("echo:Cold extrudes are enabled (min temp 170C)", "ok P15 B3");
        expect(p.machine.extrudeMinTemp).toBe(0);
        expect(p.log.map((l) => l.text)).toEqual([">>> M302 P1", "echo:Cold extrudes are enabled (min temp 170C)", "ok P15 B3"]);
        off();
    });

    it("extrudes and retracts in relative E, then back to absolute, and counts the session", () => {
        p.extrude("e1", 10, 180);
        p.extrude("e1", -5, 180);
        expect(sent()).toEqual(["T1", "M83", "G1 E10 F180", "M82", "T1", "M83", "G1 E-5 F180", "M82"]);
        expect(p.extrudedSession).toBe(5);
    });

    it("selects no nozzle on a single-nozzle printer", () => {
        p.extruders = 1;
        p.extrude("e0", 10, 180);
        expect(sent()).toEqual(["M83", "G1 E10 F180", "M82"]);
    });

});

describe("settings from M503", () => {
    it("reads the known settings under their titles; an earlier ok does not end it", async () => {
        const off = p.attachLink();
        await connectPrinter();
        p.readEeprom();
        printerSays("ok"); // the ok of a command sent before M503
        expect(p.eeprom).toBeNull();
        printerSays(
            "echo:; Steps per unit:",
            "echo:  M92 X80.00 Y80.00 Z400.00 E500.00",
            "echo:; Advanced (B<min_segment_time_us> S<min_feedrate> T<min_travel_feedrate> J<junc_dev>):",
            "echo:  M205 B20000.00 S0.00 T0.00 J0.01",
            "echo:  M200 S0 D1.75",
            "; Hotend PID:",
            "  M301 E0 P33.28 I10.95 D25.29",
            "  M301 E1 P30.00 I9.00 D20.00",
            "echo:; Power-Loss Recovery:",
            "echo:  M413 S0",
            "ok"
        );
        expect(p.eeprom).toEqual([
            { code: "M92", title: "Steps per unit", params: [["X", "80.00"], ["Y", "80.00"], ["Z", "400.00"], ["E", "500.00"]] },
            { code: "M205", title: "Advanced", params: [["B", "20000.00"], ["S", "0.00"], ["T", "0.00"], ["J", "0.01"]] },
            { code: "M301", title: "Hotend PID", params: [["P", "33.28"], ["I", "10.95"], ["D", "25.29"]], index: "E0" },
            { code: "M301", title: "Hotend PID", params: [["P", "30.00"], ["I", "9.00"], ["D", "20.00"]], index: "E1" },
            { code: "M413", title: "Power-Loss Recovery", params: [["S", "0"]] },
        ]);
        expect(p.options.autosave).toBe(false); // M413 S0
        p.setEeprom(p.eeprom![3], "D", 21.5);
        expect(sent()).toContain("M301 E1 D21.5");
        off();
    });
});

describe("files", () => {
    it("has two pages and a half of SD files and a USB drive", () => {
        expect(p.storage.sd).toHaveLength(16);
        expect(p.storage.usb).toHaveLength(3);
        expect(p.storage.sd[0].children).toHaveLength(14);
    });

    it("deletes a file with M30, also inside folders, and unselects it", () => {
        const f = file("benchy.gcode");
        p.selectedFile = f;
        p.deleteFile(f);
        expect(sent()).toEqual(["M30 benchy.gcode"]);
        expect(p.storage.sd.map((x) => x.name)).not.toContain("benchy.gcode");
        expect(p.selectedFile).toBeNull();

        const nested = p.storage.sd[0].children![0];
        p.deleteFile(nested);
        expect(p.storage.sd[0].children).toHaveLength(13);
    });

    it("tracks the SD card being removed", () => {
        p.setSdInserted(false);
        expect(p.sdInserted).toBe(false);
    });
});

describe("print jobs", () => {
    it("starts a print: selects the file, heats from memory, resets rates", () => {
        const f = file("Soldering Fingers.gcode");
        p.rates.speed = 150;
        p.startPrint(f);
        expect(sent()).toEqual(["M23 Soldering Fingers.gcode", "M24", "M104 S200 T0", "M140 S60"]);
        expect(p.job).toMatchObject({ file: f, status: "printing", progress: 0, elapsed: 0, startTargets: { e0: 200, bed: 60 } });
        expect(f.isNew).toBe(false);
        expect(p.lastPrinted).toBe(f.name);
        expect(p.rates).toEqual({ speed: 100, flow: 100, fan: 100 });
    });

    it("keeps heater targets that are already set", () => {
        p.setTarget("e0", 230);
        p.startPrint(file("model.gcode"));
        expect(p.job!.startTargets.e0).toBe(230);
    });

    it("pauses with M25, resumes with M24 and stops with M524", () => {
        p.startPrint(file("model.gcode"));
        p.pause();
        expect(p.job!.status).toBe("paused");
        p.resume();
        expect(p.job!.status).toBe("printing");
        p.stop();
        expect(p.job).toBeNull();
        expect(p.lastJob!.status).toBe("stopped");
        expect(sent().slice(-3)).toEqual(["M25", "M24", "M524"]);
    });

    it("pause, resume and stop do nothing without a job", () => {
        p.pause();
        p.resume();
        p.stop();
        expect(sent()).toEqual([]);
    });

    it("advances while printing, not while paused", () => {
        p.startPrint(file("model.gcode")); // 38 min, 48 layers
        sec(60);
        const job = p.job!;
        expect(job.elapsed).toBe(60);
        expect(job.progress).toBeCloseTo(60 / (38 * 60), 5);
        expect(p.layerOf(job)).toBe(2);
        expect(p.pos.z).toBeCloseTo(0.4, 5);
        expect(p.remaining(job)).toBeCloseTo(37 * 60, 5);
        p.pause();
        sec(60);
        expect(job.elapsed).toBe(60);
    });

    it("print speed scales progress and the remaining time", () => {
        p.startPrint(file("model.gcode"));
        p.setRate("speed", 200);
        sec(60);
        expect(p.job!.progress).toBeCloseTo(120 / (38 * 60), 5);
        expect(p.remaining(p.job!)).toBeCloseTo((38 * 60 - 120) / 2, 5);
    });

    it("finishes when progress reaches 100 %", () => {
        p.startPrint(file("hinge_test.gcode"), 0.99); // 11 min
        sec(10);
        expect(p.job).toBeNull();
        expect(p.lastJob).toMatchObject({ status: "finished", progress: 1 });
    });

    it("tunes speed, flow and fan with M220 / M221 / M106", () => {
        p.setRate("speed", 120);
        p.setRate("flow", 95);
        p.setRate("fan", 50);
        expect(sent()).toEqual(["M220 S120", "M221 S95", "M106 S128"]);
    });

    it("babysteps Z by the difference to the current offset", () => {
        p.babystep(0.04);
        p.babystep(0.02);
        p.babystep(0.02);
        expect(sent()).toEqual(["M290 Z0.04", "M290 Z-0.02"]);
        expect(p.zOffset).toBe(0.02);
    });

    it("sets autosave with M413", () => {
        p.setAutosave(false);
        expect(sent()).toEqual(["M413 S0"]);
        expect(p.options.autosave).toBe(false);
    });
});

describe("power-loss recovery", () => {
    it("starts with a saved job", () => {
        expect(p.recovery).toMatchObject({ progress: 0.62, z: 4.2 });
    });

    it("resumes with M1000 from the saved position and progress", () => {
        const r = p.recovery!;
        p.resumeRecovery();
        expect(sent()[0]).toBe("M1000");
        expect(p.recovery).toBeNull();
        expect(p.job).toMatchObject({ file: r.file, progress: 0.62, elapsed: r.elapsed });
        expect(p.pos).toEqual({ x: r.x, y: r.y, z: r.z });
    });

    it("discards with M1000 C", () => {
        p.discardRecovery();
        expect(sent()).toEqual(["M1000 C"]);
        expect(p.recovery).toBeNull();
        p.resumeRecovery(); // nothing left to resume
        expect(sent()).toEqual(["M1000 C"]);
    });
});

describe("settings and Wi-Fi", () => {
    it("keeps the screen's options in the browser across reloads, not autosave", () => {
        p.setOption("finishSound", false);
        p.setOption("language", "Deutsch");
        p.setAutosave(false);
        const reloaded = new Printer();
        expect(reloaded.options).toEqual({ warnSound: true, finishSound: false, autosave: true, autoOff: false, language: "Deutsch" });
    });

    it("falls back to the defaults for broken stored options", () => {
        localStorage.setItem(OPTIONS_KEY, '{"warnSound":"yes","autoOff":true');
        expect(new Printer().options.autoOff).toBe(false); // not JSON
        localStorage.setItem(OPTIONS_KEY, '{"warnSound":"yes","autoOff":true}');
        expect(new Printer().options).toMatchObject({ warnSound: true, autoOff: true }); // wrong type ignored
    });

    it("sets screen options", () => {
        p.setOption("warnSound", false);
        p.setOption("language", "Deutsch");
        expect(p.options).toMatchObject({ warnSound: false, language: "Deutsch" });
    });

    it("scans for 1.5 s and connects to a network", () => {
        p.scanWifi();
        expect(p.wifi.scanning).toBe(true);
        vi.advanceTimersByTime(1500);
        expect(p.wifi.scanning).toBe(false);
        p.connectWifi("Garage_AP");
        expect(p.wifi.connected).toBe("Garage_AP");
    });
});

it("model files carry size, time, filament and layers", () => {
    const f: FileEntry = file("model.gcode");
    expect(f).toMatchObject({ type: "file", size: 890 * 1024, duration: 38 * 60, filament: 3.2, layers: 48 });
});
