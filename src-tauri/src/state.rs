//! Shared desktop state and lock error handling.
use crate::{audio, storage};
use futures_util::future::AbortHandle;
use std::{
    collections::HashMap,
    sync::{
        Mutex,
        atomic::{AtomicBool, AtomicU64},
    },
};
pub struct AppState {
    pub store: Mutex<storage::Store>,
    pub capture: Mutex<Option<audio::Capture>>,
    pub capture_starting: AtomicBool,
    pub capture_generation: AtomicU64,
    pub shortcut: Mutex<String>,
    pub client: reqwest::Client,
    pub requests: Mutex<HashMap<String, AbortHandle>>,
    pub speech: Mutex<Option<std::process::Child>>,
}

pub fn lock<T>(mutex: &Mutex<T>) -> Result<std::sync::MutexGuard<'_, T>, String> {
    mutex.lock().map_err(|_| {
        "The workspace operation was interrupted. Restart Open Voice and try again.".into()
    })
}
