/* App shell: links, router, toast, confirm and ask sheets, job-end redirect. */
import { act, cleanup, fireEvent, screen } from "@testing-library/preact";
import { describe, expect, it } from "vitest";
import { ask, backOf, confirm, currentRoute, go, link, toast } from "@generic/core/app";
import { FakeSocket } from "./mocks";
import { ONLINE_ROUTES, OFFLINE_ROUTES } from "../src/routes";
import { button, byLabel, cardFile, flush, h1, nav, printer, printerOnline, printerSays, renderApp, route, setCard, settle, tick, update } from "./helpers";

describe("links and routes", () => {
    it("builds hash links with query parameters", () => {
        expect(link("main")).toBe("#/main");
        expect(link("keypad", { h: "e0", back: "preheat" })).toBe("#/keypad?h=e0&back=preheat");
    });

    it("parses the current route", () => {
        location.hash = "#/keypad?h=bed";
        expect(currentRoute()).toEqual({ name: "keypad", query: "h=bed" });
        location.hash = "";
        expect(currentRoute()).toEqual({ name: "", query: "" });
    });

    it("backOf prefers ?back= over the default parent", () => {
        expect(backOf(new URLSearchParams("back=tuning"), "tools")).toBe("tuning");
        expect(backOf(new URLSearchParams(""), "tools")).toBe("tools");
    });

    it("go() sets the hash", () => {
        go("console", { back: "tuning" });
        expect(location.hash).toBe("#/console?back=tuning");
    });
});

describe("router", () => {
    it("shows the home screen for an unknown route", () => {
        renderApp("nope");
        expect(h1()).toBe("Ready to print");
    });

    it("switches screens on hash change and passes the query", () => {
        renderApp("main");
        nav("keypad?h=bed&back=preheat");
        expect(h1()).toBe("Bed target");
        expect(byHref("#/preheat")).toBeTruthy();
    });

    it("mounts a fresh screen (fresh state) for a new route", () => {
        renderApp("motion");
        fireEvent.click(screen.getByRole("radio", { name: "50 mm" }));
        expect(screen.getByRole("radio", { name: "50 mm" }).getAttribute("aria-checked")).toBe("true");
        nav("main");
        nav("motion");
        expect(screen.getByRole("radio", { name: "10 mm" }).getAttribute("aria-checked")).toBe("true");
    });

    it("re-renders when the printer model changes", async () => {
        renderApp("main");
        await printerOnline();
        update(() => printer.setTarget("e0", 210));
        expect(screen.getByText("→ 210°")).toBeTruthy();
    });
});

describe("toast", () => {
    it("shows a message for 2.4 s", () => {
        renderApp("main");
        act(() => toast("Hello"));
        expect(screen.getByRole("status").textContent).toBe("Hello");
        tick(2);
        expect(screen.queryByRole("status")).not.toBeNull();
        tick(1);
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("a new toast restarts the timer", () => {
        renderApp("main");
        act(() => toast("One"));
        tick(2);
        act(() => toast("Two"));
        tick(2);
        expect(screen.getByRole("status").textContent).toBe("Two");
    });
});

describe("ask sheet", () => {
    const open = () => {
        let result: Promise<string | null> = Promise.resolve(null);
        act(() => {
            result = ask({ title: "New folder", placeholder: "Folder name", confirmLabel: "Create" });
        });
        return result;
    };
    const field = () => screen.getByRole("textbox") as HTMLInputElement;

    it("resolves with the trimmed text", async () => {
        renderApp("main");
        const result = open();
        expect(field().placeholder).toBe("Folder name");
        const create = button("Create") as HTMLButtonElement;
        expect(create.disabled).toBe(true);
        fireEvent.input(field(), { target: { value: "  " } });
        expect(create.disabled).toBe(true);
        fireEvent.input(field(), { target: { value: " parts " } });
        expect((button("Create") as HTMLButtonElement).disabled).toBe(false);
        fireEvent.click(button("Create"));
        await expect(result).resolves.toBe("parts");
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("submits on Enter, but not when empty", async () => {
        renderApp("main");
        const result = open();
        fireEvent.keyDown(field(), { key: "Enter" });
        expect(screen.queryByRole("alertdialog")).not.toBeNull();
        fireEvent.input(field(), { target: { value: "gcodes" } });
        fireEvent.keyDown(field(), { key: "Enter" });
        await expect(result).resolves.toBe("gcodes");
    });

    it("resolves null on Cancel and starts empty next time", async () => {
        renderApp("main");
        const result = open();
        fireEvent.input(field(), { target: { value: "draft" } });
        fireEvent.click(button("Cancel"));
        await expect(result).resolves.toBeNull();
        open();
        expect(field().value).toBe("");
    });
});

describe("confirm sheet", () => {
    const open = () => {
        let result: Promise<boolean> = Promise.resolve(false);
        act(() => {
            result = confirm({ title: "Really?", body: "Details", confirmLabel: "Do it", danger: true });
        });
        return result;
    };

    it("resolves true on the confirm button", async () => {
        renderApp("main");
        const result = open();
        expect(screen.getByRole("alertdialog", { name: "Really?" })).toBeTruthy();
        expect(screen.getByText("Details")).toBeTruthy();
        fireEvent.click(button("Do it"));
        await expect(result).resolves.toBe(true);
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("resolves false on Cancel", async () => {
        renderApp("main");
        const result = open();
        fireEvent.click(button("Cancel"));
        await expect(result).resolves.toBe(false);
    });

    it("resolves false on a tap outside the sheet, not inside it", async () => {
        renderApp("main");
        const result = open();
        fireEvent.click(screen.getByText("Details"));
        expect(screen.queryByRole("alertdialog")).not.toBeNull();
        fireEvent.click(document.querySelector(".backdrop")!);
        await expect(result).resolves.toBe(false);
    });

    it("is cancelled by navigation", async () => {
        renderApp("main");
        const result = open();
        nav("tools");
        await expect(result).resolves.toBe(false);
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("a second dialog cancels the first", async () => {
        renderApp("main");
        const first = open();
        open();
        await expect(first).resolves.toBe(false);
        expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    });

    it("uses a neutral confirm button when not dangerous", () => {
        renderApp("main");
        act(() => {
            confirm({ title: "Restart?", confirmLabel: "Restart" });
        });
        expect(button("Restart").className).toContain("btn-green");
    });
});

describe("job end", () => {
    it("shows Finished when the print ends on the Printing screen", async () => {
        setCard();
        renderApp("main");
        await printerOnline();
        update(() => printer.startPrint(cardFile("hinge_test.gcode")));
        nav("printing");
        printerSays("Done printing file");
        settle();
        expect(route()).toBe("finished");
        expect(h1()).toBe("Print finished");
    });

    it("stays put when the print ends on another screen", async () => {
        setCard();
        renderApp("main");
        await printerOnline();
        update(() => printer.startPrint(cardFile("hinge_test.gcode")));
        nav("tools");
        printerSays("Done printing file");
        settle();
        expect(route()).toBe("tools");
    });
});

function byHref(href: string) {
    return document.querySelector(`a[href="${href}"]`);
}

describe("online and offline pages", () => {
    it("opens the printer pages only while the printer is connected", async () => {
        for (const r of Object.keys(ONLINE_ROUTES)) {
            renderApp(r, { offline: true });
            expect(h1()).toBe("Printer not connected");
            expect(screen.getByRole("region", { name: "Printer link" }).textContent).toContain("Offline mode");
            cleanup();
        }
    });

    it("always opens the screen and board pages", () => {
        for (const r of Object.keys(OFFLINE_ROUTES)) {
            renderApp(r, { offline: true });
            expect(screen.queryByText("Printer not connected")).toBeNull(); // restart has no heading
            cleanup();
        }
    });

    it("connects from a printer page and shows it once connected", async () => {
        renderApp("motion", { offline: true });
        expect(byLabel("Back").getAttribute("href")).toBe("#/main");
        fireEvent.click(button("Connect"));
        await flush();
        act(() => FakeSocket.last().accept());
        expect(h1()).toBe("Motion");
    });
});
