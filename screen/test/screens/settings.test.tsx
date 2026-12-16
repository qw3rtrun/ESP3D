/* The settings pages: UART, Wi-Fi, Ports, Security, and the form under them. */
import { fireEvent, screen } from "@testing-library/preact";
import { describe, expect, it } from "vitest";
import { button, byLabel, cmds, confirmSheet, flush, h1, renderApp, restartCount, route, settle, sim, toastText } from "../helpers";

const field = (label: string) => byLabel(label) as HTMLInputElement & HTMLSelectElement;
const set = (label: string, value: string) => {
    const el = field(label);
    el.value = value;
    fireEvent[el.tagName === "SELECT" ? "change" : "input"](el);
};
const save = async () => {
    fireEvent.click(button(/^Save/));
    await flush();
    await flush(); // the restart question comes after the writes
};
const writes = () => cmds().sent.filter((c) => c.startsWith("[ESP401]"));

describe("UART", () => {
    it("shows the current values as choices", async () => {
        renderApp("uart");
        await flush();
        expect(h1()).toBe("UART");
        expect(field("Baud rate").value).toBe("115200");
        expect(field("Framing").selectedOptions[0].textContent).toBe("8N1");
        expect(field("Pins").selectedOptions[0].textContent).toBe("TX GPIO1 RX GPIO3");
        expect((button(/^Save/) as HTMLButtonElement).disabled).toBe(true);
    });

    it("writes what changed, without a restart", async () => {
        renderApp("uart");
        await flush();
        set("Baud rate", "9600");
        set("Framing", "26");
        expect(button(/^Save/).textContent).toBe("Save (2)");
        await save();
        expect(writes()).toEqual(["[ESP401]P=24 T=I V=9600 json", "[ESP401]P=19 T=B V=26 json"]);
        expect(sim().value("uart/uart", "baud")).toBe("9600");
        expect(toastText()).toBe("Saved");
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("undoes the edits", async () => {
        renderApp("uart");
        await flush();
        set("Baud rate", "9600");
        fireEvent.click(button("Undo"));
        expect(field("Baud rate").value).toBe("115200");
    });

    it("tells a user that only admin can change settings", async () => {
        renderApp("uart");
        await flush();
        cmds().level = "user";
        set("Baud rate", "9600");
        await save();
        expect(toastText()).toBe("Only admin can change settings");
    });

    it("asks for an admin login when the settings cannot be read", async () => {
        cmds().level = "guest";
        renderApp("uart");
        await flush();
        expect(screen.getByText("Admin only")).toBeTruthy();
        expect(screen.getByText("Log in as admin").getAttribute("href")).toBe("#/login?back=uart&as=admin");
    });
});

describe("Wi-Fi", () => {
    it("shows the network to join in station mode, the static IP only when chosen", async () => {
        renderApp("wifi");
        await flush();
        expect(field("Network (SSID)").value).toBe("Workshop");
        expect(field("Password").value).toBe("");
        expect(field("Password").placeholder).toBe("Unchanged");
        expect(screen.queryByLabelText("Static IP")).toBeNull();
        expect(screen.queryByText("Access point")).toBeNull();
        set("IP address", "0");
        expect(field("Static IP").value).toBe("192.168.1.57");
    });

    it("shows the access point in AP and setup modes", async () => {
        renderApp("wifi");
        await flush();
        set("Mode", "2");
        expect(screen.queryByLabelText("Network (SSID)")).toBeNull();
        expect(field("Name (SSID)").value).toBe("ESP3D");
        set("Mode", "5");
        expect(field("Channel").value).toBe("11");
    });

    it("fills the SSID from a scan", async () => {
        renderApp("wifi");
        await flush();
        fireEvent.click(button("Scan for networks"));
        await flush();
        fireEvent.click(button(/Neighbour "5G"/));
        expect(field("Network (SSID)").value).toBe('Neighbour "5G"');
        set("Password", "letmein99");
        await save();
        expect(writes()).toEqual(['[ESP401]P=93 T=S V=Neighbour\\ "5G" json', "[ESP401]P=126 T=S V=letmein99 json"]);
        expect(sim().value("network/sta", "SSID")).toBe('Neighbour "5G"');
    });

    it("checks values before writing any", async () => {
        renderApp("wifi");
        await flush();
        set("Password", "short");
        set("IP address", "0");
        set("Static IP", "192.168.1");
        await save();
        expect(writes()).toEqual([]);
        expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual(["At least 8 characters", "Not an IP address"]);
    });

    it("offers a restart, then waits for the board", async () => {
        renderApp("wifi");
        await flush();
        set("Hostname", "bridge");
        await save();
        expect(screen.getByRole("alertdialog", { name: "Restart the board now?" })).toBeTruthy();
        await confirmSheet();
        settle();
        expect(restartCount()).toBe(1);
        expect(route()).toBe("restart");
        expect(screen.getByRole("status", { name: "Restarting" }).textContent).toContain("reloads in 40 s");
    });
});

describe("Ports", () => {
    it("hides a bridge's port while it is off", async () => {
        renderApp("ports");
        await flush();
        expect(screen.getAllByLabelText("Port").map((p) => (p as HTMLInputElement).value)).toEqual(["23", "8282"]);
        fireEvent.click(screen.getByRole("switch", { name: "Telnet" }));
        expect(screen.getAllByLabelText("Port").map((p) => (p as HTMLInputElement).value)).toEqual(["8282"]);
        await save();
        expect(writes()).toEqual(["[ESP401]P=15 T=B V=0 json"]);
    });

    it("refuses a port out of range", async () => {
        renderApp("ports");
        await flush();
        set("HTTP port", "0");
        await save();
        expect(screen.getByRole("alert").textContent).toBe("At least 1");
    });
});

describe("Security", () => {
    it("changes the admin password, which the firmware then asks for", async () => {
        renderApp("security");
        await flush();
        expect(screen.getByText("Account").closest("a")!.getAttribute("href")).toBe("#/login?back=security");
        set("Admin password", "n3w-pass");
        await save();
        expect(writes()).toEqual(["[ESP401]P=289 T=S V=n3w-pass json"]);
        expect(sim().accounts.admin).toBe("n3w-pass");
        await confirmSheet(); // restart
        expect(restartCount()).toBe(1);
    });
});
