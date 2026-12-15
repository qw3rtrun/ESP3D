/* ESP files: browse, delete, new folder, upload, errors. */
import { fireEvent, screen } from "@testing-library/preact";
import { describe, expect, it, vi } from "vitest";
import { AuthError } from "../../src/core/espauth";
import { espFs } from "../../src/core/espfs";
import { button, byLabel, flush, h1, renderApp } from "../helpers";

const rows = () => [...document.querySelectorAll(".file-row .ellipsis:first-child")].map((e) => e.textContent);
const toastText = () => screen.getByRole("status").textContent;

async function open(route = "espfiles") {
    renderApp(route);
    await flush();
}

describe("ESP files", () => {
    it("lists the flash root, folders first, with usage", async () => {
        renderApp("espfiles");
        expect(screen.getByText("Loading…")).toBeTruthy();
        await flush();
        expect(h1()).toBe("ESP files");
        expect(rows()).toEqual(["macros", "www", "favicon.ico", "index.html.gz", "preferences.json"]);
        expect(screen.getByText(/of 1.38 MB · 9%/)).toBeTruthy();
        expect(screen.getByText("Page 1 of 1 · 5 items")).toBeTruthy();
    });

    it("goes back to ESP3D settings from the root", async () => {
        await open("espfiles?back=esp");
        expect(byLabel("Back").getAttribute("href")).toBe("#/esp");
    });

    it("opens a folder and goes up again", async () => {
        await open();
        fireEvent.click(button(/^macros/));
        await flush();
        expect(h1()).toBe("macros");
        expect(screen.getByText("/macros")).toBeTruthy();
        expect(rows()).toEqual(["home_all.gco", "level_bed.gco"]);
        fireEvent.click(byLabel("Up one folder"));
        await flush();
        expect(h1()).toBe("ESP files");
    });

    it("links files to their URL on the board", async () => {
        await open();
        fireEvent.click(button(/^www/));
        await flush();
        const a = screen.getByText("logo.png").closest("a")!;
        expect(a.getAttribute("href")).toBe("/www/logo.png");
        expect(a.getAttribute("target")).toBe("_blank");
        expect(a.textContent).toContain("9.64 KB");
    });

    it("deletes a file after confirming", async () => {
        await open();
        fireEvent.click(byLabel("Delete favicon.ico"));
        expect(screen.getByRole("alertdialog", { name: "Delete favicon.ico?" })).toBeTruthy();
        fireEvent.click(button("Cancel"));
        await flush();
        expect(rows()).toContain("favicon.ico");

        fireEvent.click(byLabel("Delete favicon.ico"));
        fireEvent.click(button("Delete"));
        await flush();
        expect(rows()).not.toContain("favicon.ico");
        expect(toastText()).toBe("favicon.ico deleted");
    });

    it("deletes a folder", async () => {
        await open();
        fireEvent.click(byLabel("Delete macros"));
        expect(screen.getByText(/The folder and everything in it/)).toBeTruthy();
        fireEvent.click(button("Delete"));
        await flush();
        expect(rows()).not.toContain("macros");
    });

    it("creates a folder", async () => {
        await open();
        fireEvent.click(button(/New folder/));
        await flush();
        fireEvent.input(screen.getByRole("textbox", { name: "Folder name" }), { target: { value: "parts" } });
        fireEvent.click(button("Create"));
        await flush();
        expect(rows()).toContain("parts");
        expect(toastText()).toBe("parts created");

        fireEvent.click(button(/New folder/));
        await flush();
        fireEvent.input(screen.getByRole("textbox", { name: "Folder name" }), { target: { value: "parts" } });
        fireEvent.click(button("Create"));
        await flush();
        expect(toastText()).toBe("parts already exists!");
    });

    it("uploads files with progress", async () => {
        await open();
        const picker = byLabel("Files to upload") as HTMLInputElement;
        const click = vi.spyOn(picker, "click");
        fireEvent.click(button(/Upload/));
        expect(click).toHaveBeenCalled();

        Object.defineProperty(picker, "files", { value: [new File(["G28"], "home.gco")], configurable: true });
        fireEvent.change(picker);
        await flush(250);
        const bar = screen.getByRole("progressbar", { name: "Upload progress" });
        expect(bar.textContent).toContain("Uploading home.gco");
        expect(bar.getAttribute("aria-valuenow")).toBe("25");
        expect(screen.queryByRole("button", { name: /Upload/ })).toBeNull();
        await flush(750);
        expect(screen.queryByRole("progressbar")).toBeNull();
        expect(rows()).toContain("home.gco");
        expect(toastText()).toBe("Uploaded home.gco");
    });

    it("names the count when several files are uploaded", async () => {
        await open();
        const picker = byLabel("Files to upload") as HTMLInputElement;
        Object.defineProperty(picker, "files", { value: [new File(["a"], "a.gco"), new File(["b"], "b.gco")], configurable: true });
        fireEvent.change(picker);
        await flush();
        expect(screen.getByRole("progressbar").textContent).toContain("Uploading 2 files");
        await flush(1000);
        expect(toastText()).toBe("Uploaded 2 files");
    });

    it("shows an error when the board does not answer, and retries", async () => {
        const list = vi.spyOn(espFs, "list").mockRejectedValueOnce(new Error("The board answered 500"));
        await open();
        expect(screen.getByText("Cannot read the ESP files")).toBeTruthy();
        expect(screen.getByText("The board answered 500")).toBeTruthy();
        expect((button(/Upload/) as HTMLButtonElement).disabled).toBe(true);
        fireEvent.click(byLabel("Refresh"));
        await flush();
        expect(list).toHaveBeenCalledTimes(2);
        expect(rows()).toContain("www");
    });

    it("offers a login when the board refuses", async () => {
        vi.spyOn(espFs, "list").mockRejectedValue(new AuthError());
        await open("espfiles?back=esp");
        expect(screen.getByText("Log in to see the ESP files")).toBeTruthy();
        expect(screen.getByText("Log in").closest("a")!.getAttribute("href")).toBe("#/login?back=espfiles%3Fback%3Desp&as=user");
    });

    it("pages long folders", async () => {
        for (let i = 0; i < 4; i++) await espFs.mkdir("/", `dir${i}`);
        await open();
        expect(screen.getByText("Page 1 of 2 · 9 items")).toBeTruthy();
        fireEvent.click(byLabel("Next page"));
        expect(rows()).toEqual(["www", "favicon.ico", "index.html.gz", "preferences.json"]);
    });
});
