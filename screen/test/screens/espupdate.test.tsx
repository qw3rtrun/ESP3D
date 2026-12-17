/* Firmware update: pick a .bin, confirm, progress, restart countdown, errors. */
import { fireEvent, screen } from "@testing-library/preact";
import { describe, expect, it, vi } from "vitest";
import { AuthError } from "../../src/core/espauth";
import { espFirmware } from "../../src/core/espfw";
import { board } from "../../src/core/board";
import { button, byLabel, flush, h1, renderApp } from "../helpers";

const picker = () => byLabel("Firmware file") as HTMLInputElement;
const updateBtn = () => button(/^Update$/) as HTMLButtonElement;

function choose(file: File) {
    Object.defineProperty(picker(), "files", { value: [file], configurable: true });
    fireEvent.change(picker());
}

async function startUpdate(file = new File(["firmware"], "esp3d.bin")) {
    renderApp("espupdate?back=main");
    await flush();
    choose(file);
    fireEvent.click(updateBtn());
    fireEvent.click(screen.getByRole("alertdialog").querySelector(".btn-green")!);
    await flush();
}

describe("Firmware update", () => {
    it("shows the running version and how to update", async () => {
        renderApp("espupdate?back=main");
        await flush();
        expect(h1()).toBe("Firmware update");
        expect(screen.getByText("ESP3D v3.0.0-minimal")).toBeTruthy();
        expect(screen.getByText("Running on esp3d")).toBeTruthy();
        expect(screen.getByText("How to update")).toBeTruthy();
        expect(byLabel("Back").getAttribute("href")).toBe("#/main");
        expect(updateBtn().disabled).toBe(true);
    });

    it("opens the file picker for .bin and .bin.gz files", () => {
        renderApp("espupdate");
        const click = vi.spyOn(picker(), "click");
        fireEvent.click(button(/Choose file/));
        expect(click).toHaveBeenCalled();
        expect(picker().accept).toBe(".bin,.gz");
    });

    it("refuses a file that is not a .bin or .bin.gz", () => {
        renderApp("espupdate");
        choose(new File(["x"], "notes.txt"));
        expect(document.querySelector(".toast")!.textContent).toBe("Choose a .bin or .bin.gz firmware file");
        expect(updateBtn().disabled).toBe(true);
    });

    it("shows the chosen file and asks before updating", async () => {
        const update = vi.spyOn(espFirmware, "update");
        renderApp("espupdate");
        await flush();
        choose(new File(["firmware"], "ESP3D.BIN.GZ"));
        expect(screen.getByText("ESP3D.BIN.GZ")).toBeTruthy();
        expect(screen.getByText("8 B")).toBeTruthy();
        expect(button(/Change file/)).toBeTruthy();
        fireEvent.click(updateBtn());
        expect(screen.getByRole("alertdialog", { name: "Update the ESP firmware?" }).textContent).toContain("ESP3D.BIN.GZ replaces ESP3D v3.0.0-minimal");
        fireEvent.click(button("Cancel"));
        await flush();
        expect(update).not.toHaveBeenCalled();
    });

    it("sends the file with progress, then counts down and reloads", async () => {
        const reload = vi.spyOn(espFirmware, "reload").mockImplementation(() => {});
        await startUpdate();
        await flush(300);
        const bar = screen.getByRole("progressbar", { name: "Update progress" });
        expect(bar.getAttribute("aria-valuenow")).toBe("10");
        expect(screen.queryByLabelText("Back")).toBeNull(); // no leaving mid-update
        expect(screen.queryByRole("button", { name: /^Update$/ })).toBeNull();

        await flush(2700);
        expect(screen.getByRole("status", { name: "Restarting" }).textContent).toContain("This page reloads in 40 s");
        await flush(1000);
        expect(screen.getByText("This page reloads in 39 s")).toBeTruthy();
        // One render per second: each tick schedules the next.
        for (let i = 0; i < 38; i++) await flush(1000);
        expect(screen.getByText("This page reloads in 1 s")).toBeTruthy();
        expect(reload).not.toHaveBeenCalled();
        await flush(1000);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("reloads at once on Reload now", async () => {
        const reload = vi.spyOn(espFirmware, "reload").mockImplementation(() => {});
        await startUpdate();
        await flush(3000);
        fireEvent.click(button(/Reload now/));
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("shows the firmware's error and lets the user retry", async () => {
        await startUpdate(new File([], "broken.bin"));
        await flush(3000);
        expect(screen.getByRole("alert").textContent).toBe("Update failed: error");
        expect(screen.getByText("broken.bin")).toBeTruthy();
        expect(updateBtn().disabled).toBe(false);
        expect(byLabel("Back")).toBeTruthy();
    });

    it("shows a refused upload", async () => {
        vi.spyOn(espFirmware, "update").mockRejectedValue(new Error("Not allowed: log in as admin"));
        await startUpdate();
        expect(screen.getByRole("alert").textContent).toBe("Not allowed: log in as admin");
    });

    it("offers an admin login when the board refuses", async () => {
        vi.spyOn(espFirmware, "update").mockRejectedValue(new AuthError());
        await startUpdate();
        expect(screen.getByRole("alert").textContent).toBe("Only admin can update the firmware");
        expect(screen.getByText("Log in as admin").closest("a")!.getAttribute("href")).toBe("#/login?back=espupdate%3Fback%3Dmain&as=admin");
    });

    it("explains when web update is off", async () => {
        vi.spyOn(board, "loadInfo").mockResolvedValue();
        board.info = { ...board.info, version: "3.0.0", webUpdate: false };
        renderApp("espupdate");
        await flush();
        expect(screen.getByText("No room for an update")).toBeTruthy();
        expect(screen.queryByLabelText("Firmware file")).toBeNull();
    });
});
