fn main() {
    // Web 资源与图标可独立于 Rust 源文件更新，重建时重新嵌入最新版本。
    println!("cargo::rerun-if-changed=../dist");
    println!("cargo::rerun-if-changed=icons/icon.ico");
    let mut attributes = tauri_build::Attributes::new();
    // MinGW 已链接应用清单。游戏使用网页弹窗，无需再嵌入原生对话框清单。
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("gnu") {
        attributes = attributes
            .windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
    }
    tauri_build::try_build(attributes).expect("生成桌面应用资源失败");
}
