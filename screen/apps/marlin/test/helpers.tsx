import { act, cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { vi } from "vitest";
import { App, toast } from "@generic/core/app";
import { Board, board, setBoard } from "@generic/core/board";
import { resetSession, setEspAuth } from "@generic/core/espauth";
import { setEspCommands } from "@generic/core/espcmd";
import { setEspFirmware } from "@generic/core/espfw";
import { uart } from "@generic/core/uart";
import { resetTerminal } from "@generic/screens/espterm";
import { FakeSocket, MockEspAuth, MockEspCommands, MockEspFirmware, newSimBoard } from "./mocks";
import { link } from "../src/core/link";
import { FileEntry, parseFileList, Printer, printer } from "../src/core/printer";
import { HOME, routes, watchJobEnd } from "../src/routes";

let unwatch: (() => void) | null = null;
let detach: (() => void) | null = null;

/** Fresh printer state, no route, no overlay, nothing mounted. */
export function resetApp() {
    cleanup();
    unwatch?.();
    unwatch = null;
    detach?.();
    detach = null;
    // Close a leftover confirm sheet / toast from a previous test.
    act(() => {
        location.hash = "";
        window.dispatchEvent(new HashChangeEvent("hashchange"));
        toast("");
    });
    vi.restoreAllMocks(); // spies are own properties of the singleton
    link.reset();
    uart.reset();
    vi.clearAllTimers();
    localStorage.clear(); // the page's options
    const fresh = new Printer();
    vi.clearAllTimers(); // drop the interval the throwaway instance started
    Object.assign(printer, fresh);
    // The board: the simulated firmware behind /command, logged out.
    setEspFirmware(new MockEspFirmware());
    setEspAuth(new MockEspAuth());
    setEspCommands(new MockEspCommands(newSimBoard()));
    setBoard(new Board());
    resetTerminal();
    resetSession();
    // The singleton's own clock, as started by its constructor.
    setInterval(() => (printer as unknown as { tick(): void }).tick(), 1000);
}

/**
 * Render the whole app (router, overlays) at a route, like the real page.
 * The printer counts as connected (link "online", no socket: what is sent goes
 * nowhere), so the printer pages open; offline: true keeps the page as it
 * starts, in offline mode. connectPrinter() plays a real connection instead.
 */
export function renderApp(route = HOME, { offline = false } = {}) {
    location.hash = `#/${route}`;
    if (!offline) link.state = "online";
    unwatch = watchJobEnd(printer);
    detach = printer.attachLink();
    return render(<App routes={routes} home={HOME} models={[board, printer]} />);
}

/** Navigate like a link click. */
export function nav(route: string) {
    act(() => {
        location.hash = `#/${route}`;
        window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
}

/** Let the app react to a hash change made by app code (go()). */
export function settle() {
    act(() => {
        window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
}

/** Advance the printer clock by n seconds and re-render. */
export function tick(seconds = 1) {
    act(() => {
        vi.advanceTimersByTime(seconds * 1000);
    });
}

/**
 * Start the printer link and play the board's side up to "online": the
 * [ESP800] port request, then the socket gets the UART. Once online, the
 * commands the screen sends by itself on connect (M155) are answered "ok" and
 * taken out of ws.sent, so tests see only what they caused.
 */
export async function connectPrinter(answers: Record<string, string> = {}): Promise<FakeSocket> {
    link.start();
    await flush(); // the [ESP800] port request
    const ws = FakeSocket.last();
    act(() => ws.accept());
    answerSetup(ws, answers);
    return ws;
}

/** Start the printer link and have the board refuse it: another client has the UART. */
export async function refusePrinter(reason?: string): Promise<FakeSocket> {
    link.start();
    await flush();
    const ws = FakeSocket.last();
    act(() => ws.refuse(reason));
    return ws;
}

/** A Marlin temperature report matching the fresh printer's heaters. */
export const REPORT = " T:26.0 /0.0 B:24.0 /0.0 T0:26.0 /0.0 T1:25.0 /0.0 @:0 B@:0 @0:0 @1:0";

/** Printer connected and its temperatures read: Home and friends as on a live printer. */
export async function printerOnline(): Promise<FakeSocket> {
    const ws = await connectPrinter();
    printerSays(REPORT);
    return ws;
}

/** M115 of a printer with every feature the app uses. */
export const M115_FULL =
    "FIRMWARE_NAME:Marlin 2.1.2.5 (Jan 1 2026 00:00:00) SOURCE_CODE_URL:github.com/MarlinFirmware/Marlin PROTOCOL_VERSION:1.0 MACHINE_TYPE:Test Printer KINEMATICS:Cartesian EXTRUDER_COUNT:2 UUID:00000000-0000-0000-0000-000000000000\n" +
    ["AUTOREPORT_TEMP", "AUTOREPORT_SD_STATUS", "BABYSTEPPING", "SOFTWARE_POWER", "SDCARD", "LONG_FILENAME"].map((c) => `Cap:${c}:1\n`).join("") +
    "ok\n";

/**
 * M115 of the MarlinSimulator as it answered (bugfix-2.1.x, one extruder, an
 * SD card without long names or auto-report, no babystepping, no PSU control).
 */
export const M115_SIM =
    "FIRMWARE_NAME:Marlin bugfix-2.1.x (Nov 18 2026 11:55:10) SOURCE_CODE_URL:github.com/MarlinFirmware/Marlin PROTOCOL_VERSION:1.0 MACHINE_TYPE:MarlinSim KINEMATICS:Cartesian EXTRUDER_COUNT:1 UUID:00000000-0000-0000-0000-000000000000\n" +
    "Cap:AUTOREPORT_TEMP:1\nCap:SDCARD:1\nCap:AUTOREPORT_SD_STATUS:0\nCap:LONG_FILENAME:0\nCap:SOFTWARE_POWER:0\nCap:BABYSTEPPING:0\nok\n";

/** The MarlinSimulator's answers to the connect queries that differ: connectPrinter(SIM). */
export const SIM: Record<string, string> = {
    M115: M115_SIM,
    M413: 'echo:Unknown command: "M413"\nok P15 B3\n',
    M105: "ok T:25.00 /0.00 B:25.00 /0.00 @:0 B@:0\n",
};

/** What Marlin answers to the queries the screen sends by itself (the rest: "ok"). */
const SETUP_ANSWERS: Record<string, string> = {
    M302: "echo:Cold extrudes are disabled (min temp 170C)\nok\n",
    M114: "X:0.00 Y:0.00 Z:0.00 E:0.00 Count X:0 Y:0 Z:0\nok\n",
    M119: "Reporting endstop status\nx_min: open\ny_min: open\nz_min: open\nok\n",
    M211: "  M211 S1 ; ON\n  Min:  X0.00 Y0.00 Z0.00   Max:  X220.00 Y220.00 Z250.00\nok\n",
    M27: "Not SD printing\nok\n",
    M115: M115_FULL,
    M413: "echo:; Power-loss recovery:\necho:  M413 S1\nok\n",
};

/**
 * A page opened before the printer connects: connect, answer the screen's own
 * queries (M155, M302, M211, M27, M115, M413) as Marlin would, and stop at the first command
 * the page itself sends (it opens once the printer is online). Returns the
 * socket with that command and the rest unanswered in ws.sent.
 */
export async function connectBehindPage(): Promise<FakeSocket> {
    link.start();
    await flush();
    const ws = FakeSocket.last();
    act(() => ws.accept());
    for (const own of ["M155 S2", "M302", "M211", "M27", "M115", "M413"]) {
        if (ws.sent[0]?.trim() !== own) throw new Error(`expected ${own}, got ${ws.sent[0]}`);
        ws.sent.shift();
        act(() => ws.receive(SETUP_ANSWERS[own] ?? "ok\n"));
    }
    return ws;
}

/** Answer everything sent so far as Marlin would, then forget it. */
export function answerSetup(ws = FakeSocket.last(), answers: Record<string, string> = {}) {
    let answered = 0;
    while (ws.sent.length > answered) {
        const cmd = ws.sent[answered].trim();
        answered++;
        act(() => ws.receive(answers[cmd] ?? SETUP_ANSWERS[cmd] ?? "ok\n"));
    }
    ws.sent.length = 0;
}

/**
 * An SD card as M20 L lists it: 8.3 path, bytes, long name (none for OLD.GCO).
 * At the root a folder and eight files: two pages of six.
 */
export const CARD = [
    "BENCHY~1.GCO 1566720 benchy.gcode",
    "CALIBR~1.GCO 215040 calibration_cube.gcode",
    "MODELS/GEARSE~1.GCO 2938880 gear_set.gcode",
    "MODELS/TOOLHO~1.GCO 1935360 tool_holder.gcode",
    "PHONES~1.GCO 1239040 phone_stand.gcode",
    "CABLEC~1.GCO 348160 cable_clip_x10.gcode",
    "VASESP~1.GCO 778240 vase_spiral.gcode",
    "TEMPTO~1.GCO 665600 temp_tower.gcode",
    "HINGET~1.GCO 184320 hinge_test.gcode",
    "OLD.GCO 1024",
];

/** The printer lists its card (the answer to M20 L). */
export function cardSays(lines = CARD) {
    printerSays("Begin file list", ...lines, "End file list", "ok");
}

/** Put a card in the model directly (no printer link), as if it had been listed. */
export function setCard(lines = CARD): FileEntry[] {
    printer.files = parseFileList(lines);
    printer.sdInserted = true;
    return printer.files;
}

/** A file of the model's card by its shown name, folders included. */
export function cardFile(name: string, list = printer.files ?? []): FileEntry {
    for (const f of list) {
        if (f.name === name) return f;
        const inner = f.children && cardFile(name, f.children);
        if (inner) return inner;
    }
    return undefined as unknown as FileEntry;
}

/** The printer prints these lines on the link. */
export function printerSays(...lines: string[]) {
    act(() => FakeSocket.last().receive(lines.map((l) => l + "\n").join("")));
}

/** Let pending promises (and timers up to ms) settle, then re-render. */
export async function flush(ms = 0) {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
}

/** Change the model outside of a UI event and re-render. */
export function update(fn: () => void) {
    act(fn);
}

export function click(el: Element) {
    fireEvent.click(el);
}

export const byLabel = (label: string | RegExp) => screen.getByLabelText(label);
export const button = (name: string | RegExp) => screen.getByRole("button", { name });
export const h1 = () => screen.getByRole("heading", { level: 1 }).textContent;
export const route = () => location.hash.replace(/^#\/?/, "").split("?")[0];

/** G-code sent to the printer since the spy was created. */
export function spySend() {
    const spy = vi.spyOn(printer, "send");
    spy.mockClear();
    return () => sentLines(spy.mock.calls);
}

/** The lines printer.send() was asked for, one per command (send takes several; "" sends nothing). */
export const sentLines = (calls: string[][]) =>
    calls
        .flat()
        .map((c) => c.trim())
        .filter(Boolean);

export { printer, screen };
