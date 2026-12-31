//! Starts the server and the runner and watches them. Each gets the secret of
//! this start of the app in the first line of its standard input, and ends when
//! that input closes. So none is left, also when the app crashes.

use std::ffi::OsString;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use serde::Serialize;

/// How often a program is started again in one start of the app.
const AGAIN: u32 = 3;
/// How much of what a program wrote about an error is kept.
const KEPT: usize = 2000;
/// Tells a program where its data goes.
const DATA: &str = "ASMODEUS_DATA";

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    #[default]
    Starting,
    Ready,
    Stopped,
}

/// What the page is told.
#[derive(Clone, Default, PartialEq, Serialize)]
pub struct State {
    pub state: Phase,
    /// The address of the server.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub secret: Option<String>,
    /// The address of the team server, when the organisation has one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub team: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
}

// Written out, so that the secret never gets into a log.
impl std::fmt::Debug for State {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("State")
            .field("state", &self.state)
            .field("url", &self.url)
            .field("team", &self.team)
            .field("message", &self.message)
            .field("details", &self.details)
            .finish_non_exhaustive()
    }
}

/// Gets the address of a team server and the new session on it.
type SignedIn = dyn Fn(&str, &str) + Send;
/// Remembers a team server to which the data went. Nothing when it is none.
type Moved = dyn Fn(&str, &str) -> Option<Team> + Send;

/// The server of an organisation, and what an earlier sign-in left. The server
/// of this computer passes everything on to it, so that no page has the session.
#[derive(Clone, PartialEq)]
pub struct Team {
    pub address: String,
    pub session: Option<String>,
}

impl Team {
    /// A folder of its own for what the runner keeps, so that the work of two
    /// organisations never mixes.
    fn folder(&self) -> String {
        let name = self
            .address
            .replace(|c: char| !c.is_ascii_alphanumeric(), "-");
        format!("team-{name}")
    }
}

pub struct Program {
    pub command: PathBuf,
    pub args: Vec<OsString>,
    pub envs: Vec<(&'static str, OsString)>,
}

pub struct Times {
    /// Before the first new start. It doubles each time.
    pub pause: Duration,
    /// How long a program may take to say where it listens.
    pub start: Duration,
    /// How long a program may take to end before it is killed.
    pub end: Duration,
}

impl Default for Times {
    fn default() -> Self {
        Self {
            pause: Duration::from_millis(250),
            start: Duration::from_secs(30),
            end: Duration::from_secs(5),
        }
    }
}

/// Where the two programs are. A build for development takes them from the
/// repository; a release takes them from beside the app. In a build for
/// development, a file "sample" in the data folder makes the runner answer with
/// made-up words and start no coding tool. A release never looks for it.
pub fn programs(data: PathBuf) -> std::io::Result<(Program, Program)> {
    let (server, runner, node) = if cfg!(debug_assertions) {
        let apps = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
        (
            apps.join("server/dist/asmodeus-server"),
            apps.join(if data.join("sample").exists() {
                "runner/dev/main.ts"
            } else {
                "runner/src/main.ts"
            }),
            PathBuf::from("node"),
        )
    } else {
        let mut beside = std::env::current_exe()?;
        beside.pop();
        (
            beside.join("asmodeus-server"),
            beside.join("runner/main.ts"),
            beside.join("node"),
        )
    };
    Ok((
        Program {
            command: server,
            args: vec!["--app".into()],
            envs: vec![
                ("ASMODEUS_ADDRESS", "127.0.0.1:0".into()),
                (DATA, data.clone().into()),
            ],
        },
        Program {
            command: node,
            args: vec![runner.into(), "--app".into()],
            envs: vec![(DATA, data.into())],
        },
    ))
}

/// A new secret from the randomness of the system.
pub fn new_secret() -> Result<String, getrandom::Error> {
    let mut random = [0u8; 32];
    getrandom::fill(&mut random)?;
    Ok(random.iter().map(|byte| format!("{byte:02x}")).collect())
}

enum Order {
    Listening {
        slot: usize,
        start: u64,
        url: String,
    },
    Tell {
        line: String,
        done: Sender<bool>,
    },
    Session {
        start: u64,
        session: String,
    },
    /// The data went to a team server, on which the person is signed in already.
    Moved {
        start: u64,
        address: String,
        session: String,
    },
    Team(Option<Team>),
    Retry,
    Stop,
}

pub struct Supervisor {
    orders: Sender<Order>,
    state: Arc<Mutex<State>>,
    pids: Arc<Mutex<[Option<u32>; 2]>>,
    watcher: Mutex<Option<JoinHandle<()>>>,
}

impl Supervisor {
    /// `origin` is the one of the pages. `changed` is called with each new state,
    /// `signed_in` with each new session on a team server, and `moved` when the
    /// data went to one.
    #[allow(clippy::too_many_arguments)]
    pub fn start(
        server: Program,
        runner: Program,
        origin: String,
        secret: String,
        times: Times,
        team: Option<Team>,
        changed: impl Fn(&State) + Send + 'static,
        signed_in: impl Fn(&str, &str) + Send + 'static,
        moved: impl Fn(&str, &str) -> Option<Team> + Send + 'static,
    ) -> Self {
        let (orders, taken) = mpsc::channel();
        let state = Arc::new(Mutex::new(State::default()));
        let pids = Arc::new(Mutex::new([None; 2]));
        let watcher = Watcher {
            slots: [Slot::new("Server", server), Slot::new("Runner", runner)],
            origin,
            secret,
            times,
            orders: orders.clone(),
            state: state.clone(),
            pids: pids.clone(),
            team,
            changed: Box::new(changed),
            signed_in: Box::new(signed_in),
            moved: Box::new(moved),
            starts: 0,
            stopped: None,
        };
        let watcher = thread::spawn(move || watcher.watch(taken));
        Self {
            orders,
            state,
            pids,
            watcher: Mutex::new(Some(watcher)),
        }
    }

    pub fn state(&self) -> State {
        lock(&self.state).clone()
    }

    /// The process ids of the server and the runner that run now.
    pub fn pids(&self) -> [Option<u32>; 2] {
        *lock(&self.pids)
    }

    /// Starts both again after they stopped, and counts from the beginning.
    pub fn retry(&self) {
        let _ = self.orders.send(Order::Retry);
    }

    /// Ends both and starts them for a team server, or for this computer alone.
    pub fn use_team(&self, team: Option<Team>) {
        let _ = self.orders.send(Order::Team(team));
    }

    /// Writes a line to the runner, and waits until it is on its way. It is false
    /// when no runner is there.
    pub fn tell_runner(&self, line: String) -> bool {
        let (done, told) = mpsc::channel();
        self.orders.send(Order::Tell { line, done }).is_ok()
            && told.recv_timeout(Duration::from_secs(5)).unwrap_or(false)
    }

    /// Ends both programs and waits until they are gone.
    pub fn stop(&self) {
        let _ = self.orders.send(Order::Stop);
        if let Some(watcher) = lock(&self.watcher).take() {
            let _ = watcher.join();
        }
    }
}

impl Drop for Supervisor {
    fn drop(&mut self) {
        self.stop();
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

struct Running {
    child: Child,
    /// Dropped to ask the program to end.
    input: Option<ChildStdin>,
    errors: Arc<Mutex<Vec<u8>>>,
    /// Sends nothing; it closes when all errors are read.
    errors_read: Receiver<()>,
    url: Option<String>,
    start: u64,
    since: Instant,
}

struct Slot {
    name: &'static str,
    program: Program,
    running: Option<Running>,
    again: u32,
    not_before: Instant,
}

impl Slot {
    fn new(name: &'static str, program: Program) -> Self {
        Self {
            name,
            program,
            running: None,
            again: 0,
            not_before: Instant::now(),
        }
    }
}

struct Watcher {
    /// The server, then the runner.
    slots: [Slot; 2],
    origin: String,
    secret: String,
    times: Times,
    orders: Sender<Order>,
    state: Arc<Mutex<State>>,
    pids: Arc<Mutex<[Option<u32>; 2]>>,
    team: Option<Team>,
    changed: Box<dyn Fn(&State) + Send>,
    signed_in: Box<SignedIn>,
    moved: Box<Moved>,
    starts: u64,
    /// The sentence and the details, once a program could not be kept running.
    stopped: Option<(String, String)>,
}

impl Watcher {
    fn watch(mut self, orders: Receiver<Order>) {
        loop {
            match orders.recv_timeout(Duration::from_millis(20)) {
                Ok(Order::Listening { slot, start, url }) => {
                    if let Some(running) = &mut self.slots[slot].running
                        && running.start == start
                    {
                        running.url = Some(url);
                    }
                }
                Ok(Order::Retry) if self.stopped.is_some() => self.begin_again(),
                Ok(Order::Team(team)) => {
                    // The page hears that it changes before anything new is there.
                    self.end(&[0, 1]);
                    self.team = team;
                    self.begin_again();
                }
                Ok(Order::Session { start, session }) => {
                    let here = self.slots[0].running.as_ref().map(|r| r.start);
                    if let Some(team) = &mut self.team
                        && here == Some(start)
                    {
                        (self.signed_in)(&team.address, &session);
                        team.session = Some(session);
                        // It could do nothing before, and looks for work only at
                        // its start.
                        self.end(&[1]);
                    }
                }
                Ok(Order::Moved {
                    start,
                    address,
                    session,
                }) => {
                    let here = self.slots[0].running.as_ref().map(|r| r.start);
                    if self.team.is_none()
                        && here == Some(start)
                        && let Some(team) = (self.moved)(&address, &session)
                    {
                        self.end(&[0, 1]);
                        self.team = Some(team);
                        self.begin_again();
                    }
                }
                Ok(Order::Tell { line, done }) => {
                    let input = self.slots[1]
                        .running
                        .as_mut()
                        .and_then(|r| r.input.as_mut());
                    let told = input.is_some_and(|input| {
                        writeln!(input, "{line}")
                            .and_then(|()| input.flush())
                            .is_ok()
                    });
                    let _ = done.send(told);
                }
                Ok(Order::Retry) | Err(RecvTimeoutError::Timeout) => {}
                Ok(Order::Stop) | Err(RecvTimeoutError::Disconnected) => break,
            }
            if self.stopped.is_none() {
                self.look();
                self.start_what_is_missing();
            }
            self.tell();
        }
        self.end(&[0, 1]);
    }

    fn begin_again(&mut self) {
        self.stopped = None;
        for slot in &mut self.slots {
            slot.again = 0;
            slot.not_before = Instant::now();
        }
    }

    /// Finds programs that ended or never said where they listen.
    fn look(&mut self) {
        for i in 0..self.slots.len() {
            let Some(running) = &mut self.slots[i].running else {
                continue;
            };
            let ended = !matches!(running.child.try_wait(), Ok(None));
            let silent = running.url.is_none() && running.since.elapsed() > self.times.start;
            if !ended && !silent {
                continue;
            }
            if !ended {
                let _ = running.child.kill();
                let _ = running.child.wait();
            }
            let _ = running.errors_read.recv_timeout(Duration::from_millis(200));
            let errors = last(&lock(&running.errors), KEPT);
            self.slots[i].running = None;
            // The runner knows the address of this server only.
            if i == 0 {
                self.end(&[1]);
            }
            self.failed(i, errors);
            if self.stopped.is_some() {
                return;
            }
        }
    }

    fn failed(&mut self, i: usize, details: String) {
        let slot = &mut self.slots[i];
        if slot.again < AGAIN {
            slot.not_before = Instant::now() + self.times.pause * 2u32.pow(slot.again);
            slot.again += 1;
            return;
        }
        let message = format!(
            "The {} stopped and could not be started again.",
            slot.name.to_lowercase()
        );
        self.stopped = Some((message, details));
        self.end(&[0, 1]);
    }

    fn start_what_is_missing(&mut self) {
        for i in 0..self.slots.len() {
            if self.stopped.is_some() {
                return;
            }
            let slot = &self.slots[i];
            if slot.running.is_some() || Instant::now() < slot.not_before {
                continue;
            }
            let line = if i == 0 {
                // The folder of this computer alone, to which the data can come back.
                let home = self.slots[0]
                    .program
                    .envs
                    .iter()
                    .find(|(name, _)| *name == DATA)
                    .map(|(_, folder)| folder.to_string_lossy());
                let team = self.team.as_ref().map(|team| {
                    serde_json::json!({ "address": team.address, "session": team.session, "home": home })
                });
                serde_json::json!({ "secret": self.secret, "origin": self.origin, "team": team })
            } else {
                let Some(url) = self.slots[0].running.as_ref().and_then(|r| r.url.clone()) else {
                    continue;
                };
                serde_json::json!({ "secret": self.secret, "server": url })
            };
            self.starts += 1;
            match self.spawn(i, &line.to_string()) {
                Ok(running) => self.slots[i].running = Some(running),
                Err(error) => {
                    let program = self.slots[i].program.command.display();
                    let details = format!("{program}: {error}");
                    self.failed(i, details);
                }
            }
        }
    }

    fn spawn(&self, i: usize, line: &str) -> std::io::Result<Running> {
        let slot = &self.slots[i];
        let mut command = Command::new(&slot.program.command);
        command
            .args(&slot.program.args)
            .envs(slot.program.envs.iter().map(|(k, v)| (k, v)));
        if let Some(team) = &self.team
            && let Some((name, data)) = slot.program.envs.iter().find(|(k, _)| *k == DATA)
        {
            command.env(name, PathBuf::from(data).join(team.folder()));
        }
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()?;
        let mut input = child.stdin.take();
        let output = child.stdout.take();
        let error_output = child.stderr.take();
        if let Some(input) = &mut input {
            // A program that has ended already is found by the watcher.
            let _ = writeln!(input, "{line}").and_then(|()| input.flush());
        }

        let start = self.starts;
        let orders = self.orders.clone();
        let said = format!("{} listening on ", slot.name);
        thread::spawn(move || {
            let Some(output) = output else { return };
            // Read to the end, so that the program never waits to write.
            for line in BufReader::new(output).split(b'\n').map_while(Result::ok) {
                let line = String::from_utf8_lossy(&line);
                if i == 0
                    && let Some(session) = line.trim_end().strip_prefix("Session ")
                {
                    let session = session.to_string();
                    let _ = orders.send(Order::Session { start, session });
                }
                if i == 0
                    && let Some((address, session)) = line
                        .trim_end()
                        .strip_prefix("Moved ")
                        .and_then(|rest| rest.split_once(' '))
                {
                    let _ = orders.send(Order::Moved {
                        start,
                        address: address.to_string(),
                        session: session.to_string(),
                    });
                }
                if let Some(url) = line.trim_end().strip_prefix(&said)
                    && local(url)
                {
                    let url = url.to_string();
                    let _ = orders.send(Order::Listening {
                        slot: i,
                        start,
                        url,
                    });
                }
            }
        });

        let errors = Arc::new(Mutex::new(Vec::new()));
        let (done, errors_read) = mpsc::channel();
        let kept = errors.clone();
        let secret = self.secret.clone();
        thread::spawn(move || {
            let _done: Sender<()> = done;
            let Some(mut error_output) = error_output else {
                return;
            };
            let mut chunk = [0u8; 4096];
            while let Ok(read @ 1..) = error_output.read(&mut chunk) {
                keep(&mut lock(&kept), &chunk[..read], &secret);
            }
        });

        Ok(Running {
            child,
            input,
            errors,
            errors_read,
            url: None,
            start,
            since: Instant::now(),
        })
    }

    /// Closes the input of the programs, waits, and kills what is still there.
    fn end(&mut self, which: &[usize]) {
        for &i in which {
            if let Some(running) = &mut self.slots[i].running {
                running.input = None;
            }
        }
        let until = Instant::now() + self.times.end;
        for &i in which {
            let Some(mut running) = self.slots[i].running.take() else {
                continue;
            };
            while matches!(running.child.try_wait(), Ok(None)) {
                if Instant::now() >= until {
                    let _ = running.child.kill();
                    let _ = running.child.wait();
                    break;
                }
                thread::sleep(Duration::from_millis(10));
            }
        }
    }

    fn tell(&self) {
        *lock(&self.pids) = [0, 1].map(|i| self.slots[i].running.as_ref().map(|r| r.child.id()));
        let [server, runner] =
            [0, 1].map(|i| self.slots[i].running.as_ref().and_then(|r| r.url.clone()));
        let state = if let Some((message, details)) = &self.stopped {
            State {
                state: Phase::Stopped,
                team: self.team.as_ref().map(|team| team.address.clone()),
                message: Some(message.clone()),
                details: Some(details.clone()),
                ..State::default()
            }
        } else if let (Some(url), Some(_)) = (server, runner) {
            State {
                state: Phase::Ready,
                url: Some(url),
                secret: Some(self.secret.clone()),
                team: self.team.as_ref().map(|team| team.address.clone()),
                ..State::default()
            }
        } else {
            State::default()
        };
        {
            let mut told = lock(&self.state);
            if *told == state {
                return;
            }
            *told = state.clone();
        }
        (self.changed)(&state);
    }
}

fn local(url: &str) -> bool {
    url.strip_prefix("http://127.0.0.1:")
        .is_some_and(|port| port.parse::<u16>().is_ok())
}

/// Adds what a program wrote, takes the secret out and drops the oldest part.
fn keep(kept: &mut Vec<u8>, more: &[u8], secret: &str) {
    kept.extend_from_slice(more);
    let secret = secret.as_bytes();
    while let Some(at) = kept
        .windows(secret.len().max(1))
        .position(|part| part == secret)
    {
        kept.splice(at..at + secret.len(), *b"[secret]");
    }
    // More than is shown, so that what is left of a secret at the cut is not.
    let extra = kept.len().saturating_sub(2 * KEPT);
    kept.drain(..extra);
}

fn last(kept: &[u8], count: usize) -> String {
    let text = String::from_utf8_lossy(kept);
    let skip = text.chars().count().saturating_sub(count);
    text.chars()
        .skip(skip)
        .collect::<String>()
        .trim()
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_secret_is_taken_out_also_when_it_comes_in_two_parts() {
        let secret = "0123456789".repeat(6);
        let mut kept = Vec::new();
        keep(
            &mut kept,
            format!("before {}", &secret[..20]).as_bytes(),
            &secret,
        );
        keep(
            &mut kept,
            format!("{} after", &secret[20..]).as_bytes(),
            &secret,
        );
        assert_eq!(last(&kept, KEPT), "before [secret] after");
    }

    #[test]
    fn only_the_last_part_is_kept() {
        let mut kept = Vec::new();
        keep(&mut kept, "a".repeat(10_000).as_bytes(), "secret");
        keep(&mut kept, b"end", "secret");
        assert_eq!(last(&kept, KEPT).len(), KEPT);
        assert!(last(&kept, KEPT).ends_with("end"));
    }

    #[test]
    fn a_new_secret_is_long_and_new() {
        let first = new_secret().unwrap();
        assert_eq!(first.len(), 64);
        assert_ne!(first, new_secret().unwrap());
    }
}
