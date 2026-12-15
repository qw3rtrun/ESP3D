/*
 * Printer model used by every screen.
 *
 * Being moved to the real printer page by page. `send()` goes to the printer
 * through the link (core/link.ts); the printer's lines fill the console log.
 * Heater temperatures come from the printer: Marlin's auto-report (M155 S2,
 * asked for on every connect) or, if it has none, M105 every 2 seconds.
 * The position comes from M114, asked for quietly when Motion opens and after
 * every move; the endstops from M119, polled while Endstops is open. Print
 * progress is still simulated until its pages are wired.
 */
import { clamp, round } from "./html";
import { link } from "./link";

export type HeaterId = "e0" | "e1" | "bed";
export type Axis = "x" | "y" | "z";
export type JobStatus = "printing" | "paused" | "finished" | "stopped";
export type LogKind = "cmd" | "ok" | "warn";
export type StorageId = "sd" | "usb";

export interface Heater {
    current: number;
    target: number;
}

export interface FileEntry {
    name: string;
    type: "file" | "folder";
    /** bytes */
    size?: number;
    /** estimated print time, seconds */
    duration?: number;
    /** metres */
    filament?: number;
    layers?: number;
    isNew?: boolean;
    children?: FileEntry[];
}

export interface Job {
    file: FileEntry;
    status: JobStatus;
    /** 0..1 */
    progress: number;
    /** seconds */
    elapsed: number;
    /** targets when the job started, used by Tuning > Reset */
    startTargets: { e0: number; bed: number };
}

export interface RecoveryInfo {
    file: FileEntry;
    progress: number;
    x: number;
    y: number;
    z: number;
    nozzle: number;
    bed: number;
    fan: number;
    speed: number;
    flow: number;
    elapsed: number;
}

export interface LogLine {
    text: string;
    kind: LogKind;
}

export interface Network {
    name: string;
    quality: "Strong" | "Good" | "Weak";
    locked: boolean;
}

export interface Preset {
    name: string;
    nozzle: number;
    bed: number;
}

export const LIMITS = {
    e0: { min: 0, max: 300 },
    e1: { min: 0, max: 300 },
    bed: { min: 0, max: 120 },
} as const;

export const PRESETS: readonly Preset[] = [
    { name: "PLA", nozzle: 200, bed: 60 },
    { name: "PETG", nozzle: 235, bed: 80 },
    { name: "ABS", nozzle: 240, bed: 100 },
];

/** Samples kept for the Preheat chart: 5 minutes at 1 per second. */
export const HISTORY_LENGTH = 300;
const LOG_LENGTH = 18;

function gfile(
    name: string,
    sizeKb: number,
    minutes: number,
    extra: Partial<FileEntry> = {}
): FileEntry {
    return {
        name,
        type: "file",
        size: sizeKb * 1024,
        duration: minutes * 60,
        filament: round(minutes * 0.085, 1),
        layers: Math.max(10, Math.round(minutes * 1.25)),
        ...extra,
    };
}

function folder(name: string, count: number, prefix: string): FileEntry {
    const children: FileEntry[] = [];
    for (let i = 1; i <= count; i++) {
        children.push(
            gfile(
                `${prefix}_${String(i).padStart(2, "0")}.gcode`,
                300 + ((i * 137) % 900),
                12 + ((i * 29) % 90)
            )
        );
    }
    return { name, type: "folder", children };
}

const MODEL_GCODE = gfile("model.gcode", 890, 38, { filament: 3.2, layers: 48 });

function mockSd(): FileEntry[] {
    return [
        folder("Marble Machine", 14, "marble_part"),
        folder("Iron Man MK6 Suit", 38, "mk6_piece"),
        gfile("Soldering Fingers.gcode", 2458, 112, { isNew: true }),
        gfile("OTTO_head_v3.gcode", 5222, 250),
        MODEL_GCODE,
        gfile("calibration_cube.gcode", 210, 14),
        gfile("benchy.gcode", 1530, 96, { isNew: true }),
        gfile("phone_stand.gcode", 1210, 71),
        gfile("cable_clip_x10.gcode", 340, 22),
        gfile("gear_set.gcode", 2870, 143),
        gfile("vase_spiral.gcode", 760, 64),
        gfile("lithophane.gcode", 3980, 185),
        gfile("tool_holder.gcode", 1890, 118),
        gfile("spool_holder.gcode", 2240, 131),
        gfile("hinge_test.gcode", 180, 11),
        gfile("temp_tower.gcode", 650, 47),
    ];
}

function mockUsb(): FileEntry[] {
    return [
        gfile("drawer_handle.gcode", 420, 29),
        gfile("plant_pot.gcode", 2310, 166, { isNew: true }),
        gfile("raspberry_case.gcode", 1720, 102),
    ];
}

/** Seconds between temperature reports (M155) or polls (M105). */
export const TEMP_INTERVAL = 2;
/** How long a target set here wins over the printer's report (the command is on its way). */
const TARGET_HOLD_MS = 3000;

const HEATER_KEYS: Record<string, HeaterId> = { T0: "e0", T1: "e1", B: "bed" };

/**
 * Temperatures in a Marlin line: reports ("T:200.0 /200.0 B:60.0 /60.0 T0:..."),
 * M105 answers ("ok T:..."), and M109 / M190 waits ("T:198.2 E:0 W:?",
 * "T:25.0 E:0 B:58.3"). Null when the line has none.
 */
export function parseTemps(line: string): Partial<Record<HeaterId, { current: number; target?: number }>> | null {
    const found: Record<string, { current: number; target?: number }> = {};
    const re = /(?:^|\s)(T\d?|B):\s*(-?\d+(?:\.\d+)?)(?:\s*\/\s*(-?\d+(?:\.\d+)?))?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
        found[m[1]] = { current: Number(m[2]), ...(m[3] !== undefined ? { target: Number(m[3]) } : {}) };
    }
    const out: Partial<Record<HeaterId, { current: number; target?: number }>> = {};
    for (const k of Object.keys(found)) if (HEATER_KEYS[k]) out[HEATER_KEYS[k]] = found[k];
    // "T:" alone is the active nozzle: the only one, or the one "E:n" names (M109 wait).
    if (found.T && !found.T0) out[/\sE:1\b/.test(line) ? "e1" : "e0"] = found.T;
    return Object.keys(out).length ? out : null;
}

/** Position in an M114 answer (or M154 report): "X:10.00 Y:0.00 Z:0.20 E:0.00 Count X:...". */
export function parsePosition(line: string): { x: number; y: number; z: number } | null {
    const m = /^X:\s*(-?\d+(?:\.\d+)?)\s+Y:\s*(-?\d+(?:\.\d+)?)\s+Z:\s*(-?\d+(?:\.\d+)?)/.exec(line.trim());
    return m ? { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) } : null;
}

/** A switch: true triggered, false open, null not fitted (absent from M119). */
export type SwitchState = boolean | null;

export interface EndstopReport {
    axes: Record<Axis, [min: SwitchState, max: SwitchState]>;
    /** Filament runout sensors, in order ("filament:" or "filament1:", "filament2:"…) */
    runout: boolean[];
}

const noSwitches = (): EndstopReport => ({ axes: { x: [null, null], y: [null, null], z: [null, null] }, runout: [] });

/** Why a command was not sent, by link state. */
function notSent(): string {
    switch (link.state) {
        case "login":
            return "Not sent: log in to use the printer";
        case "busy":
            return "Not sent: another client is using the printer link";
        case "online":
            return "Not sent: too many commands waiting";
        case "off":
            return "Not sent: offline mode, connect the printer first";
        default:
            return "Not sent: printer not connected";
    }
}

export class Printer {
    readonly machine = {
        model: "JZ-TS35",
        description: "JZ 3DP Touch Screen",
        firmware: "Marlin",
        screenVersion: "V3.0.0",
        serial: "123456",
        maker: "ShenZhen JiZhi Technology",
        updates: "github.com/miblooming",
        /** EXTRUDE_MINTEMP of the firmware: Marlin's default until M302 says (0: cold extrusion allowed) */
        extrudeMinTemp: 170,
        buildSize: { x: 220, y: 220, z: 250 },
        kinematics: "Cartesian",
    };

    heaters: Record<HeaterId, Heater> = {
        e0: { current: 0, target: 0 },
        e1: { current: 0, target: 0 },
        bed: { current: 0, target: 0 },
    };
    /**
     * Nozzles of the printer, from its temperature reports: "T0:" and "T1:"
     * appear only with two. Assumed 2 until a report says.
     */
    extruders: 1 | 2 = 2;
    /** Target a heater gets when it is switched on again (Preheat). */
    heatMemory: Record<HeaterId, number> = { e0: 200, e1: 200, bed: 60 };
    /** Readings of the last 5 minutes, one per second, oldest first; only real ones. */
    history: Record<HeaterId, number[]> = { e0: [], e1: [], bed: [] };

    pos = { x: 0, y: 0, z: 0 };
    /** A position came from the printer since the link went online. */
    posKnown = false;
    /** Answer lines still due for queries the screen sent itself (M114, M302): not logged. */
    private quietLines: RegExp[] = [];
    rates = { speed: 100, flow: 100, fan: 100 };
    zOffset = 0;
    extrudedSession = 0;

    options = {
        warnSound: true,
        finishSound: true,
        autosave: true,
        autoOff: false,
        language: "English",
    };

    job: Job | null = null;
    /** The last job that ended, for the Finished screen. */
    lastJob: Job | null = null;
    recovery: RecoveryInfo | null = {
        file: MODEL_GCODE,
        progress: 0.62,
        x: 112.4,
        y: 98.1,
        z: 4.2,
        nozzle: 205,
        bed: 60,
        fan: 100,
        speed: 100,
        flow: 100,
        elapsed: 23 * 60 + 41,
    };

    storage: Record<StorageId, FileEntry[]> = { sd: mockSd(), usb: mockUsb() };
    sdInserted = true;
    lastPrinted = "model.gcode";
    selectedFile: FileEntry | null = null;

    /** The ESP3D board serving this page (ESP800 answer, mocked). */
    readonly esp = {
        version: "3.0.0",
        hostname: "esp3d",
        /** Flash filesystem, or "none" */
        flashFs: "LittleFS",
        webUpdate: true,
    };

    wifi = {
        connected: "Workshop" as string | null,
        ip: "192.168.1.57",
        scanning: false,
        networks: [
            { name: "Workshop", quality: "Strong", locked: true },
            { name: "Home-2.4G", quality: "Good", locked: true },
            { name: "Garage_AP", quality: "Good", locked: true },
            { name: "Office Guest", quality: "Weak", locked: true },
            { name: "Neighbour-5G", quality: "Weak", locked: true },
        ] as Network[],
    };

    /** The last M119 report; null until one came since the link went online. */
    switches: EndstopReport | null = null;
    /** M119 report being read (between "Reporting endstop status" and its last line). */
    private reading: EndstopReport | null = null;
    /** Quiet M119 polls whose report is still due; inside one, every line is hidden. */
    private quietReports = 0;
    private inQuietReport = false;
    private lastPollAt = 0;

    log: LogLine[] = [];
    /** A temperature came from the printer since the link went online. */
    tempsKnown = false;
    /** Answers still due for commands the screen sent itself (not logged). */
    private quietOks = 0;
    /** The printer sends temperature reports on its own (M155 works). */
    private autoReport = false;
    private onlineSeconds = 0;
    /** Listening to the link (attachLink): only then does it poll the printer. */
    private attached = false;
    private targetSetAt: Record<HeaterId, number> = { e0: 0, e1: 0, bed: 0 };

    private listeners = new Set<() => void>();

    constructor() {
        setInterval(() => this.tick(), 1000);
    }

    /** Subscribe to state changes. Returns an unsubscribe function. */
    subscribe(fn: () => void): () => void {
        this.listeners.add(fn);
        return () => {
            this.listeners.delete(fn);
        };
    }

    private changed() {
        this.listeners.forEach((fn) => fn());
    }

    // ---------------------------------------------------------------- G-code

    /**
     * Send a G-code line to the printer through the link (core/link.ts), and
     * log it. The answers come back as lines from the link (attachLink).
     */
    send(command: string): void {
        // Upper-case the code only: parameters such as file names keep their case.
        const cmd = command.trim().replace(/^\S+/, (c) => c.toUpperCase());
        if (!cmd) return;
        this.pushLog({ text: ">>> " + cmd, kind: "cmd" });
        if (!link.send(cmd)) this.pushLog({ text: notSent(), kind: "warn" });
        this.changed();
    }

    clearLog() {
        this.log = [];
        this.changed();
    }

    /**
     * Listen to the printer: read the temperatures from its lines and log the
     * rest. Call once on the shared printer.
     */
    attachLink(): () => void {
        const offLine = link.onLine((line) => {
            if (this.receive(line)) this.pushLog({ text: line, kind: /^(error|!!)|TRIGGERED/i.test(line) ? "warn" : "ok" });
            this.changed();
        });
        this.attached = true;
        const offState = link.onState(() => {
            this.quietOks = 0;
            this.autoReport = false;
            this.onlineSeconds = 0;
            this.tempsKnown = false;
            this.history = { e0: [], e1: [], bed: [] }; // a gap is not a flat line
            this.posKnown = false;
            this.quietLines = [];
            this.switches = this.reading = null;
            this.quietReports = 0;
            this.inQuietReport = false;
            if (link.state === "online") {
                this.sendQuiet(`M155 S${TEMP_INTERVAL}`);
                this.query("M302", /^(echo:)?\s*Cold extrudes are/); // the cold extrusion limit
            }
            this.changed();
        });
        return () => {
            this.attached = false;
            offLine();
            offState();
        };
    }

    /** Sends a command of the screen's own: neither it nor its "ok" is logged. */
    private sendQuiet(cmd: string) {
        if (link.send(cmd)) this.quietOks++;
    }

    /** Takes what the screen needs from a printer line. Returns whether to log it. */
    private receive(line: string): boolean {
        const temps = parseTemps(line);
        if (temps) {
            const now = Date.now();
            for (const id of Object.keys(temps) as HeaterId[]) {
                const t = temps[id]!;
                const h = this.heaters[id];
                h.current = t.current;
                if (t.target !== undefined && now - this.targetSetAt[id] >= TARGET_HOLD_MS) {
                    h.target = Math.round(t.target);
                    // already heating (set from elsewhere): that is the target to come back to
                    if (h.target > 0) this.heatMemory[id] = h.target;
                }
            }
            // A full report ("T:x /y ...") tells the nozzle count: T1 only with two.
            if (/(^|\s)T\d?:\s*-?[\d.]+\s*\//.test(line)) this.extruders = /(^|\s)T1:/.test(line) ? 2 : 1;
            this.tempsKnown = true;
        }
        // M119: "Reporting endstop status", then "x_min: open", "z_max: TRIGGERED",
        // "filament: open" (or filament1:, filament2:) for what is fitted, then ok.
        const sw = /^([xyz])_(min|max):\s*(TRIGGERED|open)/i.exec(line);
        const fil = /^filament(\d*):\s*(TRIGGERED|open)/i.exec(line);
        if (line.trim() === "Reporting endstop status") {
            this.reading = noSwitches();
            if (this.quietReports > 0) {
                this.quietReports--;
                this.inQuietReport = true;
            }
        } else if (this.reading && sw) {
            this.reading.axes[sw[1].toLowerCase() as Axis][sw[2].toLowerCase() === "min" ? 0 : 1] = sw[3].toUpperCase() === "TRIGGERED";
        } else if (this.reading && fil) {
            this.reading.runout[fil[1] ? Number(fil[1]) - 1 : 0] = fil[2].toUpperCase() === "TRIGGERED";
        } else if (this.reading && !/^[a-z_\d]+:\s*(TRIGGERED|open)/i.test(line)) {
            // first line after the report (its ok): the report is complete
            this.switches = this.reading;
            this.reading = null;
            if (this.inQuietReport) {
                this.inQuietReport = false;
                if (/^ok\b/.test(line) && this.quietOks > 0) {
                    this.quietOks--;
                    return false;
                }
            }
        }
        if (this.inQuietReport) return false;
        const pos = parsePosition(line);
        if (pos) {
            this.pos = pos;
            this.posKnown = true;
        }
        // M302: "Cold extrudes are disabled (min temp 170C)"; "enabled": no limit
        const cold = /Cold extrudes are (en|dis)abled \(min temp (\d+)C\)/.exec(line);
        if (cold) this.machine.extrudeMinTemp = cold[1] === "en" ? 0 : Number(cold[2]);
        const q = this.quietLines.findIndex((re) => re.test(line));
        if (q >= 0) {
            this.quietLines.splice(q, 1);
            return false;
        }
        const ok = /^ok\b/.test(line);
        if (ok && this.quietOks > 0) {
            this.quietOks--;
            return false;
        }
        // A report the printer sent on its own (M155): read, not logged.
        if (temps && !ok && line.includes("/")) {
            this.autoReport = true;
            return false;
        }
        return true;
    }

    private pushLog(line: LogLine) {
        this.log.push(line);
        if (this.log.length > LOG_LENGTH) this.log.splice(0, this.log.length - LOG_LENGTH);
    }

    // --------------------------------------------------------------- heaters

    setTarget(id: HeaterId, target: number) {
        const v = clamp(Math.round(target), LIMITS[id].min, LIMITS[id].max);
        this.heaters[id].target = v;
        this.targetSetAt[id] = Date.now();
        if (v > 0) this.heatMemory[id] = v;
        if (id === "bed") this.send(`M140 S${v}`);
        else this.send(`M104 S${v} T${id === "e0" ? 0 : 1}`);
    }

    setHeaterOn(id: HeaterId, on: boolean) {
        this.setTarget(id, on ? this.heatMemory[id] : 0);
    }

    /** Change the remembered target without switching the heater on. */
    setMemory(id: HeaterId, target: number) {
        this.heatMemory[id] = clamp(Math.round(target), LIMITS[id].min, LIMITS[id].max);
        this.changed();
    }

    /** The nozzles the printer has (Nozzle 2 only on a two-nozzle printer). */
    nozzles(): Array<"e0" | "e1"> {
        return this.extruders === 2 ? ["e0", "e1"] : ["e0"];
    }

    coolDown() {
        for (const id of this.nozzles()) this.setTarget(id, 0);
        this.setTarget("bed", 0);
    }

    isHeating(): boolean {
        return (Object.keys(this.heaters) as HeaterId[]).some((id) => {
            const h = this.heaters[id];
            return h.target > 0 && h.target - h.current > 2;
        });
    }

    // ---------------------------------------------------------------- motion

    /**
     * Ask the printer where it is (M114), quietly: the answer updates pos and
     * stays out of the console. Queued behind earlier commands, so after a move
     * it reports where the move ended (soft endstops included).
     */
    queryPosition() {
        this.query("M114", /^X:/);
    }

    /** Sends a query of the screen's own; its answer line (answer) and ok stay out of the log. */
    private query(cmd: string, answer: RegExp) {
        if (link.send(cmd)) {
            this.quietLines.push(answer);
            this.quietOks++;
        }
    }

    home(axes: "" | "XY" | "Z" = "") {
        this.send(axes === "" ? "G28" : axes === "XY" ? "G28 X Y" : "G28 Z");
        this.queryPosition();
    }

    jog(axis: Axis, distance: number) {
        const feed = axis === "z" ? 600 : 3000;
        this.send("G91");
        this.send(`G1 ${axis.toUpperCase()}${distance} F${feed}`);
        this.send("G90");
        this.queryPosition();
    }

    motorsOff() {
        this.send("M84");
    }

    /**
     * Ask for the switch states (M119), quietly: the report updates switches
     * and stays out of the console. Skipped while the last poll is unanswered,
     * so a slow printer does not pile up requests.
     */
    pollEndstops() {
        // A report more than 5 s late will not come (its ok was taken for another): poll again.
        const waiting = this.quietReports > 0 || this.inQuietReport;
        if (waiting && Date.now() - this.lastPollAt < 5000) return;
        this.quietReports = 0;
        this.inQuietReport = false;
        this.lastPollAt = Date.now();
        if (link.send("M119")) {
            this.quietReports++;
            this.quietOks++;
        }
    }

    // -------------------------------------------------------------- filament

    canExtrude(id: "e0" | "e1"): boolean {
        return this.tempsKnown && this.heaters[id].current >= this.machine.extrudeMinTemp;
    }

    /**
     * Extrude (or retract, mm < 0) in relative E, then back to Marlin's
     * default absolute E (M82). Selects the nozzle only on a two-nozzle printer.
     */
    extrude(id: "e0" | "e1", mm: number, feed: number) {
        if (this.extruders === 2) this.send(`T${id === "e0" ? 0 : 1}`);
        this.send("M83");
        this.send(`G1 E${mm} F${feed}`);
        this.send("M82");
        this.extrudedSession += mm;
        this.changed();
    }

    /** M701 / M702: lengths and speeds from the firmware (needs FILAMENT_LOAD_UNLOAD_GCODES). */
    loadFilament(id: "e0" | "e1") {
        this.send(`M701 T${id === "e0" ? 0 : 1}`);
    }

    unloadFilament(id: "e0" | "e1") {
        this.send(`M702 T${id === "e0" ? 0 : 1}`);
    }

    // ----------------------------------------------------------------- files

    deleteFile(file: FileEntry) {
        this.send(`M30 ${file.name}`);
        const drop = (list: FileEntry[]): FileEntry[] =>
            list
                .filter((f) => f !== file)
                .map((f) => (f.children ? { ...f, children: drop(f.children) } : f));
        this.storage = { sd: drop(this.storage.sd), usb: drop(this.storage.usb) };
        if (this.selectedFile === file) this.selectedFile = null;
        this.changed();
    }

    setSdInserted(inserted: boolean) {
        this.sdInserted = inserted;
        this.changed();
    }

    // ------------------------------------------------------------------ jobs

    startPrint(file: FileEntry, progress = 0, elapsed = 0) {
        this.send(`M23 ${file.name}`);
        this.send("M24");
        file.isNew = false;
        this.lastPrinted = file.name;
        if (this.heaters.e0.target === 0) this.setTarget("e0", this.heatMemory.e0);
        if (this.heaters.bed.target === 0) this.setTarget("bed", this.heatMemory.bed);
        this.rates = { speed: 100, flow: 100, fan: 100 };
        this.zOffset = 0;
        this.job = {
            file,
            status: "printing",
            progress,
            elapsed,
            startTargets: { e0: this.heaters.e0.target, bed: this.heaters.bed.target },
        };
        this.changed();
    }

    pause() {
        if (!this.job) return;
        this.send("M25");
        this.job.status = "paused";
        this.changed();
    }

    resume() {
        if (!this.job) return;
        this.send("M24");
        this.job.status = "printing";
        this.changed();
    }

    stop() {
        if (!this.job) return;
        this.send("M524");
        this.endJob("stopped");
    }

    private endJob(status: "finished" | "stopped") {
        if (!this.job) return;
        this.job.status = status;
        this.lastJob = this.job;
        this.job = null;
        this.changed();
    }

    setRate(key: "speed" | "flow" | "fan", value: number) {
        this.rates[key] = value;
        if (key === "speed") this.send(`M220 S${value}`);
        else if (key === "flow") this.send(`M221 S${value}`);
        else this.send(`M106 S${Math.round((value / 100) * 255)}`);
    }

    babystep(newOffset: number) {
        const delta = round(newOffset - this.zOffset, 2);
        this.zOffset = round(newOffset, 2);
        if (delta !== 0) this.send(`M290 Z${delta}`);
        else this.changed();
    }

    swapFilament() {
        this.send("M600");
    }

    setAutosave(on: boolean) {
        this.options.autosave = on;
        this.send(`M413 S${on ? 1 : 0}`);
    }

    setOption<K extends keyof Printer["options"]>(key: K, value: Printer["options"][K]) {
        this.options[key] = value;
        this.changed();
    }

    resumeRecovery() {
        const r = this.recovery;
        if (!r) return;
        this.send("M1000");
        this.recovery = null;
        this.pos = { x: r.x, y: r.y, z: r.z };
        this.startPrint(r.file, r.progress, r.elapsed);
    }

    discardRecovery() {
        this.send("M1000 C");
        this.recovery = null;
        this.changed();
    }

    // -------------------------------------------------------------- settings

    saveSettings() {
        this.send("M500");
    }

    revertSettings() {
        this.send("M501");
    }

    // ------------------------------------------------------------------ wifi

    scanWifi() {
        this.wifi.scanning = true;
        this.changed();
        setTimeout(() => {
            this.wifi.scanning = false;
            this.changed();
        }, 1500);
    }

    connectWifi(name: string) {
        this.wifi.connected = name;
        this.changed();
    }

    // ------------------------------------------------------------ simulation

    private tick() {
        // Temperatures: the printer's. Without auto-report, ask every TEMP_INTERVAL.
        if (this.attached && link.state === "online") {
            this.onlineSeconds++;
            const due = this.onlineSeconds > TEMP_INTERVAL + 1 && this.onlineSeconds % TEMP_INTERVAL === 0;
            if (due && !this.autoReport && this.quietOks === 0) this.sendQuiet("M105");
        }
        if (this.tempsKnown) {
            (Object.keys(this.heaters) as HeaterId[]).forEach((id) => {
                const hist = this.history[id];
                hist.push(this.heaters[id].current);
                if (hist.length > HISTORY_LENGTH) hist.shift();
            });
        }

        const job = this.job;
        if (job && job.status === "printing") {
            job.elapsed += 1;
            const total = job.file.duration || 600;
            job.progress = Math.min(1, job.progress + this.rates.speed / 100 / total);
            this.pos.z = round(this.layerOf(job) * 0.2 + this.zOffset, 2);
            if (job.progress >= 1) {
                this.endJob("finished");
                return;
            }
        }
        this.changed();
    }

    layerOf(job: Job): number {
        const layers = job.file.layers || 1;
        return Math.min(layers, Math.floor(job.progress * layers) + 1);
    }

    /** Remaining time estimate of a running job, seconds. */
    remaining(job: Job): number {
        const total = job.file.duration || 600;
        return ((1 - job.progress) * total * 100) / this.rates.speed;
    }
}

export const printer = new Printer();
