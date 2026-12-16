/* Home: board, UART and its client, network, tiles, login, refresh. */
import { screen } from "@testing-library/preact";
import { describe, expect, it } from "vitest";
import { STATUS_SECONDS } from "../../src/screens/main";
import { cmds, flush, h1, renderApp, setUartOwner } from "../helpers";

describe("Home", () => {
    it("shows the board, the UART and the network", async () => {
        renderApp();
        await flush();
        expect(h1()).toBe("esp3d");
        expect(screen.getByText("ESP3D bridge v3.0.0-minimal")).toBeTruthy();
        expect(screen.getByText("115200 baud")).toBeTruthy();
        expect(screen.getByText("8N1, TX GPIO1 RX GPIO3")).toBeTruthy();
        expect(screen.getByRole("status", { name: "UART client" }).textContent).toMatch(/^Free/);
        expect(screen.getByText("Workshop")).toBeTruthy();
        expect(screen.getByText("192.168.1.57")).toBeTruthy();
    });

    it("says who has the UART, refreshed every few seconds", async () => {
        renderApp();
        await flush();
        setUartOwner({ kind: "telnet", ip: "10.0.0.9" });
        await flush(STATUS_SECONDS * 1000);
        expect(screen.getByRole("status", { name: "UART client" }).textContent).toBe("In use by a telnet client (10.0.0.9)");
    });

    it("links every page", async () => {
        renderApp();
        await flush();
        const hrefs = [...document.querySelectorAll("a.tile")].map((a) => a.getAttribute("href"));
        expect(hrefs).toEqual(["serial", "uart", "wifi", "ports", "security", "espupdate", "espterm", "status"].map((r) => `#/${r}?back=main`));
    });

    it("asks for a login when the board refuses", async () => {
        cmds().level = "guest";
        renderApp();
        await flush();
        expect(screen.getByText("Log in to use the board")).toBeTruthy();
        expect(screen.getByText("Log in").getAttribute("href")).toBe("#/login?back=main&as=admin");
    });

    it("points to the setup on first start, until it is marked done", async () => {
        cmds().sim.setupDone = false;
        renderApp();
        await flush();
        expect(screen.getByRole("note").textContent).toContain("First start");
        screen.getByRole("button", { name: "Done" }).click();
        await flush();
        expect(cmds().sent).toContain("[ESP800]setup=1 json");
        expect(cmds().sim.setupDone).toBe(true);
        expect(screen.queryByRole("note")).toBeNull();
    });
});
