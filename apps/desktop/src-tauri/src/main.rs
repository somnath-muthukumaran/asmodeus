use std::path::PathBuf;
use std::sync::{Mutex, PoisonError, mpsc};

use asmodeus_desktop::links;
use asmodeus_desktop::programs::{State as Engine, Supervisor, Times, new_secret, programs};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_dialog::DialogExt;

const WINDOW: &str = "main";

/// The page of the last link, until the page of the app has asked for it.
#[derive(Default)]
struct Waiting(Mutex<Option<String>>);

#[tauri::command]
fn engine(supervisor: State<'_, Supervisor>) -> Engine {
    supervisor.state()
}

#[tauri::command]
fn retry(supervisor: State<'_, Supervisor>) {
    supervisor.retry();
}

#[tauri::command]
fn opened_link(waiting: State<'_, Waiting>) -> Option<String> {
    waiting
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take()
}

/// Shows a desktop message. A click on it opens the page.
#[tauri::command(async)]
fn notify(app: AppHandle, title: String, text: String, path: String) -> Result<(), String> {
    let page = links::page(&path).ok_or("This is no page of the app.")?;
    // macOS shows a message only in the name of an app it knows.
    #[cfg(target_os = "macos")]
    let _ = notify_rust::set_application(if tauri::is_dev() {
        "com.apple.Terminal"
    } else {
        &app.config().identifier
    });
    let (shown, was_shown) = mpsc::channel();
    // Waiting for the click takes as long as the message is there.
    std::thread::spawn(move || {
        let message = notify_rust::Notification::new()
            .summary(&title)
            .body(&text)
            .action("default", "Open")
            .show();
        match message {
            Ok(message) => {
                let _ = shown.send(Ok(()));
                message.wait_for_action(|action| {
                    if action == "default" {
                        open(&app, page);
                    }
                });
            }
            Err(error) => {
                let _ = shown.send(Err(error.to_string()));
            }
        }
    });
    was_shown.recv().map_err(|error| error.to_string())?
}

/// Asks for a folder with the dialog of the system.
#[tauri::command(async)]
fn choose_folder(app: AppHandle) -> Option<String> {
    let chosen = app.dialog().file().blocking_pick_folder()?;
    chosen.into_path().ok()?.into_os_string().into_string().ok()
}

/// Saves a text where the person says. False when they closed the dialog.
#[tauri::command(async)]
fn save_text(app: AppHandle, name: String, text: String) -> Result<bool, String> {
    let Some(place) = app
        .dialog()
        .file()
        .set_file_name(&name)
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let place = place.into_path().map_err(|error| error.to_string())?;
    std::fs::write(place, text).map_err(|error| error.to_string())?;
    Ok(true)
}

/// Opens an app that runs on this computer in the browser of the system.
#[tauri::command]
fn open_address(address: String) -> Result<(), String> {
    let address =
        links::local_address(&address).ok_or("Only an app on this computer is opened.")?;
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    let mut child = std::process::Command::new(opener)
        .arg(address)
        .spawn()
        .map_err(|error| error.to_string())?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

fn to_front(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn open(app: &AppHandle, page: String) {
    to_front(app);
    let waiting = app.state::<Waiting>();
    *waiting.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(page);
    let _ = app.emit_to(WINDOW, "link", ());
}

fn data_folder(app: &AppHandle) -> Result<PathBuf, Box<dyn std::error::Error>> {
    // Tests and sample data never touch the data of the person.
    if cfg!(debug_assertions)
        && let Some(folder) = std::env::var_os("ASMODEUS_DATA")
    {
        let folder = PathBuf::from(folder);
        create(&folder)?;
        return Ok(folder);
    }
    let folder = app.path().app_data_dir()?.join("server");
    create(&folder)?;
    Ok(folder)
}

/// Makes the folder and what is above it, readable for this user only.
fn create(folder: &std::path::Path) -> std::io::Result<()> {
    use std::os::unix::fs::DirBuilderExt;
    std::fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(folder)
}

fn start_programs(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let (server, runner) = programs(data_folder(app)?)?;
    let origin = match &app.config().build.dev_url {
        Some(url) if tauri::is_dev() => url.origin().ascii_serialization(),
        _ => "tauri://localhost".to_string(),
    };
    let handle = app.clone();
    app.manage(Supervisor::start(
        server,
        runner,
        origin,
        new_secret()?,
        Times::default(),
        move |state| {
            let _ = handle.emit_to(WINDOW, "engine", state);
        },
    ));
    Ok(())
}

fn main() {
    let app = tauri::Builder::default()
        // The first plugin: a second start ends here, before it starts anything.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            to_front(app)
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Waiting::default())
        .invoke_handler(tauri::generate_handler![
            engine,
            retry,
            opened_link,
            notify,
            choose_folder,
            save_text,
            open_address
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    if let Some(page) = links::page_of(url.as_str()) {
                        open(&handle, page);
                    }
                }
            });
            // The link that started the app came before anybody listened.
            if let Ok(Some(urls)) = app.deep_link().get_current()
                && let Some(page) = urls.iter().find_map(|url| links::page_of(url.as_str()))
            {
                open(app.handle(), page);
            }
            // An AppImage is not installed, so it tells the system itself. A build
            // for development must not take the links from an installed app.
            #[cfg(target_os = "linux")]
            if !tauri::is_dev()
                && let Err(error) = app.deep_link().register_all()
            {
                eprintln!("Links cannot be registered: {error}");
            }
            start_programs(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to run the app");
    app.run(|app, event| {
        if let RunEvent::Exit = event
            && let Some(supervisor) = app.try_state::<Supervisor>()
        {
            supervisor.stop();
        }
    });
}
