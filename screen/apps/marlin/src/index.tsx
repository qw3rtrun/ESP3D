import { render } from "preact";
import "@generic/style.css";
import "./style.css";
import { App } from "@generic/core/app";
import { board } from "@generic/core/board";
import { printer } from "./core/printer";
import { HOME, routes, watchJobEnd } from "./routes";

watchJobEnd(printer);
// Starts in offline mode: the printer connects from Home's switch.
printer.attachLink();

render(<App routes={routes} home={HOME} models={[board, printer]} />, document.getElementById("app")!);
