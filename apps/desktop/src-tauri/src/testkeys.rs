//! Keys for services that are only tried, such as a test key of a payment
//! service. They are in the key store of the system. A page gives one in and
//! never gets one back: it only learns the names. The runner gets those of one
//! app when a person opens a result.

use std::collections::BTreeMap;
use std::sync::{Mutex, PoisonError};

use serde::{Deserialize, Serialize};

use crate::keys;

/// All of them are one entry, because a key store cannot say what it holds.
const ENTRY: &str = "test-keys";

#[derive(Clone, Deserialize, Serialize)]
struct Kept {
    value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    host: Option<String>,
}

/// For each app the settings that have a key.
#[derive(Default, Deserialize, Serialize)]
struct All(BTreeMap<String, BTreeMap<String, Kept>>);

/// What a page may know about a key.
#[derive(Debug, PartialEq, Serialize)]
pub struct Named {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
}

const LIVE: &str = "This looks like a live key, so it was not kept. Use a test key of the service.";

/// Keys that work for real, as far as their first signs show it.
fn is_live(value: &str) -> bool {
    let value = value.trim();
    let starts = [
        "live_",
        "sk-ant-",
        "sk-proj-",
        "ghp_",
        "gho_",
        "ghs_",
        "ghu_",
        "github_pat_",
        "glpat-",
        "npm_",
        "AKIA",
        "ASIA",
        "AIza",
        "SG.",
        "xoxb-",
        "xoxp-",
        "xapp-",
        "-----BEGIN",
    ];
    value.contains("_live_") || starts.iter().any(|start| value.starts_with(start))
}

fn is_name(name: &str) -> bool {
    let mut signs = name.chars();
    name.len() <= 200
        && name != "PORT"
        && signs
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && signs.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// The name of a computer in the internet, without a port, a path or a number.
fn is_host(host: &str) -> bool {
    let parts: Vec<&str> = host.split('.').collect();
    host.len() <= 253
        && parts.len() > 1
        && parts.iter().all(|part| {
            !part.is_empty()
                && !part.starts_with('-')
                && !part.ends_with('-')
                && part
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        })
        && parts
            .last()
            .is_some_and(|end| end.len() > 1 && end.chars().all(|c| c.is_ascii_lowercase()))
}

impl All {
    fn keep(
        &mut self,
        app: String,
        name: String,
        value: &str,
        host: Option<String>,
    ) -> Result<(), String> {
        let value = value.trim();
        let host = host
            .map(|host| host.trim().to_lowercase())
            .filter(|host| !host.is_empty());
        if app.is_empty() || !is_name(&name) {
            return Err("This is not the name of a setting.".into());
        }
        if value.is_empty() || value.len() > 4000 || value.chars().any(char::is_control) {
            return Err("Paste the key as one line.".into());
        }
        if is_live(value) {
            return Err(LIVE.into());
        }
        if host.as_deref().is_some_and(|host| !is_host(host)) {
            return Err("Name the address like api.example.com.".into());
        }
        let value = value.to_string();
        self.0
            .entry(app)
            .or_default()
            .insert(name, Kept { value, host });
        Ok(())
    }

    fn forget(&mut self, app: &str, name: &str) {
        if let Some(keys) = self.0.get_mut(app) {
            keys.remove(name);
            if keys.is_empty() {
                self.0.remove(app);
            }
        }
    }

    fn named(&self, app: &str) -> Vec<Named> {
        let keys = self.0.get(app).into_iter().flatten();
        keys.map(|(name, kept)| Named {
            name: name.clone(),
            host: kept.host.clone(),
        })
        .collect()
    }

    /// The line for the runner, also when there is no key any more.
    fn line(&self, app: &str) -> String {
        let keys = self.0.get(app).into_iter().flatten();
        let values: Vec<_> = keys
            .map(|(name, kept)| {
                serde_json::json!({ "name": name, "value": kept.value, "host": kept.host })
            })
            .collect();
        serde_json::json!({ "keys": { "app": app, "values": values } }).to_string()
    }
}

/// Reading, changing and writing is one step.
static ONE: Mutex<()> = Mutex::new(());

fn read() -> Result<All, String> {
    match keys::get(ENTRY)? {
        // The message of the parser could quote what is in there.
        Some(text) => serde_json::from_str(&text)
            .map_err(|_| "The test keys in the key store cannot be read.".into()),
        None => Ok(All::default()),
    }
}

fn change(how: impl FnOnce(&mut All) -> Result<(), String>) -> Result<(), String> {
    let _one = ONE.lock().unwrap_or_else(PoisonError::into_inner);
    let mut all = read()?;
    how(&mut all)?;
    if all.0.is_empty() {
        return keys::delete(ENTRY);
    }
    let text = serde_json::to_string(&all).map_err(|_| "The key cannot be kept.".to_string())?;
    keys::set(ENTRY, &text)
}

pub fn keep(app: String, name: String, value: &str, host: Option<String>) -> Result<(), String> {
    change(|all| all.keep(app, name, value, host))
}

pub fn forget(app: &str, name: &str) -> Result<(), String> {
    change(|all| {
        all.forget(app, name);
        Ok(())
    })
}

pub fn named(app: &str) -> Result<Vec<Named>, String> {
    Ok(read()?.named(app))
}

pub fn line(app: &str) -> Result<String, String> {
    Ok(read()?.line(app))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kept(name: &str, value: &str, host: &str) -> Result<All, String> {
        let mut all = All::default();
        all.keep("shop".into(), name.into(), value, Some(host.into()))?;
        Ok(all)
    }

    #[test]
    fn a_page_learns_the_name_and_the_runner_gets_the_key() {
        let mut all = kept("PAY_KEY", " made-up \n", "API.example.com ").unwrap();
        all.keep("shop".into(), "NOTE".into(), "x", None).unwrap();
        all.keep("other".into(), "NOTE".into(), "y", None).unwrap();
        let named = serde_json::to_string(&all.named("shop")).unwrap();
        assert_eq!(
            named,
            r#"[{"name":"NOTE"},{"name":"PAY_KEY","host":"api.example.com"}]"#
        );
        let line: serde_json::Value = serde_json::from_str(&all.line("shop")).unwrap();
        assert_eq!(line["keys"]["app"], "shop");
        assert_eq!(line["keys"]["values"][1]["value"], "made-up");
        assert!(!all.line("shop").contains('\n'));
        assert!(!all.line("shop").contains("other"));

        all.forget("shop", "PAY_KEY");
        all.forget("shop", "NOTE");
        all.forget("nobody", "NOTE");
        assert!(all.named("shop").is_empty());
        assert_eq!(all.line("shop"), r#"{"keys":{"app":"shop","values":[]}}"#);
        assert_eq!(all.0.len(), 1);
    }

    #[test]
    fn a_live_key_is_refused_where_it_can_be_recognised() {
        let pay = |kind: &str| format!("sk_{kind}_{}", "a1".repeat(12));
        for live in [
            pay("live"),
            pay("live").replace("sk_", " rk_"),
            "rzp_live_abc".into(),
            "live_abcdef".into(),
            format!("AKIA{}", "A".repeat(16)),
            "sk-ant-abc".into(),
        ] {
            let said = kept("PAY_KEY", &live, "api.example.com").err();
            assert_eq!(said.as_deref(), Some(LIVE));
        }
        for test in [pay("test"), "rzp_test_abc".into(), "test_abcdef".into()] {
            assert!(kept("PAY_KEY", &test, "api.example.com").is_ok());
        }
    }

    #[test]
    fn a_name_or_an_address_that_cannot_be_is_refused() {
        for name in ["", "PORT", "1A", "A-B", "A B", "A=B"] {
            assert!(kept(name, "x", "").is_err(), "{name}");
        }
        for host in [
            "localhost",
            "127.0.0.1",
            "https://api.example.com",
            "api.example.com:443",
            "*.example.com",
            "a..com",
            "-a.com",
        ] {
            assert!(kept("A", "x", host).is_err(), "{host}");
        }
        assert!(kept("A", "", "").is_err());
        assert!(kept("A", "one\ntwo", "").is_err());
        assert!(kept("A", "x", "").is_ok());
    }
}
