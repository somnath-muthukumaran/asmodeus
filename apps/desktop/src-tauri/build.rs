fn main() {
    // The commands of the app are named here, so that only a window whose
    // capability allows one can call it.
    let commands = &[
        "engine",
        "retry",
        "opened_link",
        "use_team",
        "use_this_computer",
        "open_sign_in",
        "notify",
        "choose_folder",
        "save_text",
        "save_file",
        "open_address",
        "keep_test_key",
        "forget_test_key",
        "test_keys",
        "lend_test_keys",
    ];
    let attributes = tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().commands(commands));
    tauri_build::try_build(attributes).expect("failed to prepare the app");
}
