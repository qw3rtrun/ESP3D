/* Motion and Filament. */
import { fireEvent, screen } from "@testing-library/preact";
import { describe, expect, it } from "vitest";
import { FakeSocket } from "../mocks";
import { link } from "../../src/core/link";
import { button, byLabel, connectPrinter, flush, printer, printerSays, renderApp, spySend, update } from "../helpers";

const radio = (name: string) => screen.getByRole("radio", { name });
const positions = () => [...document.querySelectorAll(".card .mono")].map((e) => e.textContent);

describe("Motion", () => {
    /**
     * Motion opened before the printer connects; once it does, the page mounts
     * and asks for the position (M114, after the screen's M155). Both answered.
     */
    async function openMotion(x = 0, y = 120.5, z = 10) {
        renderApp("motion", { offline: true });
        link.start();
        await flush();
        const ws = FakeSocket.last();
        printerSays("Welcome to ESP3D V3.0.0.");
        expect(positions()).toEqual(["--", "--", "--"]);
        printerSays("ok"); // M155
        printerSays("echo:Cold extrudes are disabled (min temp 170C)", "ok"); // M302
        expect(ws.sent).toEqual(["M155 S2\n", "M302\n", "M114\n"]);
        printerSays(at(x, y, z), "ok");
        ws.sent.length = 0;
        return ws;
    }
    const at = (x: number, y: number, z: number) => `X:${x.toFixed(2)} Y:${y.toFixed(2)} Z:${z.toFixed(2)} E:0.00 Count X:0 Y:0 Z:0`;
    /** The printer answers each command in turn: "ok", or the position for M114. */
    function printerRuns(ws: FakeSocket, pos: [number, number, number]) {
        while (ws.sent.length) {
            const cmd = ws.sent.shift()!;
            printerSays(...(cmd === "M114\n" ? [at(...pos), "ok"] : ["ok"]));
        }
    }

    it("asks the printer where it is, and shows -- until it says", async () => {
        await openMotion();
        expect(positions()).toEqual(["0.00", "120.50", "10.00"]);
        expect(printer.log).toEqual([]); // the screen's own M114 stays out of the console
    });

    it("jogs by the selected step (10 mm by default), then reads the position back", async () => {
        const ws = await openMotion();
        const sent = spySend();
        fireEvent.click(byLabel("Move X plus"));
        expect(sent()).toEqual(["G91", "G1 X10 F3000", "G90"]);
        expect(positions()[0]).toBe("0.00"); // not moved until the printer says so
        expect(ws.sent).toEqual(["G91\n"]); // one at a time
        printerRuns(ws, [10, 120.5, 10]);
        expect(positions()).toEqual(["10.00", "120.50", "10.00"]);
    });

    it("changes the step and shows where the printer stopped", async () => {
        const ws = await openMotion();
        const sent = spySend();
        fireEvent.click(radio("0.1 mm"));
        fireEvent.click(byLabel("Move Z minus"));
        fireEvent.click(radio("50 mm"));
        fireEvent.click(byLabel("Move X minus"));
        expect(sent()).toEqual(["G91", "G1 Z-0.1 F600", "G90", "G91", "G1 X-50 F3000", "G90"]);
        printerRuns(ws, [0, 120.5, 9.9]); // soft endstop: X stays at 0
        expect(positions()).toEqual(["0.00", "120.50", "9.90"]);
    });

    it("homes XY, Z and all axes", async () => {
        const ws = await openMotion();
        const sent = spySend();
        fireEvent.click(byLabel("Home Z"));
        fireEvent.click(byLabel("Home X and Y"));
        fireEvent.click(button("Home all"));
        expect(sent()).toEqual(["G28 Z", "G28 X Y", "G28"]);
        printerRuns(ws, [0, 0, 0]);
        expect(positions()).toEqual(["0.00", "0.00", "0.00"]);
    });

    it("logs a position asked for in the console", async () => {
        await openMotion();
        printer.send("M114");
        printerSays(at(1, 2, 3), "ok");
        expect(printer.log.map((l) => l.text)).toEqual([">>> M114", at(1, 2, 3), "ok"]);
        expect(printer.pos).toEqual({ x: 1, y: 2, z: 3 });
    });

    it("turns the motors off", () => {
        renderApp("motion");
        const sent = spySend();
        fireEvent.click(button("Motors off"));
        expect(sent()).toEqual(["M84"]);
        expect(screen.getByRole("status").textContent).toBe("Motors off");
    });
});

describe("Filament", () => {
    const btn = (name: RegExp | string) => button(name) as HTMLButtonElement;

    it("waits for the printer's temperature", () => {
        renderApp("filament");
        expect(screen.getByText("Waiting for the printer's temperature")).toBeTruthy();
        expect(btn("Extrude").disabled).toBe(true);
    });

    it("is locked while the nozzle is cold, with a Heat shortcut", () => {
        printer.tempsKnown = true;
        renderApp("filament");
        expect(screen.getByText("Nozzle is cold — heat it to at least 170° to extrude")).toBeTruthy();
        for (const b of [/^Load/, /^Unload/, "Retract", "Extrude"]) expect(btn(b).disabled).toBe(true);
        fireEvent.click(button("Heat to 200°"));
        expect(printer.heaters.e0.target).toBe(200);
        expect(screen.getByText("Heating — extrusion unlocks at 170°")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Heat to 200°" })).toBeNull();
    });

    it("unlocks once the nozzle is hot enough", async () => {
        renderApp("filament");
        await connectPrinter();
        update(() => printer.setTarget("e0", 200));
        printerSays(" T:199.6 /200.0 B:24.0 /0.0");
        expect(screen.getByText("Hot enough to extrude")).toBeTruthy();
        expect(btn(/^Load/).disabled).toBe(false);
    });

    it("says when cold extrusion is allowed", () => {
        printer.tempsKnown = true;
        printer.machine.extrudeMinTemp = 0;
        renderApp("filament");
        expect(screen.getByText("Cold extrusion is allowed (M302 P1): take care")).toBeTruthy();
        expect(btn("Extrude").disabled).toBe(false);
    });

    it("loads, unloads and extrudes with the chosen length and speed", () => {
        printer.tempsKnown = true;
        printer.heaters.e0 = { current: 200, target: 200 };
        renderApp("filament");
        const sent = spySend();
        fireEvent.click(button(/^Load/));
        expect(screen.getByRole("status").textContent).toBe("Loading filament");
        fireEvent.click(button(/^Unload/));
        fireEvent.click(radio("50 mm"));
        fireEvent.click(radio("Fast"));
        fireEvent.click(button("Extrude"));
        fireEvent.click(radio("5 mm"));
        fireEvent.click(radio("Slow"));
        fireEvent.click(button("Retract"));
        expect(sent()).toEqual(["M701 T0", "M702 T0", "T0", "M83", "G1 E50 F600", "M82", "T0", "M83", "G1 E-5 F60", "M82"]);
        expect(screen.getByText("45 mm")).toBeTruthy();
    });

    it("says when the printer refuses", async () => {
        printer.tempsKnown = true;
        printer.heaters.e0 = { current: 200, target: 200 };
        renderApp("filament");
        await connectPrinter();
        printerSays('echo:Unknown command: "M701 T0"');
        expect(screen.getByRole("status").textContent).toBe("This firmware has no load / unload (M701/M702): use Extrude and Retract");
        printerSays("echo: cold extrusion prevented");
        expect(screen.getByRole("status").textContent).toBe("The printer refused: nozzle too cold");
    });

    it("E2 controls the second extruder", () => {
        printer.tempsKnown = true;
        printer.heaters.e1 = { current: 210, target: 210 };
        renderApp("filament");
        fireEvent.click(radio("E2"));
        expect(screen.getByText("Nozzle 2")).toBeTruthy();
        const sent = spySend();
        fireEvent.click(button(/^Load/));
        expect(sent()).toEqual(["M701 T1"]);
    });
});
