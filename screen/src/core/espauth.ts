/*
 * Login to the ESP3D board, through the firmware's `/login` endpoint
 * (http/handlers/handle-login.cpp), like the fallback page in ../embedded.
 *
 * The firmware knows two accounts, "admin" and "user". A login sets the
 * ESPSESSIONID cookie, which the browser then sends with every request.
 * Without AUTHENTICATION_FEATURE everyone is admin and no login is needed.
 */
import { useEffect, useReducer } from "preact/hooks";

export type Level = "guest" | "user" | "admin";
export type Account = "admin" | "user";

/** A request the board refused (HTTP 401): log in, or as admin. */
export class AuthError extends Error {
    constructor(message = "Log in to do this") {
        super(message);
        this.name = "AuthError";
    }
}

export interface Session {
    /** null until the board has answered */
    level: Level | null;
    /** false when the firmware has no authentication; null until known */
    required: boolean | null;
}

export interface EspAuth {
    /** Asks the board who we are. */
    check(): Promise<Session>;
    /** Resolves on success; throws AuthError on a wrong password. */
    login(account: Account, password: string): Promise<Session>;
    logout(): Promise<Session>;
}

interface LoginAnswer {
    status: string;
    authentication_lvl: Level;
}

export class HttpEspAuth implements EspAuth {
    constructor(private readonly endpoint = "/login") {}

    private async get(params: Record<string, string>): Promise<{ code: number; answer: LoginAnswer }> {
        const q = new URLSearchParams(params).toString();
        const res = await fetch(this.endpoint + (q ? "?" + q : ""));
        if (res.status !== 200 && res.status !== 401) throw new Error(`The board answered ${res.status}`);
        return { code: res.status, answer: (await res.json()) as LoginAnswer };
    }

    async check(): Promise<Session> {
        const { code, answer } = await this.get({});
        if (code === 401) return { level: "guest", required: true };
        // "Identified": logged in; "ok": no authentication in this firmware.
        return { level: answer.authentication_lvl, required: answer.status === "Identified" };
    }

    async login(account: Account, password: string): Promise<Session> {
        const { code } = await this.get({ USER: account, PASSWORD: password, SUBMIT: "yes" });
        if (code === 401) throw new AuthError("Wrong password");
        // The answer carries the level from before this login.
        return { level: account, required: true };
    }

    async logout(): Promise<Session> {
        await this.get({ DISCONNECT: "YES" }); // answers 401 "disconnected"
        return { level: "guest", required: true };
    }
}

export let espAuth: EspAuth = new HttpEspAuth();

/** Swap the client, e.g. for a mock in tests. */
export function setEspAuth(auth: EspAuth) {
    espAuth = auth;
}

// ------------------------------------------------------- shared session

export const session: Session = { level: null, required: null };
const listeners = new Set<() => void>();

export function setSession(s: Session) {
    Object.assign(session, s);
    listeners.forEach((fn) => fn());
}

/** Forget the session, e.g. between tests. */
export function resetSession() {
    setSession({ level: null, required: null });
}

/** Re-renders the component when the session changes; asks the board on mount. */
export function useSession(): Session {
    const [, bump] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
        const fn = () => bump(0);
        listeners.add(fn);
        espAuth.check().then(setSession, () => {});
        return () => void listeners.delete(fn);
    }, []);
    return session;
}

/** "admin", "user", "Not logged in", "No login needed", or "…" while unknown. */
export function sessionLabel(s: Session): string {
    if (s.required === false) return "No login needed";
    if (s.level === null) return "…";
    return s.level === "guest" ? "Not logged in" : s.level;
}
