/* The printing flow: Files, Confirm, Printing, Tuning, Finished, Recovery, on the printer's SD card. */
import { fireEvent, screen } from "@testing-library/preact";
import { describe, expect, it, vi } from "vitest";
import {
    button,
    byLabel,
    cardFile,
    cardSays,
    connectBehindPage,
    connectPrinter,
    h1,
    nav,
    printer,
    printerSays,
    renderApp,
    route,
    setCard,
    settle,
    spySend,
    tick,
    update,
} from "../helpers";

const rows = () => [...document.querySelectorAll(".file-row")].map((r) => r.querySelector(".ellipsis")!.textContent);
const confirmSheet = () => fireEvent.click(document.querySelector(".sheet .btn-red, .sheet .btn-green")!);
const benchy = () => cardFile("benchy.gcode");
/** The value under a Printing figure's label. */
const figure = (label: string) => screen.getByText(label).nextElementSibling!.textContent;

describe("Files", () => {
    it("reads the card when it opens (M20 L) and lists it", async () => {
        renderApp("files", { offline: true });
        const ws = await connectBehindPage();
        expect(ws.sent).toEqual(["M20 L\n"]);
        expect(screen.getByText("Reading the SD card…")).toBeTruthy();
        cardSays();
        expect(rows()[0]).toBe("MODELS");
        expect(rows()[1]).toBe("benchy.gcode");
    });

    it("lists folders first, six items per page with a pager", () => {
        setCard();
        renderApp("files");
        expect(h1()).toBe("Print");
        expect(rows()).toEqual(["MODELS", "benchy.gcode", "calibration_cube.gcode", "phone_stand.gcode", "cable_clip_x10.gcode", "vase_spiral.gcode"]);
        expect(screen.getByText("Page 1 of 2 · 9 items")).toBeTruthy();
        expect((byLabel("Previous page") as HTMLButtonElement).disabled).toBe(true);
    });

    it("shows a folder's count, a file's size, the 8.3 name without a long one, and the last printed file", () => {
        setCard();
        printer.lastPrinted = "BENCHY~1.GCO";
        renderApp("files");
        expect(screen.getByText("Folder · 2 files")).toBeTruthy();
        expect(screen.getByText("1.5 MB")).toBeTruthy();
        expect(document.querySelector(".file-row.last")!.textContent).toContain("benchy.gcode");
        fireEvent.click(byLabel("Next page"));
        expect(rows()).toEqual(["temp_tower.gcode", "hinge_test.gcode", "OLD.GCO"]);
    });

    it("pages with the buttons and by swiping", () => {
        setCard();
        renderApp("files");
        fireEvent.click(byLabel("Next page"));
        expect(screen.getByText("Page 2 of 2 · 9 items")).toBeTruthy();
        expect((byLabel("Next page") as HTMLButtonElement).disabled).toBe(true);
        const s = document.querySelector(".screen")!;
        fireEvent.touchStart(s, { touches: [{ clientX: 100 }] });
        fireEvent.touchEnd(s, { changedTouches: [{ clientX: 300 }] }); // swipe right = previous
        expect(screen.getByText("Page 1 of 2 · 9 items")).toBeTruthy();
        fireEvent.touchStart(s, { touches: [{ clientX: 300 }] });
        fireEvent.touchEnd(s, { changedTouches: [{ clientX: 280 }] }); // too short
        expect(screen.getByText("Page 1 of 2 · 9 items")).toBeTruthy();
    });

    it("opens folders and goes back up", () => {
        setCard();
        renderApp("files");
        fireEvent.click(button(/^MODELS/));
        expect(h1()).toBe("MODELS");
        expect(rows()).toEqual(["gear_set.gcode", "tool_holder.gcode"]);
        fireEvent.click(byLabel("Up one folder"));
        expect(h1()).toBe("Print");
    });

    it("says when there is no card, while it reads, and when it is empty", () => {
        printer.sdInserted = false;
        renderApp("files");
        expect(screen.getByText("No SD card")).toBeTruthy();
        printer.sdInserted = null;
        nav("main");
        nav("files");
        expect(screen.getByText("Reading the SD card…")).toBeTruthy();
        setCard([]);
        nav("main");
        nav("files");
        expect(screen.getByText("No files on the SD card")).toBeTruthy();
    });

    it("reads the card again on Refresh", () => {
        setCard();
        renderApp("files");
        const list = vi.spyOn(printer, "listFiles");
        fireEvent.click(byLabel("Refresh"));
        expect(list).toHaveBeenCalledTimes(1);
    });

    it("opening a file selects it and asks to confirm", () => {
        setCard();
        renderApp("files");
        fireEvent.click(button(/^benchy/));
        settle();
        expect(route()).toBe("confirm");
        expect(printer.selectedFile).toMatchObject({ name: "benchy.gcode", path: "BENCHY~1.GCO" });
    });
});

describe("Confirm print", () => {
    const pick = (name: string) => (printer.selectedFile = cardFile(name));

    it("shows the file, its size and its name on the card", () => {
        setCard();
        pick("gear_set.gcode");
        renderApp("confirm");
        expect(h1()).toBe("Start print?");
        expect(screen.getByText("gear_set.gcode")).toBeTruthy();
        expect(screen.getByText("2.8 MB")).toBeTruthy();
        expect(screen.getByText("MODELS/GEARSE~1.GCO")).toBeTruthy();
    });

    it("toggles the finish sound and auto power off", () => {
        setCard();
        pick("benchy.gcode");
        renderApp("confirm");
        fireEvent.click(screen.getByRole("switch", { name: "Sound when finished" }));
        fireEvent.click(screen.getByRole("switch", { name: "Power off after cool-down" }));
        expect(printer.options).toMatchObject({ finishSound: false, autoOff: true });
    });

    it("starts the print with the file's 8.3 path", () => {
        setCard();
        pick("gear_set.gcode");
        renderApp("confirm");
        const sent = spySend();
        fireEvent.click(button("Start print"));
        settle();
        expect(sent().slice(0, 2)).toEqual(["M23 MODELS/GEARSE~1.GCO", "M24"]);
        expect(route()).toBe("printing");
        expect(printer.job!.file.name).toBe("gear_set.gcode");
    });

    it("deletes the file after confirmation", () => {
        setCard();
        pick("benchy.gcode");
        renderApp("confirm");
        const sent = spySend();
        fireEvent.click(byLabel("Delete file"));
        expect(screen.getByRole("alertdialog", { name: "Delete this file?" })).toBeTruthy();
        fireEvent.click(button("Cancel"));
        expect(sent()).toEqual([]);

        fireEvent.click(byLabel("Delete file"));
        confirmSheet();
        return Promise.resolve().then(() => {
            settle();
            expect(sent()).toEqual(["M30 BENCHY~1.GCO"]);
            expect(route()).toBe("files");
        });
    });

    it("is busy while another job runs, and says so with no file", () => {
        setCard();
        pick("benchy.gcode");
        printer.startPrint(cardFile("hinge_test.gcode"));
        renderApp("confirm");
        expect((button("Printer busy") as HTMLButtonElement).disabled).toBe(true);
        fireEvent.click(button("Schedule"));
        expect(screen.getByRole("status").textContent).toBe("Scheduled printing is not designed yet");

        update(() => (printer.selectedFile = null));
        nav("main");
        nav("confirm");
        expect(screen.getByText("No file selected")).toBeTruthy();
    });
});

describe("Printing", () => {
    it("offers to choose a file when nothing is printing", () => {
        renderApp("printing");
        expect(screen.getByText("No print running")).toBeTruthy();
        expect(document.querySelector('a[href="#/files"]')).toBeTruthy();
    });

    it("shows the printer's progress, the time so far and left, temperatures and rates", async () => {
        setCard();
        renderApp("printing");
        await connectPrinter();
        update(() => printer.startPrint(benchy()));
        expect(h1()).toBe("benchy.gcode");
        expect(screen.getByText("Starting…")).toBeTruthy();
        expect(figure("Remaining")).toBe("--"); // not enough progress yet
        tick(5);
        printerSays("SD printing byte 783360/1566720");
        tick(55);
        expect(screen.getByText("50")).toBeTruthy();
        expect(screen.getByText("765 KB of 1.5 MB")).toBeTruthy();
        expect(screen.getByText("00:01:00")).toBeTruthy();
        expect(figure("Remaining")).toBe("~1 m");
        expect(screen.getByText("of 200°")).toBeTruthy();
        expect(screen.getAllByText("100%")).toHaveLength(3);
        expect(document.querySelectorAll(".ring circle")[1].getAttribute("opacity")).toBe("1");
    });

    it("pauses with M25 and resumes with M24, counting time only while printing", () => {
        setCard();
        printer.startPrint(benchy());
        renderApp("printing");
        const sent = spySend();
        expect(document.querySelectorAll(".ring circle")[1].getAttribute("opacity")).toBe("0");
        fireEvent.click(button("Pause"));
        expect(screen.getByText("Paused")).toBeTruthy();
        tick(5);
        expect(printer.job!.elapsed).toBe(0);
        fireEvent.click(button("Resume"));
        expect(printer.job!.status).toBe("printing");
        expect(sent()).toEqual(["M25", "M24"]);
    });

    it("stops only after confirmation, then shows Finished", async () => {
        setCard();
        printer.startPrint(benchy());
        renderApp("printing");
        fireEvent.click(byLabel("Stop print"));
        fireEvent.click(button("Cancel"));
        await Promise.resolve();
        expect(printer.job).not.toBeNull();

        fireEvent.click(byLabel("Stop print"));
        confirmSheet();
        await Promise.resolve();
        settle();
        expect(route()).toBe("finished");
        expect(h1()).toBe("Print stopped");
    });

    it("links to tuning", () => {
        setCard();
        printer.startPrint(benchy());
        renderApp("printing");
        expect(byLabel("Tune").getAttribute("href")).toBe("#/tuning");
    });
});

describe("Tuning", () => {
    const value = (label: string) => byLabel(`Raise ${label}`).previousElementSibling!.textContent;

    it("steps every value live and respects the limits", () => {
        setCard();
        printer.startPrint(benchy());
        printer.job!.progress = 0.62;
        renderApp("tuning");
        expect(screen.getByText("Applies live · 62% done")).toBeTruthy();
        const sent = spySend();
        fireEvent.click(byLabel("Raise Print speed"));
        fireEvent.click(byLabel("Lower Flow"));
        fireEvent.click(byLabel("Lower Part fan"));
        fireEvent.click(byLabel("Raise Nozzle 1"));
        fireEvent.click(byLabel("Raise Bed"));
        fireEvent.click(byLabel("Raise Z offset"));
        expect(sent()).toEqual(["M220 S105", "M221 S99", "M106 S230", "M104 S205 T0", "M140 S65", "M290 Z0.02"]);
        expect(value("Print speed")).toBe("105%");
        expect(value("Z offset")).toBe("+0.02");
        expect((byLabel("Raise Part fan") as HTMLButtonElement).disabled).toBe(false);
        fireEvent.click(byLabel("Raise Part fan"));
        expect((byLabel("Raise Part fan") as HTMLButtonElement).disabled).toBe(true);
    });

    it("shows a negative Z offset without a plus sign", () => {
        renderApp("tuning");
        fireEvent.click(byLabel("Lower Z offset"));
        expect(value("Z offset")).toBe("-0.02");
        expect(screen.getByText("Applies live · no print running")).toBeTruthy();
    });

    it("Reset restores 100 % rates, zero offset and the start temperatures", () => {
        setCard();
        printer.startPrint(benchy());
        renderApp("tuning");
        fireEvent.click(byLabel("Raise Print speed"));
        fireEvent.click(byLabel("Raise Nozzle 1"));
        fireEvent.click(byLabel("Raise Z offset"));
        fireEvent.click(button("Reset"));
        expect(printer.rates).toEqual({ speed: 100, flow: 100, fan: 100 });
        expect(printer.zOffset).toBe(0);
        expect(printer.heaters.e0.target).toBe(200);
    });

    it("swaps filament and toggles auto-off and autosave", () => {
        renderApp("tuning");
        const sent = spySend();
        fireEvent.click(button(/^Swap filament/));
        expect(screen.getByRole("status").textContent).toBe("Filament change started (M600)");
        fireEvent.click(screen.getByRole("switch", { name: /^Auto-off/ }));
        fireEvent.click(screen.getByRole("switch", { name: /^Autosave/ }));
        expect(printer.options).toMatchObject({ autoOff: true, autosave: false });
        expect(sent()).toEqual(["M600", "M413 S0"]);
        expect(document.querySelector('a[href="#/console?back=tuning"]')).toBeTruthy();
    });
});

describe("Finished", () => {
    it("says so when there is no finished print", () => {
        renderApp("finished");
        expect(screen.getByText("No finished print yet")).toBeTruthy();
    });

    it("shows the totals when the printer says it is done", async () => {
        setCard();
        renderApp("main");
        await connectPrinter();
        update(() => printer.startPrint(benchy()));
        tick(5);
        printerSays("SD printing byte 1566000/1566720", "Done printing file");
        nav("finished");
        expect(h1()).toBe("Print finished");
        expect(screen.getByText("00:00:05")).toBeTruthy();
        expect(screen.getByText("100%")).toBeTruthy();
        expect(screen.getByText("1.5 MB")).toBeTruthy();
    });

    it("shows how far a stopped print got", () => {
        setCard();
        printer.startPrint(benchy());
        printer.job!.progress = 0.5;
        printer.stop();
        renderApp("finished");
        expect(h1()).toBe("Print stopped");
        expect(screen.getByText("Ran for")).toBeTruthy();
        expect(screen.getByText("50%")).toBeTruthy();
    });

    it("says it powers off after cool-down with auto-off, and cancels it", async () => {
        setCard();
        printer.setOption("autoOff", true);
        renderApp("main");
        await connectPrinter();
        update(() => printer.startPrint(benchy()));
        printerSays("Done printing file");
        nav("finished");
        expect(screen.getByText("Powering off")).toBeTruthy();
        expect(screen.getByText("Once the heaters are below 50°")).toBeTruthy();
        expect(screen.queryByRole("switch", { name: "Keep heaters on" })).toBeNull();
        fireEvent.click(button("Cancel"));
        expect(printer.powerOffPending).toBe(false);
        expect(screen.getByRole("switch", { name: "Keep heaters on" })).toBeTruthy();
    });

    it("Done turns heaters off unless Keep heaters on", () => {
        setCard();
        printer.startPrint(benchy());
        printer.stop();
        renderApp("finished");
        fireEvent.click(screen.getByRole("switch", { name: "Keep heaters on" }));
        fireEvent.click(button("Done"));
        settle();
        expect(route()).toBe("main");
        expect(printer.heaters.e0.target).toBe(200);

        nav("finished");
        fireEvent.click(button("Done"));
        expect(printer.heaters.e0.target).toBe(0);
    });

    it("prints again", () => {
        setCard();
        printer.startPrint(benchy());
        printer.stop();
        renderApp("finished");
        fireEvent.click(button("Print again"));
        settle();
        expect(route()).toBe("printing");
        expect(printer.job!.file.name).toBe("benchy.gcode");
    });

    it("deletes the file after confirmation", async () => {
        setCard();
        printer.startPrint(benchy());
        printer.stop();
        renderApp("finished");
        fireEvent.click(button("Delete file"));
        confirmSheet();
        await Promise.resolve();
        settle();
        expect(route()).toBe("main");
        expect(printer.files!.map((f) => f.name)).not.toContain("benchy.gcode");
    });
});

describe("Recovery", () => {
    it("explains power-loss recovery and says whether it is on", () => {
        renderApp("recovery");
        expect(screen.getByText("After a power loss")).toBeTruthy();
        expect(screen.getByText(/Power-loss recovery is on/)).toBeTruthy();
        update(() => printer.setAutosave(false));
        expect(screen.getByText(/Power-loss recovery is off/)).toBeTruthy();
    });

    it("resumes with M1000 and asks the printer which file", () => {
        renderApp("recovery");
        const sent = spySend();
        fireEvent.click(button("Resume print"));
        settle();
        expect(sent()).toEqual(["M1000"]);
        expect(route()).toBe("printing");
        expect(printer.job!.file.name).toBe("Resumed print");
    });

    it("discards with M1000 C after confirmation", async () => {
        renderApp("recovery");
        const sent = spySend();
        fireEvent.click(button("Discard"));
        confirmSheet();
        await Promise.resolve();
        settle();
        expect(sent()).toEqual(["M1000 C"]);
        expect(route()).toBe("main");
    });

    it("cannot resume while printing", () => {
        setCard();
        printer.startPrint(benchy());
        renderApp("recovery?back=files");
        expect((button("Resume print") as HTMLButtonElement).disabled).toBe(true);
        expect(byLabel("Back").getAttribute("href")).toBe("#/files");
    });
});
