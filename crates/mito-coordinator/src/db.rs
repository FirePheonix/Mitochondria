//! SQLite persistence: devices, jobs, job logs, API tokens.
//!
//! The coordinator keeps live state in memory and writes through to SQLite so
//! job history survives restarts and running jobs can be re-attached when
//! their workers reconnect.

use std::path::Path;

use anyhow::Result;
use rusqlite::{Connection, OptionalExtension, params};
use sha2::{Digest, Sha256};
use mito_proto::{DeviceInfo, Job, JobChanges, JobState, LogChunk, Role, Stream};

/// Tokens are stored as the SHA-256 (hex) of the secret, never the secret.
pub fn hash_token(token: &str) -> String {
    use std::fmt::Write;
    Sha256::digest(token.as_bytes()).iter().fold(String::with_capacity(64), |mut s, b| {
        let _ = write!(s, "{b:02x}");
        s
    })
}

/// Make `copy` (a standby's copy, from [`Db::snapshot`]) the database at
/// `live`, which no coordinator may have open. The output of finished jobs
/// isn't in a copy, so what `live` had of it is carried over. Written
/// through a temp file and a rename; old journal files are removed.
pub fn adopt_copy(live: &Path, copy: &[u8]) -> Result<()> {
    if !copy.starts_with(b"SQLite format 3\0") {
        anyhow::bail!("that is not a database copy");
    }
    if let Some(dir) = live.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = live.with_extension("incoming");
    let _ = std::fs::remove_file(&tmp);
    std::fs::write(&tmp, copy)?;
    if live.exists() {
        let conn = Connection::open(&tmp)?;
        let old = live.to_str().ok_or_else(|| anyhow::anyhow!("the path is not UTF-8"))?;
        conn.execute("ATTACH DATABASE ?1 AS old", params![old])?;
        let has_logs: bool = conn.query_row("SELECT count(*) FROM old.sqlite_master WHERE name = 'job_logs'", [], |r| r.get::<_, i64>(0))? > 0;
        if has_logs {
            conn.execute_batch(
                "INSERT OR IGNORE INTO job_logs SELECT * FROM old.job_logs
                 WHERE job_id IN (SELECT id FROM jobs) AND job_id NOT IN (SELECT DISTINCT job_id FROM main.job_logs);",
            )?;
        }
        conn.execute_batch("DETACH DATABASE old;")?;
    }
    for ext in ["db-wal", "db-shm"] {
        let _ = std::fs::remove_file(live.with_extension(ext));
    }
    std::fs::rename(&tmp, live)?;
    Ok(())
}

/// (info, last_seen_ms, draining, owner)
pub type StoredDevice = (DeviceInfo, i64, bool, Option<String>);

pub struct Db {
    conn: Connection,
}

const SCHEMA: &str = r#"
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tokens (
    token TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_ms INTEGER NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin'
);
CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    info TEXT NOT NULL,
    last_seen_ms INTEGER NOT NULL,
    draining INTEGER NOT NULL DEFAULT 0,
    owner TEXT
);
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    state TEXT NOT NULL,
    created_ms INTEGER NOT NULL,
    body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS jobs_created ON jobs(created_ms);
CREATE TABLE IF NOT EXISTS job_logs (
    job_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    stream TEXT NOT NULL,
    data TEXT NOT NULL,
    ts_ms INTEGER NOT NULL,
    PRIMARY KEY (job_id, seq)
);
CREATE TABLE IF NOT EXISTS job_changes (
    job_id TEXT PRIMARY KEY,
    body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY,
    run TEXT NOT NULL,
    sender TEXT NOT NULL,
    recipient TEXT NOT NULL,
    text TEXT NOT NULL,
    sent_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_run ON messages(run);
CREATE TABLE IF NOT EXISTS mail_read (
    run TEXT NOT NULL,
    reader TEXT NOT NULL,
    last_id INTEGER NOT NULL,
    PRIMARY KEY (run, reader)
);
"#;

impl Db {
    pub fn open(path: &Path) -> Result<Db> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let conn = Connection::open(path)?;
        conn.execute_batch(SCHEMA)?;
        Self::migrate(&conn)?;
        Self::hash_plaintext_tokens(&conn)?;
        Ok(Db { conn })
    }

    /// Rows changed since this database was opened: a cheap way to tell
    /// whether a standby's copy is still fresh.
    pub fn change_count(&self) -> u64 {
        self.conn.total_changes()
    }

    /// Write a consistent copy of the database to `path` (which must not
    /// exist) for a standby, leaving out the output of finished jobs.
    pub fn snapshot(&self, path: &Path) -> Result<()> {
        let target = path.to_str().ok_or_else(|| anyhow::anyhow!("the path is not UTF-8"))?;
        self.conn.execute("VACUUM INTO ?1", params![target])?;
        let copy = Connection::open(path)?;
        copy.execute_batch(
            "PRAGMA journal_mode = DELETE;
             DELETE FROM job_logs WHERE job_id IN (SELECT id FROM jobs WHERE state NOT IN ('queued','assigned','running','paused','orphaned'));
             VACUUM;",
        )?;
        Ok(())
    }

    pub fn open_in_memory() -> Result<Db> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch(SCHEMA)?;
        Self::migrate(&conn)?;
        Self::hash_plaintext_tokens(&conn)?;
        Ok(Db { conn })
    }

    /// Databases from before token roles have no `role` column. Tokens issued
    /// then could do everything, so they keep that power as `admin`.
    fn migrate(conn: &Connection) -> Result<()> {
        let has_role = conn
            .prepare("SELECT 1 FROM pragma_table_info('tokens') WHERE name = 'role'")?
            .exists([])?;
        let has_owner = conn
            .prepare("SELECT 1 FROM pragma_table_info('devices') WHERE name = 'owner'")?
            .exists([])?;
        if !has_owner {
            conn.execute("ALTER TABLE devices ADD COLUMN owner TEXT", [])?;
        }
        if !has_role {
            conn.execute("ALTER TABLE tokens ADD COLUMN role TEXT NOT NULL DEFAULT 'admin'", [])?;
        }
        Ok(())
    }

    /// Databases from before tokens were hashed hold the secrets themselves.
    /// Hash them in place, once (a plaintext token and a hash look alike, so
    /// a kv flag records that it was done).
    fn hash_plaintext_tokens(conn: &Connection) -> Result<()> {
        let done = conn.query_row("SELECT value FROM kv WHERE key = 'tokens_hashed'", [], |r| r.get::<_, String>(0)).optional()?;
        if done.is_some() {
            return Ok(());
        }
        let rows: Vec<String> = conn.prepare("SELECT token FROM tokens")?.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
        for plain in rows {
            conn.execute("UPDATE tokens SET token = ?2 WHERE token = ?1", params![plain, hash_token(&plain)])?;
        }
        conn.execute("INSERT INTO kv (key, value) VALUES ('tokens_hashed', '1')", [])?;
        Ok(())
    }

    pub fn kv_get(&self, key: &str) -> Result<Option<String>> {
        Ok(self.conn.query_row("SELECT value FROM kv WHERE key = ?1", [key], |r| r.get(0)).optional()?)
    }

    pub fn kv_set(&self, key: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    /// `token` is the hash from [`hash_token`].
    pub fn add_token(&self, token: &str, name: &str, role: Role, now: i64) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO tokens (token, name, created_ms, role) VALUES (?1, ?2, ?3, ?4)",
            params![token, name, now, role.as_str()],
        )?;
        Ok(())
    }

    /// (hash, name, role, created_ms)
    pub fn tokens(&self) -> Result<Vec<(String, String, Role, i64)>> {
        let mut st = self.conn.prepare("SELECT token, name, role, created_ms FROM tokens")?;
        let rows = st.query_map([], |r| {
            let role: String = r.get(2)?;
            // An unreadable role gets the least power, not the most.
            Ok((r.get(0)?, r.get(1)?, Role::parse(&role).unwrap_or(Role::Worker), r.get(3)?))
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn delete_token(&self, hash: &str) -> Result<()> {
        self.conn.execute("DELETE FROM tokens WHERE token = ?1", [hash])?;
        Ok(())
    }

    /// `owner` is the hash of the token that first registered the device.
    pub fn save_device(&self, info: &DeviceInfo, last_seen_ms: i64, draining: bool, owner: Option<&str>) -> Result<()> {
        self.conn.execute(
            "INSERT INTO devices (id, info, last_seen_ms, draining, owner) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET info = excluded.info, last_seen_ms = excluded.last_seen_ms,
                 draining = excluded.draining, owner = excluded.owner",
            params![info.device_id, serde_json::to_string(info)?, last_seen_ms, draining as i64, owner],
        )?;
        Ok(())
    }

    pub fn touch_device(&self, id: &str, last_seen_ms: i64) -> Result<()> {
        self.conn.execute("UPDATE devices SET last_seen_ms = ?2 WHERE id = ?1", params![id, last_seen_ms])?;
        Ok(())
    }

    pub fn forget_device(&self, id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM devices WHERE id = ?1", [id])?;
        Ok(())
    }

    /// (info, last_seen_ms, draining, owner)
    pub fn devices(&self) -> Result<Vec<StoredDevice>> {
        let mut st = self.conn.prepare("SELECT info, last_seen_ms, draining, owner FROM devices")?;
        let rows = st.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?, r.get::<_, Option<String>>(3)?))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (info, seen, draining, owner) = row?;
            if let Ok(info) = serde_json::from_str(&info) {
                out.push((info, seen, draining != 0, owner));
            }
        }
        Ok(out)
    }

    pub fn add_message(&self, m: &mito_proto::Message) -> Result<()> {
        self.conn.execute(
            "INSERT INTO messages (id, run, sender, recipient, text, sent_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![m.id as i64, m.run, m.from, m.to, m.text, m.sent_ms],
        )?;
        Ok(())
    }

    /// Every message, oldest first.
    pub fn messages(&self) -> Result<Vec<mito_proto::Message>> {
        let mut st = self.conn.prepare("SELECT id, run, sender, recipient, text, sent_ms FROM messages ORDER BY id")?;
        let rows = st.query_map([], |r| {
            Ok(mito_proto::Message {
                id: r.get::<_, i64>(0)? as u64,
                run: r.get(1)?,
                from: r.get(2)?,
                to: r.get(3)?,
                text: r.get(4)?,
                sent_ms: r.get(5)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    pub fn set_read(&self, run: &str, reader: &str, last_id: u64) -> Result<()> {
        self.conn.execute(
            "INSERT INTO mail_read (run, reader, last_id) VALUES (?1, ?2, ?3)
             ON CONFLICT(run, reader) DO UPDATE SET last_id = excluded.last_id",
            params![run, reader, last_id as i64],
        )?;
        Ok(())
    }

    /// (run, reader, last message read)
    pub fn reads(&self) -> Result<Vec<(String, String, u64)>> {
        let mut st = self.conn.prepare("SELECT run, reader, last_id FROM mail_read")?;
        let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? as u64)))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    pub fn save_job(&self, job: &Job) -> Result<()> {
        self.conn.execute(
            "INSERT INTO jobs (id, state, created_ms, body) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET state = excluded.state, body = excluded.body",
            params![job.id, job.state.as_str(), job.created_ms, serde_json::to_string(job)?],
        )?;
        Ok(())
    }

    /// Every job, oldest first.
    pub fn jobs(&self) -> Result<Vec<Job>> {
        let mut st = self.conn.prepare("SELECT body FROM jobs ORDER BY created_ms")?;
        let rows = st.query_map([], |r| r.get::<_, String>(0))?;
        let mut out = Vec::new();
        for row in rows {
            if let Ok(job) = serde_json::from_str::<Job>(&row?) {
                out.push(job);
            }
        }
        Ok(out)
    }

    pub fn delete_finished_before(&self, cutoff_ms: i64) -> Result<usize> {
        let terminal: Vec<&str> = [
            JobState::Succeeded,
            JobState::Failed,
            JobState::Cancelled,
            JobState::TimedOut,
            JobState::MemoryExceeded,
        ]
        .iter()
        .map(|s| s.as_str())
        .collect();
        let list = terminal.iter().map(|s| format!("'{s}'")).collect::<Vec<_>>().join(",");
        for table in ["job_logs", "job_changes"] {
            self.conn.execute(
                &format!("DELETE FROM {table} WHERE job_id IN (SELECT id FROM jobs WHERE created_ms < ?1 AND state IN ({list}))"),
                [cutoff_ms],
            )?;
        }
        Ok(self.conn.execute(&format!("DELETE FROM jobs WHERE created_ms < ?1 AND state IN ({list})"), [cutoff_ms])?)
    }

    /// A job's changes; a later attempt's replace an earlier one's.
    pub fn save_changes(&self, job_id: &str, changes: &JobChanges) -> Result<()> {
        self.conn.execute(
            "INSERT INTO job_changes (job_id, body) VALUES (?1, ?2) ON CONFLICT(job_id) DO UPDATE SET body = excluded.body",
            params![job_id, serde_json::to_string(changes)?],
        )?;
        Ok(())
    }

    pub fn changes(&self, job_id: &str) -> Result<Option<JobChanges>> {
        let body: Option<String> = self.conn.query_row("SELECT body FROM job_changes WHERE job_id = ?1", [job_id], |r| r.get(0)).optional()?;
        Ok(match body {
            Some(b) => Some(serde_json::from_str(&b)?),
            None => None,
        })
    }

    pub fn append_log(&self, job_id: &str, chunk: &LogChunk) -> Result<()> {
        let stream = match chunk.stream {
            Stream::Stdout => "stdout",
            Stream::Stderr => "stderr",
            Stream::System => "system",
        };
        self.conn.execute(
            "INSERT OR IGNORE INTO job_logs (job_id, seq, stream, data, ts_ms) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![job_id, chunk.seq as i64, stream, chunk.data, chunk.ts_ms],
        )?;
        Ok(())
    }

    pub fn last_log_seq(&self, job_id: &str) -> Result<Option<u64>> {
        let v: Option<i64> = self.conn.query_row("SELECT MAX(seq) FROM job_logs WHERE job_id = ?1", [job_id], |r| r.get(0))?;
        Ok(v.map(|v| v as u64))
    }

    /// Bytes of chunk data stored for a job, and whether the truncation
    /// marker was already written.
    pub fn log_usage(&self, job_id: &str) -> Result<(usize, bool)> {
        let bytes: i64 =
            self.conn.query_row("SELECT COALESCE(SUM(LENGTH(data)), 0) FROM job_logs WHERE job_id = ?1", [job_id], |r| r.get(0))?;
        let marked = self
            .conn
            .prepare("SELECT 1 FROM job_logs WHERE job_id = ?1 AND stream = 'system' AND data LIKE '[output truncated%'")?
            .exists([job_id])?;
        Ok((bytes as usize, marked))
    }

    pub fn logs(&self, job_id: &str, after_seq: Option<u64>, limit: usize) -> Result<Vec<LogChunk>> {
        let mut st = self.conn.prepare(
            "SELECT seq, stream, data, ts_ms FROM job_logs WHERE job_id = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3",
        )?;
        // A seq past i64::MAX can't exist in the table: clamp instead of wrapping negative.
        let after = after_seq.map(|s| i64::try_from(s).unwrap_or(i64::MAX)).unwrap_or(-1);
        let rows = st.query_map(params![job_id, after, limit as i64], |r| {
            let stream: String = r.get(1)?;
            Ok(LogChunk {
                seq: r.get::<_, i64>(0)? as u64,
                stream: match stream.as_str() {
                    "stderr" => Stream::Stderr,
                    "system" => Stream::System,
                    _ => Stream::Stdout,
                },
                data: r.get(2)?,
                ts_ms: r.get(3)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mito_proto::JobSpec;

    fn job(id: &str, state: JobState) -> Job {
        Job {
            id: id.into(),
            spec: JobSpec::shell("echo hi"),
            state,
            device_id: None,
            attempt: 1,
            created_ms: 5,
            started_ms: None,
            finished_ms: None,
            exit_code: None,
            error: None,
            peak_mem_mb: None,
            pending_reason: None,
            mem_now_mb: None,
            changes: None,
            activity: None,
            agent_session: None,
            summary: None,
            restarts: 0,
        }
    }

    fn line(seq: u64, data: &str) -> LogChunk {
        LogChunk { seq, stream: Stream::Stdout, data: data.into(), ts_ms: 1 }
    }

    #[test]
    fn a_copy_skips_finished_output_and_adopting_it_keeps_what_we_had() {
        let dir = std::env::temp_dir().join(format!("mito-adopt-copy-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let live = dir.join("mito.db");
        {
            let db = Db::open(&live).unwrap();
            db.save_job(&job("old", JobState::Succeeded)).unwrap();
            db.append_log("old", &line(0, "old output")).unwrap();
            db.save_job(&job("busy", JobState::Running)).unwrap();
            db.append_log("busy", &line(0, "so far")).unwrap();
            let before = db.change_count();
            db.save_job(&job("new", JobState::Queued)).unwrap();
            assert!(db.change_count() > before);

            // The standby's copy: no output for finished jobs.
            db.snapshot(&dir.join("copy.db")).unwrap();
            let copy = Db::open(&dir.join("copy.db")).unwrap();
            assert!(copy.logs("old", None, 10).unwrap().is_empty());
            assert_eq!(copy.logs("busy", None, 10).unwrap().len(), 1);
            assert_eq!(copy.jobs().unwrap().len(), 3);
        }
        let bytes = std::fs::read(dir.join("copy.db")).unwrap();
        assert!(adopt_copy(&live, b"not a database").is_err());
        adopt_copy(&live, &bytes).unwrap();
        let db = Db::open(&live).unwrap();
        assert_eq!(db.logs("old", None, 10).unwrap()[0].data, "old output", "carried over from the file it replaced");
        assert_eq!(db.logs("busy", None, 10).unwrap().len(), 1, "not doubled");
        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn jobs_and_logs_roundtrip() {
        let db = Db::open_in_memory().unwrap();
        let job = Job {
            id: "j1".into(),
            spec: JobSpec::shell("echo hi"),
            state: JobState::Queued,
            device_id: None,
            attempt: 1,
            created_ms: 5,
            started_ms: None,
            finished_ms: None,
            exit_code: None,
            error: None,
            peak_mem_mb: None,
            pending_reason: None,
            mem_now_mb: None,
            changes: None,
            activity: None,
            agent_session: None,
            summary: None,
            restarts: 0,
        };
        db.save_job(&job).unwrap();
        let mut done = job.clone();
        done.state = JobState::Succeeded;
        db.save_job(&done).unwrap();
        assert_eq!(db.jobs().unwrap(), vec![done]);

        for seq in 0..5 {
            db.append_log("j1", &LogChunk { seq, stream: Stream::Stdout, data: format!("{seq}"), ts_ms: 0 }).unwrap();
        }
        let tail = db.logs("j1", Some(2), 10).unwrap();
        assert_eq!(tail.iter().map(|c| c.seq).collect::<Vec<_>>(), vec![3, 4]);
        assert_eq!(db.delete_finished_before(10).unwrap(), 1);
        assert!(db.logs("j1", None, 10).unwrap().is_empty());
    }

    #[test]
    fn kv_and_tokens() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.kv_get("a").unwrap(), None);
        db.kv_set("a", "1").unwrap();
        db.kv_set("a", "2").unwrap();
        assert_eq!(db.kv_get("a").unwrap().as_deref(), Some("2"));
        db.add_token("t", "phone", Role::Client, 1).unwrap();
        assert_eq!(db.tokens().unwrap(), vec![("t".to_string(), "phone".to_string(), Role::Client, 1)]);
        db.delete_token("t").unwrap();
        assert!(db.tokens().unwrap().is_empty());
    }

    #[test]
    fn devices_from_before_owners_are_unowned() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE devices (id TEXT PRIMARY KEY, info TEXT NOT NULL, last_seen_ms INTEGER NOT NULL, draining INTEGER NOT NULL DEFAULT 0);
             CREATE TABLE tokens (token TEXT PRIMARY KEY, name TEXT NOT NULL, created_ms INTEGER NOT NULL);",
        )
        .unwrap();
        Db::migrate(&conn).unwrap();
        Db::migrate(&conn).unwrap();
        conn.execute("INSERT INTO devices (id, info, last_seen_ms) VALUES ('d', 'x', 1)", []).unwrap();
        let owner: Option<String> = conn.query_row("SELECT owner FROM devices", [], |r| r.get(0)).unwrap();
        assert_eq!(owner, None);
    }

    #[test]
    fn tokens_from_before_roles_become_admin() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE tokens (token TEXT PRIMARY KEY, name TEXT NOT NULL, created_ms INTEGER NOT NULL);
                            CREATE TABLE devices (id TEXT PRIMARY KEY, info TEXT NOT NULL, last_seen_ms INTEGER NOT NULL, draining INTEGER NOT NULL DEFAULT 0);
                            INSERT INTO tokens VALUES ('old', 'laptop', 1);")
            .unwrap();
        Db::migrate(&conn).unwrap();
        Db::migrate(&conn).unwrap(); // idempotent
        let db = Db { conn };
        assert_eq!(db.tokens().unwrap(), vec![("old".to_string(), "laptop".to_string(), Role::Admin, 1)]);
    }

    #[test]
    fn plaintext_tokens_are_hashed_once_on_open() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA).unwrap();
        conn.execute("INSERT INTO tokens (token, name, created_ms, role) VALUES ('secret', 'laptop', 1, 'client')", []).unwrap();
        Db::hash_plaintext_tokens(&conn).unwrap();
        Db::hash_plaintext_tokens(&conn).unwrap(); // not hashed twice
        let db = Db { conn };
        let t = db.tokens().unwrap();
        assert_eq!(t[0].0, hash_token("secret"));
        assert_eq!(t[0].0.len(), 64);
    }
}
