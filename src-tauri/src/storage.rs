//! Durable workspace and recording storage. Credentials never enter this database.

use rusqlite::{Connection, OptionalExtension, params};
use serde_json::Value;
use std::path::Path;

pub struct Store {
    connection: Connection,
}

impl Store {
    pub fn open(path: &Path) -> Result<Self, String> {
        let connection =
            Connection::open(path).map_err(|_| "Could not open the workspace database.")?;
        connection
            .execute_batch(
                "PRAGMA journal_mode=WAL;
                 PRAGMA foreign_keys=ON;
                 CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), json TEXT NOT NULL);
                 CREATE TABLE IF NOT EXISTS audio (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL);",
            )
            .map_err(|_| "Could not initialize the workspace database.")?;
        Ok(Self { connection })
    }

    pub fn load(&self) -> Result<Option<Value>, String> {
        let text: Option<String> = self
            .connection
            .query_row("SELECT json FROM workspace WHERE id=1", [], |row| {
                row.get(0)
            })
            .optional()
            .map_err(|_| "Could not read the workspace.")?;
        text.map(|text| {
            serde_json::from_str(&text).map_err(|_| "The saved workspace is invalid.".into())
        })
        .transpose()
    }

    pub fn save(&mut self, workspace: &Value) -> Result<(), String> {
        if workspace.get("version").and_then(Value::as_u64) != Some(1)
            || ["recordings", "templates", "models", "conversations"]
                .iter()
                .any(|key| !workspace[*key].is_array())
        {
            return Err("Invalid workspace structure.".into());
        }
        let text =
            serde_json::to_string(workspace).map_err(|_| "Could not encode the workspace.")?;
        if text.len() > 20 * 1024 * 1024 {
            return Err(
                "Workspace metadata exceeds 20 MB. Export older conversations first.".into(),
            );
        }
        if text.contains("sk-or-v1-") {
            return Err("Credentials cannot be saved in workspace data.".into());
        }
        self.connection.execute("INSERT INTO workspace(id,json) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET json=excluded.json", [text]).map_err(|_| "Could not save the workspace.")?;
        Ok(())
    }

    pub fn put_audio(&self, id: &str, mime: &str, bytes: &[u8]) -> Result<(), String> {
        if bytes.len() > 100 * 1024 * 1024 {
            return Err("Audio exceeds the 100 MB recording limit.".into());
        }
        self.connection.execute("INSERT INTO audio(id,mime,data) VALUES(?1,?2,?3) ON CONFLICT(id) DO UPDATE SET mime=excluded.mime,data=excluded.data", params![id, mime, bytes]).map_err(|_| "Could not save recording audio.")?;
        Ok(())
    }

    pub fn audio(&self, id: &str) -> Result<(String, Vec<u8>), String> {
        self.connection
            .query_row("SELECT mime,data FROM audio WHERE id=?1", [id], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .map_err(|_| "Recording audio was not found.".into())
    }

    pub fn delete_audio(&self, id: &str) -> Result<(), String> {
        self.connection
            .execute("DELETE FROM audio WHERE id=?1", [id])
            .map_err(|_| "Could not delete the recording audio.")?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn round_trip_and_validation() {
        let mut store = Store::open(Path::new(":memory:")).unwrap();
        assert!(store.load().unwrap().is_none());
        let workspace = serde_json::json!({"version":1,"recordings":[],"templates":[],"models":[],"conversations":[]});
        store.save(&workspace).unwrap();
        assert_eq!(store.load().unwrap(), Some(workspace));
        assert!(store.save(&serde_json::json!({"version":2})).is_err());
        store.put_audio("a", "audio/wav", &[1, 2, 3]).unwrap();
        assert_eq!(
            store.audio("a").unwrap(),
            ("audio/wav".into(), vec![1, 2, 3])
        );
        store.delete_audio("a").unwrap();
        assert!(store.audio("a").is_err());
    }
}
