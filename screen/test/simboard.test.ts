/* The simulated firmware (config/simboard.js) answers like core/commands/ESPxxx.cpp. */
import { describe, expect, it, vi } from "vitest";
import { newSimBoard } from "../apps/generic/test/mocks";
// @ts-expect-error: CommonJS module without type declarations
import { cleanParam, getParam, hasTag } from "../config/simboard.js";

const json = (a: unknown) => JSON.parse(a as string);
const data = (a: unknown) => json(a).data;

describe("parameters, like esp3d_commands.cpp", () => {
    it("reads a value up to an unescaped blank, a label at the start of a word", () => {
        expect(getParam("IP=10.0.0.5 MSK=255.0.0.0\n", "MSK=")).toEqual({ value: "255.0.0.0", found: true });
        expect(getParam("V=my\\ box\n", "V=").value).toBe("my box");
        expect(getParam("V=a\\\\b\n", "V=").value).toBe("a\\b");
        expect(getParam("XIP=1 IP=2\n", "IP=").value).toBe("2");
        expect(getParam("V=\n", "V=")).toEqual({ value: "", found: true });
        expect(getParam("P=1\n", "V=")).toEqual({ value: "", found: false });
    });

    it("finds a tag alone or as tag=yes", () => {
        expect(hasTag("OFF CLOSE\n", "CLOSE")).toBe(true);
        expect(hasTag("CLOSE=yes\n", "CLOSE")).toBe(true);
        expect(hasTag("CLOSED\n", "CLOSE")).toBe(false);
        expect(hasTag("close\n", "CLOSE")).toBe(false);
        expect(hasTag("abcdNOPASSWORD\n", "NOPASSWORD")).toBe(false);
    });

    it("takes the first word as the clean parameter, without json", () => {
        expect(cleanParam("json WIFI-AP\n")).toBe("WIFI-AP");
        expect(cleanParam("My\\ Net more\n")).toBe("My Net");
        expect(cleanParam("\n")).toBe("");
    });
});

describe("simulated commands", () => {
    it("shows and sets one setting, with labels", () => {
        const sim = newSimBoard();
        expect(sim.run("[ESP110]", "user")).toBe('{"cmd":"110","status":"ok","data":"WIFI-STA"}\n');
        expect(sim.run("[ESP110]json", "user")).toBe(sim.run("[ESP110]", "user"));
        expect(data(sim.run("[ESP110]wifi-ap", "admin"))).toBe("ok");
        expect(sim.value("network/network", "radio mode")).toBe("2");
        expect(data(sim.run("[ESP110]NONSENSE", "admin"))).toBe("Invalid parameter");
        expect(data(sim.run("[ESP902]7e1", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP902]", "user"))).toBe("7E1");
        expect(data(sim.run("[ESP903]SWAPPED", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP901]9600", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP901]9601", "admin"))).toBe("Invalid parameter");
        expect(data(sim.run("[ESP901]", "user"))).toBe("9600");
        expect(data(sim.run("[ESP100]My\\ Net", "admin"))).toBe("ok");
        expect(sim.value("network/sta", "SSID")).toBe("My Net");
    });

    it("takes some values in capitals only, like the firmware", () => {
        const sim = newSimBoard();
        expect(data(sim.run("[ESP102]dhcp", "admin"))).toBe("Invalid parameter");
        expect(data(sim.run("[ESP102]STATIC", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP102]", "user"))).toBe("STATIC");
        expect(data(sim.run("[ESP114]off", "admin"))).toBe("Invalid parameter");
        expect(data(sim.run("[ESP120]OFF", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP120]", "user"))).toBe("OFF");
    });

    it("checks values like ESP3DSettings::isValid*", () => {
        const sim = newSimBoard();
        expect(data(sim.run("[ESP112]my\\ box", "admin"))).toBe("Invalid parameter");
        expect(data(sim.run("[ESP112]my-box", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP106]short", "admin"))).toBe("Invalid parameter");
        expect(data(sim.run("[ESP107]10.0.0.256", "admin"))).toBe("Invalid parameter");
        expect(data(sim.run("[ESP107]010.0.0.1", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP107]", "user"))).toBe("10.0.0.1");
        expect(data(sim.run("[ESP108]15", "admin"))).toBe("Invalid parameter");
        expect(data(sim.run("[ESP131]0", "admin"))).toBe("Invalid parameter");
        expect(data(sim.run("[ESP510]256", "admin"))).toBe("Invalid timeout");
        expect(data(sim.run("[ESP510]30", "admin"))).toBe("ok");
    });

    it("has the firmware's access levels", () => {
        const sim = newSimBoard();
        const refused = { code: 401, text: '{"cmd":"130","status":"error","data":"Wrong authentication level"}\n' };
        expect(sim.run("[ESP130]OFF", "user")).toEqual(refused);
        expect(sim.run("[ESP101]", "user")).toMatchObject({ code: 401 });
        expect(data(sim.run("[ESP106]", "user"))).toBe("Password not displayable");
        expect(sim.run("[ESP510]", "user")).toMatchObject({ code: 401 });
        expect(data(sim.run("[ESP510]", "admin"))).toBe("3");
        expect(data(sim.run("[ESP115]", "user"))).toBe("ON");
        expect(sim.run("[ESP115]ON", "user")).toMatchObject({ code: 401 });
        expect(sim.run("[ESP550]x", "user")).toMatchObject({ code: 401 });
        expect(sim.run("[ESP420]", "guest")).toMatchObject({ code: 401 });
    });

    it("changes the login passwords at once", () => {
        const sim = newSimBoard();
        expect(data(sim.run("[ESP555]sec\\ ret", "user"))).toBe("Invalid parameter");
        expect(data(sim.run("[ESP555]sec\\\\ret", "user"))).toBe("ok");
        expect(sim.accounts.user).toBe("sec\\ret");
        expect(data(sim.run("[ESP550]boss", "admin"))).toBe("ok");
        expect(sim.accounts.admin).toBe("boss");
        expect(data(sim.run("[ESP401]P=289 T=S V=chief", "admin"))).toBe("289");
        expect(sim.accounts.admin).toBe("chief");
        sim.run("[ESP444]RESET", "admin");
        expect(sim.accounts).toEqual({ admin: "admin", user: "user" });
    });

    it("never shows a password", () => {
        const sim = newSimBoard();
        expect(data(sim.run("[ESP101]", "admin"))).toBe("Password not displayable");
        expect(data(sim.run("[ESP550]", "admin"))).toBe("Password not displayable");
        expect(data(sim.run("[ESP555]", "user"))).toBe("Password not displayable");
        expect(data(sim.run("[ESP106]NOPASSWORD", "admin"))).toBe("ok");
        expect(sim.value("network/ap", "pwd")).toBe("");
        expect(json(sim.run("[ESP400]", "user")).data.find((s: { P: string }) => s.P === "126").V).toBe("********");
    });

    it("shows and sets the static IP, each valid value written", () => {
        const sim = newSimBoard();
        expect(data(sim.run("[ESP103]IP=10.0.0.5 MSK=255.0.0.0", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP103]", "user"))).toMatchObject({ ip: "10.0.0.5", msk: "255.0.0.0" });
        expect(data(sim.run("[ESP103]IP=nope GW=10.0.0.1", "admin"))).toBe("Invalid parameter");
        expect(sim.value("network/sta", "gw")).toBe("10.0.0.1");
        expect(data(sim.run("[ESP103]X=1", "admin"))).toBe("Invalid parameter");
    });

    it("writes with [ESP401] and answers the position, or an error object", () => {
        const sim = newSimBoard();
        expect(sim.run("[ESP401]P=24 T=I V=9600", "admin")).toBe('{"cmd":"401","status":"ok","data":"24"}\n');
        expect(sim.value("uart/uart", "baud")).toBe("9600");
        expect(data(sim.run("[ESP401]P=24 T=I V=9601", "admin"))).toEqual({ error: "Invalid value for T", position: "24" });
        expect(data(sim.run("[ESP401]P=24 T=B V=1", "admin"))).toEqual({ error: "Invalid value for T", position: "24" });
        expect(data(sim.run("[ESP401]T=I V=1", "admin"))).toEqual({ error: "Invalid parameter P" });
        expect(data(sim.run("[ESP401]P=24 V=1", "admin"))).toEqual({ error: "Invalid parameter T", position: "24" });
        expect(data(sim.run("[ESP401]P=224 T=S V=", "admin"))).toBe("224");
        expect(sim.value("network/ap", "pwd")).toBe("");
        // a byte is cast: 300 is 44
        expect(data(sim.run("[ESP401]P=17 T=B V=300", "admin"))).toBe("17");
        expect(sim.value("security/security", "session timeout")).toBe("44");
        expect(sim.run("[ESP401]P=24 T=I V=9600", "user")).toMatchObject({ code: 401 });
    });

    it("turns the bridges off at the restart, and closes their client at once", () => {
        const onClose = vi.fn();
        const sim = newSimBoard({ onClose });
        expect(data(sim.run("[ESP130]OFF CLOSE", "admin"))).toBe("ok");
        expect(onClose).toHaveBeenCalledWith("telnet");
        expect(data(sim.run("[ESP130]", "user"))).toBe("OFF");
        expect(json(sim.run("[ESP800]", "user")).data.TelnetPort).toBe(String(sim.running.telnet));
        expect(sim.running.telnet).not.toBe(0);
        sim.boot();
        expect(json(sim.run("[ESP800]", "user")).data.TelnetPort).toBe("0");
        expect(data(sim.run("[ESP160]close", "admin"))).toBe("Invalid parameter");
    });

    it("runs a new Wi-Fi mode at once, and turns the network off and on", () => {
        const onNetwork = vi.fn();
        const sim = newSimBoard();
        sim.onNetwork = onNetwork;
        expect(data(sim.run("[ESP110]WIFI-AP", "admin"))).toBe("ok");
        expect(json(sim.run("[ESP800]", "user")).data.WiFiMode).toBe("AP");
        expect(data(sim.run("[ESP115]OFF", "admin"))).toBe("ok");
        expect(json(sim.run("[ESP800]", "user")).data).toMatchObject({ TelnetPort: "0", WebSocketPort: "0" });
        expect(json(sim.run("[ESP800]", "user")).data.WiFiMode).toBeUndefined();
        expect(data(sim.run("[ESP410]", "user"))).toBe("WiFi not enabled");
        expect(data(sim.run("[ESP111]", "user"))).toBe("0.0.0.0");
        expect(data(sim.run("[ESP115]ON", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP111]", "user"))).toBe("192.168.0.1");
        expect(onNetwork).toHaveBeenCalledTimes(3);
    });

    it("turns the UART off and on", () => {
        const sim = newSimBoard();
        expect(data(sim.run("[ESP900]DISABLE", "admin"))).toBe("ok");
        expect(data(sim.run("[ESP900]", "user"))).toBe("DISABLED");
        expect(sim.uartOn).toBe(false);
        expect(json(sim.run("[ESP420]", "user")).data.find((i: { id: string }) => i.id === "UART").value).toBe("OFF");
        expect(data(sim.run("[ESP900]disable", "admin"))).toBe("Invalid parameters");
    });

    it("lists the status like the firmware", () => {
        const sim = newSimBoard();
        const ids = json(sim.run("[ESP420]", "user")).data.map((i: { id: string }) => i.id);
        expect(ids.slice(0, 7)).toEqual(["chip id", "CPU Freq", "free mem", "FW arch", "SDK", "Arduino", "log"]);
        expect(ids.slice(-4)).toEqual(["ap", "mac", "authentication", "FW ver"]);
    });

    it("resets, restarts, logs out", () => {
        const onRestart = vi.fn();
        const logout = vi.fn();
        const sim = newSimBoard({ onRestart });
        sim.run("[ESP112]other", "admin");
        expect(data(sim.run("[ESP444]RESET RESTART", "admin"))).toBe("Reset done, Now restarting...");
        expect(sim.value("network/network", "hostname")).toBe("esp3d");
        expect(sim.setupDone).toBe(false);
        expect(onRestart).toHaveBeenCalled();
        expect(data(sim.run("[ESP444]", "admin"))).toBe("Invalid parameters");
        expect(data(sim.run("[ESP500]", "user"))).toBe("user");
        expect(data(sim.run("[ESP500]logout", "user", { logout }))).toBe("guest");
        expect(logout).toHaveBeenCalled();
    });

    it("marks the setup done", () => {
        const sim = newSimBoard({ firstStart: true });
        expect(json(sim.run("[ESP800]", "user")).data.Setup).toBe("Enabled");
        expect(json(sim.run("[ESP800]setup=1", "user")).data.Setup).toBe("Disabled");
        expect(json(sim.run("[ESP800]setup=", "user")).data.Setup).toBe("Disabled");
        expect(data(sim.run("[ESP401]P=18 T=B V=0", "admin"))).toBe("18");
        expect(sim.setupDone).toBe(false);
    });

    it("helps with one command or all", () => {
        const sim = newSimBoard();
        expect(data(sim.run("[ESP]", "user"))[0]).toEqual({ id: "0", help: "[ESP] (id) - display this help" });
        expect(data(sim.run("[ESP]903", "user")).id).toBe("903");
        expect(data(sim.run("[ESP]999", "user"))).toBe("This command is not supported: 999");
    });

    it("parses the command like handle-command.cpp and process()", () => {
        const sim = newSimBoard();
        expect(sim.run(" [ESP800]", "user")).toBeNull();
        expect(sim.run("G28", "user")).toBeNull();
        expect(sim.run("[ESP12345]", "user")).toBeNull();
        expect(sim.run("[ESP999]", "admin")).toBe('{"cmd":"999","status":"error","data":"Invalid Command"}\n');
    });

    it("escapes a text in the answer, even one that looks like an object", () => {
        const sim = newSimBoard();
        sim.run('[ESP100]{a"b\\\\', "admin");
        expect(sim.run("[ESP100]", "user")).toBe('{"cmd":"100","status":"ok","data":"{a\\"b\\\\"}\n');
        expect(data(sim.run("[ESP100]", "user"))).toBe('{a"b\\');
        expect(data(sim.run('[ESP401]P="x T=S V=1', "admin"))).toEqual({ error: "Invalid value for T", position: '"x' });
    });
});
