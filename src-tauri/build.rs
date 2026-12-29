#[path = "src/account/endpoint.rs"]
mod endpoint;

fn main() {
    // Web 资源与图标可独立于 Rust 源文件更新，重建时重新嵌入最新版本。
    println!("cargo::rerun-if-changed=../dist");
    println!("cargo::rerun-if-changed=icons/icon.ico");
    println!("cargo::rerun-if-env-changed=YADENG_ACCOUNT_URL");
    println!("cargo::rerun-if-changed=src/account/endpoint.rs");
    if let Some(raw) = std::env::var_os("YADENG_ACCOUNT_URL") {
        assert!(
            raw.to_str().and_then(endpoint::parse).is_some(),
            "YADENG_ACCOUNT_URL 必须是 https://域名/独立目录/api/v1/，不可附带端口、查询参数或凭据"
        );
    }
    let mut attributes = tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().commands(&["account_request"]));
    // MinGW 已链接应用清单。游戏使用网页弹窗，无需再嵌入原生对话框清单。
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("gnu") {
        attributes = attributes
            .windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
    }
    tauri_build::try_build(attributes).expect("生成桌面应用资源失败");
}
