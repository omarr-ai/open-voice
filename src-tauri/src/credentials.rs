//! Per-endpoint credentials stored in Windows Credential Manager or macOS Keychain.

use keyring::Entry;
use sha2::{Digest, Sha256};

fn entry(id: &str, endpoint: &str) -> Result<Entry, String> {
    let account = if endpoint == "https://openrouter.ai/api/v1" {
        "openrouter".to_owned()
    } else {
        format!("{id}:{:x}", Sha256::digest(endpoint.as_bytes()))
    };
    Entry::new("org.openvoice.desktop", &account)
        .map_err(|_| "The operating system credential store is unavailable.".into())
}

pub fn set(id: &str, endpoint: &str, secret: &str) -> Result<(), String> {
    let credential = entry(id, endpoint)?;
    if secret.is_empty() {
        return match credential.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err("Could not remove the saved credential.".into()),
        };
    }
    credential
        .set_password(secret)
        .map_err(|_| "Could not save the credential in the operating system store.".into())
}

pub fn get(id: &str, endpoint: &str) -> Result<Option<String>, String> {
    match entry(id, endpoint)?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err(
            "Could not read the saved credential. Unlock your operating system credential store."
                .into(),
        ),
    }
}
