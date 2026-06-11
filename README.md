# WASABI (WASI + WebView Application Shell Interface)

WASABI is a high-performance desktop application framework that combines **`tao`** (windowing), **`wry`** (webview), and **`wasmtime`** (WebAssembly host) using a zero-JSON, binary-only IPC protocol.

It provides a modern, fast, and sandboxed alternative to Electron/Tauri by running WebAssembly (WASI) modules in the backend and rendering HTML/CSS/JS in the frontend.

## Key Features

- **WASI Runtime**: Embedded `wasmtime` engine to execute WebAssembly modules compiled to the `wasm32-wasip1` target.
- **Ultra-Fast Hybrid IPC**: Uses custom `app://` protocol and a hybrid **JSON-Header + Binary-Payload** structure to bypass JSON serialization overhead, copying binary data (like pixels) directly to/from Wasmtime linear memory.
- **Decoupled Architecture**: The host desktop shell is a generic binary transport; you can add, remove, or change Wasm backend functions without recompiling the native host.
- **CLI Scaffolder**: Scaffolds new projects with a single command, automatically renaming crates, binaries, and titles.

## Repository Structure

- `cli/`: Node.js CLI tool (`create-wasabi-app`) to generate new projects.
- `template/`: The boilerplate template containing the Host shell, WASI Guest code, and the frontend dashboard.

## Scaffolding a New Project

To create a new WASABI project:

```bash
# Clone the repository
git clone https://github.com/fukayatti/WASABI.git

# Run the scaffolder
node WASABI/cli/index.js ~/my-new-wasabi-app
```

### Running Your App

Once scaffolded, navigate to your new project directory and run the build script (requires a GUI session):

```bash
cd ~/my-new-wasabi-app
./build.sh
```

This will:
1. Compile the guest Wasm module to `wasm32-wasip1`.
2. Compile the native host desktop shell.
3. Launch the application window.

## License

MIT
