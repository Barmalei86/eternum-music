// Выпуск новой версии: npm run release -- 1.0.11
// Меняет версию везде, коммитит, ставит тег v1.0.11 и пушит на GitHub.
// GitHub Actions сам соберёт приложение и установщик и выложит релиз. Кнопка «Обновить» в приложении его увидит.
import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const v = process.argv[2];
const run = c => execSync(c, { stdio: "inherit" });
const out = c => { try { return execSync(c, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() } catch { return "" } };
const fail = m => { console.error("\n✖ " + m + "\n"); process.exit(1) };

if (!/^\d+\.\d+\.\d+$/.test(v || "")) fail("Нужна версия вида 1.0.11, например: npm run release -- 1.0.11");
const cur = /APP_VERSION = "([^"]+)"/.exec(readFileSync("ui/version.js", "utf8"))[1];
const num = s => s.split(".").map(Number);
const newer = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false };
if (!newer(v, cur)) fail(`Новая версия должна быть больше текущей (${cur})`);

// репозиторий GitHub: из него приложение берёт обновления
const remote = out("git remote get-url origin");
const m = /github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/.exec(remote);
if (!m) fail("Не нашёл репозиторий GitHub (git remote origin). Сначала выложи проект по гайду в README.");
const repo = m[1];
// сначала забираем с GitHub то, что могли залить из другой папки или с другого компа (иначе push отклонят)
try { run("git pull --no-rebase --no-edit") } catch { fail("Не получилось подтянуть изменения с GitHub (git pull). Скинь вывод в чат") }
const cfg = readFileSync("ui/config.js", "utf8");
const rr = /UPDATE_REPO:\s*"([^"]*)"/.exec(cfg);
if (rr && rr[1] !== repo) {
  writeFileSync("ui/config.js", cfg.replace(/UPDATE_REPO:\s*"[^"]*"/, `UPDATE_REPO: "${repo}"`));
  console.log(`UPDATE_REPO = "${repo}" записан в ui/config.js`);
}

const sub = (f, re, to) => { const s = readFileSync(f, "utf8"); if (!re.test(s)) fail("Не нашёл версию в " + f); writeFileSync(f, s.replace(re, to)); };
sub("package.json", /"version": "[^"]+"/, `"version": "${v}"`);
sub("src-tauri/tauri.conf.json", /"version": "[^"]+"/, `"version": "${v}"`);
sub("src-tauri/Cargo.toml", /^version = "[^"]+"/m, `version = "${v}"`);
sub("setup/src-tauri/tauri.conf.json", /"version": "[^"]+"/, `"version": "${v}"`);
sub("setup/src-tauri/Cargo.toml", /^version = "[^"]+"/m, `version = "${v}"`);
sub("ui/version.js", /APP_VERSION = "[^"]+"/, `APP_VERSION = "${v}"`);

if (!readFileSync("ui/changelog.js", "utf8").includes(`v: "${v}"`))
  console.log(`\n⚠ В ui/changelog.js нет записи для ${v}. Релиз выйдет с заметкой «Обновление ${v}». В следующий раз добавь запись сверху.\n`);

run("git add -A");
run(`git commit -m "Eternum Music ${v}"`);
run(`git tag v${v}`);
run("git push -u origin HEAD");
run(`git push origin v${v}`);
console.log(`\n✔ Версия ${v} отправлена. Через 10-15 минут релиз появится на GitHub (вкладка Actions показывает сборку),
  и кнопка «Обновить» в приложении предложит его установить.
  Ссылка на установщик для друзей (всегда последняя версия):
  https://github.com/${repo}/releases/latest/download/Eternum-Music-Installer.exe`);
