// Discord Rich Presence: «Слушает Eternum Music» в профиле Discord, как у Spotify.
// Говорим с запущенным Discord напрямую через его локальный канал (named pipe discord-ipc-N), без сторонних библиотек.
// Лимит Discord: 5 обновлений статуса за 20 секунд. Мы шлём не чаще раза в 4 секунды,
// а если за это время пришло несколько изменений, отправляется только последнее.
use std::{
    io::{self, Read, Write},
    sync::{atomic::{AtomicBool, Ordering}, mpsc, Mutex, OnceLock},
    time::{Duration, Instant},
};

pub static CONNECTED: AtomicBool = AtomicBool::new(false);
static TX: OnceLock<Mutex<mpsc::Sender<(String, Option<String>)>>> = OnceLock::new();

const MIN_GAP: Duration = Duration::from_secs(4);     // между обновлениями статуса
const RETRY: Duration = Duration::from_secs(15);      // повторная попытка, если Discord не запущен
const HEARTBEAT: Duration = Duration::from_secs(90);  // проверка, что Discord не перезапускали

#[cfg(windows)]
type Conn = std::fs::File;
#[cfg(unix)]
type Conn = std::os::unix::net::UnixStream;

fn open() -> Option<Conn> {
    for i in 0..10 {
        #[cfg(windows)]
        {
            let p = format!(r"\\.\pipe\discord-ipc-{i}");
            if let Ok(f) = std::fs::OpenOptions::new().read(true).write(true).open(p) { return Some(f); }
        }
        #[cfg(unix)]
        {
            let dirs = ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"].iter().filter_map(|v| std::env::var(v).ok()).chain(["/tmp".to_string()]);
            for d in dirs {
                if let Ok(s) = std::os::unix::net::UnixStream::connect(format!("{d}/discord-ipc-{i}")) {
                    let _ = s.set_read_timeout(Some(Duration::from_secs(10)));
                    return Some(s);
                }
            }
        }
    }
    None
}

fn send(c: &mut Conn, op: u32, body: &str) -> io::Result<()> {
    let mut buf = Vec::with_capacity(8 + body.len());
    buf.extend_from_slice(&op.to_le_bytes());
    buf.extend_from_slice(&(body.len() as u32).to_le_bytes());
    buf.extend_from_slice(body.as_bytes());
    c.write_all(&buf)?;
    c.flush()
}

fn recv(c: &mut Conn) -> io::Result<(u32, String)> {
    let mut h = [0u8; 8];
    c.read_exact(&mut h)?;
    let op = u32::from_le_bytes([h[0], h[1], h[2], h[3]]);
    let len = u32::from_le_bytes([h[4], h[5], h[6], h[7]]) as usize;
    if len > 1 << 20 { return Err(io::Error::new(io::ErrorKind::InvalidData, "слишком большой ответ")); }
    let mut b = vec![0u8; len];
    c.read_exact(&mut b)?;
    Ok((op, String::from_utf8_lossy(&b).into_owned()))
}

fn connect(app_id: &str) -> Option<Conn> {
    let mut c = open()?;
    send(&mut c, 0, &format!(r#"{{"v":1,"client_id":"{app_id}"}}"#)).ok()?;
    let (op, body) = recv(&mut c).ok()?;
    if op == 1 && body.contains("READY") { Some(c) } else { None }
}

/// Отправка статуса. Ответ ждём, чтобы канал не забивался; ping отвечаем pong
fn set_activity(c: &mut Conn, act: Option<&str>, nonce: u64) -> io::Result<()> {
    let body = format!(r#"{{"cmd":"SET_ACTIVITY","args":{{"pid":{},"activity":{}}},"nonce":"{nonce}"}}"#, std::process::id(), act.unwrap_or("null"));
    send(c, 1, &body)?;
    loop {
        match recv(c)? {
            (1, _) => return Ok(()),
            (2, _) => return Err(io::Error::new(io::ErrorKind::ConnectionAborted, "Discord закрыл соединение")),
            (3, b) => send(c, 4, &b)?,
            _ => {}
        }
    }
}

fn worker(rx: mpsc::Receiver<(String, Option<String>)>) {
    let mut conn: Option<Conn> = None;
    let mut conn_id = String::new();
    let mut want: Option<(String, Option<String>)> = None;
    let mut dirty = false;
    let mut last_sent: Option<Instant> = None;
    let mut last_try: Option<Instant> = None;
    let mut nonce = 0u64;
    loop {
        // когда можно действовать в следующий раз
        let now = Instant::now();
        let next = if !dirty {
            if conn.is_some() && want.as_ref().map_or(false, |w| w.1.is_some()) { last_sent.map_or(now, |t| t + HEARTBEAT) } else { now + Duration::from_secs(3600) }
        } else if conn.is_none() { last_try.map_or(now, |t| t + RETRY) } else { last_sent.map_or(now, |t| t + MIN_GAP) };
        let wait = next.saturating_duration_since(now);
        if !wait.is_zero() {
            match rx.recv_timeout(wait) {
                Ok(m) => {
                    want = Some(m);
                    while let Ok(m) = rx.try_recv() { want = Some(m); }   // берём только последнее изменение
                    dirty = true;
                    continue;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        }
        let Some((id, act)) = want.clone() else { continue };
        if !dirty { dirty = true; }   // heartbeat: повторяем тот же статус
        if conn.is_some() && conn_id != id { conn = None; }
        if conn.is_none() {
            if act.is_none() { dirty = false; CONNECTED.store(false, Ordering::Relaxed); continue; }   // нечего очищать
            last_try = Some(Instant::now());
            conn = connect(&id);
            conn_id = id.clone();
            CONNECTED.store(conn.is_some(), Ordering::Relaxed);
            if conn.is_none() { continue; }
        }
        nonce += 1;
        let ok = set_activity(conn.as_mut().unwrap(), act.as_deref(), nonce).is_ok();
        last_sent = Some(Instant::now());
        if ok { dirty = false; } else {
            // Discord перезапустили: переподключимся сразу, без ожидания RETRY
            conn = None; last_try = None;
            CONNECTED.store(false, Ordering::Relaxed);
        }
    }
}

/// app_id: Application ID из discord.com/developers; activity: JSON статуса или None, чтобы убрать статус
pub fn update(app_id: String, activity: Option<String>) -> Result<bool, String> {
    if app_id.len() < 15 || app_id.len() > 22 || !app_id.bytes().all(|b| b.is_ascii_digit()) {
        return Err("Неверный Discord Application ID".into());
    }
    if let Some(a) = &activity {
        if a.len() > 8000 || !a.trim_start().starts_with('{') { return Err("Неверный статус".into()); }
    }
    let tx = TX.get_or_init(|| {
        let (tx, rx) = mpsc::channel();
        std::thread::Builder::new().name("discord-rpc".into()).spawn(move || worker(rx)).ok();
        Mutex::new(tx)
    });
    tx.lock().map_err(|e| e.to_string())?.send((app_id, activity)).map_err(|e| e.to_string())?;
    Ok(CONNECTED.load(Ordering::Relaxed))
}
