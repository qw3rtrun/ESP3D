import { currentRoute, go, ScreenComponent } from "./core/app";
import { Printer } from "./core/printer";
import { AboutScreen } from "./screens/about";
import { ConfirmScreen } from "./screens/confirm";
import { ConsoleScreen } from "./screens/console";
import { EspScreen } from "./screens/esp";
import { EspFilesScreen } from "./screens/espfiles";
import { EspTermScreen } from "./screens/espterm";
import { EspUpdateScreen } from "./screens/espupdate";
import { EndstopsScreen } from "./screens/endstops";
import { FilamentScreen } from "./screens/filament";
import { FilesScreen } from "./screens/files";
import { FinishedScreen } from "./screens/finished";
import { KeypadScreen } from "./screens/keypad";
import { LoginScreen } from "./screens/login";
import { LevelingScreen } from "./screens/leveling";
import { MainScreen } from "./screens/main";
import { MotionScreen } from "./screens/motion";
import { NetworkScreen } from "./screens/network";
import { PreheatScreen } from "./screens/preheat";
import { PrintingScreen } from "./screens/printing";
import { RecoveryScreen } from "./screens/recovery";
import { SettingsScreen } from "./screens/settings";
import { EepromScreen } from "./screens/eeprom";
import { ToolsScreen } from "./screens/tools";
import { TuningScreen } from "./screens/tuning";
import { needsPrinter } from "./core/ui";

/**
 * Online pages: about the printer, they open only while it is connected.
 * Offline pages: the screen and the ESP3D board, always available.
 */
export const ONLINE_ROUTES: Record<string, ScreenComponent> = {
    preheat: PreheatScreen,
    keypad: KeypadScreen,
    eeprom: EepromScreen,
    motion: MotionScreen,
    filament: FilamentScreen,
    files: FilesScreen,
    confirm: ConfirmScreen,
    printing: PrintingScreen,
    tuning: TuningScreen,
    finished: FinishedScreen,
    recovery: RecoveryScreen,
    tools: ToolsScreen,
    leveling: LevelingScreen,
    endstops: EndstopsScreen,
    console: ConsoleScreen,
};

export const OFFLINE_ROUTES: Record<string, ScreenComponent> = {
    main: MainScreen,
    esp: EspScreen,
    espfiles: EspFilesScreen,
    espterm: EspTermScreen,
    espupdate: EspUpdateScreen,
    network: NetworkScreen,
    settings: SettingsScreen,
    about: AboutScreen,
    login: LoginScreen,
};

/* Navigation map: design/ts35-mobile/DESIGN.md §7 */
export const routes: Record<string, ScreenComponent> = {
    ...OFFLINE_ROUTES,
    ...Object.fromEntries(Object.entries(ONLINE_ROUTES).map(([name, screen]) => [name, needsPrinter(screen)])),
};

export const HOME = "main";

/** When a print ends while its screens are open, show the result. */
export function watchJobEnd(printer: Printer): () => void {
    let hadJob = printer.job !== null;
    return printer.subscribe(() => {
        const hasJob = printer.job !== null;
        if (hadJob && !hasJob && ["printing", "tuning"].includes(currentRoute().name)) go("finished");
        hadJob = hasJob;
    });
}
