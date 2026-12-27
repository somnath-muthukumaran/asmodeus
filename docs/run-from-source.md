# Run Asmodeus from source

These steps are for macOS and Ubuntu. Asmodeus is in early development: it starts, but it has no features yet.

## What to install

First, the tools your system needs to build a desktop app.

On macOS, the Xcode command line tools:

```sh
xcode-select --install
```

On Ubuntu:

```sh
sudo apt update
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

Then, on both:

- Git
- [pnpm](https://pnpm.io/installation)
- [Go](https://go.dev/doc/install)
- [Rust](https://rustup.rs), installed with rustup

You do not need to install Node.js. pnpm downloads the right version for this project. pnpm, Go and rustup also switch to the versions this project asks for.

## Get the code and install

```sh
git clone https://github.com/somnath-muthukumaran/asmodeus.git
cd asmodeus
pnpm install
```

## Start

```sh
pnpm start
```

This opens a window titled Asmodeus. The app starts its own server and runner, each on a free port, and ends them when you close it. The first start takes a few minutes, because Rust builds the app.

While it runs this way, the app uses port 1420. Your data is in the folder of the app. To use another folder, set `ASMODEUS_DATA`.

To stop everything, close the window, or press Ctrl+C in the terminal.

### With sample data

To try the app with something in it, start it with a made-up organisation:

```sh
pnpm sample
pnpm sample --alone   # the same, with one person only
```

Each time the data goes into a new folder in the temporary folder, and its path is printed. Your own data is not touched.

The sample can be moved on without an agent. Start the server on that folder with `ASMODEUS_DATA=<folder> pnpm --filter @asmodeus/server start`, then run `node e2e/play.ts --url http://127.0.0.1:4700 --session-file <folder>/session`.

The tests in a browser need Playwright browsers. Install them once with `pnpm --filter @asmodeus/e2e exec playwright install webkit chromium`, then run `pnpm --filter @asmodeus/e2e test:browser`.

### Without the desktop app

`pnpm --filter @asmodeus/server start` listens on <http://127.0.0.1:4700>, and `pnpm --filter @asmodeus/runner start` on <http://127.0.0.1:4701>.

## Other commands

Run them in the project folder.

| Command       | What it does                            |
| ------------- | --------------------------------------- |
| `pnpm build`  | Builds all programs                     |
| `pnpm test`   | Runs the tests                          |
| `pnpm lint`   | Checks formatting, code rules and types |
| `pnpm format` | Formats the code and writes the changes |

`pnpm build` puts the desktop app at `apps/desktop/src-tauri/target/release/asmodeus-desktop`. It does not make an installer.

## Where the versions are set

| What                | File                                               |
| ------------------- | -------------------------------------------------- |
| pnpm and Node.js    | `package.json`                                     |
| JavaScript packages | `pnpm-workspace.yaml`                              |
| Go                  | `go.mod` in `apps/server` and `packages/contracts` |
| Rust                | `rust-toolchain.toml`                              |
| Rust packages       | `apps/desktop/src-tauri/Cargo.toml`                |
