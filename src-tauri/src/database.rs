use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::Serialize;
use serde_json::{json, Value};
use std::{path::Path, time::Duration};

const COLLECTIONS: &[(&str, &str)] = &[
    ("tasks", "id"),
    ("taskEvents", "id"),
    ("templates", "id"),
    ("plans", "day"),
    ("checks", "id"),
    ("responses", "id"),
    ("recovery", "id"),
    ("scores", "day"),
    ("scoreEvents", "id"),
    ("scoreCorrections", "id"),
    ("sessions", "id"),
    ("wellness", "id"),
    ("notifications", "id"),
    ("debriefs", "day"),
    ("sync", "id"),
    ("conflicts", "recordId"),
    ("goalOutbox", "id"),
];

const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/001_workspace.sql"),
    include_str!("../migrations/002_scheduler_coach.sql"),
    include_str!("../migrations/003_pi_sync.sql"),
    include_str!("../migrations/004_reinforcement.sql"),
];

#[derive(Serialize)]
pub struct Workspace {
    revision: u64,
    data: Option<Value>,
}

pub fn connect(path: &Path) -> Result<Connection, rusqlite::Error> {
    let mut db = Connection::open(path)?;
    db.busy_timeout(Duration::from_secs(5))?;
    db.pragma_update(None, "foreign_keys", true)?;
    db.pragma_update(None, "journal_mode", "WAL")?;
    let latest = MIGRATIONS.len();
    let version: usize = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if version > latest {
        return Err(rusqlite::Error::InvalidQuery);
    }
    if version < latest {
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let version: usize = tx.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if version > latest {
            return Err(rusqlite::Error::InvalidQuery);
        }
        for (index, migration) in MIGRATIONS.iter().enumerate().skip(version) {
            tx.execute_batch(migration)?;
            tx.pragma_update(None, "user_version", index + 1)?;
        }
        tx.commit()?;
    }
    Ok(db)
}

pub fn read(db: &mut Connection, mode: &str) -> Result<Workspace, String> {
    let tx = db.transaction().map_err(|_| "storage unavailable")?;
    let header = tx
        .query_row(
            "SELECT revision, version, preferences, sync_account, scheduler_observed_at, coach_observations, pi_sync, reinforcement FROM workspace WHERE mode = ?1",
            [mode],
            |row| {
                Ok((
                    row.get::<_, u64>(0)?,
                    row.get::<_, u32>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, Option<String>>(6)?,
                    row.get::<_, Option<String>>(7)?,
                ))
            },
        )
        .optional()
        .map_err(|_| "could not read workspace")?;
    let Some((revision, version, preferences, account, observed, memory, sync, reinforcement)) = header else {
        return Ok(Workspace {
            revision: 0,
            data: None,
        });
    };
    let prefs = preferences
        .map(|text| serde_json::from_str::<Value>(&text))
        .transpose()
        .map_err(|_| "invalid workspace data")?;
    let memory =
        serde_json::from_str::<Value>(&memory).map_err(|_| "invalid coach observations")?;
    let sync = sync
        .map(|text| serde_json::from_str::<Value>(&text))
        .transpose()
        .map_err(|_| "invalid synchronization state")?;
    let mut data = json!({
        "version": version, "preferences": prefs, "syncAccount": account,
        "schedulerObservedAt": observed, "coachMemory": memory, "piSync": sync
    });
    if let Some(reinforcement) = reinforcement {
        data["reinforcement"] =
            serde_json::from_str::<Value>(&reinforcement).map_err(|_| "invalid reinforcement data")?;
    }
    for (collection, _) in COLLECTIONS {
        data[*collection] = json!([]);
    }
    let mut query = tx.prepare(
        "SELECT collection, payload FROM workspace_record WHERE mode = ?1 ORDER BY collection, ordinal",
    ).map_err(|_| "could not read records")?;
    let mut rows = query.query([mode]).map_err(|_| "could not read records")?;
    while let Some(row) = rows.next().map_err(|_| "could not read records")? {
        let collection: String = row.get(0).map_err(|_| "invalid workspace collection")?;
        let payload: String = row.get(1).map_err(|_| "invalid workspace payload")?;
        data.get_mut(collection)
            .and_then(Value::as_array_mut)
            .ok_or("invalid workspace collection")?
            .push(serde_json::from_str(&payload).map_err(|_| "invalid workspace record")?);
    }
    Ok(Workspace {
        revision,
        data: Some(data),
    })
}

pub fn save(db: &mut Connection, mode: &str, expected: u64, data: Value) -> Result<u64, String> {
    if data["version"] != 1 || expected >= i64::MAX as u64 || data.to_string().len() > 80_000_000 {
        return Err("unsupported workspace format or size".into());
    }
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|_| "storage is busy")?;
    let revision = tx
        .query_row(
            "SELECT revision FROM workspace WHERE mode = ?1",
            [mode],
            |row| row.get::<_, u64>(0),
        )
        .optional()
        .map_err(|_| "could not read workspace revision")?
        .unwrap_or(0);
    if revision != expected {
        return Err("revision conflict".into());
    }
    let next = revision + 1;
    let preferences = (!data["preferences"].is_null()).then(|| data["preferences"].to_string());
    let memory = match data.get("coachMemory") {
        Some(value) if value.is_array() => value.to_string(),
        None => "[]".to_string(),
        _ => return Err("invalid coach observations".into()),
    };
    tx.execute(
        "INSERT INTO workspace(mode, revision, version, preferences, sync_account, scheduler_observed_at, coach_observations)
         VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6)
         ON CONFLICT(mode) DO UPDATE SET revision=excluded.revision, preferences=excluded.preferences,
           sync_account=excluded.sync_account, scheduler_observed_at=excluded.scheduler_observed_at,
           coach_observations=excluded.coach_observations",
        params![mode, next, preferences, data["syncAccount"].as_str(), data["schedulerObservedAt"].as_str(), memory],
    ).map_err(|_| "could not save workspace header")?;
    let pi_sync = (!data["piSync"].is_null()).then(|| data["piSync"].to_string());
    tx.execute(
        "UPDATE workspace SET pi_sync=?1 WHERE mode=?2 AND pi_sync IS NOT ?1",
        params![pi_sync, mode],
    )
    .map_err(|_| "could not save synchronization state")?;
    let reinforcement = data.get("reinforcement").map(Value::to_string);
    tx.execute(
        "UPDATE workspace SET reinforcement=?1 WHERE mode=?2 AND reinforcement IS NOT ?1",
        params![reinforcement, mode],
    )
    .map_err(|_| "could not save reinforcement data")?;
    for (collection, key) in COLLECTIONS {
        let items = data[*collection]
            .as_array()
            .ok_or("invalid workspace collection")?;
        let existing = {
            let mut query = tx
                .prepare("SELECT id FROM workspace_record WHERE mode=?1 AND collection=?2")
                .map_err(|_| "could not read workspace records")?;
            let rows = query
                .query_map(params![mode, collection], |row| row.get::<_, String>(0))
                .map_err(|_| "could not read workspace records")?;
            rows.collect::<Result<std::collections::HashSet<_>, _>>()
                .map_err(|_| "could not read workspace records")?
        };
        let mut write = tx.prepare_cached(
            "INSERT INTO workspace_record(mode,collection,id,ordinal,payload) VALUES (?1,?2,?3,?4,?5)
             ON CONFLICT(mode,collection,id) DO UPDATE SET ordinal=excluded.ordinal,payload=excluded.payload
             WHERE workspace_record.ordinal != excluded.ordinal OR workspace_record.payload != excluded.payload",
        ).map_err(|_| "could not prepare record write")?;
        let mut seen = std::collections::HashSet::new();
        for (ordinal, entry) in items.iter().enumerate() {
            let id = entry[*key]
                .as_str()
                .filter(|id| !id.is_empty() && id.len() < 300)
                .ok_or("invalid record identifier")?;
            if !seen.insert(id) {
                return Err("duplicate record identifier".into());
            }
            write
                .execute(params![mode, collection, id, ordinal, entry.to_string()])
                .map_err(|_| "could not save record")?;
        }
        for removed in existing.iter().filter(|id| !seen.contains(id.as_str())) {
            tx.execute(
                "DELETE FROM workspace_record WHERE mode=?1 AND collection=?2 AND id=?3",
                params![mode, collection, removed],
            )
            .map_err(|_| "could not remove record")?;
        }
    }
    tx.commit().map_err(|_| "could not commit workspace")?;
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejected_snapshot_leaves_committed_records_untouched() {
        let mut db = connect(Path::new(":memory:")).unwrap();
        let mut value = json!({"version": 1, "preferences": null, "syncAccount": null});
        for (collection, _) in COLLECTIONS {
            value[*collection] = json!([]);
        }
        value["tasks"] = json!([{"id":"first"}]);
        value["piSync"] = json!({"cursor":{"core":4},"outbox":{"tasks:first":{"opId":"queued"}}});
        value["reinforcement"] = json!({"version":1,"directives":[{"title":"First"}]});
        assert_eq!(save(&mut db, "personal", 0, value.clone()), Ok(1));
        assert_eq!(
            save(&mut db, "personal", 0, value.clone()),
            Err("revision conflict".into())
        );
        value["tasks"] = json!([{"id":"invalid"}, {"id":"invalid"}]);
        value["piSync"] = json!({"cursor":{"core":5},"outbox":{}});
        value["reinforcement"]["directives"] = json!([]);
        assert!(save(&mut db, "personal", 1, value).is_err());
        let stored = read(&mut db, "personal").unwrap();
        assert_eq!(stored.revision, 1);
        let stored_data = stored.data.unwrap();
        assert_eq!(stored_data["tasks"][0]["id"], "first");
        assert_eq!(stored_data["piSync"]["cursor"]["core"], 4);
        assert_eq!(stored_data["reinforcement"]["directives"][0]["title"], "First");
        assert_eq!(
            stored_data["piSync"]["outbox"]["tasks:first"]["opId"],
            "queued"
        );
    }

    #[test]
    fn migrates_a_version_three_workspace_without_rewriting_records() {
        let mut suffix = [0u8; 8];
        getrandom::fill(&mut suffix).unwrap();
        let path = std::env::temp_dir().join(format!("lock-it-migration-{:x}.sqlite3", u64::from_ne_bytes(suffix)));
        let result = (|| -> Result<(), Box<dyn std::error::Error>> {
            let db = Connection::open(&path)?;
            for migration in &MIGRATIONS[..3] { db.execute_batch(migration)?; }
            db.pragma_update(None, "user_version", 3)?;
            db.execute("INSERT INTO workspace(mode,revision,version,preferences,pi_sync) VALUES ('personal',7,1,?1,?2)",
                params![r#"{"name":"Casey"}"#, r#"{"cursor":{"core":6}}"#])?;
            db.execute("INSERT INTO workspace_record(mode,collection,id,ordinal,payload) VALUES ('personal','tasks','one',0,?1)",
                [r#"{"id":"one","title":"Preserve me"}"#])?;
            drop(db);
            let mut db = connect(&path)?;
            let snapshot = read(&mut db, "personal")?;
            assert_eq!(snapshot.revision, 7);
            let old = snapshot.data.unwrap();
            assert_eq!(old["tasks"][0]["title"], "Preserve me");
            assert_eq!(old["preferences"]["name"], "Casey");
            assert_eq!(old["piSync"]["cursor"]["core"], 6);
            assert!(old.get("reinforcement").is_none());
            let mut updated = old.clone();
            updated["reinforcement"] = json!({"version": 1, "settings": {"enabled": true}});
            assert_eq!(save(&mut db, "personal", 7, updated.clone()), Ok(8));
            assert_eq!(read(&mut db, "personal")?.data.unwrap(), updated);
            assert!(read(&mut db, "demo")?.data.is_none());
            Ok(())
        })();
        let _ = std::fs::remove_file(path);
        result.unwrap();
    }
}
