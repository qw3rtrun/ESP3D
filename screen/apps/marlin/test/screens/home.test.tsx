/* Home, Preheat, Keypad, and the board's pages (generic's) under ESP3D. */
import { act, fireEvent, screen } from "@testing-library/preact";
import { describe, expect, it } from "vitest";
import { FakeSocket } from "../mocks";
import {
    button,
    byLabel,
    cardFile,
    connectPrinter,
    flush,
    h1,
    REPORT,
    nav,
    printer,
    printerOnline,
    printerSays,
    refusePrinter,
    renderApp,
    route,
    setCard,
    settle,
    spySend,
    tick,
    update,
} from "../helpers";

const radio = (name: string) => screen.getByRole("radio", { name });
const sw = (name: string) => screen.getByRole("switch", { name });

describe("Home", () => {
    it("shows the printer, temperatures and tiles", async () => {
        renderApp("main");
        await printerOnline();
        expect(h1()).toBe("Ready to print");
        expect(screen.getByText("26°")).toBeTruthy();
        expect(screen.getByText("esp3d · Marlin 2.1.2.5")).toBeTruthy(); // the board's hostname ([ESP800]), the firmware (M115)
        expect(screen.getAllByText("target off")).toHaveLength(3);
        for (const t of ["Preheat", "Motion", "Filament", "Tools", "ESP3D", "Printer settings"]) {
            expect(screen.getByText(t, { selector: ".tile-label" })).toBeTruthy();
        }
        expect(document.querySelector('a[href="#/files"]')!.textContent).toContain("Print");
    });

    it("says Heating while a heater is below its target", async () => {
        renderApp("main");
        await printerOnline();
        update(() => printer.setTarget("bed", 60));
        expect(h1()).toBe("Heating");
        expect(screen.getByText("→ 60°")).toBeTruthy();
        printerSays(" T:26.0 /0.0 B:59.5 /60.0");
        expect(h1()).toBe("Ready to print");
        expect(screen.getByText("60°")).toBeTruthy();
    });

    it("shows -- until the first temperature arrives", async () => {
        renderApp("main");
        await connectPrinter();
        expect(screen.getAllByText("--°")).toHaveLength(3);
        expect(screen.getAllByText("reading…")).toHaveLength(3);
        tick(1);
        printerSays(" T:26.0 /0.0 B:24.0 /0.0");
        expect(screen.getByText("24°")).toBeTruthy();
    });

    it("starts in offline mode: printer parts faded, board parts open", () => {
        renderApp("main", { offline: true });
        expect(h1()).toBe("Offline mode");
        expect(sw("Printer connection").getAttribute("aria-checked")).toBe("false");
        expect(screen.getByRole("region", { name: "Printer link" }).textContent).toContain("Offline mode: the printer is not connected");
        expect(document.querySelector(".temps3")).toBeNull();
        const tile = (t: string) => screen.getByText(t, { selector: ".tile-label" }).closest("a")!;
        for (const t of ["Preheat", "Motion", "Filament", "Tools", "Printer settings"]) expect(tile(t).getAttribute("style")).toContain("opacity");
        expect(tile("ESP3D").getAttribute("style")).toBeNull();
        expect(document.querySelector('a[href="#/files"]')!.parentElement!.getAttribute("style")).toContain("opacity");
        for (const b of ["Home all", "Cool down", "Motors off"]) expect((button(b) as HTMLButtonElement).disabled).toBe(true);
        expect(FakeSocket.all).toHaveLength(0);
    });

    it("the switch connects to the printer and disconnects again", async () => {
        renderApp("main", { offline: true });
        fireEvent.click(sw("Printer connection"));
        expect(sw("Printer connection").getAttribute("aria-checked")).toBe("true");
        expect(h1()).toBe("Connecting…");
        await flush();
        act(() => FakeSocket.last().accept());
        expect(h1()).toBe("Ready to print");
        expect((button("Home all") as HTMLButtonElement).disabled).toBe(false);
        fireEvent.click(sw("Printer connection"));
        expect(h1()).toBe("Offline mode");
        expect(FakeSocket.last().closed).toBe(true);
    });

    it("the Connect button of the status card connects too", () => {
        renderApp("main", { offline: true });
        fireEvent.click(button("Connect"));
        expect(h1()).toBe("Connecting…");
    });

    it("shows why the printer cannot be used in place of the temperatures", async () => {
        renderApp("main", { offline: true });
        const region = () => screen.queryByRole("region", { name: "Printer link" });
        await refusePrinter("error: the UART is in use by telnet");
        expect(h1()).toBe("Printer in use");
        expect(region()!.textContent).toContain("Another client has the printer's UART");
        expect(region()!.textContent).toContain("the UART is in use by telnet");
        act(() => FakeSocket.last().drop());
        expect(region()).not.toBeNull();
    });

    it("replaces the Print card with the running job", async () => {
        renderApp("main");
        await printerOnline();
        setCard();
        update(() => printer.startPrint(cardFile("benchy.gcode")));
        expect(document.querySelector('a[href="#/printing"]')!.textContent).toContain("0 m in");
        tick(5);
        printerSays("SD printing byte 783360/1566720");
        tick(55);
        expect(h1()).toBe("Printing 50%");
        const card = document.querySelector('a[href="#/printing"]')!;
        expect(card.textContent).toContain("benchy.gcode");
        expect(card.textContent).toContain("~1 m left");
        update(() => printer.pause());
        expect(h1()).toBe("Paused 50%");
        expect(card.textContent).toContain("Paused");
    });

    it("quick actions home, cool down and turn motors off", () => {
        renderApp("main");
        const sent = spySend();
        fireEvent.click(button("Home all"));
        fireEvent.click(button("Cool down"));
        expect(screen.getByRole("status").textContent).toBe("Heaters off");
        fireEvent.click(button("Motors off"));
        expect(screen.getByRole("status").textContent).toBe("Motors off");
        expect(sent()).toEqual(["G28", "M104 S0 T0", "M104 S0 T1", "M140 S0", "M84"]);
    });

    it("shows the Wi-Fi button green in station mode, grey otherwise", async () => {
        renderApp("main");
        await flush(); // [ESP800]: the simulated board is in station mode
        expect(byLabel("Wi-Fi").getAttribute("style")).toContain("var(--green)");
        expect(byLabel("Wi-Fi").getAttribute("href")).toBe("#/wifi?back=main");
    });
});

describe("Preheat", () => {
    it("starts with heaters off and remembered targets dimmed", () => {
        renderApp("preheat");
        expect(sw("Nozzle heater").getAttribute("aria-checked")).toBe("false");
        expect(sw("Bed heater").getAttribute("aria-checked")).toBe("false");
        expect(button("Start heating")).toBeTruthy();
        expect(screen.getByText("200°", { selector: ".mono" }).getAttribute("style")).toContain("opacity");
    });

    it("a preset sets both targets and is highlighted", () => {
        renderApp("preheat");
        const sent = spySend();
        fireEvent.click(button(/^PETG/));
        expect(sent()).toEqual(["M104 S235 T0", "M140 S80"]);
        expect(button(/^PETG/).getAttribute("style")).toContain("var(--orange)");
        expect(button("Heating to 235° / 80°")).toBeTruthy();
    });

    it("the heater switches turn heaters on and off", () => {
        renderApp("preheat");
        fireEvent.click(sw("Bed heater"));
        expect(printer.heaters.bed.target).toBe(60);
        fireEvent.click(sw("Bed heater"));
        expect(printer.heaters.bed.target).toBe(0);
    });

    it("steppers change the target when on, the memory when off", () => {
        renderApp("preheat");
        fireEvent.click(button("Raise bed target"));
        expect(printer.heatMemory.bed).toBe(65);
        expect(printer.heaters.bed.target).toBe(0);
        fireEvent.click(sw("Bed heater"));
        fireEvent.click(button("Lower bed target"));
        expect(printer.heaters.bed.target).toBe(60);
    });

    it("disables steppers at the limits", () => {
        printer.heatMemory.bed = 120;
        renderApp("preheat");
        expect((button("Raise bed target") as HTMLButtonElement).disabled).toBe(true);
        expect((button("Lower bed target") as HTMLButtonElement).disabled).toBe(false);
    });

    it("E2 switches the nozzle the controls act on", () => {
        renderApp("preheat");
        fireEvent.click(radio("E2"));
        expect(screen.getByText("Nozzle 2")).toBeTruthy();
        fireEvent.click(sw("Nozzle heater"));
        expect(printer.heaters.e1.target).toBe(200);
        expect(printer.heaters.e0.target).toBe(0);
    });

    it("Start heating heats the selected nozzle and the bed; Cool down stops", () => {
        renderApp("preheat");
        fireEvent.click(button("Start heating"));
        expect(printer.heaters.e0.target).toBe(200);
        expect(printer.heaters.bed.target).toBe(60);
        fireEvent.click(button("Cool down"));
        expect(printer.heaters.e0.target).toBe(0);
    });

    it("waits for the printer, then draws its readings and dashed target lines", async () => {
        renderApp("preheat");
        const paths = () => document.querySelectorAll("svg[role=img] path");
        expect(screen.getByText("Waiting for the printer…")).toBeTruthy();
        expect(screen.getAllByText("--°")).toHaveLength(2); // Now, nozzle and bed
        await connectPrinter();
        printerSays(REPORT);
        update(() => printer.setTarget("e0", 200));
        tick(5);
        expect(screen.queryByText("Waiting for the printer…")).toBeNull();
        expect(paths()).toHaveLength(4); // grid, nozzle target, nozzle line, bed line
        expect(paths()[1].getAttribute("stroke-dasharray")).toBe("4 5");
        // 5 readings of 300: the line covers only the right end of the chart
        const start = Number(/^M([\d.]+)/.exec(paths()[2].getAttribute("d")!)![1]);
        expect(start).toBeGreaterThan(310); // a few seconds of 300
        expect(
            paths()[2]
                .getAttribute("d")!
                .endsWith("L320.0 " + (150 - (26 * 150) / 272).toFixed(1))
        ).toBe(true);
    });

    it("shows one nozzle on a single-nozzle printer", async () => {
        renderApp("preheat");
        await connectPrinter();
        printerSays(" T:26.0 /0.0 B:24.0 /0.0 @:0 B@:0");
        expect(screen.queryByRole("radio", { name: "E2" })).toBeNull();
        expect(screen.getByText("Nozzle", { selector: ".legend" })).toBeTruthy();
        nav("main");
        expect(screen.queryByText("Nozzle 2")).toBeNull();
        expect(screen.getByText("Nozzle", { selector: ".cap" })).toBeTruthy();
        nav("filament");
        expect(screen.queryByRole("radio", { name: "E2" })).toBeNull();
    });

    it("the target box opens the keypad", () => {
        renderApp("preheat");
        expect(document.querySelector('a[href="#/keypad?h=e0&back=preheat"]')).toBeTruthy();
        expect(document.querySelector('a[href="#/keypad?h=bed&back=preheat"]')).toBeTruthy();
    });
});

describe("Keypad", () => {
    const key = (k: string) => fireEvent.click(byLabel(k));
    const value = () => document.querySelector(".fill .mono")!.textContent;

    it("starts from the remembered target and shows context", () => {
        renderApp("keypad?h=e0&back=preheat");
        expect(h1()).toBe("Nozzle 1 target");
        expect(value()).toBe("200");
        expect(screen.getByText("Currently --° · target off")).toBeTruthy();
        expect(screen.getByText("Allowed range 0–300°")).toBeTruthy();
        expect(byLabel("Cancel").getAttribute("href")).toBe("#/preheat");
    });

    it("types digits, one decimal point, and deletes", () => {
        renderApp("keypad?h=bed");
        key("Delete");
        key("Delete");
        key("Delete");
        expect(value()).toBe("0");
        key("7");
        key(".");
        key(".");
        key("5");
        expect(value()).toBe("7.5");
    });

    it("limits input to five digits", () => {
        renderApp("keypad?h=e0");
        for (const k of ["1", "2", "3", "4"]) key(k);
        expect(value()).toBe("20012");
    });

    it("nudges by ±1 and ±10, never below zero", () => {
        renderApp("keypad?h=bed");
        fireEvent.click(button("+10"));
        fireEvent.click(button("−1"));
        expect(value()).toBe("69");
        for (let i = 0; i < 8; i++) fireEvent.click(button("−10"));
        expect(value()).toBe("0");
    });

    it("blocks values above the limit", () => {
        renderApp("keypad?h=bed");
        key("0"); // 600
        expect(screen.getByText("Above the 120° limit")).toBeTruthy();
        expect((button("Set target") as HTMLButtonElement).disabled).toBe(true);
    });

    it("Set target applies the value and goes back", () => {
        renderApp("keypad?h=e1&back=preheat");
        fireEvent.click(button("+10"));
        fireEvent.click(button("Set target"));
        settle();
        expect(printer.heaters.e1.target).toBe(210);
        expect(route()).toBe("preheat");
    });

    it("falls back to Nozzle 1 for an unknown target", () => {
        renderApp("keypad?h=nope");
        expect(h1()).toBe("Nozzle 1 target");
    });
});

describe("ESP3D: generic's board pages", () => {
    const tile = (label: string) => screen.getByText(label, { selector: ".tile-label" }).closest("a")!;

    it("opens from the Home tile, with a way back Home", async () => {
        renderApp("main");
        expect(tile("ESP3D").getAttribute("href")).toBe("#/esp?back=main");
        nav("esp");
        await flush();
        expect(h1()).toBe("esp3d");
        expect(byLabel("Back").getAttribute("href")).toBe("#/main");
    });

    it("has the board's pages but not the raw serial terminal: the UART is the printer's", async () => {
        renderApp("esp");
        await flush();
        for (const t of ["UART", "Wi-Fi", "Ports", "Security", "Update", "Commands", "Status"]) expect(tile(t).getAttribute("href")).toContain("back=esp");
        expect(screen.queryByText("Terminal", { selector: ".tile-label" })).toBeNull();
    });

    it("its pages come back to it", async () => {
        renderApp("esp");
        await flush();
        nav("wifi?back=esp");
        expect(h1()).toBe("Wi-Fi");
        expect(byLabel("Back").getAttribute("href")).toBe("#/esp");
        nav("esp");
        await flush();
        expect(document.querySelector('a[href="#/uart?back=esp"]')).not.toBeNull(); // the UART card
        expect(document.querySelector('a[href="#/wifi?back=esp"]')).not.toBeNull(); // the network card
    });

    it("are offline pages: they open without the printer", () => {
        renderApp("esp", { offline: true });
        for (const r of ["esp", "uart", "wifi", "ports", "security", "espupdate", "espterm", "status", "login"]) {
            nav(r);
            expect(h1()).not.toBe("Printer not connected");
        }
    });
});
