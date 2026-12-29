#![windows_subsystem = "windows"]

use tauri::{WebviewWindowBuilder, webview::NewWindowResponse};

#[cfg(windows)]
mod account;

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = if let Some(url) = option_env!("YADENG_ACCOUNT_URL") {
        builder
            .manage(account::Accounts::new(url))
            .invoke_handler(tauri::generate_handler![account::account_request])
    } else {
        builder
    };
    builder
        .setup(|app| {
            let window = &app.config().app.windows[0];
            let view = WebviewWindowBuilder::from_config(app, window)?
                .on_navigation(|url| url.as_str() == "https://tauri.localhost/")
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .on_download(|_, _| false)
                .initialization_script(include_str!("fullscreen.js"));
            #[cfg(windows)]
            let view = if option_env!("YADENG_ACCOUNT_URL").is_some() {
                view.initialization_script(include_str!("account/bridge.js"))
            } else {
                view
            };
            view.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("芽灯小队启动失败");
}
