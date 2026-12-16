/* The simulated firmware (config/simboard.js) answers like core/commands/ESPxxx.cpp. */
import { describe, expect, it, vi } from "vitest";
import { newSimBoard } from "./mocks";

const json = (a: unknown) => JSON.parse(a as string);
const data = (a: unknown) => json(a).data;

describe("simulated commands", () => {
    it("shows and sets one setting, with labels", () => {
        const sim = newSimBoard();
        expect(data(sim.run("[ESP110]", "user"))).toBe("WIFI-STA");
        expect(json(sim.run("[ESP110]", "user"))).toEqual({ cmd: "110", status: "ok", data: "WIFI-STA" });
        expect(sim.run("[ESP110]json", "user")).toBe(sim.run("[ESP110]", "user"));
        expect(data(sim.run("[ESP110]WIFI-AP", "admin"))).toBe("ok");
        expect(sim.value("network/network", "radio mode")).toBe("2");
        expect(data(sim.run("[ESP110]NONSENSE", "admin"))).toBe("Invalid parameter");
        expect(data(sim.run("[ESP902]7E1", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP902]", "user"))).toBe("7E1");
        expect(data(sim.run("[ESP903]SWAPPED", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP901]9600", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP901]", "user"))).toBe("9600");
        expect(data(sim.run("[ESP100]My\\ Net", "admin"))).toBe("ok");
        expect(sim.value("network/sta", "SSID")).toBe("My Net");
    });

    it("has the firmware's access levels", () => {
        const sim = newSimBoard();
        expect(sim.run("[ESP130]OFF", "user")).toMatchObject({ code: 401 });
        expect(sim.run("[ESP510]", "user")).toMatchObject({ code: 401 });
        expect(data(sim.run("[ESP510]", "admin"))).toBe("3");
        expect(data(sim.run("[ESP555]secret", "user"))).toBe("ok");
        expect(sim.accounts.user).toBe("secret");
        expect(sim.run("[ESP550]x", "user")).toMatchObject({ code: 401 });
    });

    it("never shows passwords", () => {
        const sim = newSimBoard();
        expect(data(sim.run("[ESP101]", "admin"))).toBe("Password not displayable");
        expect(data(sim.run("[ESP106]NOPASSWORD", "admin"))).toBe("ok");
        expect(sim.value("network/ap", "pwd")).toBe("");
    });

    it("shows and sets the static IP", () => {
        const sim = newSimBoard();
        expect(data(sim.run("[ESP103]IP=10.0.0.5 MSK=255.0.0.0", "admin"))).toBe("ok");
        expect(json(sim.run("[ESP103]", "user")).data).toMatchObject({ ip: "10.0.0.5", msk: "255.0.0.0" });
        expect(data(sim.run("[ESP103]IP=nope", "admin"))).toBe("Invalid parameter");
    });

    it("closes the bridge's client", () => {
        const onClose = vi.fn();
        const sim = newSimBoard({ onClose });
        expect(data(sim.run("[ESP130]CLOSE", "admin"))).toBe("ok");
        expect(onClose).toHaveBeenCalledWith("telnet");
    });

    it("turns the UART off and on", () => {
        const sim = newSimBoard();
        expect(data(sim.run("[ESP900]DISABLE", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP900]", "user"))).toBe("DISABLED");
        expect(sim.uartOn).toBe(false);
    });

    it("resets, restarts, logs out", () => {
        const onRestart = vi.fn();
        const logout = vi.fn();
        const sim = newSimBoard({ onRestart });
        sim.run("[ESP112]other", "admin");
        expect(data(sim.run("[ESP444]RESET RESTART", "admin"))).toBe("Reset done, Now restarting...");
        expect(sim.value("network/network", "hostname")).toBe("esp3d");
        expect(onRestart).toHaveBeenCalled();
        expect(data(sim.run("[ESP500]", "user"))).toBe("user");
        expect(data(sim.run("[ESP500]LOGOUT", "user", { logout }))).toBe("guest");
        expect(logout).toHaveBeenCalled();
    });

    it("marks the setup done", () => {
        const sim = newSimBoard({ firstStart: true });
        expect(json(sim.run("[ESP800]", "user")).data.Setup).toBe("Enabled");
        expect(json(sim.run("[ESP800]setup=1", "user")).data.Setup).toBe("Disabled");
    });

    it("answers an unknown command like the firmware", () => {
        const sim = newSimBoard();
        expect(json(sim.run("[ESP999]", "admin"))).toEqual({ cmd: "999", status: "error", data: "Invalid Command" });
    });
});
