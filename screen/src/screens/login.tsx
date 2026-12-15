/*
 * Login to the ESP3D board: pick the account (admin or user), type the
 * password. When logged in, shows who and offers Log out. The login of ../embedded.
 * The printer link logs in with the same password; it has no cookie, so when
 * it asks (after a reload, say) the form shows again even if the board session
 * is still open.
 */
import { useRef, useState } from "preact/hooks";
import { backOf, go, ScreenProps, toast } from "../core/app";
import { Account, AuthError, espAuth, setSession, useSession } from "../core/espauth";
import { Icon } from "../core/icons";
import { link } from "../core/link";
import { Empty, Header, Seg } from "../core/ui";

const ROLE: Record<Account, string> = {
    admin: "Can update the firmware and change every setting",
    user: "Can print and use the files, not update or change settings",
};

export function LoginScreen({ params }: ScreenProps) {
    const s = useSession();
    const back = backOf(params, "esp");
    const [account, setAccount] = useState<Account>((params.get("as") as Account) === "user" ? "user" : "admin");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const field = useRef<HTMLInputElement>(null);

    const submit = async () => {
        const password = field.current?.value ?? "";
        if (!password || busy) return;
        setBusy(true);
        setError("");
        try {
            setSession(await espAuth.login(account, password));
            link.login(password); // the printer link logs in with it too
            toast(`Logged in as ${account}`);
            go(back);
        } catch (e) {
            setError(e instanceof AuthError ? "Wrong password" : (e as Error).message);
            if (field.current) field.current.value = "";
            field.current?.focus();
        } finally {
            setBusy(false);
        }
    };

    const logout = async () => {
        try {
            setSession(await espAuth.logout());
            link.logout();
            toast("Logged out");
        } catch (e) {
            toast((e as Error).message);
        }
    };

    let body;
    if (s.required === false) {
        body = (
            <Empty icon="lock" title="No login needed">
                This ESP3D is built without authentication: everyone is admin.
            </Empty>
        );
    } else if ((s.level === "admin" || s.level === "user") && link.state !== "login") {
        body = (
            <div class="fill" style="display:flex;flex-direction:column;gap:12px">
                <div style="background:rgba(52,199,123,.12);border:1px solid rgba(52,199,123,.35);border-radius:22px;padding:16px;display:flex;align-items:center;gap:12px">
                    <span class="fill-green" style="width:48px;height:48px;border-radius:14px;display:grid;place-items:center">
                        <Icon name="lock" size={24} />
                    </span>
                    <span class="col" style="gap:2px">
                        <span style="font-size:17px;font-weight:600">Logged in as {s.level}</span>
                        <span class="cap">{ROLE[s.level]}</span>
                    </span>
                </div>
                <div style="flex:1" />
                <button class="btn btn-secondary" onClick={logout}>
                    <Icon name="power" size={20} />
                    Log out
                </button>
            </div>
        );
    } else {
        body = (
            <div class="fill" style="display:flex;flex-direction:column;gap:12px">
                <span class="group-title">Account</span>
                <Seg
                    items={[
                        { value: "admin", label: "Admin" },
                        { value: "user", label: "User" },
                    ]}
                    value={account}
                    onPick={(v) => {
                        setAccount(v);
                        setError("");
                    }}
                    style="border-radius:14px;--seg-h:48px;--seg-fs:15px;--seg-r:11px"
                />
                <span class="cap" style="padding:0 4px">
                    {ROLE[account]}
                </span>
                {link.state === "login" && (
                    <span class="cap" role="note" style="padding:0 4px;color:var(--orange)">
                        The printer connection needs your password.
                    </span>
                )}

                <span class="group-title" style="margin-top:4px">
                    Password
                </span>
                <input
                    ref={field}
                    class="sheet-input"
                    type="password"
                    aria-label="Password"
                    placeholder={`Password of ${account}`}
                    onKeyDown={(e) => e.key === "Enter" && submit()}
                    autocomplete="current-password"
                    spellcheck={false}
                />
                {error && (
                    <span role="alert" style="color:var(--red);font-size:14px;padding:0 4px">
                        {error}
                    </span>
                )}
                <div style="flex:1" />
                <button class="btn btn-blue" disabled={busy} onClick={submit}>
                    <Icon name="lock" size={20} />
                    Log in
                </button>
            </div>
        );
    }

    return (
        <div class="screen">
            <Header title={(s.level === "admin" || s.level === "user") && link.state !== "login" ? "Account" : "Log in"} back={back} />
            {body}
        </div>
    );
}
