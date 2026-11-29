// Собирает красивый установщик: npm run setup
// 1) обычный установщик NSIS (npm run build), 2) кладёт его внутрь проекта setup/, 3) собирает стеклянную оболочку.
// Результат: папка dist/ с файлом "Eternum-Music-Installer.exe".
// Флаг --skip-app: не пересобирать приложение, взять уже готовый установщик NSIS.
import { readFileSync, writeFileSync, readdirSync, statSync, copyFileSync, mkdirSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const run = (cmd, cwd = root, env = {}) => execSync(cmd, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;

if (!process.argv.includes("--skip-app")) run("npm run build");

const nsisDir = join(root, "src-tauri/target/release/bundle/nsis");
if (!existsSync(nsisDir)) { console.error("Не нашёл " + nsisDir + ". Сначала должна пройти сборка приложения (npm run build)."); process.exit(1); }
const found = readdirSync(nsisDir).filter(f => f.endsWith("-setup.exe")).map(f => join(nsisDir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
const nsis = found.find(f => f.includes(`_${version}_`)) || found[0];
if (!nsis) { console.error("В " + nsisDir + " нет *-setup.exe"); process.exit(1); }
console.log("\nВнутрь кладу: " + nsis);

const payload = join(root, "setup/src-tauri/payload");
mkdirSync(payload, { recursive: true });
copyFileSync(nsis, join(payload, "app-setup.exe"));
writeFileSync(join(payload, "version.txt"), version);

// версия оболочки = версия приложения
const sub = (f, re, to) => { const p = join(root, f), s = readFileSync(p, "utf8"); writeFileSync(p, s.replace(re, to)); };
sub("setup/src-tauri/tauri.conf.json", /"version": "[^"]+"/, `"version": "${version}"`);
sub("setup/src-tauri/Cargo.toml", /^version = "[^"]+"/m, `version = "${version}"`);

// общая папка сборки с приложением: библиотеки Tauri не компилируются второй раз
const target = join(root, "src-tauri/target");
run(`node "${join(root, "node_modules/@tauri-apps/cli/tauri.js")}" build --no-bundle`, join(root, "setup"), { CARGO_TARGET_DIR: target });

const out = join(root, "dist");
mkdirSync(out, { recursive: true });
const dst = join(out, "Eternum-Music-Installer.exe");
copyFileSync(join(target, "release/eternum-setup.exe"), dst);
console.log(`\nГотово: ${dst}`);
if (process.platform === "win32") { try { execSync(`explorer /select,"${dst}"`) } catch { } }
