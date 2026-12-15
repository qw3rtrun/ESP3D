import { act, cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { vi } from "vitest";
import { App, toast } from "../src/core/app";
import { resetSession, setEspAuth } from "../src/core/espauth";
import { setEspCommands } from "../src/core/espcmd";
import { setEspFs } from "../src/core/espfs";
import { setEspFirmware } from "../src/core/espfw";
import { resetTerminal } from "../src/screens/espterm";
import { FakeSocket, MockEspAuth, MockEspCommands, MockEspFirmware, MockEspFs } from "./mocks";
import { link } from "../src/core/link";
import { Printer, printer } from "../src/core/printer";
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
    vi.clearAllTimers();
    const fresh = new Printer();
    vi.clearAllTimers(); // drop the interval the throwaway instance started
    Object.assign(printer, fresh);
    // The board: fresh flash files, logged out.
    setEspFs(new MockEspFs());
    setEspFirmware(new MockEspFirmware());
    setEspAuth(new MockEspAuth());
    setEspCommands(new MockEspCommands());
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
    return render(<App routes={routes} home={HOME} />);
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
 * Start the printer link and play the board's side up to "online" (or up to
 * the login prompt with a welcome that asks for credentials). Once online, the
 * commands the screen sends by itself on connect (M155) are answered "ok" and
 * taken out of ws.sent, so tests see only what they caused.
 */
export async function connectPrinter(welcome = "Welcome to ESP3D V3.0.0.\n"): Promise<FakeSocket> {
    link.start();
    await flush(); // the [ESP161] port request
    const ws = FakeSocket.last();
    act(() => ws.receive(welcome));
    if (link.state === "online") answerSetup(ws);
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

/** Answer "ok" to everything sent so far, then forget it. */
export function answerSetup(ws = FakeSocket.last()) {
    let answered = 0;
    while (ws.sent.length > answered) {
        answered = ws.sent.length;
        act(() => ws.receive("ok\n"));
    }
    ws.sent.length = 0;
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
    return () => spy.mock.calls.map((c) => c[0]);
}

export { printer, screen };
