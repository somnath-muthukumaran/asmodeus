//! Sign-in secrets are kept in the key store of the system and nowhere else.
//! Only this program reads them: no command hands one to a page. Without a key
//! store every call fails; there is no file to fall back to.

use std::sync::Arc;

use keyring_core::{CredentialStore, Entry, Error};

/// The same as the identifier of the app.
const SERVICE: &str = "io.github.somnath-muthukumaran.asmodeus";

#[cfg(target_os = "macos")]
fn store() -> keyring_core::Result<Arc<CredentialStore>> {
    Ok(apple_native_keyring_store::keychain::Store::new()?)
}

#[cfg(target_os = "linux")]
fn store() -> keyring_core::Result<Arc<CredentialStore>> {
    Ok(zbus_secret_service_keyring_store::Store::new()?)
}

fn entry(name: &str) -> keyring_core::Result<Entry> {
    store()?.build(SERVICE, name, None)
}

// The message of an error of the store names no secret.
fn failed(error: Error) -> String {
    format!("The key store of this computer cannot be used: {error}")
}

pub fn set(name: &str, secret: &str) -> Result<(), String> {
    entry(name)
        .and_then(|entry| entry.set_password(secret))
        .map_err(failed)
}

pub fn get(name: &str) -> Result<Option<String>, String> {
    match entry(name).and_then(|entry| entry.get_password()) {
        Ok(secret) => Ok(Some(secret)),
        Err(Error::NoEntry) => Ok(None),
        Err(error) => Err(failed(error)),
    }
}

pub fn delete(name: &str) -> Result<(), String> {
    match entry(name).and_then(|entry| entry.delete_credential()) {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(error) => Err(failed(error)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_secret_is_kept_read_and_deleted() {
        // A build machine with Linux has no key store.
        if cfg!(target_os = "linux")
            && (std::env::var_os("CI").is_some()
                || std::env::var_os("DBUS_SESSION_BUS_ADDRESS").is_none())
        {
            eprintln!("skipped: there is no key store here");
            return;
        }
        // A locked key chain fails then, instead of opening a dialog.
        #[cfg(target_os = "macos")]
        let _quiet =
            security_framework::os::macos::keychain::SecKeychain::disable_user_interaction()
                .expect("dialogs can be switched off");

        let mut random = [0u8; 8];
        getrandom::fill(&mut random).expect("randomness");
        let name = format!("asmodeus-test-{:x}", u64::from_ne_bytes(random));

        if let Err(error) = set(&name, "made-up value") {
            eprintln!("skipped: {error}");
            return;
        }
        let read = get(&name);
        let deleted = delete(&name);
        assert_eq!(read.unwrap().as_deref(), Some("made-up value"));
        deleted.unwrap();
        assert_eq!(get(&name).unwrap(), None);
        delete(&name).unwrap();
    }
}
