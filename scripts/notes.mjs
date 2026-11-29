// Печатает заметки к релизу из ui/changelog.js для версии из ui/version.js
import { readFileSync } from "node:fs";
const ver = /APP_VERSION = "([^"]+)"/.exec(readFileSync("ui/version.js", "utf8"))[1];
const src = readFileSync("ui/changelog.js", "utf8").replace(/^[^=]*=/, "").replace(/;\s*$/, "");
const log = new Function("return " + src)();
const e = log.find(x => x.v === ver);
console.log(e ? e.items.map(i => "- " + i).join("\n") : "Обновление " + ver);
