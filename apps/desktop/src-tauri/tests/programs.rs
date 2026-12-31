//! The supervisor, first with small made-up programs, then with the real ones.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use asmodeus_desktop::programs::{
    Phase, Program, State, Supervisor, Team, Times, new_secret, programs,
};

/// A folder of one test, removed at its end.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(format!(
            "asmodeus-desktop-{name}-{}",
            &new_secret().unwrap()[..12]
        ));
        std::fs::create_dir_all(&path).unwrap();
        Self(path)
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn script(text: String) -> Program {
    Program {
        command: "/bin/sh".into(),
        args: vec!["-c".into(), text.into()],
        envs: Vec::new(),
    }
}

/// Says that it listens and ends when its input does.
fn good(name: &str) -> Program {
    script(format!(
        "read -r line; echo '{name} listening on http://127.0.0.1:1234'; cat >/dev/null"
    ))
}

fn quick() -> Times {
    Times {
        pause: Duration::from_millis(5),
        start: Duration::from_secs(5),
        end: Duration::from_millis(300),
    }
}

const ORIGIN: &str = "tauri://localhost";

fn until(what: &str, mut found: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(30);
    while !found() {
        assert!(Instant::now() < end, "waited too long for {what}");
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn reach(supervisor: &Supervisor, phase: Phase) -> State {
    until(&format!("{phase:?}"), || supervisor.state().state == phase);
    supervisor.state()
}

fn alive(pid: u32) -> bool {
    let found = Command::new("ps")
        .args(["-o", "stat=", "-p", &pid.to_string()])
        .output()
        .unwrap();
    let state = String::from_utf8_lossy(&found.stdout);
    !state.trim().is_empty() && !state.trim().starts_with('Z')
}

fn lines(path: &Path) -> usize {
    std::fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .count()
}

#[test]
fn a_program_is_started_three_times_again_and_then_it_is_stopped() {
    let folder = Folder::new("again");
    let log = folder.0.join("starts");
    let secret = new_secret().unwrap();
    let told = Arc::new(Mutex::new(Vec::new()));
    let seen = told.clone();
    let supervisor = Supervisor::start(
        // Writes its first line, with the secret, where errors go.
        script(format!(
            "read -r line; echo x >>'{}'; echo \"broken: $line\" >&2; exit 1",
            log.display()
        )),
        good("Runner"),
        ORIGIN.into(),
        secret.clone(),
        quick(),
        None,
        move |state| seen.lock().unwrap().push(state.clone()),
        |_, _| {},
        |_, _| None,
    );

    let state = reach(&supervisor, Phase::Stopped);
    assert_eq!(lines(&log), 4);
    assert_eq!(
        state.message.as_deref(),
        Some("The server stopped and could not be started again.")
    );
    let details = state.details.clone().unwrap();
    assert!(details.contains("broken:"), "{details}");
    assert!(details.contains("[secret]"), "{details}");
    assert_eq!(state.secret, None);
    assert_eq!(state.url, None);
    assert_eq!(supervisor.pids(), [None, None]);
    for state in told.lock().unwrap().iter() {
        let sent = serde_json::to_string(state).unwrap();
        assert!(!sent.contains(&secret));
        assert!(!format!("{state:?}").contains(&secret));
    }

    supervisor.retry();
    until("four more starts", || lines(&log) == 8);
    reach(&supervisor, Phase::Stopped);
    std::thread::sleep(Duration::from_millis(100));
    assert_eq!(lines(&log), 8);
}

#[test]
fn the_runner_is_counted_on_its_own_and_ends_the_server_with_it() {
    let supervisor = Supervisor::start(
        good("Server"),
        script("exit 1".into()),
        ORIGIN.into(),
        new_secret().unwrap(),
        quick(),
        None,
        |_| {},
        |_, _| {},
        |_, _| None,
    );
    let state = reach(&supervisor, Phase::Stopped);
    assert_eq!(
        state.message.as_deref(),
        Some("The runner stopped and could not be started again.")
    );
    assert_eq!(supervisor.pids(), [None, None]);
}

#[test]
fn a_program_that_is_missing_is_named_in_the_details() {
    let supervisor = Supervisor::start(
        Program {
            command: "/nowhere/asmodeus-server".into(),
            args: Vec::new(),
            envs: Vec::new(),
        },
        good("Runner"),
        ORIGIN.into(),
        new_secret().unwrap(),
        quick(),
        None,
        |_| {},
        |_, _| {},
        |_, _| None,
    );
    let state = reach(&supervisor, Phase::Stopped);
    assert!(state.details.unwrap().contains("/nowhere/asmodeus-server"));
}

#[test]
fn a_program_that_never_says_where_it_listens_is_given_up() {
    let supervisor = Supervisor::start(
        script("exec sleep 30".into()),
        good("Runner"),
        ORIGIN.into(),
        new_secret().unwrap(),
        Times {
            start: Duration::from_millis(50),
            ..quick()
        },
        None,
        |_| {},
        |_, _| {},
        |_, _| None,
    );
    reach(&supervisor, Phase::Stopped);
}

#[test]
fn an_ended_server_gives_a_new_runner_the_new_address() {
    let folder = Folder::new("address");
    let count = folder.0.join("count");
    let got = folder.0.join("got");
    let secret = new_secret().unwrap();
    let supervisor = Supervisor::start(
        // Each start listens on another port.
        script(format!(
            "read -r line; echo x >>'{0}'; n=$(($(wc -l <'{0}'))); \
             echo \"Server listening on http://127.0.0.1:$((2000+n))\"; cat >/dev/null",
            count.display()
        )),
        script(format!(
            "read -r line; echo \"$line\" >>'{}'; \
             echo 'Runner listening on http://127.0.0.1:1'; cat >/dev/null",
            got.display()
        )),
        ORIGIN.into(),
        secret.clone(),
        quick(),
        None,
        |_| {},
        |_, _| {},
        |_, _| None,
    );
    let first = reach(&supervisor, Phase::Ready);
    assert_eq!(first.url.as_deref(), Some("http://127.0.0.1:2001"));
    assert_eq!(first.secret.as_deref(), Some(secret.as_str()));
    let [server, runner] = supervisor.pids().map(Option::unwrap);

    assert!(
        Command::new("kill")
            .arg(server.to_string())
            .status()
            .unwrap()
            .success()
    );
    until("the new address", || {
        supervisor.state().url.as_deref() == Some("http://127.0.0.1:2002")
    });
    assert!(!alive(runner));
    let got = std::fs::read_to_string(&got).unwrap();
    let got: Vec<serde_json::Value> = got
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_eq!(got.len(), 2);
    assert_eq!(got[1]["server"], "http://127.0.0.1:2002");
    assert_eq!(got[1]["secret"], secret.as_str());
}

#[test]
fn stop_ends_both_and_kills_one_that_stays() {
    let supervisor = Supervisor::start(
        good("Server"),
        script("echo 'Runner listening on http://127.0.0.1:1'; exec sleep 30".into()),
        ORIGIN.into(),
        new_secret().unwrap(),
        quick(),
        None,
        |_| {},
        |_, _| {},
        |_, _| None,
    );
    reach(&supervisor, Phase::Ready);
    let pids = supervisor.pids().map(Option::unwrap);
    let before = Instant::now();
    supervisor.stop();
    assert!(before.elapsed() < Duration::from_secs(5));
    assert!(pids.iter().all(|&pid| !alive(pid)));
}

#[test]
fn a_sample_folder_gives_the_runner_with_made_up_answers() {
    let folder = Folder::new("sample");
    let runner = || programs(folder.0.clone()).unwrap().1;
    let ends = |program: &Program, end: &str| Path::new(&program.args[0]).ends_with(end);
    assert!(ends(&runner(), "runner/src/main.ts"));
    assert_eq!(
        runner().envs,
        [("ASMODEUS_DATA", folder.0.clone().into_os_string())]
    );
    std::fs::write(folder.0.join("sample"), "").unwrap();
    assert!(ends(&runner(), "runner/dev/main.ts"));
    assert!(Path::new(&runner().args[0]).exists());
}

// The real programs. The server is built by the test script.

fn real(data: &Path) -> (Program, Program) {
    // A test must never start a coding tool: the runner with made-up answers.
    std::fs::write(data.join("sample"), "").unwrap();
    let (server, runner) = programs(data.to_path_buf()).unwrap();
    assert!(
        server.command.exists(),
        "build the server first: pnpm --dir apps/server build"
    );
    (server, runner)
}

fn start_real(data: &Path, secret: &str) -> Supervisor {
    let (server, runner) = real(data);
    Supervisor::start(
        server,
        runner,
        ORIGIN.into(),
        secret.into(),
        Times::default(),
        None,
        |_| {},
        |_, _| {},
        |_, _| None,
    )
}

/// The status of an answer to a request with this secret, or with none.
fn ask(url: &str, path: &str, secret: Option<&str>) -> u16 {
    let address = url.strip_prefix("http://").unwrap();
    let mut stream = TcpStream::connect(address).unwrap();
    let authorization = secret
        .map(|secret| format!("Authorization: Bearer {secret}\r\n"))
        .unwrap_or_default();
    write!(
        stream,
        "GET {path} HTTP/1.1\r\nHost: {address}\r\n{authorization}Connection: close\r\n\r\n"
    )
    .unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).unwrap();
    answer.split(' ').nth(1).unwrap().parse().unwrap()
}

#[test]
fn the_server_refuses_a_request_without_the_secret_of_this_start() {
    let folder = Folder::new("secret");
    let before = new_secret().unwrap();
    let first = start_real(&folder.0, &before);
    let url = reach(&first, Phase::Ready).url.unwrap();
    assert_eq!(ask(&url, "/tickets", Some(&before)), 200);
    first.stop();

    let secret = new_secret().unwrap();
    let second = start_real(&folder.0, &secret);
    let url = reach(&second, Phase::Ready).url.unwrap();
    assert_eq!(ask(&url, "/tickets", None), 401);
    assert_eq!(ask(&url, "/tickets", Some(&before)), 401);
    assert_eq!(ask(&url, "/tickets", Some(&secret)), 200);

    // Neither the arguments nor the environment of a program hold it.
    for pid in second.pids().map(Option::unwrap) {
        let shown = Command::new("ps")
            .args(["eww", "-o", "command=", "-p", &pid.to_string()])
            .output()
            .unwrap();
        let shown = String::from_utf8_lossy(&shown.stdout);
        assert!(shown.contains("--app"), "{shown}");
        assert!(!shown.contains(&secret));
    }
    // Nor does any file the server wrote.
    for file in std::fs::read_dir(&folder.0).unwrap() {
        let bytes = std::fs::read(file.unwrap().path()).unwrap_or_default();
        assert!(
            !bytes
                .windows(secret.len())
                .any(|part| part == secret.as_bytes())
        );
    }
}

/// Stands for the app in the two tests below: it runs the real programs until
/// its input ends, and then quits as the app does.
#[test]
fn stand_in_for_the_app() {
    let Some(data) = std::env::var_os("STAND_IN_DATA") else {
        return;
    };
    let supervisor = start_real(Path::new(&data), &new_secret().unwrap());
    reach(&supervisor, Phase::Ready);
    let [server, runner] = supervisor.pids().map(Option::unwrap);
    println!("\npids: {server} {runner}");
    let mut rest = String::new();
    std::io::stdin().read_to_string(&mut rest).unwrap();
    supervisor.stop();
}

fn close_and_look(crash: bool) {
    let folder = Folder::new("close");
    let mut app = Command::new(std::env::current_exe().unwrap())
        .args(["stand_in_for_the_app", "--exact", "--nocapture"])
        .env("STAND_IN_DATA", &folder.0)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut output = BufReader::new(app.stdout.take().unwrap()).lines();
    let pids: Vec<u32> = output
        .by_ref()
        .map(Result::unwrap)
        .find_map(|line| {
            let pids = line.strip_prefix("pids: ")?;
            Some(pids.split(' ').map(|pid| pid.parse().unwrap()).collect())
        })
        .expect("the stand-in started the programs");
    assert!(pids.iter().all(|&pid| alive(pid)));

    let before = Instant::now();
    if crash {
        // SIGKILL: nothing of the app runs any more.
        app.kill().unwrap();
    } else {
        drop(app.stdin.take());
    }
    until("both programs to end", || {
        pids.iter().all(|&pid| !alive(pid))
    });
    let took = before.elapsed();
    // Below the five seconds after which a program is killed.
    let limit = if crash { 10 } else { 4 };
    assert!(took < Duration::from_secs(limit), "{took:?}");
    let _ = output.count();
    app.wait().unwrap();
}

#[test]
fn quitting_the_app_leaves_no_program_behind() {
    close_and_look(false);
}

#[test]
fn a_crash_of_the_app_leaves_no_program_behind() {
    close_and_look(true);
}

#[test]
fn a_line_reaches_the_runner_and_nobody_else() {
    let folder = Folder::new("tell");
    let heard = folder.0.join("heard");
    let runner = script(format!(
        "read -r line; echo 'Runner listening on http://127.0.0.1:1234'; cat >'{}'",
        heard.display()
    ));
    let supervisor = Supervisor::start(
        good("Server"),
        runner,
        ORIGIN.into(),
        new_secret().unwrap(),
        quick(),
        None,
        |_| {},
        |_, _| {},
        |_, _| None,
    );
    reach(&supervisor, Phase::Ready);
    assert!(supervisor.tell_runner("made-up".into()));
    until("the line", || lines(&heard) == 1);
    assert_eq!(std::fs::read_to_string(&heard).unwrap(), "made-up\n");
    assert!(!format!("{:?}", supervisor.state()).contains("made-up"));
    supervisor.stop();
    assert!(!supervisor.tell_runner("late".into()));
}

#[test]
fn a_team_server_gets_the_session_that_is_kept_and_the_runner_starts_anew() {
    let folder = Folder::new("team");
    let log = folder.0.join("lines");
    let runners = folder.0.join("runners");
    let kept = Arc::new(Mutex::new(Vec::new()));
    let hears = kept.clone();
    let supervisor = Supervisor::start(
        // Signs in at once when it was started for a team without a session.
        script(format!(
            "read -r line; echo \"$line\" >>'{}'
             echo 'Server listening on http://127.0.0.1:1234'
             case \"$line\" in *team.invalid*null*|*null*team.invalid*) sleep 0.3; echo 'Session abc-123';; esac
             cat >/dev/null",
            log.display()
        )),
        Program {
            envs: vec![("ASMODEUS_DATA", folder.0.clone().into())],
            ..script(format!(
                "read -r line; echo \"$ASMODEUS_DATA\" >>'{}'; echo 'Runner listening on http://127.0.0.1:1235'; cat >/dev/null",
                runners.display()
            ))
        },
        ORIGIN.into(),
        new_secret().unwrap(),
        quick(),
        None,
        |_| {},
        move |address, session| {
            let mut kept = hears.lock().unwrap();
            kept.push((address.to_string(), session.to_string()));
        },
        |_, _| None,
    );
    assert_eq!(reach(&supervisor, Phase::Ready).team, None);
    let team = |session: Option<&str>| {
        Some(Team {
            address: "https://team.invalid".into(),
            session: session.map(String::from),
        })
    };
    supervisor.use_team(team(None));
    until("the second runner of the team", || lines(&runners) == 3);
    let state = reach(&supervisor, Phase::Ready);
    assert_eq!(state.team.as_deref(), Some("https://team.invalid"));
    assert_eq!(
        *kept.lock().unwrap(),
        [("https://team.invalid".to_string(), "abc-123".to_string())]
    );
    let read = std::fs::read_to_string(&runners).unwrap();
    let folders: Vec<_> = read.lines().collect();
    assert!(!folders[0].contains("team-https"), "{folders:?}");
    assert!(folders[1].ends_with("/team-https---team-invalid"));
    assert_eq!(folders[1], folders[2]);

    supervisor.use_team(team(Some("kept-before")));
    until("the third server", || lines(&log) == 3);
    supervisor.use_team(None);
    until("this computer alone", || {
        lines(&log) == 4 && supervisor.state().state == Phase::Ready
    });
    assert_eq!(supervisor.state().team, None);
    let read = std::fs::read_to_string(&log).unwrap();
    let said: Vec<_> = read.lines().collect();
    assert!(said[2].contains("kept-before") && !said[3].contains("team.invalid"));
}

/// The system refuses a command that is not allowed, and only in a real window.
#[test]
fn every_command_of_the_app_is_allowed_for_its_window() {
    let main = include_str!("../src/main.rs");
    let named = main
        .split_once("generate_handler![")
        .and_then(|(_, rest)| rest.split_once(']'))
        .unwrap()
        .0;
    let commands: Vec<_> = named
        .split(',')
        .map(str::trim)
        .filter(|one| !one.is_empty())
        .collect();
    assert!(commands.len() > 10, "{commands:?}");
    for command in commands {
        let built = include_str!("../build.rs");
        assert!(built.contains(&format!("\"{command}\"")), "{command}");
        let allowed = include_str!("../capabilities/main.json");
        let name = command.replace('_', "-");
        assert!(allowed.contains(&format!("\"allow-{name}\"")), "{command}");
    }
}

#[test]
fn a_move_leads_to_the_team_server_without_a_second_sign_in() {
    let folder = Folder::new("moved");
    let lines_of_server = folder.0.join("lines");
    let mut server = script(format!(
        "read -r line; echo \"$line\" >>'{}'
         echo 'Server listening on http://127.0.0.1:1'
         case \"$line\" in *'\"team\":null'*) sleep 0.3
           echo 'Moved nonsense'; echo 'Moved file:///etc abc'; echo 'Moved https://team.invalid new-session';; esac
         cat >/dev/null",
        lines_of_server.display()
    ));
    server.envs = vec![("ASMODEUS_DATA", folder.0.clone().into())];
    let supervisor = Supervisor::start(
        server,
        good("Runner"),
        ORIGIN.into(),
        new_secret().unwrap(),
        quick(),
        None,
        |_| {},
        |_, _| {},
        |to, session| {
            asmodeus_desktop::teams::address(to).map(|address| Team {
                address,
                session: Some(session.to_string()),
            })
        },
    );
    until("the start for the team", || {
        lines(&lines_of_server) == 2 && supervisor.state().team.is_some()
    });
    let said = std::fs::read_to_string(&lines_of_server).unwrap();
    let last = said.lines().last().unwrap();
    assert!(last.contains("https://team.invalid") && last.contains("new-session"));
    // It knows where the data can come back to.
    assert!(
        last.contains(&format!("\"home\":\"{}\"", folder.0.display())),
        "{last}"
    );
}
