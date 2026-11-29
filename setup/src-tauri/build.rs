fn main() {
    // установщик приложения кладёт сюда scripts/setup.mjs
    if !std::path::Path::new("payload/app-setup.exe").exists() {
        panic!("Нет payload/app-setup.exe. Собирай командой `npm run setup` из корня проекта.");
    }
    println!("cargo:rerun-if-changed=payload");
    tauri_build::build()
}
