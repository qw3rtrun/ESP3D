const path = require("path");
const fs = require("fs");
const chalk = require("chalk");

/*
 * Turns dist/<app>/index.html.gz into a C header, esp3d/src/modules/http/screens/<app>.h,
 * for every app built (or the apps named: node config/buildheader.js marlin).
 * Every header is committed; handlers/handle-root.cpp includes the one that
 * ESP_SCREEN (configuration.h) selects and serves it at /.
 */
const SCREEN_DIR = path.normalize(__dirname + "/..");
const HEADERS_DIR = path.normalize(SCREEN_DIR + "/../esp3d/src/modules/http/screens");
/** Every app with a page in apps/ */
const apps = () => fs.readdirSync(path.join(SCREEN_DIR, "apps")).filter((a) => fs.existsSync(path.join(SCREEN_DIR, "apps", a, "src", "index.html")));

const header = fs.readFileSync(path.join(__dirname, "header.txt"), "utf8");
const footer = fs.readFileSync(path.join(__dirname, "footer.txt"), "utf8");

/** The bytes as a C array, 16 a line. */
function cArray(data) {
    let out = "#define screen_html_gz_size  " + data.length + "\n";
    out += "const unsigned char screen_html_gz[" + data.length + "] PROGMEM = {\n   ";
    data.forEach((byte, index) => {
        out += " 0x" + byte.toString(16).padStart(2, "0");
        if (index < data.length - 1) out += index % 16 === 15 ? ",\n   " : ",";
    });
    return out + "\n};\n";
}

const names = process.argv.slice(2);
const wanted = names.length ? names : apps();
let failed = false;
for (const app of wanted) {
    const gz = path.join(SCREEN_DIR, "dist", app, "index.html.gz");
    if (!fs.existsSync(gz)) {
        console.log(chalk.red(`[error] dist/${app}/index.html.gz not found, run npm run pack:${app}`));
        failed = true;
        continue;
    }
    const data = new Uint8Array(fs.readFileSync(gz));
    const text = header.replaceAll("{{app}}", app) + cArray(data) + footer.replaceAll("{{app}}", app);
    fs.writeFileSync(path.join(SCREEN_DIR, "dist", app, "screen.h"), text);
    fs.mkdirSync(HEADERS_DIR, { recursive: true });
    const target = path.join(HEADERS_DIR, `${app}.h`);
    fs.writeFileSync(target, text);
    console.log(chalk.green(`[ok] ${app}: ${data.length} bytes -> ${path.relative(path.join(SCREEN_DIR, ".."), target)}`));
}
process.exit(failed ? 1 : 0);
