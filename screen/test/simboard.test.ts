/* The simulated firmware (config/simboard.js) answers like core/commands/ESPxxx.cpp. */
import { describe, expect, it, vi } from "vitest";
import { newSimBoard } from "./mocks";

const json = (a: unknown) => JSON.parse(a as string);

describe("simulated commands", () => {
    it("shows and sets one setting, with labels", () => {
        const sim = newSimBoard();
        expect(sim.run("[ESP110]", "user")).toBe("WIFI-STA\n");
        expect(json(sim.run("[ESP110]json", "user"))).toEqual({ cmd: "110", status: "ok", data: "WIFI-STA" });
        expect(sim.run("[ESP110]WIFI-AP", "admin")).toBe("ok\n");
        expect(sim.value("network/network", "radio mode")).toBe("2");
        expect(sim.run("[ESP110]NONSENSE", "admin")).toBe("Invalid parameter\n");
        expect(sim.run("[ESP902]7E1", "admin")).toBe("ok\n");
        expect(sim.run("[ESP902]", "user")).toBe("7E1\n");
        expect(sim.run("[ESP903]SWAPPED", "admin")).toBe("ok\n");
        expect(sim.run("[ESP901]9600", "admin")).toBe("ok\n");
        expect(sim.run("[ESP901]", "user")).toBe("9600\n");
        expect(sim.run("[ESP100]My\\ Net", "admin")).toBe("ok\n");
        expect(sim.value("network/sta", "SSID")).toBe("My Net");
    });

    it("has the firmware's access levels", () => {
        const sim = newSimBoard();
        expect(sim.run("[ESP130]OFF", "user")).toMatchObject({ code: 401 });
        expect(sim.run("[ESP510]", "user")).toMatchObject({ code: 401 });
        expect(sim.run("[ESP510]", "admin")).toBe("3\n");
        expect(sim.run("[ESP555]secret", "user")).toBe("ok\n");
        expect(sim.accounts.user).toBe("secret");
        expect(sim.run("[ESP550]x", "user")).toMatchObject({ code: 401 });
    });

    it("never shows passwords", () => {
        const sim = newSimBoard();
        expect(sim.run("[ESP101]", "admin")).toBe("Password not displayable\n");
        expect(sim.run("[ESP106]NOPASSWORD", "admin")).toBe("ok\n");
        expect(sim.value("network/ap", "pwd")).toBe("");
    });

    it("shows and sets the static IP", () => {
        const sim = newSimBoard();
        expect(sim.run("[ESP103]IP=10.0.0.5 MSK=255.0.0.0", "admin")).toBe("ok\n");
        expect(json(sim.run("[ESP103]json", "user")).data).toMatchObject({ ip: "10.0.0.5", msk: "255.0.0.0" });
        expect(sim.run("[ESP103]IP=nope", "admin")).toBe("Invalid parameter\n");
    });

    it("closes the bridge's client", () => {
        const onClose = vi.fn();
        const sim = newSimBoard({ onClose });
        expect(sim.run("[ESP130]CLOSE", "admin")).toBe("ok\n");
        expect(onClose).toHaveBeenCalledWith("telnet");
    });

    it("turns the UART off and on", () => {
        const sim = newSimBoard();
        expect(sim.run("[ESP900]DISABLE", "admin")).toBe("ok\n");
        expect(sim.run("[ESP900]", "user")).toBe("DISABLED\n");
        expect(sim.uartOn).toBe(false);
    });

    it("resets, restarts, logs out", () => {
        const onRestart = vi.fn();
        const logout = vi.fn();
        const sim = newSimBoard({ onRestart });
        sim.run("[ESP112]other", "admin");
        expect(sim.run("[ESP444]RESET RESTART", "admin")).toBe("Reset done, Now restarting...\n");
        expect(sim.value("network/network", "hostname")).toBe("esp3d");
        expect(onRestart).toHaveBeenCalled();
        expect(sim.run("[ESP500]", "user")).toBe("user\n");
        expect(sim.run("[ESP500]LOGOUT", "user", { logout })).toBe("guest\n");
        expect(logout).toHaveBeenCalled();
    });

    it("marks the setup done", () => {
        const sim = newSimBoard({ firstStart: true });
        expect(json(sim.run("[ESP800]json", "user")).data.Setup).toBe("Enabled");
        expect(json(sim.run("[ESP800]setup=1 json", "user")).data.Setup).toBe("Disabled");
    });

    it("answers an unknown command like the firmware", () => {
        const sim = newSimBoard();
        expect(sim.run("[ESP999]", "admin")).toBe("Invalid Command: [ESP999]\n");
        expect(json(sim.run("[ESP999]json", "admin"))).toEqual({ cmd: "[ESP999]", status: "error", data: "Invalid Command" });
    });
});
