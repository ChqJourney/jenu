use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MEMORY_SCHEMA_VERSION: u32 = 1;
const MEMORY_CAPACITY: usize = 500;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryDocumentRef {
    file_hash: String,
    file_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryCard {
    id: String,
    session_id: String,
    title: String,
    takeaway: String,
    topics: Vec<String>,
    standard_refs: Vec<String>,
    queries: Vec<String>,
    documents: Vec<MemoryDocumentRef>,
    created_at: u64,
    updated_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_used_at: Option<u64>,
    #[serde(default)]
    user_edited: bool,
    #[serde(default)]
    refresh_pending: bool,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryStore {
    schema_version: u32,
    cards: Vec<MemoryCard>,
}

impl Default for MemoryStore {
    fn default() -> Self {
        Self {
            schema_version: MEMORY_SCHEMA_VERSION,
            cards: Vec::new(),
        }
    }
}

fn memory_path(base_dir: &Path) -> PathBuf {
    base_dir.join("memory.json")
}

fn valid_text_list(values: &[String], max_items: usize, max_chars: usize) -> bool {
    values.len() <= max_items
        && values.iter().all(|value| {
            let trimmed = value.trim();
            !trimmed.is_empty() && trimmed.chars().count() <= max_chars
        })
}

fn valid_standard_ref(value: &str) -> bool {
    let normalized = value
        .chars()
        .map(|char| match char {
            '‐' | '‑' | '‒' | '–' | '—' | '−' => '-',
            '\u{ff01}'..='\u{ff5e}' => char::from_u32(char as u32 - 0xfee0).unwrap_or(char),
            _ => char,
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_uppercase();
    for publisher in [
        "AS/NZS", "ISO/IEC", "EN IEC", "GB/T", "BS EN", "ASTM", "IEEE", "IEC", "ISO", "UL", "GB",
        "EN", "DIN", "JIS",
    ] {
        let Some(rest) = normalized.strip_prefix(&format!("{} ", publisher)) else {
            continue;
        };
        let mut parts = rest.split(':');
        let number = parts.next().unwrap_or_default().trim();
        let edition = parts.next().map(str::trim);
        if parts.next().is_some()
            || !number.split(['.', '-']).all(|segment| {
                !segment.is_empty() && segment.chars().all(|char| char.is_ascii_digit())
            })
        {
            return false;
        }
        if edition.is_some_and(|year| {
            year.len() != 4
                || !year.chars().all(|char| char.is_ascii_digit())
                || !(year.starts_with("19") || year.starts_with("20"))
        }) {
            return false;
        }
        return true;
    }
    false
}

fn validate_card(card: &MemoryCard) -> Result<(), String> {
    crate::validate_session_id(&card.id)?;
    if card.id != card.session_id {
        return Err("Memory id must equal sessionId".to_string());
    }
    crate::validate_session_id(&card.session_id)?;
    if card.title.trim().is_empty() || card.title.trim().chars().count() > 60 {
        return Err("Memory title must contain 1–60 characters".to_string());
    }
    if card.takeaway.trim().is_empty() || card.takeaway.trim().chars().count() > 500 {
        return Err("Memory takeaway must contain 1–500 characters".to_string());
    }
    if !valid_text_list(&card.topics, 8, 40) {
        return Err("Memory topics exceed their limit".to_string());
    }
    if !valid_text_list(&card.standard_refs, 4, 60)
        || card
            .standard_refs
            .iter()
            .any(|reference| !valid_standard_ref(reference))
    {
        return Err("Memory standard references are invalid".to_string());
    }
    if !valid_text_list(&card.queries, 5, 300) {
        return Err("Memory queries exceed their limit".to_string());
    }
    if card
        .documents
        .iter()
        .any(|doc| doc.file_hash.trim().is_empty() || doc.file_name.trim().is_empty())
    {
        return Err("Memory document references are invalid".to_string());
    }
    Ok(())
}

fn validate_store(store: &MemoryStore) -> Result<(), String> {
    if store.schema_version != MEMORY_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported memory schema version: {}",
            store.schema_version
        ));
    }
    if store.cards.len() > MEMORY_CAPACITY {
        return Err("Memory exceeds its 500-card capacity".to_string());
    }
    for card in &store.cards {
        validate_card(card)?;
    }
    Ok(())
}

fn load_memory_from_disk(base_dir: &Path) -> Result<MemoryStore, String> {
    let path = memory_path(base_dir);
    if !path.exists() {
        return Ok(MemoryStore::default());
    }
    let raw = std::fs::read_to_string(&path)
        .map_err(|error| format!("Failed to read memory file: {}", error))?;
    let result = serde_json::from_str::<MemoryStore>(&raw)
        .map_err(|error| error.to_string())
        .and_then(|store| validate_store(&store).map(|_| store));
    match result {
        Ok(store) => Ok(store),
        Err(error) => {
            let timestamp = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|duration| duration.as_secs())
                .unwrap_or(0);
            let backup = path.with_file_name(format!("memory.json.corrupt-{}", timestamp));
            std::fs::rename(&path, &backup)
                .map_err(|rename| format!("Failed to back up corrupt memory file: {}", rename))?;
            Err(format!(
                "Memory file is corrupt and has been backed up to {}: {}",
                backup.display(),
                error
            ))
        }
    }
}

fn save_memory_to_disk(base_dir: &Path, store: &MemoryStore) -> Result<(), String> {
    validate_store(store)?;
    let raw = serde_json::to_string_pretty(store)
        .map_err(|error| format!("Failed to serialize memory: {}", error))?;
    crate::atomic_write(&memory_path(base_dir), raw.as_bytes())
        .map_err(|error| format!("Failed to write memory file: {}", error))
}

fn upsert_memory_on_disk(base_dir: &Path, card: MemoryCard) -> Result<(), String> {
    validate_card(&card)?;
    let mut store = load_memory_from_disk(base_dir)?;
    if let Some(existing) = store
        .cards
        .iter_mut()
        .find(|existing| existing.session_id == card.session_id)
    {
        *existing = card;
    } else {
        if store.cards.len() >= MEMORY_CAPACITY {
            return Err("Memory is full; delete a card before adding another".to_string());
        }
        store.cards.push(card);
    }
    save_memory_to_disk(base_dir, &store)
}

fn delete_memory_on_disk(base_dir: &Path, session_id: &str) -> Result<(), String> {
    crate::validate_session_id(session_id)?;
    let mut store = load_memory_from_disk(base_dir)?;
    store.cards.retain(|card| card.session_id != session_id);
    save_memory_to_disk(base_dir, &store)
}

fn clear_memory_on_disk(base_dir: &Path) -> Result<(), String> {
    load_memory_from_disk(base_dir)?;
    save_memory_to_disk(base_dir, &MemoryStore::default())
}

fn rekey_memory_on_disk(
    base_dir: &Path,
    old_session_id: &str,
    new_session_id: &str,
) -> Result<(), String> {
    crate::validate_session_id(old_session_id)?;
    crate::validate_session_id(new_session_id)?;
    let mut store = load_memory_from_disk(base_dir)?;
    if store
        .cards
        .iter()
        .any(|card| card.session_id == new_session_id)
    {
        return Err("Target memory session already exists".to_string());
    }
    let Some(card) = store
        .cards
        .iter_mut()
        .find(|card| card.session_id == old_session_id)
    else {
        return Ok(());
    };
    card.id = new_session_id.to_string();
    card.session_id = new_session_id.to_string();
    card.refresh_pending = !card.user_edited;
    card.updated_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0);
    save_memory_to_disk(base_dir, &store)
}

#[tauri::command]
pub async fn load_memory(app: tauri::AppHandle) -> Result<MemoryStore, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let base_dir = crate::paths::app_data_dir(&app)?;
        load_memory_from_disk(&base_dir)
    })
    .await
    .map_err(|error| format!("Task failed: {}", error))?
}

#[tauri::command]
pub async fn upsert_memory(app: tauri::AppHandle, card: MemoryCard) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let base_dir = crate::paths::app_data_dir(&app)?;
        upsert_memory_on_disk(&base_dir, card)
    })
    .await
    .map_err(|error| format!("Task failed: {}", error))?
}

#[tauri::command]
pub async fn delete_memory(app: tauri::AppHandle, session_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let base_dir = crate::paths::app_data_dir(&app)?;
        delete_memory_on_disk(&base_dir, &session_id)
    })
    .await
    .map_err(|error| format!("Task failed: {}", error))?
}

#[tauri::command]
pub async fn clear_memory(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let base_dir = crate::paths::app_data_dir(&app)?;
        clear_memory_on_disk(&base_dir)
    })
    .await
    .map_err(|error| format!("Task failed: {}", error))?
}

#[tauri::command]
pub async fn rekey_memory(
    app: tauri::AppHandle,
    old_session_id: String,
    new_session_id: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let base_dir = crate::paths::app_data_dir(&app)?;
        rekey_memory_on_disk(&base_dir, &old_session_id, &new_session_id)
    })
    .await
    .map_err(|error| format!("Task failed: {}", error))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(id: &str) -> MemoryCard {
        MemoryCard {
            id: id.to_string(),
            session_id: id.to_string(),
            title: "温升测试".to_string(),
            takeaway: "关注测量部位和稳定判定。".to_string(),
            topics: vec!["温升".to_string()],
            standard_refs: vec!["IEC 60335-1:2020".to_string()],
            queries: vec!["如何测试".to_string()],
            documents: vec![MemoryDocumentRef {
                file_hash: "hash".to_string(),
                file_name: "a.pdf".to_string(),
            }],
            created_at: 1,
            updated_at: 1,
            last_used_at: None,
            user_edited: false,
            refresh_pending: false,
        }
    }

    #[test]
    fn missing_file_returns_empty_store() {
        let temp = tempfile::tempdir().unwrap();
        assert_eq!(
            load_memory_from_disk(temp.path()).unwrap(),
            MemoryStore::default()
        );
    }

    #[test]
    fn roundtrip_update_delete_and_clear() {
        let temp = tempfile::tempdir().unwrap();
        upsert_memory_on_disk(temp.path(), card("one")).unwrap();
        upsert_memory_on_disk(temp.path(), card("one")).unwrap();
        assert_eq!(load_memory_from_disk(temp.path()).unwrap().cards.len(), 1);
        delete_memory_on_disk(temp.path(), "one").unwrap();
        assert!(load_memory_from_disk(temp.path()).unwrap().cards.is_empty());
        upsert_memory_on_disk(temp.path(), card("two")).unwrap();
        clear_memory_on_disk(temp.path()).unwrap();
        assert!(load_memory_from_disk(temp.path()).unwrap().cards.is_empty());
    }

    #[test]
    fn corrupt_file_is_backed_up_instead_of_replaced() {
        let temp = tempfile::tempdir().unwrap();
        std::fs::write(memory_path(temp.path()), b"not json").unwrap();
        assert!(load_memory_from_disk(temp.path()).is_err());
        assert!(!memory_path(temp.path()).exists());
        assert!(std::fs::read_dir(temp.path()).unwrap().any(|entry| entry
            .unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with("memory.json.corrupt-")));
    }

    #[test]
    fn clear_backs_up_corrupt_file_instead_of_overwriting_it() {
        let temp = tempfile::tempdir().unwrap();
        std::fs::write(memory_path(temp.path()), b"not json").unwrap();
        assert!(clear_memory_on_disk(temp.path()).is_err());
        assert!(!memory_path(temp.path()).exists());
        let backup = std::fs::read_dir(temp.path())
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|path| {
                path.file_name()
                    .unwrap()
                    .to_string_lossy()
                    .starts_with("memory.json.corrupt-")
            })
            .unwrap();
        assert_eq!(std::fs::read(backup).unwrap(), b"not json");
    }

    #[test]
    fn standard_ref_validation_matches_frontend_rules() {
        assert!(valid_standard_ref("iec 60335-1:2020"));
        assert!(valid_standard_ref("IEC 60335–1 : 2020"));
        assert!(valid_standard_ref("gb／t 1234.1"));
        assert!(!valid_standard_ref("IEC 60335-1:1899"));
        assert!(!valid_standard_ref("IEC 60335-1:2100"));
        assert!(!valid_standard_ref("IEC 60335--1:2020"));
        assert!(!valid_standard_ref("IEC 60335..1:2020"));
        assert!(!valid_standard_ref("IEC 60335-:2020"));
    }

    #[test]
    fn rejects_invalid_session_and_oversized_fields() {
        let temp = tempfile::tempdir().unwrap();
        let mut invalid = card("one");
        invalid.session_id = "../outside".to_string();
        assert!(upsert_memory_on_disk(temp.path(), invalid).is_err());
        let mut invalid = card("one");
        invalid.title = "x".repeat(61);
        assert!(upsert_memory_on_disk(temp.path(), invalid).is_err());
    }

    #[test]
    fn capacity_never_evicts_existing_cards() {
        let temp = tempfile::tempdir().unwrap();
        let store = MemoryStore {
            cards: (0..MEMORY_CAPACITY)
                .map(|index| card(&format!("card-{}", index)))
                .collect(),
            ..MemoryStore::default()
        };
        save_memory_to_disk(temp.path(), &store).unwrap();
        assert!(upsert_memory_on_disk(temp.path(), card("new-card")).is_err());
        let mut updated = card("card-0");
        updated.title = "updated".to_string();
        upsert_memory_on_disk(temp.path(), updated).unwrap();
        let loaded = load_memory_from_disk(temp.path()).unwrap();
        assert_eq!(loaded.cards.len(), MEMORY_CAPACITY);
        assert_eq!(loaded.cards[0].title, "updated");
    }

    #[test]
    fn rekey_preserves_user_edits_and_marks_automatic_cards_pending() {
        let temp = tempfile::tempdir().unwrap();
        upsert_memory_on_disk(temp.path(), card("old")).unwrap();
        rekey_memory_on_disk(temp.path(), "old", "new").unwrap();
        let migrated = &load_memory_from_disk(temp.path()).unwrap().cards[0];
        assert_eq!(migrated.session_id, "new");
        assert!(migrated.refresh_pending);

        let mut edited = card("edited-old");
        edited.user_edited = true;
        upsert_memory_on_disk(temp.path(), edited).unwrap();
        rekey_memory_on_disk(temp.path(), "edited-old", "edited-new").unwrap();
        let migrated = load_memory_from_disk(temp.path())
            .unwrap()
            .cards
            .into_iter()
            .find(|card| card.session_id == "edited-new")
            .unwrap();
        assert!(migrated.user_edited);
        assert!(!migrated.refresh_pending);
    }
}
