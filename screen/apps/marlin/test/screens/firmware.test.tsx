/*
 * What the firmware can do (M115's capabilities, M413): the pages offer only
 * that. SIM plays the MarlinSimulator's real answers: one extruder, an SD card
 * without long names or auto-report, no babystepping, no PSU control, no
 * power-loss recovery.
 */
import { fireEvent, screen } from "@testing-library/preact";
import { describe, expect, it } from "vitest";
import { button, byLabel, cardFile, connectPrinter, nav, printer, printerSays, renderApp, setCard, SIM, update } from "../helpers";

const toastText = () => screen.getByRole("status").textContent;

describe("the firmware's capabilities", () => {
    it("reads M115: firmware, machine, extruders, capabilities", async () => {
        renderApp("main");
        await connectPrinter(SIM);
        const m = printer.machine;
        expect(m).toMatchObject({ firmware: "Marlin bugfix-2.1.x", type: "MarlinSim", kinematics: "Cartesian", recovery: false });
        expect(m.caps).toMatchObject({ AUTOREPORT_SD_STATUS: false, BABYSTEPPING: false, SOFTWARE_POWER: false, SDCARD: true });
        expect(printer.extruders).toBe(1);
        expect(printer.options.autosave).toBe(false);
        expect(screen.getByText(/· Marlin bugfix-2\.1\.x$/)).toBeTruthy();
    });

    it("reads power-loss recovery from M413", async () => {
        renderApp("main");
        await connectPrinter({ M413: "echo:; Power-loss recovery:\necho:  M413 S0\nok\n" });
        expect(printer.machine.recovery).toBe(true);
        expect(printer.options.autosave).toBe(false);
    });

    it("forgets them when the link drops: the next printer says again", async () => {
        renderApp("main");
        const ws = await connectPrinter(SIM);
        update(() => ws.drop());
        expect(printer.machine.caps).toEqual({});
        expect(printer.machine.recovery).toBeNull();
    });

    it("polls M27 without asking for an auto-report it does not have", async () => {
        setCard();
        renderApp("main");
        const ws = await connectPrinter(SIM);
        update(() => printer.startPrint(cardFile("benchy.gcode")));
        expect(ws.sent).toEqual(["M23 BENCHY~1.GCO\n"]);
        printerSays("echo:Now fresh file: BENCHY~1.GCO", "File opened: BENCHY~1.GCO Size: 1566720", "File selected", "ok P15 B3");
        printerSays("//action:resume", "ok P15 B3"); // M24
        expect(ws.sent).not.toContain("M27 S2\n");
    });

    it("Tuning: no Z offset, autosave or auto-off", async () => {
        renderApp("tuning");
        await connectPrinter(SIM);
        nav("main");
        nav("tuning");
        expect((byLabel("Raise Z offset") as HTMLButtonElement).disabled).toBe(true);
        expect(screen.getAllByText("Not in this firmware")).toHaveLength(3);
        expect((screen.getByRole("switch", { name: /^Autosave/ }) as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole("switch", { name: /^Auto-off/ }) as HTMLButtonElement).disabled).toBe(true);
    });

    it("Tools: Power off says why it cannot", async () => {
        renderApp("tools");
        await connectPrinter(SIM);
        nav("main");
        nav("tools");
        fireEvent.click(button(/^Power off/));
        expect(toastText()).toBe("This firmware cannot switch the power (PSU_CONTROL)");
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("Start print, Printing, Files and Recovery: no power off, no recovery", async () => {
        setCard();
        renderApp("main");
        await connectPrinter(SIM);
        printer.selectedFile = cardFile("benchy.gcode");
        nav("confirm");
        expect(screen.queryByRole("switch", { name: "Power off after cool-down" })).toBeNull();
        nav("files");
        expect(screen.queryByLabelText("Power-loss recovery")).toBeNull();
        nav("recovery");
        expect(screen.getByText("No power-loss recovery")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Resume print" })).toBeNull();
        update(() => printer.startPrint(cardFile("benchy.gcode")));
        nav("printing");
        expect(screen.queryByText("Autosave")).toBeNull();
        expect(screen.queryByText("Auto-off")).toBeNull();
    });

    it("does not arm a power off it cannot do", async () => {
        setCard();
        printer.setOption("autoOff", true);
        renderApp("main");
        await connectPrinter(SIM);
        update(() => printer.startPrint(cardFile("benchy.gcode")));
        printerSays("Done printing file");
        expect(printer.powerOffPending).toBe(false);
    });

    it("offers everything with a printer that has it", async () => {
        renderApp("tuning");
        await connectPrinter();
        nav("main");
        nav("tuning");
        expect((byLabel("Raise Z offset") as HTMLButtonElement).disabled).toBe(false);
        expect(screen.queryByText("Not in this firmware")).toBeNull();
        expect(printer.machine.recovery).toBe(true);
    });
});
