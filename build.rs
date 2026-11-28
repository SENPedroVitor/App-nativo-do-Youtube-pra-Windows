fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default() == "windows" {
        let mut res = winres::WindowsResource::new();
        res.set_icon("assets/icon.ico");
        res.set("ProductName", "YouTube (Sem Shorts)");
        res.set("FileDescription", "YouTube Desktop para Windows sem Shorts");
        if let Err(e) = res.compile() {
            eprintln!("cargo:warning=Failed to embed Windows icon/resources: {e}");
        }
    }
}
