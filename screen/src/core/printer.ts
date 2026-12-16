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
 *
 * G-code lives here when the screen reads the answer or sends a sequence;
 * single commands it only fires (M84, M500, M600, M701...) are sent by
 * their screens with send().
 */
import { clamp, round } from "./html";
import { link, LinkState } from "./link";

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

/**
 * A line of an M119 report: "x_min: open", "z_max: TRIGGERED", "filament: open"
 * (or filament1:, filament2:), and any other switch ("z_probe: open").
 */
const SWITCH_LINE = /^(?:([xyz])_(min|max)|filament(\d*)|\w+):\s*(TRIGGERED|open)/i;

/** Why a command was not sent, by link state (default: printer not connected). */
const NOT_SENT: Partial<Record<LinkState, string>> = {
    login: "log in to use the printer",
    busy: "another client is using the printer link",
    online: "too many commands waiting",
    off: "offline mode, connect the printer first",
};

/**
 * A line of the printer's settings (M503): "M92 X80.00 Y80.00 Z400.00 E500.00"
 * under Marlin's own title ("Steps per unit:"). Sending the code with one of
 * its parameters changes that value (in RAM until M500 saves it).
 */
export interface EepromSetting {
    code: string;
    /** Marlin's comment line above it, "Steps per unit" */
    title: string;
    /** The values, as the printer printed them */
    params: Array<[letter: string, value: string]>;
    /** For a code listed more than once (M145 S0, S1): the parameter that tells them apart, sent along */
    index?: string;
}

/**
 * The M503 lines the screen shows and edits: the EEPROM settings that are
 * plain numbers. Left out on purpose: units (G21, M149), heater targets
 * (M104 under "Auto Temp Control"), volumetric mode (M200 D turns it on).
 */
export const EEPROM_CODES = new Set(["M92", "M145", "M201", "M203", "M204", "M205", "M206", "M207", "M208", "M209", "M218", "M301", "M304", "M412", "M413", "M851", "M900"]);
/** On/off settings: S1 on, S0 off. */
export const EEPROM_SWITCHES = new Set(["M209", "M412", "M413"]);

/** An M503 line: "echo:; Steps per unit:" (a title) or "echo:  M92 X80.00 Y80.00 ; comment". */
const M503_LINE = /^(?:echo:)?\s*(?:;\s*(.*?):?\s*$|([GM]\d+)((?:\s+[A-Z]-?[\d.]+)*)\s*(?:;.*)?$)/;

const DEFAULT_OPTIONS = {
    warnSound: true,
    finishSound: true,
    /** Power-loss recovery: the printer's (M413), not kept here */
    autosave: true,
    autoOff: false,
    language: "English",
};
type Options = typeof DEFAULT_OPTIONS;

/** The screen's own options (Settings) are kept in the browser under this key. */
export const OPTIONS_KEY = "esp3d-screen-options";
const KEPT_OPTIONS: Array<keyof Options> = ["warnSound", "finishSound", "autoOff", "language"];

/** The options as last set in this browser; defaults for anything missing or broken. */
function loadOptions(): Options {
    const o = { ...DEFAULT_OPTIONS };
    try {
        const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) || "{}");
        for (const k of KEPT_OPTIONS) {
            if (typeof saved?.[k] === typeof o[k]) (o as Record<string, unknown>)[k] = saved[k];
        }
    } catch {
        // nothing stored, storage refused or not JSON: the defaults
    }
    return o;
}

/** The tool (T0, T1) of a nozzle. */
export const tool = (id: HeaterId) => (id === "e1" ? "T1" : "T0");

/** What each Tuning rate sends: the value follows (the fan in 0..255). */
const RATE_CODES = { speed: "M220 S", flow: "M221 S", fan: "M106 S" } as const;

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
        /** Travel limits: the soft endstop maxima from M211, asked for on connect (220×220×250 until then) */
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
    rates = { speed: 100, flow: 100, fan: 100 };
    zOffset = 0;
    extrudedSession = 0;

    /** Settings (kept in the browser, OPTIONS_KEY) and Tuning's Autosave (the printer's M413). */
    options: Options = loadOptions();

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

    /** The printer's settings from the last M503; null until one was read. */
    eeprom: EepromSetting[] | null = null;
    /** M503 being read: settings so far, and the title they come under. */
    private eepromReading: EepromSetting[] | null = null;
    private eepromTitle = "";

    /** The last M119 report; null until one came since the link went online. */
    switches: EndstopReport | null = null;
    /** M119 report being read (between "Reporting endstop status" and its last line). */
    private reading: EndstopReport | null = null;
    /** An M119 poll whose report has not come yet, and when it was sent. */
    private pollPending = false;
    private lastPollAt = 0;

    log: LogLine[] = [];
    /** A temperature came from the printer since the link went online. */
    tempsKnown = false;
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
     * Send G-code lines to the printer through the link (core/link.ts), in
     * order, and log them. The answers come back as lines from the link
     * (attachLink). One that cannot be sent stops the rest: half a sequence
     * (G91 without its G90) must not run.
     */
    send(...commands: string[]): void {
        for (const command of commands) {
            // Upper-case the code only: parameters such as file names keep their case.
            const cmd = command.trim().replace(/^\S+/, (c) => c.toUpperCase());
            if (!cmd) continue;
            this.pushLog({ text: ">>> " + cmd, kind: "cmd" });
            if (!link.send(cmd)) {
                this.pushLog({ text: "Not sent: " + (NOT_SENT[link.state] ?? "printer not connected"), kind: "warn" });
                break;
            }
        }
        this.changed();
    }

    /**
     * Send the screen's own commands (queries, waits): neither they nor what
     * the printer answers are logged. Returns whether all of them left.
     */
    ask(...commands: string[]): boolean {
        return commands.every((cmd) => link.send(cmd, true));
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
        const offLine = link.onLine((line, quiet) => {
            if (this.receive(line) && !quiet) this.pushLog({ text: line, kind: /^(error|!!)|TRIGGERED/i.test(line) ? "warn" : "ok" });
            this.changed();
        });
        this.attached = true;
        const offState = link.onState(() => {
            this.autoReport = false;
            this.onlineSeconds = 0;
            this.tempsKnown = false;
            this.history = { e0: [], e1: [], bed: [] }; // a gap is not a flat line
            this.posKnown = false;
            this.switches = this.reading = null;
            this.pollPending = false;
            this.eeprom = this.eepromReading = null;
            // temperature reports, the cold extrusion limit, the travel limits
            if (link.state === "online") this.ask(`M155 S${TEMP_INTERVAL}`, "M302", "M211");
            this.changed();
        });
        return () => {
            this.attached = false;
            offLine();
            offState();
        };
    }

    /**
     * Takes what the screen needs from a printer line. Returns false for the
     * temperature reports the printer sends on its own (not logged).
     */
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
        // M119: "Reporting endstop status", then a line per fitted switch, then ok.
        const sw = SWITCH_LINE.exec(line);
        if (line.trim() === "Reporting endstop status") {
            this.reading = noSwitches();
        } else if (this.reading && sw) {
            const on = sw[4].length > 4; // TRIGGERED, not open
            if (sw[1]) this.reading.axes[sw[1].toLowerCase() as Axis][/min/i.test(sw[2]) ? 0 : 1] = on;
            else if (sw[3] !== undefined) this.reading.runout[sw[3] ? Number(sw[3]) - 1 : 0] = on;
        } else if (this.reading) {
            // first line after the report (its ok): the report is complete
            this.switches = this.reading;
            this.reading = null;
            this.pollPending = false;
        }
        const pos = parsePosition(line);
        if (pos) {
            this.pos = pos;
            this.posKnown = true;
        }
        // M211: "  Min:  X0.00 Y0.00 Z0.00   Max:  X220.00 Y220.00 Z250.00" (Marlin 2.1),
        // "echo:Soft endstops: On  Min: ... Max: ..." (older)
        const soft = /Max:\s*X\s*(-?[\d.]+)\s+Y\s*(-?[\d.]+)\s+Z\s*(-?[\d.]+)/.exec(line);
        if (soft) this.machine.buildSize = { x: Number(soft[1]), y: Number(soft[2]), z: Number(soft[3]) };
        // M302: "Cold extrudes are disabled (min temp 170C)"; "enabled": no limit
        const cold = /Cold extrudes are (en|dis)abled \(min temp (\d+)C\)/.exec(line);
        if (cold) this.machine.extrudeMinTemp = cold[1] === "en" ? 0 : Number(cold[2]);
        const ok = /^ok\b/.test(line);
        if (this.eepromReading) this.readEepromLine(line, ok);
        // A report the printer sent on its own (M155): read, not logged.
        if (temps && !ok && line.includes("/")) {
            this.autoReport = true;
            return false;
        }
        return true;
    }

    private readEepromLine(line: string, ok: boolean) {
        const list = this.eepromReading!;
        const m = M503_LINE.exec(line);
        // "Acceleration (units/s2) (P<print-accel> R<retract-accel> T<travel-accel>)": the hint goes
        if (m?.[1] !== undefined) this.eepromTitle = m[1].replace(/\s*\([^)]*<[^)]*\)/g, "");
        else if (m?.[2] && EEPROM_CODES.has(m[2])) {
            const params = [...m[3].matchAll(/([A-Z])(-?[\d.]+)/g)].map((p): [string, string] => [p[1], p[2]]);
            if (params.length) list.push({ code: m[2], title: this.eepromTitle, params });
        } else if (ok && list.length) {
            // the ok of M503 (an earlier command's ok comes before any setting)
            for (const s of list) {
                if (list.filter((o) => o.code === s.code).length > 1) s.index = s.params.shift()!.join("");
            }
            const recovery = list.find((s) => s.code === "M413");
            if (recovery) this.options.autosave = recovery.params[0]?.[1] !== "0";
            this.eeprom = list;
            this.eepromReading = null;
        }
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
        this.send(id === "bed" ? `M140 S${v}` : `M104 S${v} ${tool(id)}`);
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

    // After a move the screen asks where the printer is (M114, queued behind the
    // move, so it reports where the move ended, soft endstops included).

    /** Home all axes, or "X Y", or "Z". */
    home(axes: "" | "X Y" | "Z" = "") {
        this.send(("G28 " + axes).trim());
        this.ask("M114");
    }

    jog(axis: Axis, distance: number) {
        this.send("G91", `G1 ${axis.toUpperCase()}${distance} F${axis === "z" ? 600 : 3000}`, "G90");
        this.ask("M114");
    }

    /**
     * Leveling: lift, move over (x, y), lower to Z0, in absolute mode. Then
     * waits for the moves to finish (M400) and reads the position back (M114):
     * pos reaching (x, y, 0) means the nozzle is there.
     */
    moveToPoint(x: number, y: number) {
        this.send("G90", "G1 Z5 F600", `G1 X${x} Y${y} F3000`, "G1 Z0 F600");
        this.ask("M400", "M114");
    }

    /** Whether the last reported position is (x, y, z). */
    isAt(x: number, y: number, z: number): boolean {
        const p = this.pos;
        return this.posKnown && Math.abs(p.x - x) < 0.05 && Math.abs(p.y - y) < 0.05 && Math.abs(p.z - z) < 0.05;
    }

    /**
     * Ask for the switch states (M119), quietly: the report updates switches
     * and stays out of the console. Skipped while the last poll is unanswered,
     * so a slow printer does not pile up requests.
     */
    pollEndstops() {
        // A report more than 5 s late will not come (its ok was taken for another): poll again.
        if (this.pollPending && Date.now() - this.lastPollAt < 5000) return;
        this.lastPollAt = Date.now();
        this.pollPending = this.ask("M119");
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
        this.extrudedSession += mm;
        this.send(this.extruders === 2 ? tool(id) : "", "M83", `G1 E${mm} F${feed}`, "M82");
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
        this.send(`M23 ${file.name}`, "M24");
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
        this.send(RATE_CODES[key] + (key === "fan" ? Math.round((value / 100) * 255) : value));
    }

    babystep(newOffset: number) {
        const delta = round(newOffset - this.zOffset, 2);
        this.zOffset = round(newOffset, 2);
        if (delta !== 0) this.send(`M290 Z${delta}`);
        else this.changed();
    }

    setAutosave(on: boolean) {
        this.options.autosave = on;
        this.send(`M413 S${on ? 1 : 0}`);
    }

    /** Read the printer's settings (M503), quietly; eeprom is replaced once all came. */
    readEeprom() {
        this.eepromReading = [];
        this.eepromTitle = "";
        this.ask("M503");
    }

    /** Change one value of a setting (in RAM until M500), then read them all back. */
    setEeprom(s: EepromSetting, letter: string, value: number) {
        this.send(`${s.code} ${s.index ? s.index + " " : ""}${letter}${value}`);
        this.readEeprom();
    }

    setOption<K extends keyof Options>(key: K, value: Options[K]) {
        this.options[key] = value;
        if (KEPT_OPTIONS.includes(key)) {
            const kept = Object.fromEntries(KEPT_OPTIONS.map((k) => [k, this.options[k]]));
            try {
                localStorage.setItem(OPTIONS_KEY, JSON.stringify(kept));
            } catch {
                // storage refused (private mode): kept until reload
            }
        }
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
            if (due && !this.autoReport && link.idle) this.ask("M105");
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
