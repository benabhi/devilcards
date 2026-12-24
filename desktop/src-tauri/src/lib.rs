mod db;

use db::{Db, Info, Op, Summary};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use tauri::http::{header, Response, StatusCode};
use tauri::ipc::{InvokeBody, Request};
use tauri::{Manager, State};

type DbState = Arc<Db>;

/* ---------- Comandos que usa la interfaz ---------- */

/// Todo el contenido de la base, en un solo JSON (se arma en Rust sin re-serializar).
#[tauri::command]
async fn load_all(db: State<'_, DbState>) -> Result<tauri::ipc::Response, String> {
    db.load_all().map(tauri::ipc::Response::new)
}

/// Lote de cambios: [{k, id, d}] — d = objeto a guardar, o null para borrar.
#[tauri::command]
async fn save(db: State<'_, DbState>, ops: Vec<Op>) -> Result<usize, String> {
    db.save(&ops)
}

#[tauri::command]
async fn set_prefs(db: State<'_, DbState>, prefs: Box<serde_json::value::RawValue>) -> Result<(), String> {
    db.set_prefs(prefs.get())
}

static SEQ: AtomicU32 = AtomicU32::new(0);

/// Guarda una foto. El cuerpo viaja crudo (sin base64); tipo y tamaño van en encabezados.
#[tauri::command]
async fn put_asset(db: State<'_, DbState>, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Falta el archivo".into());
    };
    if bytes.is_empty() || bytes.len() > 512 * 1024 * 1024 {
        return Err("El archivo es demasiado grande (máx. 512 MB)".into());
    }
    let h = request.headers();
    let mime = h
        .get("x-mime")
        .and_then(|v| v.to_str().ok())
        .filter(|m| m.len() < 100 && m.contains('/') && !m.contains(['\r', '\n']))
        .unwrap_or("application/octet-stream")
        .to_ascii_lowercase();
    // con x-id viene del repo de GitHub: ya tiene nombre
    if let Some(id) = h.get("x-id").and_then(|v| v.to_str().ok()) {
        db.put_remote(id, bytes)?;
        return Ok(id.to_string());
    }
    let id = format!(
        "a-{:x}{:04x}{}",
        db::now_ms(),
        SEQ.fetch_add(1, Ordering::Relaxed) & 0xffff,
        db::ext_of(&mime).map(|e| format!(".{e}")).unwrap_or_default()
    );
    db.put_asset(&id, &mime, 0, 0, bytes)?;
    Ok(id)
}

#[tauri::command]
async fn db_info(db: State<'_, DbState>) -> Result<Info, String> {
    Ok(db.info())
}

#[tauri::command]
async fn export_db(db: State<'_, DbState>, path: PathBuf) -> Result<u64, String> {
    db.export_to(&path)
}

#[tauri::command]
async fn inspect_db(path: PathBuf) -> Result<Summary, String> {
    Db::inspect(&path)
}

#[tauri::command]
async fn import_db(db: State<'_, DbState>, path: PathBuf, replace: bool) -> Result<(), String> {
    if path == db.path {
        return Err("Esa es la base que ya estás usando".into());
    }
    db.import_from(&path, replace)
}

/// Respaldo con nombre en la carpeta de respaldos, antes de un cambio grande hecho desde la interfaz.
#[tauri::command]
async fn backup_now(db: State<'_, DbState>, tag: String) -> Result<(), String> {
    if tag.is_empty() || tag.len() > 40 || !tag.bytes().all(|b| b.is_ascii_lowercase() || b == b'-') {
        return Err("Nombre de respaldo no válido".into());
    }
    db.backup(Some(&tag)).map(|_| ())
}

/* ---------- Sincronización con GitHub ----------
   El motor es sync/github.js, el mismo de la versión online. Acá está solo dónde guarda. */

#[tauri::command]
async fn sync_load(db: State<'_, DbState>) -> Result<tauri::ipc::Response, String> {
    db.sync_load().map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn sync_save(
    db: State<'_, DbState>,
    rec: Vec<Op>,
    base: Vec<Op>,
    meta: Option<Box<serde_json::value::RawValue>>,
    clear_base: bool,
) -> Result<(), String> {
    db.sync_save(&rec, &base, meta.as_ref().map(|m| m.get()), clear_base)
}

#[tauri::command]
async fn sync_file_ids(db: State<'_, DbState>) -> Result<Vec<String>, String> {
    db.sync_file_ids()
}

#[tauri::command]
async fn sync_file(db: State<'_, DbState>, id: String) -> Result<Option<(String, Option<String>)>, String> {
    db.sync_file(&id)
}

/// `set` trae solo lo que cambia: {sha: texto o null, up: bool}
#[tauri::command]
async fn sync_set_file(db: State<'_, DbState>, id: String, set: serde_json::Map<String, serde_json::Value>) -> Result<(), String> {
    db.sync_set_file(&id, set.get("sha").map(|v| v.as_str()), set.get("up").and_then(|v| v.as_bool()))
}

/// La clave de GitHub va en el almacén de credenciales del sistema (Windows, macOS o el llavero de Linux),
/// cifrada por él. Nunca se escribe en la base, los respaldos ni las exportaciones.
fn key_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new("DevilCards", "github").map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_key_get() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| match key_entry()?.get_password() {
        Ok(k) => Ok(Some(k)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Sin clave, la borra.
#[tauri::command]
async fn sync_key_set(key: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || match key {
        Some(k) => key_entry()?.set_password(&k).map_err(|e| e.to_string()),
        None => match key_entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        },
    })
    .await
    .map_err(|e| e.to_string())?
}

/* ---------- Actualizaciones ----------
   La lista de versiones y los instaladores están en los releases del repo. Cada instalador viene firmado:
   si la firma no coincide con la clave pública de tauri.conf.json, no se instala. */

#[derive(Default)]
struct Pending(std::sync::Mutex<Option<(tauri_plugin_updater::Update, Vec<u8>)>>);

#[derive(serde::Serialize)]
struct NewVersion {
    version: String,
    notes: String,
}

#[tauri::command]
async fn update_check(app: tauri::AppHandle, pending: State<'_, Pending>) -> Result<Option<NewVersion>, String> {
    use tauri_plugin_updater::UpdaterExt;
    let handle = app.clone();
    let found = app
        .updater_builder()
        .timeout(std::time::Duration::from_secs(300))
        // en Windows la app se cierra sola para instalar: antes se cierra bien la base
        .on_before_exit(move || {
            if let Some(db) = handle.try_state::<DbState>() {
                db.close();
            }
        })
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    let info = found.as_ref().map(|u| NewVersion { version: u.version.clone(), notes: u.body.clone().unwrap_or_default() });
    *pending.0.lock().unwrap_or_else(|p| p.into_inner()) = found.map(|u| (u, Vec::new()));
    Ok(info)
}

/// Baja el instalador y comprueba la firma. Avisa el avance de 0 a 1.
#[tauri::command]
async fn update_download(pending: State<'_, Pending>, progress: tauri::ipc::Channel<f64>) -> Result<(), String> {
    let update = pending.0.lock().unwrap_or_else(|p| p.into_inner()).as_ref().map(|p| p.0.clone());
    let update = update.ok_or("No hay ninguna versión nueva")?;
    let (mut got, mut told) = (0u64, 0.0);
    let bytes = update
        .download(
            |n, total| {
                got += n as u64;
                let part = total.filter(|t| *t > 0).map_or(0.0, |t| got as f64 / t as f64);
                if part - told >= 0.01 {
                    told = part;
                    let _ = progress.send(part);
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    *pending.0.lock().unwrap_or_else(|p| p.into_inner()) = Some((update, bytes));
    Ok(())
}

/// Instala lo que ya se bajó y vuelve a abrir la app.
#[tauri::command]
async fn update_install(app: tauri::AppHandle, pending: State<'_, Pending>) -> Result<(), String> {
    let ready = pending.0.lock().unwrap_or_else(|p| p.into_inner()).take();
    let (update, bytes) = ready.filter(|p| !p.1.is_empty()).ok_or("Falta bajar la versión nueva")?;
    update.install(bytes).map_err(|e| e.to_string())?;
    app.restart()
}

/// Deshace encodeURIComponent. Los encabezados solo admiten ASCII, así que los nombres viajan codificados.
fn percent_decode(v: &str) -> Option<String> {
    let mut out = Vec::with_capacity(v.len());
    let mut it = v.bytes();
    while let Some(b) = it.next() {
        if b == b'%' {
            let hi = (it.next()? as char).to_digit(16)?;
            let lo = (it.next()? as char).to_digit(16)?;
            out.push((hi * 16 + lo) as u8);
        } else {
            out.push(b);
        }
    }
    String::from_utf8(out).ok()
}

/// "bytes=a-b" o "bytes=a-" → (a, Some(b) | None). Un solo rango alcanza para audio y PDF.
fn parse_range(v: &str) -> Option<(usize, Option<usize>)> {
    let r = v.strip_prefix("bytes=")?.split(',').next()?.trim();
    let (a, b) = r.split_once('-')?;
    if a.is_empty() {
        return None;
    }
    Some((a.parse().ok()?, if b.is_empty() { None } else { Some(b.parse().ok()?) }))
}

/// Guarda un archivo armado por la interfaz (PDF de fichas, imagen del corcho, página web) donde elija la persona.
/// La ruta sale siempre del diálogo nativo, nunca de la interfaz. Devuelve false si se cancela.
#[tauri::command]
async fn save_file(app: tauri::AppHandle, window: tauri::Window, request: Request<'_>) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Falta el archivo".into());
    };
    let name = request
        .headers()
        .get("x-name")
        .and_then(|v| v.to_str().ok())
        .and_then(percent_decode)
        .filter(|n| !n.is_empty() && n.len() <= 120 && n.chars().all(|c| c.is_alphanumeric() || " -_.".contains(c)))
        .unwrap_or_else(|| "devilcards".into());
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_string()).unwrap_or_default();
    let mut dialog = app.dialog().file().set_parent(&window).set_title("Guardar").set_file_name(&name);
    if !ext.is_empty() {
        dialog = dialog.add_filter(
            match ext.as_str() {
                "pdf" => "Documento PDF",
                "zip" => "Respaldo de DevilCards",
                "html" => "Página web",
                _ => "Imagen",
            },
            &[ext.as_str()],
        );
    }
    let Some(path) = dialog.blocking_save_file() else {
        return Ok(false);
    };
    let mut path = path.into_path().map_err(|e| e.to_string())?;
    if path.extension().is_none() && !ext.is_empty() {
        path.set_extension(&ext);
    }
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Copia un archivo de la base a una carpeta temporal y lo abre con la app del sistema.
#[tauri::command]
async fn open_asset(app: tauri::AppHandle, db: State<'_, DbState>, id: String, name: String) -> Result<(), String> {
    let (mime, bytes) = db.get_asset(&id).ok_or("Ese archivo ya no está en la base")?;
    let ext = match mime.as_str() {
        "application/pdf" => "pdf",
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "audio/mpeg" => "mp3",
        "audio/ogg" => "ogg",
        "audio/wav" | "audio/x-wav" => "wav",
        "audio/mp4" | "audio/x-m4a" => "m4a",
        "audio/flac" => "flac",
        _ => "bin",
    };
    let clean: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || " ._-()".contains(c) { c } else { '_' })
        .take(80)
        .collect();
    let stem = clean.trim().trim_end_matches(&format!(".{ext}")).trim().to_string();
    let file = format!("{}.{ext}", if stem.is_empty() { id.clone() } else { stem });
    let dir = std::env::temp_dir().join("DevilCards").join(&id);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(file);
    if !path.exists() {
        std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    }
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/* ---------- Arranque ---------- */

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        // Una sola ventana: abrir DevilCards otra vez trae al frente la que ya está abierta.
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }));
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build()).manage(Pending::default());
        builder = builder.plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::all()
                        & !tauri_plugin_window_state::StateFlags::VISIBLE
                        & !tauri_plugin_window_state::StateFlags::DECORATIONS,
                )
                .build(),
        );
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // Las fotos se sirven directo desde SQLite: foto://localhost/<id>
        .register_asynchronous_uri_scheme_protocol("foto", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let id = request.uri().path().trim_start_matches('/').to_string();
            let request = request.map(|_| ());
            std::thread::spawn(move || {
                let db = app.state::<DbState>();
                let range = request
                    .headers()
                    .get(header::RANGE)
                    .and_then(|v| v.to_str().ok())
                    .and_then(parse_range);
                let res = match db.read_asset(&id, range) {
                    Some(f) => {
                        let base = Response::builder()
                            .header(header::CONTENT_TYPE, f.mime)
                            .header(header::ACCEPT_RANGES, "bytes")
                            .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
                            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
                        // Audio y PDF piden pedazos (Range) para poder adelantar y buscar.
                        match f.bytes {
                            Some(b) if range.is_some() => base
                                .status(StatusCode::PARTIAL_CONTENT)
                                .header(
                                    header::CONTENT_RANGE,
                                    format!("bytes {}-{}/{}", f.from, (f.from + b.len()).saturating_sub(1), f.total),
                                )
                                .body(b),
                            Some(b) => base.status(StatusCode::OK).body(b),
                            None => base
                                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                                .header(header::CONTENT_RANGE, format!("bytes */{}", f.total))
                                .body(Vec::new()),
                        }
                    }
                    None => Response::builder().status(StatusCode::NOT_FOUND).body(Vec::new()),
                };
                responder.respond(res.unwrap_or_else(|_| Response::new(Vec::new())));
            });
        })
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            let db = Arc::new(Db::open(&dir).map_err(|e| -> Box<dyn std::error::Error> { e.into() })?);
            app.manage(db.clone());

            // Tareas de mantenimiento fuera del arranque: respaldo diario y limpieza de fotos.
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(8));
                let _ = db.sweep_assets();
                if let Err(e) = db.backup(None) {
                    eprintln!("respaldo automático: {e}");
                }
            });

            // Red de seguridad: si la interfaz tardara en pedir que se muestre la ventana.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(2500));
                if let Some(w) = handle.get_webview_window("main") {
                    if !w.is_visible().unwrap_or(true) {
                        let _ = w.show();
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_all, save, set_prefs, put_asset, db_info, export_db, inspect_db, import_db, backup_now, save_file, open_asset,
            sync_load, sync_save, sync_file_ids, sync_file, sync_set_file, sync_key_get, sync_key_set,
            update_check, update_download, update_install
        ])
        .build(tauri::generate_context!())
        .expect("no se pudo iniciar DevilCards")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(db) = app.try_state::<DbState>() {
                    db.close();
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::percent_decode;

    #[test]
    fn nombres_de_archivo() {
        assert_eq!(percent_decode("DevilCards%202026-12-21.zip").as_deref(), Some("DevilCards 2026-12-21.zip"));
        assert_eq!(percent_decode("Ainulindal%C3%AB.pdf").as_deref(), Some("Ainulindalë.pdf"));
        assert_eq!(percent_decode("mal%2"), None);
    }
}
