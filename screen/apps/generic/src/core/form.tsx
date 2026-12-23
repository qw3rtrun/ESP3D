/*
 * A form over the board's settings ([ESP400]): each field names a setting by
 * its group and firmware name, the form renders it from its type (yes/no ->
 * switch, options -> select, password, number, text, IP) and writes the
 * changed ones with [ESP401] on Save. Settings that need a restart offer one.
 */
import { ComponentChildren, Fragment } from "preact";
import { useEffect, useState } from "preact/hooks";
import { confirm, go, loginLink, toast } from "./app";
import { board, HIDDEN_PASSWORD, invalid, Setting } from "./board";
import { AuthError } from "./espauth";
import { Icon } from "./icons";
import { Empty, Toggle } from "./ui";

export interface Field {
    group: string;
    name: string;
    label: string;
    hint?: string;
    /** shown only when this holds; get() reads the form's current values */
    when?: (get: (group: string, name: string) => string) => boolean;
}

export interface Section {
    title: string;
    fields: Field[];
    /** content under the section's fields, while any is shown; set() changes a field */
    extra?: (set: (group: string, name: string, value: string) => void) => ComponentChildren;
}

const isPassword = (s: Setting) => s.name.endsWith("pwd");
const isYesNo = (s: Setting) => s.options?.length === 2 && s.options.every((o) => o.label === "no" || o.label === "yes");

/** Loads the settings once per mount; says why when it cannot. */
export function useSettings(): { ready: boolean; problem: ComponentChildren | null } {
    useEffect(() => void board.loadSettings(), []);
    if (board.settings) return { ready: true, problem: null };
    if (board.error === "login") {
        return {
            ready: false,
            problem: (
                <Empty icon="lock" title="Admin only">
                    <a href={loginLink("admin")} class="text-btn">
                        Log in as admin
                    </a>
                </Empty>
            ),
        };
    }
    return {
        ready: false,
        problem: board.error ? (
            <Empty icon="info" title="Cannot read the settings">
                {board.error}
            </Empty>
        ) : (
            <Empty title="Loading…" />
        ),
    };
}

/** Asks to restart the board, then shows the restart screen. */
export async function offerRestart(body = "The new settings apply after a restart.") {
    const ok = await confirm({ title: "Restart the board now?", body, confirmLabel: "Restart" });
    if (!ok) return;
    try {
        await board.restart();
        go("restart");
    } catch (e) {
        toast((e as Error).message);
    }
}

function Input({ s, label, value, error, onInput }: { s: Setting; label: string; value: string; error: string; onInput: (v: string) => void }) {
    if (s.options && !isYesNo(s)) {
        return (
            <select class="field" aria-label={label} value={value} aria-invalid={!!error} onChange={(e) => onInput(e.currentTarget.value)}>
                {s.options.map((o) => (
                    <option key={o.value} value={o.value}>
                        {o.label}
                    </option>
                ))}
            </select>
        );
    }
    const password = isPassword(s);
    return (
        <input
            class="field"
            aria-label={label}
            // Preact types <input> by a literal type; this one is computed
            type={(password ? "password" : s.type === "I" || s.type === "B" ? "number" : "text") as "text"}
            inputMode={s.type === "A" ? ("decimal" as const) : undefined}
            value={value}
            placeholder={password ? "Unchanged" : undefined}
            aria-invalid={!!error}
            autocomplete={password ? "new-password" : "off"}
            autocapitalize="off"
            spellcheck={false}
            onInput={(e) => onInput(e.currentTarget.value)}
        />
    );
}

interface RowProps {
    f: Field;
    s: Setting;
    value: string;
    error: string;
    onInput: (v: string) => void;
}

function Row({ f, s, value, error, onInput }: RowProps) {
    const text = (
        <span class="col" style="flex:1;gap:1px;min-width:0">
            <span>{f.label}</span>
            {f.hint && <span class="micro">{f.hint}</span>}
            {error && (
                <span class="micro" role="alert" style="color:var(--red)">
                    {error}
                </span>
            )}
        </span>
    );
    if (isYesNo(s)) {
        return (
            <div class="list-row">
                {text}
                <Toggle size="sm" label={f.label} on={value === "1"} onClick={() => onInput(value === "1" ? "0" : "1")} />
            </div>
        );
    }
    return (
        <label class="list-row field-row">
            {text}
            <Input s={s} label={f.label} value={value} error={error} onInput={onInput} />
        </label>
    );
}

export function SettingsForm({ sections, intro }: { sections: Section[]; intro?: ComponentChildren }) {
    /** edits by setting id; passwords start empty (unchanged) */
    const [edits, setEdits] = useState<Record<number, string>>({});
    const [errors, setErrors] = useState<Record<number, string>>({});
    const [busy, setBusy] = useState(false);

    const find = (group: string, name: string) => board.setting(group, name);
    const current = (s: Setting) => (s.id in edits ? edits[s.id] : isPassword(s) ? "" : s.value);
    const get = (group: string, name: string) => {
        const s = find(group, name);
        return s ? current(s) : "";
    };
    const shown = (f: Field) => !!find(f.group, f.name) && (!f.when || f.when(get));
    const dirty = (s: Setting) => s.id in edits && (isPassword(s) ? edits[s.id] !== "" : edits[s.id] !== s.value);

    const fields = sections.flatMap((sec) => sec.fields.filter(shown));
    const changed = fields.map((f) => find(f.group, f.name)!).filter(dirty);

    const edit = (s: Setting, v: string) => {
        setEdits({ ...edits, [s.id]: v });
        setErrors({ ...errors, [s.id]: "" });
    };

    const setField = (group: string, name: string, v: string) => {
        const s = find(group, name);
        if (s) edit(s, v);
    };

    const save = async () => {
        const found: Record<number, string> = {};
        for (const s of changed) {
            const why = invalid(s, edits[s.id]);
            if (why) found[s.id] = why;
        }
        setErrors(found);
        if (Object.keys(found).length) return;
        setBusy(true);
        let restart = false;
        try {
            for (const s of changed) {
                if (isPassword(s) && edits[s.id] === HIDDEN_PASSWORD) continue;
                await board.write(s, edits[s.id]);
                restart ||= s.restart;
            }
            setEdits({});
            toast("Saved");
        } catch (e) {
            toast(e instanceof AuthError ? "Only admin can change settings" : (e as Error).message);
            return;
        } finally {
            setBusy(false);
        }
        if (restart) await offerRestart();
    };

    return (
        <>
            <div class="fill scroll-y" style="display:flex;flex-direction:column;gap:10px">
                {intro}
                {sections.map((sec) => {
                    const visible = sec.fields.filter(shown);
                    if (!visible.length) return null;
                    return (
                        <Fragment key={sec.title}>
                            <span class="group-title" style="margin-top:4px">
                                {sec.title}
                            </span>
                            <div class="list">
                                {visible.map((f) => {
                                    const s = find(f.group, f.name)!;
                                    return <Row key={s.id} f={f} s={s} value={current(s)} error={errors[s.id] ?? ""} onInput={(v) => edit(s, v)} />;
                                })}
                            </div>
                            {sec.extra?.(setField)}
                        </Fragment>
                    );
                })}
            </div>
            <div class="row-2">
                <button class="btn btn-secondary" disabled={busy || !changed.length} onClick={() => (setEdits({}), setErrors({}))}>
                    Undo
                </button>
                <button class="btn btn-blue" disabled={busy || !changed.length} onClick={save}>
                    <Icon name="save" size={20} />
                    Save{changed.length > 1 ? ` (${changed.length})` : ""}
                </button>
            </div>
        </>
    );
}
