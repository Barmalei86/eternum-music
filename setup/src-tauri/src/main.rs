// Eternum Music: стеклянный установщик.
// Внутри лежит обычный установщик NSIS (его собирает `npm run build`). Мы показываем красивое окно,
// а установку делает он в тихом режиме: ярлыки, удаление через «Приложения» и обновления работают как раньше.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::{path::{Path, PathBuf}, process::Command};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const PAYLOAD: &[u8] = include_bytes!("../payload/app-setup.exe");
const VERSION: &str = include_str!("../payload/version.txt");
const APP: &str = "Eternum Music";
#[cfg(windows)]
const UNINST_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Eternum Music";

#[derive(serde::Serialize)]
struct Info { version: String, dir: String, installed: Option<String> }

/// Команда без мигающего чёрного окна консоли
fn hidden(mut c: Command) -> Command {
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    c
}

/// Значение из записи об установленном приложении (HKCU\...\Uninstall\Eternum Music)
fn reg(name: &str) -> Option<String> {
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_CURRENT_USER, RegKey};
        let k = RegKey::predef(HKEY_CURRENT_USER).open_subkey(UNINST_KEY).ok()?;
        let v: String = k.get_value(name).ok()?;
        let v = v.trim().to_string();
        return if v.is_empty() { None } else { Some(v) };
    }
    #[allow(unreachable_code)]
    { let _ = name; None }
}

/// Путь к exe уже установленного приложения, если оно есть
fn installed_exe(dir_hint: Option<&Path>) -> Option<PathBuf> {
    if let Some(icon) = reg("DisplayIcon") {
        let p = icon.trim_matches('"').split(",").next().unwrap_or("").trim_matches('"').to_string();
        let p = PathBuf::from(p);
        if p.is_file() { return Some(p); }
    }
    let dir = dir_hint?;
    std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).find(|p| {
        let n = p.file_name().and_then(|n| n.to_str()).unwrap_or("").to_lowercase();
        n.ends_with(".exe") && !n.starts_with("uninstall")
    })
}

fn default_dir() -> String {
    if let Some(loc) = reg("InstallLocation") { return loc.trim_matches('"').to_string(); }
    if let Some(un) = reg("UninstallString") {
        if let Some(parent) = Path::new(un.trim_matches('"')).parent() { return parent.display().to_string(); }
    }
    let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    base.join(APP).display().to_string()
}

#[tauri::command]
fn info() -> Info {
    let installed = reg("DisplayVersion").or_else(|| reg("UninstallString").map(|_| "?".into()));
    Info { version: VERSION.trim().to_string(), dir: default_dir(), installed }
}

#[tauri::command]
async fn pick_dir(window: tauri::Window, current: String) -> Option<String> {
    let mut d = window.dialog().file().set_title("Куда установить Eternum Music").set_parent(&window);
    let cur = PathBuf::from(&current);
    if let Some(p) = cur.parent().filter(|p| p.is_dir()) { d = d.set_directory(p); }
    let picked = d.blocking_pick_folder()?.into_path().ok()?;
    // выбрали общую папку (например D:\Games) -> ставим в D:\Games\Eternum Music
    let ends = picked.file_name().and_then(|n| n.to_str()).map(|n| n.eq_ignore_ascii_case(APP)).unwrap_or(false);
    Some(if ends { picked } else { picked.join(APP) }.display().to_string())
}

#[tauri::command]
async fn install(app: AppHandle, dir: String, desktop: bool) -> Result<String, String> {
    let dir = dir.trim().trim_end_matches(['\\', '/']).to_string();
    let p = PathBuf::from(&dir);
    if !p.is_absolute() || dir.contains('"') || dir.len() < 4 {
        return Err("Укажи полный путь к папке, например C:\\Users\\Имя\\AppData\\Local\\Eternum Music".into());
    }
    let desk = app.path().desktop_dir().ok().map(|d| d.join(format!("{APP}.lnk")));

    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        // если приложение открыто, закрываем: иначе файлы заняты
        if let Some(old) = installed_exe(None) {
            if let Some(name) = old.file_name().and_then(|n| n.to_str()) {
                let mut c = hidden(Command::new("taskkill"));
                let _ = c.args(["/F", "/IM", name]).output();
            }
        }
        let tmp = std::env::temp_dir().join(format!("eternum-music-setup-{}.exe", std::process::id()));
        std::fs::write(&tmp, PAYLOAD).map_err(|e| format!("Не удалось распаковать установщик: {e}"))?;

        let mut c = hidden(Command::new(&tmp));
        c.arg("/S");
        // NSIS: /D= должен идти последним и БЕЗ кавычек, даже если в пути пробелы
        #[cfg(windows)]
        { use std::os::windows::process::CommandExt; c.raw_arg(format!("/D={dir}")); }
        let st = c.status();
        let _ = std::fs::remove_file(&tmp);
        let st = st.map_err(|e| format!("Не удалось запустить установку: {e}"))?;
        if !st.success() {
            return Err(format!("Установка прервалась (код {}). Попробуй закрыть Eternum Music и запустить снова.", st.code().unwrap_or(-1)));
        }

        let exe = installed_exe(Some(Path::new(&dir))).ok_or("Файлы не появились в папке установки. Попробуй другую папку.")?;

        if let Some(lnk) = desk {
            if !desktop { let _ = std::fs::remove_file(&lnk); }
            else if !lnk.exists() {
                // ярлык через WScript.Shell: пути передаются переменными окружения, так безопасно для любых символов
                let mut c = hidden(Command::new("powershell"));
                let _ = c.args(["-NoProfile", "-NonInteractive", "-Command",
                    "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:ET_LNK);$s.TargetPath=$env:ET_EXE;$s.WorkingDirectory=$env:ET_DIR;$s.Save()"])
                    .env("ET_LNK", &lnk).env("ET_EXE", &exe).env("ET_DIR", &dir).output();
            }
        }
        Ok(exe.display().to_string())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn launch(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !p.is_file() || !path.to_lowercase().ends_with(".exe") { return Err("нет файла".into()); }
    let mut c = Command::new(&p);
    if let Some(d) = p.parent() { c.current_dir(d); }
    c.spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![info, pick_dir, install, launch])
        .run(tauri::generate_context!())
        .expect("ошибка запуска установщика");
}
