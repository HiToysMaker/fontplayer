fn main() {
    // tauri-codegen 在 dev 模式下把 icons/icon.icns 嵌入二进制作为 macOS dock 图标，
    // 但 CachedIcon 不发出 rerun-if-changed，只改图标不会触发重编译（旧图标残留）。
    // 这里显式声明，保证图标更新后 cargo 重新编译。
    println!("cargo:rerun-if-changed=icons/icon.icns");
    println!("cargo:rerun-if-changed=icons/icon.png");
    println!("cargo:rerun-if-changed=icons/icon.ico");
    tauri_build::build()
}
