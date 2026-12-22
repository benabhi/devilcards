//! Almacenamiento de DevilCards en SQLite.
//!
//! Esquema (versión 1):
//!   items  (kind, id, data JSON, updated)  — fichas, pilas, hilos, ficheros,
//!                                            cartones, notas y papelera
//!   assets (id, mime, w, h, bytes)         — fotos pegadas en el corcho
//!   prefs  (id = 1, data JSON)             — ajustes de la app
//!   meta   (key, value)                    — datos de la base
//!   sync_* — solo si se sincroniza con GitHub: lo último que se sabe que hay en el repo,
//!            el estado y qué archivos ya se subieron. Nunca van en respaldos ni exportaciones,
//!            y la clave tampoco está acá: vive en el almacén de credenciales del sistema.
//! Más vistas legibles (fichas, pilas, ficheros, papelera) para abrir la base
//! con cualquier visor de SQLite.

use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use serde_json::value::RawValue;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

/// "DC66" — marca los archivos .sqlite que son de DevilCards.
pub const APP_ID: i32 = 0x4443_3636;
pub const SCHEMA: i32 = 1;
/// Tipos conocidos (c fichas, s pilas, t hilos, f ficheros, g cartones, n notas, x papelera, b tableros,
/// h versiones de fichas, p anotador, l cordeles de tiempo, v corchos).
/// Se aceptan otros de 1 a 8 letras, para que la interfaz pueda sumar tipos sin tocar la base.
pub fn valid_kind(k: &str) -> bool {
    (1..=8).contains(&k.len()) && k.bytes().all(|b| b.is_ascii_lowercase())
}
const KEEP_BACKUPS: usize = 14;
/// Lo más pesado que se sube al repo de GitHub.
pub const MAX_SYNC_FILE: i64 = 40 * 1_048_576;

/// Tipos de archivo que entienden todas las versiones de DevilCards, con su extensión.
const TYPES: [(&str, &str); 18] = [
    ("image/jpeg", "jpg"),
    ("image/png", "png"),
    ("image/webp", "webp"),
    ("image/gif", "gif"),
    ("application/pdf", "pdf"),
    ("audio/mpeg", "mp3"),
    ("audio/mp3", "mp3"),
    ("audio/wav", "wav"),
    ("audio/x-wav", "wav"),
    ("audio/wave", "wav"),
    ("audio/ogg", "ogg"),
    ("audio/mp4", "m4a"),
    ("audio/x-m4a", "m4a"),
    ("audio/m4a", "m4a"),
    ("audio/aac", "aac"),
    ("audio/flac", "flac"),
    ("audio/x-flac", "flac"),
    ("audio/webm", "weba"),
];
pub fn ext_of(mime: &str) -> Option<&'static str> {
    let m = mime.split(';').next().unwrap_or("").trim();
    TYPES.iter().find(|t| t.0 == m).map(|t| t.1)
}
pub fn mime_of(id: &str) -> Option<&'static str> {
    let e = id.rsplit_once('.')?.1;
    TYPES.iter().find(|t| t.1 == e).map(|t| t.0)
}
/// Nombre válido para el repo: letras, números, punto, guion y guion bajo, con extensión conocida.
pub fn valid_file_id(id: &str) -> bool {
    id.len() <= 120
        && !id.starts_with('.')
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        && mime_of(id).is_some()
}

const SCHEMA_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS meta(
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS items(
  kind    TEXT NOT NULL CHECK(length(kind) BETWEEN 1 AND 8),
  id      TEXT NOT NULL,
  data    TEXT NOT NULL CHECK(json_valid(data)),
  updated INTEGER NOT NULL DEFAULT 0,
  -- tablero (espacio de trabajo) al que pertenece; sin ws = el principal
  ws      TEXT GENERATED ALWAYS AS (coalesce(json_extract(data, '$.ws'), 'main')) VIRTUAL,
  PRIMARY KEY(kind, id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS items_ws ON items(ws, kind);
CREATE TABLE IF NOT EXISTS assets(
  id      TEXT PRIMARY KEY,
  mime    TEXT NOT NULL,
  w       INTEGER,
  h       INTEGER,
  bytes   BLOB NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS prefs(
  id   INTEGER PRIMARY KEY CHECK(id = 1),
  data TEXT NOT NULL CHECK(json_valid(data))
);
CREATE TABLE IF NOT EXISTS sync_base(
  kind TEXT NOT NULL,
  id   TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY(kind, id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sync_meta(
  id   INTEGER PRIMARY KEY CHECK(id = 1),
  data TEXT NOT NULL CHECK(json_valid(data))
);
CREATE TABLE IF NOT EXISTS sync_files(
  id  TEXT PRIMARY KEY,
  sha TEXT,
  up  INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

DROP VIEW IF EXISTS fichas;
CREATE VIEW fichas AS
  SELECT id,
         json_extract(data,'$.code') AS nro,
         CASE WHEN instr(json_extract(data,'$.text'), char(10)) > 0
              THEN substr(json_extract(data,'$.text'), 1, instr(json_extract(data,'$.text'), char(10)) - 1)
              ELSE json_extract(data,'$.text') END AS titulo,
         CASE WHEN instr(json_extract(data,'$.text'), char(10)) > 0
              THEN substr(json_extract(data,'$.text'), instr(json_extract(data,'$.text'), char(10)) + 1)
              ELSE '' END AS texto,
         ws AS tablero,
         json_extract(data,'$.stack') AS pila,
         json_extract(data,'$.file')  AS fichero,
         json_extract(data,'$.paper') AS papel,
         datetime(json_extract(data,'$.created')/1000, 'unixepoch', 'localtime') AS creada,
         datetime(updated/1000, 'unixepoch', 'localtime') AS modificada
  FROM items WHERE kind = 'c';
DROP VIEW IF EXISTS pilas;
CREATE VIEW pilas AS
  SELECT id, json_extract(data,'$.name') AS nombre, json_extract(data,'$.desc') AS descripcion,
         json_extract(data,'$.file') AS fichero,
         -- pila que la contiene; vacío = está directamente en el tablero
         (SELECT json_extract(p.data,'$.name') FROM items p WHERE p.kind = 's' AND p.id = json_extract(items.data,'$.up')) AS dentro_de
  FROM items WHERE kind = 's';
DROP VIEW IF EXISTS tableros;
CREATE VIEW tableros AS
  SELECT 'main' AS id, coalesce((SELECT json_extract(data,'$.name') FROM items WHERE kind = 'b' AND id = 'main'), 'Tablero') AS nombre,
         (SELECT count(*) FROM items WHERE kind = 'c' AND ws = 'main') AS fichas
  UNION ALL
  SELECT b.id, json_extract(b.data,'$.name'), (SELECT count(*) FROM items c WHERE c.kind = 'c' AND c.ws = b.id)
  FROM items b WHERE b.kind = 'b' AND b.id <> 'main';
DROP VIEW IF EXISTS ficheros;
CREATE VIEW ficheros AS
  SELECT id, json_extract(data,'$.name') AS nombre FROM items WHERE kind = 'f';
DROP VIEW IF EXISTS papelera;
CREATE VIEW papelera AS
  SELECT id, json_extract(data,'$.text') AS texto,
         datetime(json_extract(data,'$.trashed')/1000, 'unixepoch', 'localtime') AS tirada
  FROM items WHERE kind = 'x';
"#;

pub struct Db {
    conn: Mutex<Connection>,
    /// Segunda conexión, solo para servir fotos, PDF y audio: con WAL no espera a los guardados.
    media: Mutex<Connection>,
    pub path: PathBuf,
    pub backups: PathBuf,
}

#[derive(Serialize)]
pub struct Info {
    pub path: String,
    pub folder: String,
    pub backups_dir: String,
    pub size: u64,
    pub backups: usize,
    pub last_backup: Option<String>,
}

#[derive(Serialize)]
pub struct Summary {
    pub cards: i64,
    pub piles: i64,
    pub files: i64,
    pub photos: i64,
    pub trash: i64,
    pub newest: Option<i64>,
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Fecha civil (UTC) a partir de milisegundos: "AAAA-MM-DD".
pub fn ymd(ms: i64) -> String {
    let days = ms.div_euclid(86_400_000);
    // Howard Hinnant, days_from_civil inverso.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{:02}-{:02}", if m <= 2 { y + 1 } else { y }, m, d)
}

fn tune(c: &Connection) -> rusqlite::Result<()> {
    c.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;
         PRAGMA temp_store = MEMORY;
         PRAGMA cache_size = -16000;
         PRAGMA mmap_size = 134217728;
         PRAGMA busy_timeout = 4000;",
    )
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

impl Db {
    pub fn open(dir: &Path) -> Result<Db, String> {
        fs::create_dir_all(dir).map_err(err)?;
        let path = dir.join("devilcards.sqlite");
        let backups = dir.join("respaldos");
        let conn = Connection::open(&path).map_err(err)?;
        tune(&conn).map_err(err)?;
        let app: i32 = conn.query_row("PRAGMA application_id", [], |r| r.get(0)).map_err(err)?;
        if app != 0 && app != APP_ID {
            return Err("El archivo de datos no es de DevilCards".into());
        }
        conn.execute_batch(SCHEMA_SQL).map_err(err)?;
        conn.execute_batch(&format!(
            "PRAGMA application_id = {APP_ID}; PRAGMA user_version = {SCHEMA};"
        ))
        .map_err(err)?;
        conn.execute(
            "INSERT OR IGNORE INTO meta(key, value) VALUES ('created', ?1)",
            params![now_ms().to_string()],
        )
        .map_err(err)?;
        let media = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)
            .map_err(err)?;
        media
            .execute_batch("PRAGMA busy_timeout = 4000; PRAGMA mmap_size = 134217728;")
            .map_err(err)?;
        let db = Db { conn: Mutex::new(conn), media: Mutex::new(media), path, backups };
        if db.has_old_ids()? {
            db.backup(Some("antes-de-actualizar"))?;
            db.fix_ids()?;
        }
        Ok(db)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Connection> {
        // Si un hilo murió con la base tomada, la conexión sigue siendo válida.
        self.conn.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Todo el contenido en un único JSON, armado sin volver a parsear lo guardado.
    pub fn load_all(&self) -> Result<String, String> {
        let c = self.lock();
        let mut out = String::with_capacity(1 << 16);
        out.push_str("{\"items\":{");
        let mut st = c
            .prepare_cached("SELECT kind, data FROM items ORDER BY kind")
            .map_err(err)?;
        let mut rows = st.query([]).map_err(err)?;
        let mut cur: Option<String> = None;
        while let Some(r) = rows.next().map_err(err)? {
            let k: String = r.get(0).map_err(err)?;
            let d: String = r.get(1).map_err(err)?;
            if cur.as_deref() != Some(k.as_str()) {
                if cur.is_some() {
                    out.push_str("],");
                }
                out.push('"');
                out.push_str(&k); // valid_kind: solo letras minúsculas, no hace falta escapar
                out.push_str("\":[");
                cur = Some(k);
            } else {
                out.push(',');
            }
            out.push_str(&d);
        }
        if cur.is_some() {
            out.push(']');
        }
        out.push_str("},\"prefs\":");
        let prefs: Option<String> = c
            .query_row("SELECT data FROM prefs WHERE id = 1", [], |r| r.get(0))
            .optional()
            .map_err(err)?;
        out.push_str(prefs.as_deref().unwrap_or("null"));
        out.push_str(",\"sync\":");
        out.push_str(sync_meta(&c)?.as_deref().unwrap_or("null"));
        out.push('}');
        Ok(out)
    }

    /// Guarda un lote de cambios en una sola transacción.
    pub fn save(&self, ops: &[Op]) -> Result<usize, String> {
        let mut c = self.lock();
        let tx = c.transaction().map_err(err)?;
        write_items(&tx, ops)?;
        tx.commit().map_err(err)?;
        Ok(ops.len())
    }

    /* ---------- sincronización ---------- */

    /// Lo que necesita el motor al arrancar: {base:{tipo:[…]}, files:[sin subir], have:[todos], big:n}
    pub fn sync_load(&self) -> Result<String, String> {
        let c = self.lock();
        let mut out = String::from("{\"base\":[");
        {
            let mut st = c.prepare("SELECT kind, id, data FROM sync_base").map_err(err)?;
            let mut rows = st.query([]).map_err(err)?;
            let mut first = true;
            while let Some(r) = rows.next().map_err(err)? {
                let (k, id): (String, String) = (r.get(0).map_err(err)?, r.get(1).map_err(err)?);
                let d = r.get_ref(2).map_err(err)?.as_str().map_err(err)?;
                out.push_str(if first { "[" } else { ",[" });
                first = false;
                out.push_str(&serde_json::to_string(&k).map_err(err)?);
                out.push(',');
                out.push_str(&serde_json::to_string(&id).map_err(err)?);
                out.push(',');
                out.push_str(d);
                out.push(']');
            }
        }
        let (mut have, mut files, mut big) = (vec![], vec![], 0);
        {
            let mut st = c
                .prepare("SELECT a.id, length(a.bytes), coalesce(f.up, 0) FROM assets a LEFT JOIN sync_files f ON f.id = a.id")
                .map_err(err)?;
            let mut rows = st.query([]).map_err(err)?;
            while let Some(r) = rows.next().map_err(err)? {
                let (id, size, up): (String, i64, bool) =
                    (r.get(0).map_err(err)?, r.get(1).map_err(err)?, r.get(2).map_err(err)?);
                if size > MAX_SYNC_FILE || !valid_file_id(&id) {
                    big += 1;
                } else if !up {
                    files.push(id.clone());
                }
                have.push(id);
            }
        }
        out.push_str("],\"files\":");
        out.push_str(&serde_json::to_string(&files).map_err(err)?);
        out.push_str(",\"have\":");
        out.push_str(&serde_json::to_string(&have).map_err(err)?);
        out.push_str(&format!(",\"big\":{big}}}"));
        Ok(out)
    }

    /// Guarda junto lo que bajó del repo y el estado: o queda todo, o no queda nada.
    pub fn sync_save(&self, rec: &[Op], base: &[Op], meta: Option<&str>, clear_base: bool) -> Result<(), String> {
        let mut c = self.lock();
        let tx = c.transaction().map_err(err)?;
        write_items(&tx, rec)?;
        if clear_base {
            tx.execute("DELETE FROM sync_base", []).map_err(err)?;
        }
        {
            let mut up = tx
                .prepare_cached("INSERT OR REPLACE INTO sync_base(kind, id, data) VALUES (?1, ?2, ?3)")
                .map_err(err)?;
            let mut del = tx
                .prepare_cached("DELETE FROM sync_base WHERE kind = ?1 AND id = ?2")
                .map_err(err)?;
            for op in base {
                match &op.d {
                    Some(d) => up.execute(params![op.k, op.id, d.get()]).map_err(err)?,
                    None => del.execute(params![op.k, op.id]).map_err(err)?,
                };
            }
        }
        if let Some(m) = meta {
            tx.execute("INSERT OR REPLACE INTO sync_meta(id, data) VALUES (1, ?1)", params![m]).map_err(err)?;
        }
        tx.commit().map_err(err)
    }

    /// Archivos de la base que pueden ir al repo.
    pub fn sync_file_ids(&self) -> Result<Vec<String>, String> {
        let c = self.lock();
        let mut st = c.prepare("SELECT id FROM assets WHERE length(bytes) <= ?1").map_err(err)?;
        let ids = st
            .query_map(params![MAX_SYNC_FILE], |r| r.get::<_, String>(0))
            .map_err(err)?
            .filter(|r| r.as_ref().map_or(true, |id| valid_file_id(id)))
            .collect::<Result<_, _>>()
            .map_err(err);
        ids
    }

    /// (tipo, sha ya subido) de un archivo, o None si no está.
    pub fn sync_file(&self, id: &str) -> Result<Option<(String, Option<String>)>, String> {
        self.lock()
            .query_row(
                "SELECT a.mime, f.sha FROM assets a LEFT JOIN sync_files f ON f.id = a.id WHERE a.id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(err)
    }

    /// `sha`: None = no tocar; Some(None) = olvidarlo.
    pub fn sync_set_file(&self, id: &str, sha: Option<Option<&str>>, up: Option<bool>) -> Result<(), String> {
        let c = self.lock();
        c.execute("INSERT OR IGNORE INTO sync_files(id) VALUES (?1)", params![id]).map_err(err)?;
        if let Some(sha) = sha {
            c.execute("UPDATE sync_files SET sha = ?2 WHERE id = ?1", params![id, sha]).map_err(err)?;
        }
        if let Some(up) = up {
            c.execute("UPDATE sync_files SET up = ?2 WHERE id = ?1", params![id, up]).map_err(err)?;
        }
        Ok(())
    }

    /// Archivo bajado del repo: queda guardado como ya subido.
    pub fn put_remote(&self, id: &str, bytes: &[u8]) -> Result<(), String> {
        let mime = mime_of(id).filter(|_| valid_file_id(id)).ok_or("Nombre de archivo no válido")?;
        let mut c = self.lock();
        let tx = c.transaction().map_err(err)?;
        tx.execute(
            "INSERT OR IGNORE INTO assets(id, mime, w, h, bytes, created) VALUES (?1, ?2, 0, 0, ?3, ?4)",
            params![id, mime, bytes, now_ms()],
        )
        .map_err(err)?;
        tx.execute("INSERT OR REPLACE INTO sync_files(id, sha, up) VALUES (?1, NULL, 1)", params![id])
            .map_err(err)?;
        tx.commit().map_err(err)
    }

    /* ---------- nombres de archivos ---------- */

    fn has_old_ids(&self) -> Result<bool, String> {
        let c = self.lock();
        let mut st = c.prepare("SELECT mime FROM assets WHERE instr(id, '.') = 0").map_err(err)?;
        let mut rows = st.query([]).map_err(err)?;
        while let Some(r) = rows.next().map_err(err)? {
            if ext_of(r.get_ref(0).map_err(err)?.as_str().map_err(err)?).is_some() {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// Hasta la 1.6 los archivos se llamaban "a-123"; el repo necesita "a-123.jpg".
    /// Cambia el nombre del archivo y el de cada nota o ficha que lo usa, todo junto.
    fn fix_ids(&self) -> Result<usize, String> {
        let mut c = self.lock();
        let tx = c.transaction().map_err(err)?;
        let names: HashMap<String, String> = {
            let mut st = tx.prepare("SELECT id, mime FROM assets WHERE instr(id, '.') = 0").map_err(err)?;
            let rows = st
                .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
                .map_err(err)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(err)?;
            rows.into_iter()
                .filter_map(|(id, mime)| ext_of(&mime).map(|e| (id.clone(), format!("{id}.{e}"))))
                .collect()
        };
        if names.is_empty() {
            return Ok(0);
        }
        let mut changed: Vec<(String, String, String)> = vec![];
        {
            let mut st = tx.prepare("SELECT kind, id, data FROM items").map_err(err)?;
            let mut rows = st.query([]).map_err(err)?;
            while let Some(r) = rows.next().map_err(err)? {
                let d = r.get_ref(2).map_err(err)?.as_str().map_err(err)?;
                if let Some(new) = rename_in(d, &names) {
                    changed.push((r.get(0).map_err(err)?, r.get(1).map_err(err)?, new));
                }
            }
        }
        for (k, id, d) in &changed {
            tx.execute("UPDATE items SET data = ?3 WHERE kind = ?1 AND id = ?2", params![k, id, d]).map_err(err)?;
        }
        for (old, new) in &names {
            tx.execute("UPDATE OR IGNORE assets SET id = ?2 WHERE id = ?1", params![old, new]).map_err(err)?;
            // si ya estaba con el nombre nuevo (una base importada dos veces), sobra la copia
            tx.execute("DELETE FROM assets WHERE id = ?1", params![old]).map_err(err)?;
        }
        tx.commit().map_err(err)?;
        Ok(names.len())
    }

    pub fn set_prefs(&self, data: &str) -> Result<(), String> {
        self.lock()
            .execute(
                "INSERT INTO prefs(id, data) VALUES (1, ?1) ON CONFLICT(id) DO UPDATE SET data = excluded.data",
                params![data],
            )
            .map(|_| ())
            .map_err(err)
    }

    pub fn put_asset(&self, id: &str, mime: &str, w: i64, h: i64, bytes: &[u8]) -> Result<(), String> {
        self.lock()
            .execute(
                "INSERT OR REPLACE INTO assets(id, mime, w, h, bytes, created) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![id, mime, w, h, bytes, now_ms()],
            )
            .map(|_| ())
            .map_err(err)
    }

    pub fn get_asset(&self, id: &str) -> Option<(String, Vec<u8>)> {
        self.lock()
            .query_row("SELECT mime, bytes FROM assets WHERE id = ?1", params![id], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .ok()
    }

    /// Un archivo entero, o solo el pedazo pedido (los reproductores y el visor de PDF piden de a partes).
    /// Devuelve tipo, tamaño total y bytes; `range` es (desde, hasta inclusive o fin).
    pub fn read_asset(&self, id: &str, range: Option<(usize, Option<usize>)>) -> Option<Asset> {
        let c = self.media.lock().unwrap_or_else(|p| p.into_inner());
        let (row, mime): (i64, String) = c
            .prepare_cached("SELECT rowid, mime FROM assets WHERE id = ?1")
            .ok()?
            .query_row(params![id], |r| Ok((r.get(0)?, r.get(1)?)))
            .ok()?;
        let mut blob = c.blob_open("main", "assets", "bytes", row, true).ok()?;
        let total = blob.len();
        let last = total.saturating_sub(1);
        let (from, to) = match range {
            None => (0, last),
            Some((a, b)) => (a, b.unwrap_or(last).min(last)),
        };
        if range.is_some() && (from > to || to >= total) {
            return Some(Asset { mime, total, from, bytes: None });
        }
        let mut bytes = vec![0; if total == 0 { 0 } else { to - from + 1 }];
        blob.seek(SeekFrom::Start(from as u64)).ok()?;
        blob.read_exact(&mut bytes).ok()?;
        Some(Asset { mime, total, from, bytes: Some(bytes) })
    }

    /// Borra archivos (fotos, PDF, audio) que ya no usa nada de la base. Se corre al abrir,
    /// cuando el historial de deshacer de la sesión anterior ya no existe.
    /// Recorre las fichas una sola vez, así no se nota aunque haya miles de fichas y fotos.
    pub fn sweep_assets(&self) -> Result<usize, String> {
        let mut c = self.lock();
        let tx = c.transaction().map_err(err)?;
        let mut unused: HashSet<String> = {
            let mut st = tx.prepare("SELECT id FROM assets WHERE created < ?1").map_err(err)?;
            let ids = st.query_map(params![now_ms() - 3_600_000], |r| r.get(0)).map_err(err)?;
            ids.collect::<Result<_, _>>().map_err(err)?
        };
        if unused.is_empty() {
            return Ok(0);
        }
        {
            let mut st = tx.prepare("SELECT data FROM items").map_err(err)?;
            let mut rows = st.query([]).map_err(err)?;
            while let Some(r) = rows.next().map_err(err)? {
                let d = r.get_ref(0).map_err(err)?.as_str().map_err(err)?;
                // un id aparece siempre como texto completo o al final de una dirección
                for piece in d.split(['"', '/']) {
                    unused.remove(piece);
                }
            }
        }
        let mut n = 0;
        for id in &unused {
            // antes de borrar, la comprobación amplia: que no figure en ningún lado
            n += tx
                .execute(
                    "DELETE FROM assets WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM items WHERE instr(data, ?1) > 0)",
                    params![id],
                )
                .map_err(err)?;
        }
        tx.commit().map_err(err)?;
        Ok(n)
    }

    pub fn info(&self) -> Info {
        let size = fs::metadata(&self.path).map(|m| m.len()).unwrap_or(0)
            + fs::metadata(self.path.with_extension("sqlite-wal")).map(|m| m.len()).unwrap_or(0);
        let list = self.backup_list();
        Info {
            path: self.path.to_string_lossy().into(),
            folder: self.path.parent().map(|p| p.to_string_lossy().into()).unwrap_or_default(),
            backups_dir: self.backups.to_string_lossy().into(),
            size,
            backups: list.len(),
            last_backup: list.last().and_then(|p| p.file_stem()).map(|s| s.to_string_lossy().into()),
        }
    }

    fn backup_list(&self) -> Vec<PathBuf> {
        let mut v: Vec<PathBuf> = fs::read_dir(&self.backups)
            .map(|rd| {
                rd.filter_map(|e| e.ok().map(|e| e.path()))
                    .filter(|p| p.extension().is_some_and(|x| x == "sqlite"))
                    .collect()
            })
            .unwrap_or_default();
        v.sort_by_key(|p| fs::metadata(p).and_then(|m| m.modified()).ok());
        v
    }

    /// Copia compacta y consistente de la base (VACUUM INTO), escrita primero
    /// a un archivo temporal y renombrada al final.
    pub fn export_to(&self, dest: &Path) -> Result<u64, String> {
        let tmp = dest.with_extension("sqlite.part");
        let _ = fs::remove_file(&tmp);
        {
            // Con una conexión aparte: mientras se arma la copia se puede seguir escribiendo.
            let c = Connection::open_with_flags(&self.path, OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX)
                .map_err(err)?;
            c.execute_batch("PRAGMA busy_timeout = 4000;").map_err(err)?;
            c.execute("VACUUM INTO ?1", params![tmp.to_string_lossy()]).map_err(err)?;
        }
        {
            // El estado de la sincronización es de este equipo: no viaja en las copias.
            let c = Connection::open(&tmp).map_err(err)?;
            c.execute_batch("DELETE FROM sync_base; DELETE FROM sync_meta; DELETE FROM sync_files;").map_err(err)?;
        }
        if dest.exists() {
            fs::remove_file(dest).map_err(err)?;
        }
        fs::rename(&tmp, dest).map_err(err)?;
        Ok(fs::metadata(dest).map(|m| m.len()).unwrap_or(0))
    }

    /// Respaldo automático: uno por día (o con un nombre dado), se guardan los últimos 14.
    pub fn backup(&self, tag: Option<&str>) -> Result<Option<PathBuf>, String> {
        fs::create_dir_all(&self.backups).map_err(err)?;
        let name = match tag {
            Some(t) => format!("devilcards-{}-{}.sqlite", ymd(now_ms()), t),
            None => format!("devilcards-{}.sqlite", ymd(now_ms())),
        };
        let mut dest = self.backups.join(&name);
        if tag.is_some() {
            // dos respaldos con el mismo motivo en un día: no se pisa el primero
            let mut n = 2;
            while dest.exists() {
                dest = self.backups.join(name.replace(".sqlite", &format!("-{n}.sqlite")));
                n += 1;
            }
        }
        if tag.is_none() && dest.exists() {
            return Ok(None);
        }
        let empty: i64 = self
            .lock()
            .query_row("SELECT count(*) FROM items", [], |r| r.get(0))
            .map_err(err)?;
        if empty == 0 {
            return Ok(None);
        }
        self.export_to(&dest)?;
        let list = self.backup_list();
        if list.len() > KEEP_BACKUPS {
            for old in &list[..list.len() - KEEP_BACKUPS] {
                let _ = fs::remove_file(old);
            }
        }
        Ok(Some(dest))
    }

    /// Revisa un archivo antes de importarlo y cuenta lo que trae.
    pub fn inspect(src: &Path) -> Result<Summary, String> {
        let c = Connection::open_with_flags(src, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)
            .map_err(|_| "No pude abrir ese archivo".to_string())?;
        let app: i32 = c
            .query_row("PRAGMA application_id", [], |r| r.get(0))
            .map_err(|_| "Ese archivo no es una base SQLite".to_string())?;
        let ver: i32 = c.query_row("PRAGMA user_version", [], |r| r.get(0)).map_err(err)?;
        if app != APP_ID {
            return Err("Ese archivo no es una base de DevilCards".into());
        }
        if ver > SCHEMA {
            return Err("Esa base es de una versión más nueva de DevilCards. Actualizá la app para abrirla.".into());
        }
        let ok: String = c.query_row("PRAGMA quick_check", [], |r| r.get(0)).map_err(err)?;
        if ok != "ok" {
            return Err("La base está dañada y no se puede importar".into());
        }
        let n = |k: &str| -> i64 {
            c.query_row("SELECT count(*) FROM items WHERE kind = ?1", params![k], |r| r.get(0))
                .unwrap_or(0)
        };
        Ok(Summary {
            cards: n("c"),
            piles: n("s"),
            files: n("f"),
            photos: c.query_row("SELECT count(*) FROM assets", [], |r| r.get(0)).unwrap_or(0),
            trash: n("x"),
            newest: c.query_row("SELECT max(updated) FROM items", [], |r| r.get(0)).unwrap_or(None),
        })
    }

    /// Importa otra base de DevilCards.
    ///   replace = true  → la base queda igual a la importada (antes se guarda un respaldo).
    ///   replace = false → combina: suma lo nuevo y, si algo existe en las dos, gana lo más reciente.
    pub fn import_from(&self, src: &Path, replace: bool) -> Result<(), String> {
        Db::inspect(src)?;
        self.backup(Some("antes-de-importar"))?;
        let mut c = self.lock();
        c.execute("ATTACH DATABASE ?1 AS src", params![src.to_string_lossy()]).map_err(err)?;
        let res = (|| -> rusqlite::Result<()> {
            let tx = c.transaction()?;
            if replace {
                tx.execute_batch(
                    "DELETE FROM main.items; DELETE FROM main.assets; DELETE FROM main.prefs;
                     INSERT INTO main.items(kind, id, data, updated) SELECT kind, id, data, updated FROM src.items;
                     INSERT INTO main.assets SELECT id, mime, w, h, bytes, created FROM src.assets;
                     INSERT INTO main.prefs SELECT id, data FROM src.prefs;",
                )?;
            } else {
                tx.execute_batch(
                    "INSERT INTO main.items(kind, id, data, updated)
                       SELECT kind, id, data, updated FROM src.items WHERE true
                       ON CONFLICT(kind, id) DO UPDATE SET data = excluded.data, updated = excluded.updated
                       WHERE excluded.updated > main.items.updated;
                     -- una ficha que una base tiró a la papelera y la otra no: queda la versión más nueva
                     DELETE FROM main.items AS t WHERE t.kind = 'x' AND EXISTS
                       (SELECT 1 FROM main.items c WHERE c.kind = 'c' AND c.id = t.id
                          AND c.updated > coalesce(json_extract(t.data, '$.trashed'), t.updated));
                     DELETE FROM main.items AS c WHERE c.kind = 'c' AND EXISTS
                       (SELECT 1 FROM main.items t WHERE t.kind = 'x' AND t.id = c.id
                          AND coalesce(json_extract(t.data, '$.trashed'), t.updated) >= c.updated);
                     INSERT OR IGNORE INTO main.assets SELECT id, mime, w, h, bytes, created FROM src.assets;",
                )?;
            }
            tx.commit()
        })();
        let _ = c.execute("DETACH DATABASE src", []);
        res.map_err(err)?;
        drop(c);
        self.fix_ids()?;
        let c = self.lock();
        c.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA optimize;").map_err(err)?;
        Ok(())
    }

    pub fn close(&self) {
        let c = self.lock();
        let _ = c.execute_batch("PRAGMA optimize; PRAGMA wal_checkpoint(TRUNCATE);");
    }
}

fn sync_meta(c: &Connection) -> Result<Option<String>, String> {
    c.query_row("SELECT data FROM sync_meta WHERE id = 1", [], |r| r.get(0)).optional().map_err(err)
}

fn write_items(tx: &Connection, ops: &[Op]) -> Result<(), String> {
    let mut up = tx
        .prepare_cached(
            "INSERT INTO items(kind, id, data, updated)
             VALUES (?1, ?2, ?3, coalesce(json_extract(?3, '$.updated'), 0))
             ON CONFLICT(kind, id) DO UPDATE SET data = excluded.data, updated = excluded.updated",
        )
        .map_err(err)?;
    let mut del = tx.prepare_cached("DELETE FROM items WHERE kind = ?1 AND id = ?2").map_err(err)?;
    for op in ops {
        if !valid_kind(&op.k) {
            return Err(format!("Tipo desconocido: {}", op.k));
        }
        match &op.d {
            Some(d) => up.execute(params![op.k, op.id, d.get()]).map_err(err)?,
            None => del.execute(params![op.k, op.id]).map_err(err)?,
        };
    }
    Ok(())
}

/// Cambia los nombres de archivo dentro de un objeto. Un nombre ocupa siempre un texto entero
/// ("a-1") o el final de una dirección (…/a-1").
fn rename_in(d: &str, names: &HashMap<String, String>) -> Option<String> {
    let (mut out, mut hit) = (String::with_capacity(d.len() + 16), false);
    for piece in d.split_inclusive(['"', '/']) {
        let word = piece.trim_end_matches(['"', '/']);
        match names.get(word) {
            Some(new) if piece.ends_with('"') => {
                out.push_str(new);
                out.push('"');
                hit = true;
            }
            _ => out.push_str(piece),
        }
    }
    hit.then_some(out)
}

pub struct Asset {
    pub mime: String,
    pub total: usize,
    pub from: usize,
    /// None: el pedazo pedido está fuera del archivo.
    pub bytes: Option<Vec<u8>>,
}

#[derive(serde::Deserialize)]
pub struct Op {
    pub k: String,
    pub id: String,
    pub d: Option<Box<RawValue>>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn op(k: &str, id: &str, d: Option<&str>) -> Op {
        Op { k: k.into(), id: id.into(), d: d.map(|s| RawValue::from_string(s.into()).unwrap()) }
    }

    #[test]
    fn fecha() {
        assert_eq!(ymd(0), "1970-01-01");
        assert_eq!(ymd(1_798_000_000_000), "2026-12-23");
    }

    #[test]
    fn guardar_cargar_exportar_importar() {
        let base = std::env::temp_dir().join(format!("dc-test-{}", now_ms()));
        let a = Db::open(&base.join("a")).unwrap();
        a.save(&[
            op("c", "c1", Some(r#"{"id":"c1","text":"Hola\nmundo","updated":5}"#)),
            op("s", "s1", Some(r#"{"id":"s1","name":"Pila","updated":1}"#)),
        ])
        .unwrap();
        a.set_prefs(r#"{"font":"olivetti"}"#).unwrap();
        a.put_asset("img-1", "image/jpeg", 10, 10, &[1, 2, 3]).unwrap();
        let all = a.load_all().unwrap();
        let v: serde_json::Value = serde_json::from_str(&all).unwrap();
        assert_eq!(v["items"]["c"][0]["text"], "Hola\nmundo");
        assert_eq!(v["prefs"]["font"], "olivetti");
        assert!(a.save(&[op("C;x", "z", None)]).is_err());
        a.save(&[op("b", "ws1", Some(r#"{"id":"ws1","name":"Otro","updated":2}"#))]).unwrap();
        let v: serde_json::Value = serde_json::from_str(&a.load_all().unwrap()).unwrap();
        assert_eq!(v["items"]["b"][0]["name"], "Otro");

        let out = base.join("export.sqlite");
        a.export_to(&out).unwrap();
        let s = Db::inspect(&out).unwrap();
        assert_eq!((s.cards, s.piles, s.photos), (1, 1, 1));

        let b = Db::open(&base.join("b")).unwrap();
        b.save(&[
            op("c", "c1", Some(r#"{"id":"c1","text":"vieja","updated":1}"#)),
            op("c", "c2", Some(r#"{"id":"c2","text":"solo en b","updated":9}"#)),
        ])
        .unwrap();
        b.import_from(&out, false).unwrap();
        let v: serde_json::Value = serde_json::from_str(&b.load_all().unwrap()).unwrap();
        let cards = v["items"]["c"].as_array().unwrap();
        assert_eq!(cards.len(), 2);
        assert!(cards.iter().any(|c| c["text"] == "Hola\nmundo"));
        assert!(b.get_asset("img-1.jpg").is_some(), "al importar, los nombres viejos ganan extensión");

        b.import_from(&out, true).unwrap();
        let v: serde_json::Value = serde_json::from_str(&b.load_all().unwrap()).unwrap();
        assert_eq!(v["items"]["c"].as_array().unwrap().len(), 1);
        assert!(Db::inspect(&base.join("a").join("nada.sqlite")).is_err());
        // pila dentro de otra, vista desde un visor de SQLite
        b.save(&[op("s", "s2", Some(r#"{"id":"s2","name":"Adentro","up":"s1"}"#))]).unwrap();
        let v: (String, Option<String>) = b
            .lock()
            .query_row("SELECT nombre, dentro_de FROM pilas WHERE id = 's2'", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!(v, ("Adentro".into(), Some("Pila".into())));
        let _ = fs::remove_dir_all(&base);
    }

    /// Pedazos de archivos, y la limpieza de los que ya no usa nadie (y solo de esos).
    #[test]
    fn archivos_por_partes_y_limpieza() {
        let base = std::env::temp_dir().join(format!("dc-test-arch-{}", now_ms()));
        let a = Db::open(&base).unwrap();
        for id in ["a-1", "a-2", "a-3", "a-4"] {
            a.put_asset(id, "audio/mpeg", 0, 0, &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).unwrap();
        }
        let r = |x| a.read_asset("a-1", x).unwrap();
        assert_eq!(r(None).bytes.unwrap().len(), 10);
        assert_eq!(r(Some((2, Some(4)))).bytes.unwrap(), [2, 3, 4]);
        assert_eq!(r(Some((8, None))).bytes.unwrap(), [8, 9]);
        assert_eq!(r(Some((8, Some(99)))).bytes.unwrap(), [8, 9]);
        assert!(r(Some((10, None))).bytes.is_none());
        assert!(a.read_asset("nada", None).is_none());

        a.save(&[
            op("n", "n1", Some(r#"{"id":"n1","img":{"id":"a-1"}}"#)),
            op("x", "x1", Some(r#"{"id":"x1","text":"","src":{"f":{"id":"a-2"}}}"#)),
            op("n", "n2", Some(r#"{"id":"n2","img":{"src":"foto://localhost/a-3"}}"#)),
        ])
        .unwrap();
        assert_eq!(a.sweep_assets().unwrap(), 0, "los recién subidos no se tocan");
        a.lock().execute("UPDATE assets SET created = 0", []).unwrap();
        assert_eq!(a.sweep_assets().unwrap(), 1);
        assert!(a.read_asset("a-4", None).is_none());
        for id in ["a-1", "a-2", "a-3"] {
            assert!(a.read_asset(id, None).is_some(), "{id} se usa y no se borra");
        }
        let _ = fs::remove_dir_all(&base);
    }

    /// Los cartelitos de los hilos, sus chinches y la sujeción de las notas
    /// tienen que salir de un exportar + importar exactamente como entraron.
    #[test]
    fn hilos_con_cartelitos_ida_y_vuelta() {
        let hilo = r#"{"id":"t1","a":"c1","b":"c2","labels":[{"id":"la","v":"creó a","lp":0.3},{"id":"lb","v":"discordia","lp":0.7,"pin":true}],"updated":7}"#;
        let desde_cartelito = r#"{"id":"t2","a":"t1~lb","b":"n1","color":"azul","updated":7}"#;
        let nota = r#"{"id":"n1","text":"Releer","hold":"pin","updated":7}"#;
        let base = std::env::temp_dir().join(format!("dc-test-hilos-{}", now_ms()));
        let a = Db::open(&base.join("a")).unwrap();
        a.save(&[op("t", "t1", Some(hilo)), op("t", "t2", Some(desde_cartelito)), op("n", "n1", Some(nota))]).unwrap();
        let out = base.join("export.sqlite");
        a.export_to(&out).unwrap();
        for replace in [true, false] {
            let b = Db::open(&base.join(format!("b-{replace}"))).unwrap();
            // versión vieja del mismo hilo: al combinar gana la nueva
            b.save(&[op("t", "t1", Some(r#"{"id":"t1","a":"c1","b":"c2","label":"viejo","updated":1}"#))]).unwrap();
            b.import_from(&out, replace).unwrap();
            let all = b.load_all().unwrap();
            for esperado in [hilo, desde_cartelito, nota] {
                assert!(all.contains(esperado), "replace={replace}: falta {esperado}");
            }
            assert!(!all.contains("viejo"));
        }
        let _ = fs::remove_dir_all(&base);
    }

    /// Las bases de la 1.6 y anteriores pasan a nombres con extensión, sin perder ninguna referencia.
    #[test]
    fn nombres_con_extension() {
        let base = std::env::temp_dir().join(format!("dc-test-ids-{}", now_ms()));
        let a = Db::open(&base).unwrap();
        a.put_asset("a-1", "image/jpeg", 0, 0, &[1]).unwrap();
        a.put_asset("a-12", "application/pdf", 0, 0, &[2]).unwrap();
        a.put_asset("a-3", "application/zip", 0, 0, &[3]).unwrap();
        a.save(&[
            op("n", "n1", Some(r#"{"id":"n1","text":"ver a-1","img":{"id":"a-1"},"cut":{"f":{"id":"a-12"}}}"#)),
            op("n", "n2", Some(r#"{"id":"n2","img":{"src":"foto://localhost/a-1"},"file":{"id":"a-3"}}"#)),
        ])
        .unwrap();
        let vieja = base.join("vieja.sqlite");
        a.export_to(&vieja).unwrap();
        drop(a);
        let a = Db::open(&base).unwrap();
        let all = a.load_all().unwrap();
        for t in [r#""text":"ver a-1""#, r#""img":{"id":"a-1.jpg"}"#, r#"{"id":"a-12.pdf"}"#, "localhost/a-1.jpg\"", r#"{"id":"a-3"}"#] {
            assert!(all.contains(t), "falta {t} en {all}");
        }
        assert!(a.read_asset("a-1.jpg", None).is_some() && a.read_asset("a-1", None).is_none());
        assert_eq!(a.backup_list().len(), 1, "respaldo antes de tocar nada");
        // importar una copia vieja encima no duplica archivos
        a.import_from(&vieja, false).unwrap();
        a.import_from(&vieja, true).unwrap();
        assert!(a.load_all().unwrap().contains(r#""img":{"id":"a-1.jpg"}"#));
        let n: i64 = a.lock().query_row("SELECT count(*) FROM assets", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 3);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn estado_de_sincronizacion() {
        let base = std::env::temp_dir().join(format!("dc-test-sync-{}", now_ms()));
        let a = Db::open(&base).unwrap();
        assert!(a.load_all().unwrap().ends_with("\"sync\":null}"));
        a.put_asset("a-1.jpg", "image/jpeg", 0, 0, &[1]).unwrap();
        a.put_remote("b.pdf", &[1, 2]).unwrap();
        assert!(a.put_remote("../b.pdf", &[1]).is_err() && a.put_remote("b.exe", &[1]).is_err());
        let c1 = r#"{"id":"c1","text":"x","updated":3}"#;
        a.sync_save(&[op("c", "c1", Some(c1))], &[op("c", "c1", Some(c1))], Some(r#"{"head":"abc"}"#), false).unwrap();
        // si algo está mal no queda nada a medias
        assert!(a.sync_save(&[op("c", "c2", Some(c1)), op("MAL", "z", None)], &[], Some("{}"), true).is_err());
        let v: serde_json::Value = serde_json::from_str(&a.load_all().unwrap()).unwrap();
        assert_eq!((v["items"]["c"].as_array().unwrap().len(), &v["sync"]["head"]), (1, &serde_json::json!("abc")));
        let v: serde_json::Value = serde_json::from_str(&a.sync_load().unwrap()).unwrap();
        assert_eq!(v["base"][0][2]["text"], "x");
        assert_eq!(v["files"], serde_json::json!(["a-1.jpg"]));
        assert_eq!(v["have"].as_array().unwrap().len(), 2);
        a.sync_set_file("a-1.jpg", Some(Some("s1")), None).unwrap();
        a.sync_set_file("a-1.jpg", None, Some(true)).unwrap();
        assert_eq!(a.sync_file("a-1.jpg").unwrap().unwrap().1.as_deref(), Some("s1"));
        assert!(a.sync_load().unwrap().contains("\"files\":[]"));
        // las copias no llevan nada de esto
        let out = base.join("copia.sqlite");
        a.export_to(&out).unwrap();
        let c = Connection::open(&out).unwrap();
        for t in ["sync_base", "sync_meta", "sync_files"] {
            assert_eq!(c.query_row(&format!("SELECT count(*) FROM {t}"), [], |r| r.get::<_, i64>(0)).unwrap(), 0);
        }
        drop(c);
        a.backup(Some("antes-de-sincronizar")).unwrap();
        a.backup(Some("antes-de-sincronizar")).unwrap();
        assert_eq!(a.backup_list().len(), 2);
        let _ = fs::remove_dir_all(&base);
    }
}
