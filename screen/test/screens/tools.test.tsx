/* Tools, Leveling, Endstops, Console, Settings, About. */
import { act, fireEvent, screen } from "@testing-library/preact";
import { describe, expect, it, vi } from "vitest";
import { button, byLabel, connectBehindPage, connectPrinter, flush, h1, nav, printer, printerSays, renderApp, route, settle, spySend, tick } from "../helpers";

const toastText = () => screen.getByRole("status").textContent;
const confirmSheet = () => fireEvent.click(document.querySelector(".sheet .btn-red, .sheet .btn-green")!);

describe("Tools", () => {
    it("links to the tool screens with Tools as their parent", () => {
        renderApp("tools");
        for (const r of ["leveling", "endstops", "console", "eeprom"]) {
            expect(document.querySelector(`a[href="#/${r}?back=tools"]`)).toBeTruthy();
        }
        expect(document.querySelector('a[href^="#/about"]')).toBeNull(); // About is under ESP3D settings
    });

    it("says which tools are not designed yet", () => {
        renderApp("tools");
        fireEvent.click(button(/^G-code groups/));
        expect(toastText()).toBe("G-code groups are not designed yet");
    });

    it("powers off after confirmation: cool down then M81", async () => {
        renderApp("tools");
        const sent = spySend();
        fireEvent.click(button(/^Power off/));
        expect(screen.getByRole("alertdialog", { name: "Power off the printer?" })).toBeTruthy();
        confirmSheet();
        await Promise.resolve();
        settle();
        expect(sent()).toEqual(["M104 S0 T0", "M104 S0 T1", "M140 S0", "M81"]);
        expect(toastText()).toBe("Powering off after cool-down");
    });
});

describe("Leveling", () => {
    const point = (n: number) => document.querySelectorAll(".bed button")[n - 1];

    const step = () => screen.getByRole("note", { name: "Leveling step" }).textContent;

    it("homes once and moves to the first point when opened", () => {
        const sent = spySend();
        renderApp("leveling");
        expect(sent()).toEqual(["G28", "G90", "G1 Z5 F600", "G1 X31 Y189 F3000", "G1 Z0 F600"]);
        expect(screen.getByText("the back-left corner")).toBeTruthy();
        expect((button("Previous") as HTMLButtonElement).disabled).toBe(true);
    });

    it("says it is moving until the printer reports the nozzle at the point", async () => {
        renderApp("leveling", { offline: true });
        const ws = await connectBehindPage();
        expect(ws.sent).toEqual(["G28\n"]); // then the moves, one at a time
        expect(step()).toContain("Moving to the back-left corner");
        const answer = (cmd: string) => (cmd === "M114" ? ["X:31.00 Y:189.00 Z:0.00 E:0.00 Count X:0 Y:0 Z:0", "ok"] : ["ok"]);
        const done: string[] = [];
        for (let n = 0; n < 10 && ws.sent.length; n++) {
            const cmd = ws.sent.shift()!.trim();
            done.push(cmd);
            if (cmd === "M114") expect(step()).toContain("Moving"); // still moving until M114 answers
            printerSays(...answer(cmd));
        }
        expect(done).toEqual(["G28", "G90", "G1 Z5 F600", "G1 X31 Y189 F3000", "G1 Z0 F600", "M400", "M114"]);
        expect(step()).toContain("Slide a sheet of paper");
        expect(printer.log.map((l) => l.text)).not.toContain("X:31.00 Y:189.00 Z:0.00 E:0.00 Count X:0 Y:0 Z:0"); // M400 / M114 are quiet
    });

    it("places the points on the bed the printer reports (M211)", async () => {
        renderApp("leveling");
        await connectPrinter();
        printerSays("echo:Soft endstops: On  Min:  X0.00 Y0.00 Z0.00   Max:  X300.00 Y300.00 Z400.00");
        expect(printer.machine.buildSize).toEqual({ x: 300, y: 300, z: 400 });
        const sent = spySend();
        fireEvent.click(button("Next point"));
        expect(sent()).toContain("G1 X258 Y258 F3000");
    });

    it("walks through the points, marking visited ones done", () => {
        renderApp("leveling");
        const sent = spySend();
        fireEvent.click(button("Next point"));
        expect(sent()).toEqual(["G90", "G1 Z5 F600", "G1 X189 Y189 F3000", "G1 Z0 F600"]); // no second G28
        expect(screen.getByText("the back-right corner")).toBeTruthy();
        expect(point(1).textContent).toBe("✓");
        expect(point(2).textContent).toBe("2");
        fireEvent.click(button("Previous"));
        expect(screen.getByText("the back-left corner")).toBeTruthy();
    });

    it("jumps to a tapped point; the last one is the centre and finishes", () => {
        renderApp("leveling?back=tools");
        fireEvent.click(byLabel("Point 5, centre"));
        expect(screen.getByText("the centre")).toBeTruthy();
        const sent = spySend();
        fireEvent.click(button("Finish"));
        settle();
        expect(sent()).toEqual(["G1 Z5 F600"]);
        expect(toastText()).toBe("Leveling done");
        expect(route()).toBe("tools");
    });

    it("has settings to come", () => {
        renderApp("leveling");
        fireEvent.click(byLabel("Leveling settings"));
        expect(toastText()).toBe("Leveling settings are not designed yet");
    });
});

describe("Endstops", () => {
    const states = () => [...document.querySelectorAll(".card .es")].map((e) => e.textContent);

    /** The printer's M119 report, as the page polls it. */
    const report = (lines: string[]) => printerSays("Reporting endstop status", ...lines, "ok");

    it("asks the printer and shows what it reports; switches it does not report are not fitted", async () => {
        renderApp("endstops", { offline: true });
        const ws = await connectBehindPage();
        expect(states()).toEqual(["…", "…", "…", "…", "…", "…", "…"]);
        expect(screen.queryByText("Live · 1 s")).toBeNull();
        expect(ws.sent).toEqual(["M119\n"]); // polled as soon as the page opens
        report(["x_min: TRIGGERED", "y_min: open", "z_min: open", "filament1: open", "filament2: open"]);
        expect(states()).toEqual(["Triggered", "Not fitted", "Open", "Not fitted", "Open", "Not fitted", "Open", "Open"]);
        expect(screen.getByText("Live · 1 s")).toBeTruthy();
        expect(printer.log).toEqual([]); // the polls stay out of the console
    });

    it("follows the switches live", async () => {
        renderApp("endstops");
        const ws = await connectPrinter(); // the first poll answered
        tick(1);
        expect(ws.sent).toEqual(["M119\n"]);
        report(["x_min: open", "y_min: open", "z_min: open", "filament: open"]);
        tick(1);
        expect(ws.sent).toEqual(["M119\n", "M119\n"]);
        report(["x_min: open", "y_min: TRIGGERED", "z_min: open", "filament: TRIGGERED"]);
        expect(states()).toEqual(["Open", "Not fitted", "Triggered", "Not fitted", "Open", "Not fitted", "Triggered"]);
    });

    it("says when the printer has no runout sensor", async () => {
        renderApp("endstops");
        await connectPrinter();
        tick(1);
        report(["x_min: open", "y_min: open", "z_min: open"]);
    });

    it("polls again when a report never comes", async () => {
        renderApp("endstops");
        const ws = await connectPrinter();
        tick(1);
        printerSays("ok"); // an ok without its report
        const polls = () => ws.sent.filter((c) => c === "M119\n").length;
        tick(4);
        expect(polls()).toBe(1);
        tick(4); // 5 s late: polled again (sent once the unanswered M105 before it times out)
        expect(polls()).toBe(2);
        expect(screen.getByText("None reported by the printer")).toBeTruthy();
    });

    it("stops polling when the screen closes", () => {
        const poll = spyPoll();
        const { unmount } = renderApp("endstops");
        expect(poll()).toBe(1); // at once
        tick(3);
        expect(poll()).toBe(4);
        unmount();
        tick(3);
        expect(poll()).toBe(4);
    });

    it("links to the endstop setup in Settings", () => {
        renderApp("endstops");
        expect(document.querySelector('a[href="#/eeprom?back=endstops"]')).toBeTruthy();
    });
});

describe("Console", () => {
    const input = () => byLabel("G-code command") as HTMLInputElement;
    const lines = () => [...document.querySelectorAll(".console-log span")].map((e) => e.textContent);
    const linkBanner = () => screen.queryByRole("region", { name: "Printer link" });

    it("shows the printer's lines", async () => {
        renderApp("console");
        await connectPrinter();
        expect(lines()).toEqual([]);
        printerSays("FIRMWARE_NAME:Marlin 2.1.2.1", "ok");
        expect(lines()).toEqual(["FIRMWARE_NAME:Marlin 2.1.2.1", "ok"]);
    });

    it("sends a typed command with Enter and clears the field", async () => {
        renderApp("console");
        const ws = await connectPrinter();
        fireEvent.input(input(), { target: { value: "m114" } });
        fireEvent.keyDown(input(), { key: "Enter" });
        expect(ws.sent).toEqual(["M114\n"]);
        printerSays("X:0.00 Y:120.50 Z:10.00 E:0.00 Count X:0 Y:9640 Z:4000", "ok");
        expect(lines()).toEqual([">>> M114", "X:0.00 Y:120.50 Z:10.00 E:0.00 Count X:0 Y:9640 Z:4000", "ok"]);
        expect(input().value).toBe("");
    });

    it("sends with the button and ignores blank input", () => {
        renderApp("console");
        const sent = spySend();
        fireEvent.click(byLabel("Send command"));
        expect(sent()).toEqual([]);
        fireEvent.input(input(), { target: { value: "g28" } });
        fireEvent.click(byLabel("Send command"));
        expect(sent()).toEqual(["g28"]);
    });

    it("sends quick chips one at a time, and clears the log", async () => {
        renderApp("console");
        const ws = await connectPrinter();
        fireEvent.click(button(/^M119/));
        fireEvent.click(button(/^M105/));
        expect(ws.sent).toEqual(["M119\n"]);
        printerSays("Reporting endstop status", "x_min: TRIGGERED", "ok");
        expect(ws.sent).toEqual(["M119\n", "M105\n"]);
        expect(document.querySelector(".console-log span:nth-child(4)")!.getAttribute("style")).toContain("--log-warn");
        fireEvent.click(button("Clear"));
        expect(lines()).toEqual([]);
    });

    it("closes while the printer is away and opens again when it is back", async () => {
        renderApp("console");
        const ws = await connectPrinter();
        expect(h1()).toBe("G-code console");
        act(() => ws.drop());
        expect(h1()).toBe("Printer not connected");
        expect(linkBanner()!.textContent).toContain("Printer not connected, retrying");
        tick(3);
        printerSays("Welcome to ESP3D V3.0.0.");
        expect(h1()).toBe("G-code console");
    });

    it("offers a login when the board asks for credentials", async () => {
        renderApp("console?back=tools");
        await connectPrinter("Welcome to ESP3D V3.0.0, please enter a command with credentials.\n");
        expect(linkBanner()!.textContent).toContain("Log in to use the printer");
        expect(screen.getByText("Log in", { selector: "a" }).getAttribute("href")).toBe("#/login?back=console%3Fback%3Dtools&as=user");
    });

    it("logs the printer link in with the login screen's password", async () => {
        renderApp("console");
        const ws = await connectPrinter("Welcome to ESP3D V3.0.0, please enter a command with credentials.\n");
        nav("login?back=console");
        await flush();
        (byLabel("Password") as HTMLInputElement).value = "admin";
        fireEvent.click(button(/Log in/));
        await flush();
        expect(ws.sent).toEqual(["[ESP500] pwd=admin\n"]);
        printerSays("admin");
        settle();
        expect(linkBanner()).toBeNull();
    });

    it("says when another client holds the link", async () => {
        renderApp("console");
        await connectPrinter("error: another client is already connected\n");
        expect(linkBanner()!.textContent).toContain("Another client is using the printer link");
    });

    it("goes back to where it was opened from", () => {
        renderApp("console?back=tuning");
        expect(byLabel("Back").getAttribute("href")).toBe("#/tuning");
    });
});

const M503 = [
    "echo:; Linear Units:",
    "echo:  G21 ; (mm)",
    "echo:; Steps per unit:",
    "echo:  M92 X80.00 Y80.00 Z400.00 E500.00",
    "echo:; Acceleration (units/s2) (P<print-accel> R<retract-accel> T<travel-accel>):",
    "echo:  M204 P3000.00 R3000.00 T3000.00",
    "echo:; Auto Temp Control:",
    "echo:  M104 S0 B250 F0.00",
    "echo:; Material heatup parameters:",
    "echo:  M145 S0 H180.00 B70.00 F0",
    "echo:  M145 S1 H240.00 B110.00 F0",
    "echo:; Power-Loss Recovery:",
    "echo:  M413 S1",
    "ok P15 B3",
];

describe("Settings (the screen's own)", () => {
    const sw = (name: string) => screen.getByRole("switch", { name });

    it("toggles the screen options and sends nothing to the printer", () => {
        renderApp("settings", { offline: true }); // works without the printer
        const sent = spySend();
        fireEvent.click(sw("Warning sound"));
        fireEvent.click(sw("Finish sound"));
        fireEvent.click(sw("Auto power off"));
        expect(printer.options).toMatchObject({ warnSound: false, finishSound: false, autoOff: true });
        expect(sent()).toEqual([]);
        expect(screen.queryByRole("switch", { name: "Autosave" })).toBeNull(); // a printer setting
        expect(screen.queryByText("Save to EEPROM")).toBeNull();
        fireEvent.click(button(/^Language/));
        expect(toastText()).toBe("Language is not designed yet");
    });
});

describe("Printer settings (EEPROM)", () => {
    const sw = (name: string) => screen.getByRole("switch", { name });
    const rows = () => [...document.querySelectorAll(".list-row")].map((r) => r.textContent!.trim());

    async function openSettings() {
        renderApp("eeprom", { offline: true });
        const ws = await connectBehindPage();
        expect(ws.sent).toEqual(["M503\n"]); // asked for as the page opens
        ws.sent.shift();
        return ws;
    }

    it("reads the printer's settings with M503 and shows them under Marlin's titles", async () => {
        await openSettings();
        expect(screen.getByText("Reading the settings from the printer…")).toBeTruthy();
        printerSays(...M503);
        const titles = [...document.querySelectorAll(".group-title")].map((t) => t.textContent);
        expect(titles).toEqual(["Steps per unit M92", "Acceleration (units/s2) M204", "Material heatup parameters M145", "Power-Loss Recovery M413", "Machine"]);
        expect(rows().slice(0, 7)).toEqual(["X80.00", "Y80.00", "Z400.00", "E500.00", "Print3000.00", "Retract3000.00", "Travel3000.00"]);
        expect(rows()).toContain("S1 · Nozzle240.00");
        expect(sw("Power-Loss Recovery").getAttribute("aria-checked")).toBe("true");
        expect(screen.queryByText(/M104/)).toBeNull(); // a heater target is not a setting
        expect(printer.log).toEqual([]); // the screen's own M503 stays out of the console
        expect(document.querySelector('a[href="#/endstops?back=eeprom"]')).toBeTruthy();
    });

    it("edits a value on the keypad, then reads the settings again", async () => {
        const ws = await openSettings();
        printerSays(...M503);
        fireEvent.click([...document.querySelectorAll(".list-row")].find((r) => r.textContent!.startsWith("S1 · Nozzle"))!);
        await settle();
        expect(route()).toBe("keypad");
        expect(h1()).toBe("Material heatup parameters S1 H");
        expect(screen.getByText("M145 H · now 240.00")).toBeTruthy();
        fireEvent.click(button("+10"));
        fireEvent.click(button("Set"));
        await settle();
        expect(route()).toBe("eeprom");
        expect(ws.sent).toEqual(["M145 S1 H250\n"]);
        printerSays("ok");
        expect(ws.sent).toEqual(["M145 S1 H250\n", "M503\n"]);
    });

    it("switches power-loss recovery, saves and reverts", async () => {
        const ws = await openSettings();
        printerSays(...M503);
        const sent = spySend();
        fireEvent.click(sw("Power-Loss Recovery"));
        fireEvent.click(button("Save to EEPROM"));
        expect(toastText()).toBe("Saved to EEPROM");
        fireEvent.click(button("Revert"));
        expect(toastText()).toBe("Settings reverted from EEPROM");
        expect(sent()).toEqual(["M413 S0", "M500", "M501"]);
        expect(ws.sent[0]).toBe("M413 S0\n");
    });
});

describe("About", () => {
    it("shows the screen and firmware details", () => {
        renderApp("about");
        expect(h1()).toBe("About this screen");
        expect(byLabel("Back").getAttribute("href")).toBe("#/esp");
        for (const t of ["V3.0.0", "Marlin", "123456", "ShenZhen JiZhi Technology", "github.com/miblooming", "UPDATE.BIN"]) {
            expect(screen.getByText(t)).toBeTruthy();
        }
    });

    it("restarts the screen after confirmation", async () => {
        renderApp("about");
        fireEvent.click(button("Restart screen"));
        confirmSheet();
        await Promise.resolve();
        settle();
        expect(toastText()).toBe("Restarting…");
    });
});

function spyPoll() {
    const spy = vi.spyOn(printer, "pollEndstops");
    return () => spy.mock.calls.length;
}
