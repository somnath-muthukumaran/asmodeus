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

This starts three programs:

| Program     | What you see             |
| ----------- | ------------------------ |
| Desktop app | A window titled Asmodeus |
| Server      | <http://127.0.0.1:4700>  |
| Runner      | <http://127.0.0.1:4701>  |

The desktop app also uses port 1420 while it runs this way. The first start takes a few minutes, because Rust builds the app.

To stop everything, press Ctrl+C in the terminal.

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
