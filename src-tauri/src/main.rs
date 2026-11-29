#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::{collections::HashMap, time::Duration};

mod discord;

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 EternumMusic";

#[derive(serde::Serialize)]
struct Resp {
    status: u16,
    body: String,
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(UA)
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())
}

// Открывает http(s)-ссылку в браузере по умолчанию
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Разрешены только http(s)-ссылки".into());
    }
    std::process::Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", &url])
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

// Универсальный HTTP-запрос без ограничений CORS (API, Genius, Supabase)
#[tauri::command]
async fn http(
    method: String,
    url: String,
    headers: HashMap<String, String>,
    body: Option<String>,
) -> Result<Resp, String> {
    let m = reqwest::Method::from_bytes(method.as_bytes()).map_err(|e| e.to_string())?;
    let mut r = client()?.request(m, &url);
    for (k, v) in headers {
        r = r.header(k, v);
    }
    if let Some(b) = body {
        r = r.body(b);
    }
    let res = r.send().await.map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let body = res.text().await.map_err(|e| e.to_string())?;
    Ok(Resp { status, body })
}

// Скачивает аудио для DJ-пульта (только Audius и Jamendo), если страница не смогла получить его сама
#[tauri::command]
async fn audio(url: String) -> Result<tauri::ipc::Response, String> {
    let u = reqwest::Url::parse(&url).map_err(|e| e.to_string())?;
    let host = u.host_str().unwrap_or("").to_string();
    if u.scheme() != "https" || !(host.ends_with(".audius.co") || host.ends_with(".jamendo.com")) {
        return Err("Аудио берётся только из Audius и Jamendo".into());
    }
    const MAX: usize = 60 * 1024 * 1024;
    let c = reqwest::Client::builder()
        .user_agent(UA)
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;
    let mut res = c.get(u).send().await.map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("Не скачалось: HTTP {}", res.status().as_u16()));
    }
    let mut data = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|e| e.to_string())? {
        if data.len() + chunk.len() > MAX {
            return Err("Файл слишком большой".into());
        }
        data.extend_from_slice(&chunk);
    }
    Ok(tauri::ipc::Response::new(data))
}

// Скачивает установщик обновления (только с github.com) во временную папку
#[tauri::command]
async fn download_file(url: String, name: String) -> Result<String, String> {
    if !url.starts_with("https://github.com/") {
        return Err("Обновления скачиваются только с github.com".into());
    }
    let safe: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        .collect();
    if safe.is_empty() || !safe.to_lowercase().ends_with(".exe") {
        return Err("Неверное имя файла обновления".into());
    }
    let res = client()?
        .get(&url)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("Не скачалось: HTTP {}", res.status().as_u16()));
    }
    let bytes = res.bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() < 100_000 {
        return Err("Файл обновления повреждён".into());
    }
    let path = std::env::temp_dir().join(safe);
    std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

// Запускает установщик тихо, ждёт его завершения и снова открывает приложение. Текущее окно закрывается.
#[tauri::command]
fn run_installer(app: tauri::AppHandle, path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        if !path.to_lowercase().ends_with(".exe") || path.contains('"') {
            return Err("Неверный путь установщика".into());
        }
        let line = format!(
            "/S /C \"ping -n 3 127.0.0.1 >nul & start \"\" /wait \"{}\" /S & start \"\" \"{}\"\"",
            path,
            exe.to_string_lossy()
        );
        std::process::Command::new("cmd")
            .raw_arg(line)
            .creation_flags(0x0800_0000 | 0x0000_0008) // CREATE_NO_WINDOW | DETACHED_PROCESS
            .spawn()
            .map_err(|e| e.to_string())?;
        app.exit(0);
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (app, path);
        Err("Установка обновлений работает только в Windows".into())
    }
}

// Статус в Discord («Слушает Eternum Music»). Возвращает, подключены ли к Discord сейчас
#[tauri::command]
fn discord_presence(app_id: String, activity: Option<String>) -> Result<bool, String> {
    discord::update(app_id, activity)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            open_url,
            http,
            download_file,
            audio,
            run_installer,
            discord_presence
        ])
        .run(tauri::generate_context!())
        .expect("ошибка запуска Eternum Music");
}
