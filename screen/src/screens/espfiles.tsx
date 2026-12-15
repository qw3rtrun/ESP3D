/*
 * Files on the ESP3D board's flash (not the printer's SD card): browse
 * folders, upload, create folders, delete. The file manager of ../embedded.
 */
import { useEffect, useRef, useState } from "preact/hooks";
import { ask, backOf, confirm, link, loginLink, ScreenProps, toast } from "../core/app";
import { AuthError } from "../core/espauth";
import { EspFile, EspListing, espFs, isFolder, joinPath, parentPath, sortFiles } from "../core/espfs";
import { Icon } from "../core/icons";
import { Empty, Pager, ProgressBar } from "../core/ui";

const PER_PAGE = 5;

function Thumb({ folder }: { folder: boolean }) {
    return (
        <span
            class="file-thumb"
            style={`width:44px;height:44px;border-radius:13px;display:grid;place-items:center;flex:none;${
                folder ? "background:var(--orange-tint-2);color:var(--orange)" : "background:var(--surface-3);color:var(--blue)"
            }`}
        >
            <Icon name={folder ? "folder" : "note"} size={22} />
        </span>
    );
}

function Row({ f, path, onOpen, onDelete }: { f: EspFile; path: string; onOpen: () => void; onDelete: () => void }) {
    const folder = isFolder(f);
    const body = (
        <>
            <Thumb folder={folder} />
            <span class="col" style="flex:1;min-width:0;gap:3px">
                <span class="ellipsis" style="font-size:15px;font-weight:600">
                    {f.name}
                </span>
                <span class="cap ellipsis">{folder ? "Folder" : f.size}</span>
            </span>
            {folder && <Icon name="chevronRight" size={18} style="color:var(--muted)" />}
        </>
    );
    const main = "flex:1;min-width:0;height:100%;display:flex;align-items:center;gap:14px;text-align:left";
    return (
        <div class="file-row" style="padding:0 6px 0 14px;gap:6px">
            {folder ? (
                <button style={main} onClick={onOpen}>
                    {body}
                </button>
            ) : (
                // The board serves its flash files at their path.
                <a style={main} href={joinPath(path, f.name)} target="_blank" rel="noopener">
                    {body}
                </a>
            )}
            <button class="icon-btn" aria-label={`Delete ${f.name}`} style="background:transparent;color:var(--red)" onClick={onDelete}>
                <Icon name="trash" size={20} />
            </button>
        </div>
    );
}

function Usage({ l }: { l: EspListing }) {
    const pct = Number(l.occupation) || 0;
    return (
        <div class="card" style="gap:8px;padding:12px 14px">
            <div style="display:flex;justify-content:space-between;align-items:baseline">
                <span class="cap">Flash used</span>
                <span class="mono" style="font-size:13px">
                    {l.used} of {l.total} · {pct}%
                </span>
            </div>
            <ProgressBar pct={pct} color={pct >= 90 ? "var(--red)" : "var(--green)"} />
        </div>
    );
}

export function EspFilesScreen({ params }: ScreenProps) {
    const [path, setPath] = useState("/");
    const [listing, setListing] = useState<EspListing | null>(null);
    const [error, setError] = useState("");
    const [needLogin, setNeedLogin] = useState(false);
    const [page, setPage] = useState(0);
    const [upload, setUpload] = useState<{ label: string; pct: number } | null>(null);
    const picker = useRef<HTMLInputElement>(null);
    // Only the newest request may update the screen (fast taps across folders).
    const latest = useRef(0);

    const run = (request: Promise<EspListing>, done?: (l: EspListing) => void) => {
        const id = ++latest.current;
        return request.then(
            (l) => {
                if (id !== latest.current) return;
                setListing(l);
                setError("");
                setNeedLogin(false);
                if (l.status !== "ok") toast(l.status);
                else done?.(l);
            },
            (e: Error) => {
                if (id !== latest.current) return;
                setError(e.message);
                setNeedLogin(e instanceof AuthError);
            }
        );
    };

    useEffect(() => {
        run(espFs.list(path));
    }, [path]);

    const open = (p: string) => {
        setPath(p);
        setPage(0);
    };

    const remove = async (f: EspFile) => {
        const folder = isFolder(f);
        const ok = await confirm({
            title: `Delete ${f.name}?`,
            body: folder ? "The folder and everything in it are removed from the ESP." : "The file is removed from the ESP.",
            confirmLabel: "Delete",
            danger: true,
        });
        if (ok) run(espFs.remove(path, f.name, folder));
    };

    const newFolder = async () => {
        const name = await ask({ title: "New folder", placeholder: "Folder name", confirmLabel: "Create" });
        if (name) run(espFs.mkdir(path, name));
    };

    const send = (files: File[]) => {
        if (!files.length) return;
        const label = files.length === 1 ? files[0].name : `${files.length} files`;
        setUpload({ label, pct: 0 });
        run(
            espFs.upload(path, files, (pct) => setUpload({ label, pct })),
            () => toast(`Uploaded ${label}`)
        ).finally(() => setUpload(null));
    };

    const files = sortFiles(listing?.files ?? []);
    const pages = Math.max(1, Math.ceil(files.length / PER_PAGE));
    const p = Math.min(page, pages - 1);
    const atRoot = path === "/";

    let list;
    if (needLogin) {
        list = (
            <Empty icon="lock" title="Log in to see the ESP files">
                <a href={loginLink("user")} class="btn btn-blue" style="margin-top:12px;padding:0 24px">
                    <Icon name="lock" size={20} />
                    Log in
                </a>
            </Empty>
        );
    } else if (error) {
        list = (
            <Empty icon="info" title="Cannot read the ESP files">
                {error}
            </Empty>
        );
    } else if (!listing) {
        list = (
            <div class="fill card" style="align-items:center;justify-content:center;color:var(--muted);font-size:14px">
                Loading…
            </div>
        );
    } else if (!files.length) {
        list = <Empty icon="folder" title="This folder is empty" />;
    } else {
        list = (
            <div class="fill" style={`display:grid;grid-template-rows:repeat(${PER_PAGE},minmax(0,1fr));gap:8px`}>
                {files.slice(p * PER_PAGE, (p + 1) * PER_PAGE).map((f) => (
                    <Row key={f.name} f={f} path={path} onOpen={() => open(joinPath(path, f.name))} onDelete={() => remove(f)} />
                ))}
            </div>
        );
    }

    return (
        <div class="screen">
            <div class="hdr">
                {atRoot ? (
                    <a href={link(backOf(params, "esp"))} class="icon-btn" aria-label="Back">
                        <Icon name="back" size={22} />
                    </a>
                ) : (
                    <button class="icon-btn" aria-label="Up one folder" onClick={() => open(parentPath(path))}>
                        <Icon name="back" size={22} />
                    </button>
                )}
                <h1>{atRoot ? "ESP files" : path.split("/").pop()}</h1>
                <button class="icon-btn" aria-label="Refresh" onClick={() => run(espFs.list(path))}>
                    <Icon name="refresh" size={20} />
                </button>
            </div>

            <span class="mono cap ellipsis" style="padding:0 4px">
                {path}
            </span>

            {listing && <Usage l={listing} />}

            {list}

            <Pager page={p} pages={pages} count={files.length} onTurn={(d) => setPage(Math.max(0, Math.min(pages - 1, p + d)))} />

            {upload ? (
                <div class="card" style="gap:8px;padding:12px 14px" role="progressbar" aria-label="Upload progress" aria-valuenow={Math.round(upload.pct)}>
                    <div style="display:flex;justify-content:space-between;gap:12px">
                        <span class="ellipsis" style="font-size:14px">
                            Uploading {upload.label}
                        </span>
                        <span class="mono" style="font-size:13px">
                            {Math.round(upload.pct)}%
                        </span>
                    </div>
                    <ProgressBar pct={upload.pct} color="var(--blue)" />
                </div>
            ) : (
                <div class="row-2">
                    <button class="btn btn-secondary" disabled={!!error} onClick={newFolder}>
                        <Icon name="folder" size={20} />
                        New folder
                    </button>
                    <button class="btn btn-blue" disabled={!!error} onClick={() => picker.current?.click()}>
                        <Icon name="arrowUp" size={20} />
                        Upload
                    </button>
                </div>
            )}
            <input
                ref={picker}
                type="file"
                multiple
                hidden
                aria-label="Files to upload"
                onChange={(e) => {
                    const input = e.currentTarget;
                    send([...(input.files ?? [])]);
                    input.value = "";
                }}
            />
        </div>
    );
}
