// Colab Video Studio masaustu kabugu.
//
// Kabuk ince tutulur: Python motorunu (`studio serve`) bos bir geri-dongu portunda baslatir,
// hazir olunca pencereyi motorun sundugu arayuze yonlendirir, kapanirken motoru durdurur.
// Arayuz ile motor arasindaki butun konusma HTTP uzerindendir; Tauri IPC kullanilmaz.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::hash_map::RandomState;
use std::fs::{self, File};
use std::hash::{BuildHasher, Hasher};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use tauri::webview::NewWindowResponse;
use tauri::{Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};

const READY_TIMEOUT: Duration = Duration::from_secs(90);

struct EngineState {
    child: Child,
    port: u16,
    token: String,
}

struct Engine(Mutex<Option<EngineState>>);

/// Isletim sistemi rastgeleligiyle 256-bit (64 hex) oturum anahtari uretir.
fn gen_token() -> String {
    let pid = std::process::id();
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut out = String::with_capacity(64);
    for i in 0u64..4 {
        let mut h = RandomState::new().build_hasher();
        h.write_u32(pid);
        h.write_u128(nanos);
        h.write_u64(i);
        out.push_str(&format!("{:016x}", h.finish()));
    }
    out
}

/// Motorun nasil calistirilacagi: program, on argumanlar, calisma klasoru, varsayilan calisma alani.
struct Launch {
    program: PathBuf,
    args: Vec<String>,
    cwd: Option<PathBuf>,
    workspace: PathBuf,
    kind: &'static str,
}

fn home_dir() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn studio_home() -> PathBuf {
    std::env::var_os("STUDIO_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home_dir().join(".colab-video-studio"))
}

fn user_workspace() -> PathBuf {
    home_dir().join("Documents").join("Colab Video Studio")
}

fn exe_name(base: &str) -> String {
    if cfg!(windows) {
        format!("{base}.exe")
    } else {
        base.to_string()
    }
}

/// Gelistirme: derlenen kabuk depo icindeyse (`ui/src-tauri/target/...`) deponun sanal ortamini kullan.
fn repo_root(exe: &Path) -> Option<PathBuf> {
    exe.ancestors()
        .find(|d| d.join("pyproject.toml").is_file() && d.join("src").join("studio").is_dir())
        .map(Path::to_path_buf)
}

fn resolve_engine() -> Result<Launch, String> {
    let override_ws = std::env::var_os("STUDIO_WORKSPACE").map(PathBuf::from);
    // 1) Acik secim.
    if let Some(p) = std::env::var_os("STUDIO_ENGINE").map(PathBuf::from) {
        if !p.is_file() {
            return Err(format!("STUDIO_ENGINE bulunamadi: {}", p.display()));
        }
        return Ok(Launch {
            program: p,
            args: vec![],
            cwd: None,
            workspace: override_ws.unwrap_or_else(user_workspace),
            kind: "STUDIO_ENGINE",
        });
    }
    let exe = std::env::current_exe().map_err(|e| format!("kabuk yolu okunamadi: {e}"))?;
    let dir = exe.parent().unwrap_or(Path::new(".")).to_path_buf();
    // 2) Paketle gelen motor (kabugun yaninda).
    let bundled = dir.join(exe_name("studio-engine"));
    if bundled.is_file() {
        return Ok(Launch {
            program: bundled,
            args: vec![],
            cwd: None,
            workspace: override_ws.unwrap_or_else(user_workspace),
            kind: "paket",
        });
    }
    // 3) Depodan calisan gelistirme kabugu.
    if let Some(root) = repo_root(&exe) {
        let py = if cfg!(windows) {
            root.join(".venv").join("Scripts").join("python.exe")
        } else {
            root.join(".venv").join("bin").join("python")
        };
        if py.is_file() {
            return Ok(Launch {
                program: py,
                args: vec!["-m".into(), "studio.cli".into()],
                workspace: override_ws.unwrap_or_else(|| root.join("projects")),
                cwd: Some(root),
                kind: "depo",
            });
        }
        return Err(format!("sanal ortam yok: {} (once `python -m venv .venv` ve `pip install -e .`)", py.display()));
    }
    Err(format!("motor bulunamadi: {} yok ve STUDIO_ENGINE ayarli degil", bundled.display()))
}

fn free_port() -> Result<u16, String> {
    let l = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("bos port alinamadi: {e}"))?;
    Ok(l.local_addr().map_err(|e| e.to_string())?.port())
}

fn log_path() -> PathBuf {
    studio_home().join("engine.log")
}

#[cfg(target_os = "macos")]
fn enriched_macos_path() -> std::ffi::OsString {
    let mut entries: Vec<PathBuf> = Vec::new();
    if let Some(current) = std::env::var_os("PATH") {
        entries.extend(std::env::split_paths(&current));
    }
    let home = home_dir();
    let extras = [
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/opt/homebrew/sbin"),
        PathBuf::from("/usr/local/bin"),
        home.join(".local/bin"),
        home.join(".bun/bin"),
        home.join(".cargo/bin"),
    ];
    for p in extras {
        if !entries.iter().any(|e| e == &p) {
            entries.push(p);
        }
    }
    std::env::join_paths(entries).unwrap_or_else(|_| std::ffi::OsString::from("/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"))
}

fn spawn_engine(l: &Launch, port: u16, token: &str) -> Result<Child, String> {
    fs::create_dir_all(&l.workspace).map_err(|e| format!("calisma alani olusturulamadi ({}): {e}", l.workspace.display()))?;
    fs::create_dir_all(studio_home()).map_err(|e| format!("ayar klasoru olusturulamadi: {e}"))?;
    let log = File::create(log_path()).map_err(|e| format!("gunluk dosyasi acilamadi: {e}"))?;
    let err = log.try_clone().map_err(|e| e.to_string())?;
    let mut cmd = Command::new(&l.program);
    cmd.args(&l.args)
        .arg("serve")
        .arg("--port")
        .arg(port.to_string())
        .arg("--workspace")
        .arg(&l.workspace)
        .env("PYTHONUNBUFFERED", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .env("STUDIO_TOKEN", token)
        .stdin(Stdio::null())
        .stdout(Stdio::from(log))
        .stderr(Stdio::from(err));
    if let Some(cwd) = &l.cwd {
        cmd.current_dir(cwd);
    }
    #[cfg(target_os = "macos")]
    {
        // Finder/Applications'tan acilan .app minimal PATH alir; Homebrew/Claude/ffmpeg bulunabilsin.
        cmd.env("PATH", enriched_macos_path());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: konsol penceresi acilmasin
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // Kendi surec grubunda baslat ki kapanista PyInstaller alt surecleri de tek seferde sonlansin.
        cmd.process_group(0);
    }
    cmd.spawn().map_err(|e| format!("motor calistirilamadi ({}): {e}", l.program.display()))
}

/// Motor portu dinlemeye baslayana kadar bekler; motor erken cikarsa hata doner.
fn wait_ready(engine: &Engine, port: u16) -> Result<(), String> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let start = Instant::now();
    loop {
        if TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok() {
            return Ok(());
        }
        if let Some(state) = engine.0.lock().unwrap().as_mut() {
            if let Ok(Some(status)) = state.child.try_wait() {
                return Err(format!("motor acilirken kapandi ({status})"));
            }
        }
        if start.elapsed() > READY_TIMEOUT {
            return Err(format!("motor {} saniyede hazir olmadi", READY_TIMEOUT.as_secs()));
        }
        thread::sleep(Duration::from_millis(150));
    }
}

/// Motorun acik Colab oturumlarini kapatip temizce cikmasi icin /api/shutdown ister.
fn request_shutdown(port: u16, token: &str) {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    if let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_secs(1)) {
        let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
        let _ = stream.set_read_timeout(Some(Duration::from_secs(7)));
        let req = format!(
            "POST /api/shutdown HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nX-Studio-Token: {token}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        );
        if stream.write_all(req.as_bytes()).is_ok() {
            let mut buf = [0u8; 512];
            let _ = stream.read(&mut buf);
        }
    }
}

fn stop_engine(engine: &Engine) {
    if let Some(mut state) = engine.0.lock().unwrap().take() {
        // Once temiz kapanis iste: Python acik Colab oturumlarini (KEEPER + calisan is) kredi yakmadan kapatsin.
        request_shutdown(state.port, &state.token);
        let deadline = Instant::now() + Duration::from_secs(3);
        while Instant::now() < deadline {
            if let Ok(Some(_)) = state.child.try_wait() {
                return;
            }
            thread::sleep(Duration::from_millis(100));
        }
        // Temiz kapanis zamaninda bitmezse surec agacini zorla kapat (yetim surec kalmasin).
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = Command::new("taskkill")
                .args(["/PID", &state.child.id().to_string(), "/T", "/F"])
                .creation_flags(0x0800_0000)
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
        #[cfg(unix)]
        {
            let pgid = format!("-{}", state.child.id());
            let _ = Command::new("/bin/kill")
                .args(["-TERM", "--", &pgid])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
            let deadline = Instant::now() + Duration::from_secs(3);
            while Instant::now() < deadline {
                if let Ok(Some(_)) = state.child.try_wait() {
                    return;
                }
                thread::sleep(Duration::from_millis(100));
            }
            let _ = Command::new("/bin/kill")
                .args(["-KILL", "--", &pgid])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
        let _ = state.child.kill();
        let _ = state.child.wait();
    }
}

fn log_tail() -> String {
    let text = fs::read_to_string(log_path()).unwrap_or_default();
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(25)..].join("\n")
}

fn js_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => {}
            '<' => out.push_str("\\u003c"),
            c if (c as u32) < 0x20 => out.push(' '),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn is_local(url: &Url, port: u16) -> bool {
    match url.scheme() {
        "tauri" | "about" | "data" | "blob" => true,
        "http" | "https" => match url.host_str() {
            Some("tauri.localhost") => true,
            Some("127.0.0.1") | Some("localhost") => url.port() == Some(port),
            _ => false,
        },
        _ => false,
    }
}

fn main() {
    let port = free_port();
    let app = tauri::Builder::default()
        // Program ikinci kez acilirsa yeni bir motor baslatmak yerine acik pencere one getirilir.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .manage(Engine(Mutex::new(None)))
        .setup(move |app| {
            let nav_port = port.clone().unwrap_or(0);
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Colab Video Studio")
                .inner_size(1480.0, 920.0)
                .min_inner_size(1100.0, 680.0)
                // Tauri'nin kendi surukle-birak yakalayicisi kapali: arayuz klasor birakmayi HTML5 ile okuyor.
                .disable_drag_drop_handler()
                .on_navigation(move |url| {
                    // Motorun disindaki her adres (lisans sayfalari, Hugging Face...) varsayilan tarayicida acilir.
                    if is_local(url, nav_port) {
                        return true;
                    }
                    let _ = open::that(url.as_str());
                    false
                })
                .on_new_window(|url, _features| {
                    // target="_blank" baglantilari ikinci bir pencere degil, tarayici acar.
                    if matches!(url.scheme(), "http" | "https") {
                        let _ = open::that(url.as_str());
                    }
                    NewWindowResponse::Deny
                })
                .build()?;

            let handle = app.handle().clone();
            let port = port.clone();
            thread::spawn(move || {
                let engine = handle.state::<Engine>();
                let _ = fs::remove_file(log_path()); // onceki calistirmanin gunlugu hata ekranina karismasin
                let started = port.and_then(|p| {
                    let launch = resolve_engine()?;
                    let token = gen_token();
                    let child = spawn_engine(&launch, p, &token)?;
                    *engine.0.lock().unwrap() = Some(EngineState { child, port: p, token });
                    println!("motor ({}) baslatildi: port {p}, calisma alani {}", launch.kind, launch.workspace.display());
                    wait_ready(&engine, p)?;
                    Ok(p)
                });
                match started {
                    Ok(p) => {
                        let url = Url::parse(&format!("http://127.0.0.1:{p}/")).expect("gecerli adres");
                        if let Err(e) = window.navigate(url) {
                            eprintln!("arayuz acilamadi: {e}");
                        }
                    }
                    Err(message) => {
                        eprintln!("motor baslatilamadi: {message}");
                        let tail = log_tail();
                        let detail = if tail.trim().is_empty() {
                            String::new()
                        } else {
                            format!("{tail}\n\nGünlük: {}", log_path().display())
                        };
                        let _ = window.eval(&format!(
                            "window.__studioError({}, {})",
                            js_string(&message),
                            js_string(detail.trim())
                        ));
                    }
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Tauri uygulamasi kurulamadi");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            stop_engine(&handle.state::<Engine>());
        }
    });
}
