use std::sync::Mutex;
use std::borrow::Cow;
use tao::{
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoop},
    window::WindowBuilder,
};
use wry::{
    http::{header::{CONTENT_TYPE, ACCESS_CONTROL_ALLOW_ORIGIN}, Response},
    WebViewBuilder,
};

mod wasm_engine;
use wasm_engine::WasmEngine;

// Embed frontend assets at compile time for single-binary portability
const INDEX_HTML: &[u8] = include_bytes!("frontend/index.html");
const STYLE_CSS: &[u8] = include_bytes!("frontend/style.css");
const MAIN_JS: &[u8] = include_bytes!("frontend/main.js");

fn main() -> anyhow::Result<()> {
    // Look for app.wasm in current dir or fallback locations
    let wasm_path = std::env::current_dir()?.join("app.wasm");
    let wasm_bytes = std::fs::read(&wasm_path)
        .or_else(|_| std::fs::read("app.wasm"))
        .or_else(|_| std::fs::read("../app.wasm"))
        .or_else(|_| std::fs::read("target/wasm32-unknown-unknown/release/wasm_guest.wasm"))
        .expect("Could not find 'app.wasm'. Please compile the guest WebAssembly module first.");
        
    let engine = WasmEngine::new(&wasm_bytes)?;
    let engine_mutex = Mutex::new(engine);

    let event_loop = EventLoop::new();
    let window = WindowBuilder::new()
        .with_title("WASABI - High-Speed Binary IPC Runtime")
        .with_inner_size(tao::dpi::LogicalSize::new(1050.0, 750.0))
        .build(&event_loop)?;

    let builder = WebViewBuilder::new()
        // Register custom protocol: app://
        .with_custom_protocol("app".into(), move |_webview_id, request| {
            let path = request.uri().path();
            
            // Route API calls
            if path == "/api/run" {
                let body = request.body();
                let mut engine = engine_mutex.lock().unwrap();
                match engine.run_ipc(body) {
                    Ok(out_bytes) => {
                        Response::builder()
                            .header(CONTENT_TYPE, "application/octet-stream")
                            .header(ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                            .body(Cow::from(out_bytes))
                            .unwrap()
                    }
                    Err(e) => {
                        Response::builder()
                            .status(500)
                            .header(CONTENT_TYPE, "text/plain")
                            .header(ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                            .body(Cow::from(e.to_string().into_bytes()))
                            .unwrap()
                    }
                }
            } else {
                // Route static assets
                let (mime, content) = match path {
                    "/" | "/index.html" => ("text/html", INDEX_HTML),
                    "/style.css" => ("text/css", STYLE_CSS),
                    "/main.js" => ("application/javascript", MAIN_JS),
                    _ => ("text/plain", &[][..]),
                };
                
                Response::builder()
                    .header(CONTENT_TYPE, mime)
                    .header(ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                    .body(Cow::from(content))
                    .unwrap()
            }
        })
        .with_url("app://localhost/index.html");

    #[cfg(any(
        target_os = "windows",
        target_os = "macos",
        target_os = "ios",
        target_os = "android"
    ))]
    let _webview = builder.build(&window)?;

    #[cfg(not(any(
        target_os = "windows",
        target_os = "macos",
        target_os = "ios",
        target_os = "android"
    )))]
    let _webview = {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        let vbox = window.default_vbox().unwrap();
        builder.build_gtk(vbox)?
    };

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *control_flow = ControlFlow::Exit,
            _ => (),
        }
    });
}
