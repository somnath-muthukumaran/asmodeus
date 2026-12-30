fn main() {
    // The commands of the app are named here, so that only a window whose
    // capability allows one can call it.
    let commands = &[
        "engine",
        "retry",
        "opened_link",
        "notify",
        "choose_folder",
        "save_text",
        "open_address",
    ];
    let attributes = tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().commands(commands));
    tauri_build::try_build(attributes).expect("failed to prepare the app");
}
