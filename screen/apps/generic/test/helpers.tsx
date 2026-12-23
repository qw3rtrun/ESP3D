import { act, cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { vi } from "vitest";
import { App, toast } from "../src/core/app";
import { Board, setBoard } from "../src/core/board";
import { resetSession, setEspAuth } from "../src/core/espauth";
import { setEspCommands } from "../src/core/espcmd";
import { setEspFirmware } from "../src/core/espfw";
import { uart } from "../src/core/uart";
import { HOME, routes } from "../src/routes";
import { resetTerminal } from "../src/screens/espterm";
import { resetSerial } from "../src/screens/serial";
import { MockEspAuth, MockEspCommands, MockEspFirmware, newSimBoard, SimBoard } from "./mocks";

let commands = new MockEspCommands();
let auth = new MockEspAuth();
let owner: { kind: string; ip: string } | null = null;
let restarts = 0;

/** Fresh board, no route, no overlay, nothing mounted. */
export function resetApp() {
    cleanup();
    act(() => {
        location.hash = "";
        window.dispatchEvent(new HashChangeEvent("hashchange"));
        toast("");
    });
    vi.restoreAllMocks();
    vi.clearAllTimers();
    localStorage.clear();
    owner = null;
    restarts = 0;
    commands = new MockEspCommands(newSimBoard({ owner: () => owner, onRestart: () => restarts++ }));
    auth = new MockEspAuth();
    setEspCommands(commands);
    setEspAuth(auth);
    setEspFirmware(new MockEspFirmware());
    setBoard(new Board());
    uart.reset();
    resetTerminal();
    resetSerial();
    resetSession();
}

/** The simulated firmware behind /command. */
export const sim = (): SimBoard => commands.sim;
/** The /command client: what was sent, and the level it runs at. */
export const cmds = () => commands;
/** The page's login (/login). */
export const espAuth = () => auth;
/** Who has the UART, as the firmware reports it. */
export function setUartOwner(o: { kind: string; ip: string } | null) {
    owner = o;
}
/** [ESP444]RESTART calls the firmware took. */
export const restartCount = () => restarts;

/** Render the whole app (router, overlays) at a route, like the real page. */
export function renderApp(route = HOME) {
    location.hash = `#/${route}`;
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

/** Let pending promises (and timers up to ms) settle, then re-render. */
export async function flush(ms = 0) {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
}

/** Confirm the open sheet. */
export async function confirmSheet() {
    fireEvent.click(screen.getByRole("alertdialog").querySelector(".btn-green")!);
    await flush();
}

export function click(el: Element) {
    fireEvent.click(el);
}

export const byLabel = (label: string | RegExp) => screen.getByLabelText(label);
export const button = (name: string | RegExp) => screen.getByRole("button", { name });
export const h1 = () => screen.getByRole("heading", { level: 1 }).textContent;
export const route = () => location.hash.replace(/^#\/?/, "").split("?")[0];
export const toastText = () => document.querySelector(".toast")?.textContent ?? "";

export { screen };
