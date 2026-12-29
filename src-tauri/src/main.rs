#![windows_subsystem = "windows"]

use tauri::{WebviewWindowBuilder, webview::NewWindowResponse};

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let window = &app.config().app.windows[0];
            WebviewWindowBuilder::from_config(app, window)?
                .on_navigation(|url| url.as_str() == "https://tauri.localhost/")
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .on_download(|_, _| false)
                .initialization_script(include_str!("fullscreen.js"))
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("芽灯小队启动失败");
}
