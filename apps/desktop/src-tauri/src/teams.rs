//! Which team server this computer uses. The address stands in a file of the data
//! folder, the session only in the key store.

use std::io::{ErrorKind, Write};
use std::path::Path;

use crate::keys;
use crate::programs::Team;

const FILE: &str = "team";
const LONGEST: usize = 200;

/// The address without what a person may paste with it, or nothing when it is
/// none. Only https leaves this computer.
pub fn address(text: &str) -> Option<String> {
    let text = text.trim().trim_end_matches('/');
    let (scheme, host) = match text.split_once("://") {
        Some((scheme, host)) => (scheme.to_ascii_lowercase(), host),
        None => ("https".to_string(), text),
    };
    let host = host.to_ascii_lowercase();
    let (name, port) = match host.split_once(':') {
        Some((name, port)) => (name, Some(port)),
        None => (host.as_str(), None),
    };
    let here = name == "127.0.0.1" || name == "localhost";
    let name_is_good = !name.is_empty()
        && name.split('.').all(|part| {
            !part.is_empty()
                && !part.starts_with('-')
                && !part.ends_with('-')
                && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        });
    let port_is_good = port.is_none_or(|port| {
        port.bytes().all(|b| b.is_ascii_digit()) && port.parse::<u16>().is_ok_and(|port| port > 0)
    });
    let scheme_is_good = scheme == "https" || (scheme == "http" && here);
    (host.len() <= LONGEST && name_is_good && port_is_good && scheme_is_good)
        .then(|| format!("{scheme}://{host}"))
}

fn key(address: &str) -> String {
    format!("team {address}")
}

/// The team server that was chosen last, with the session that is kept. A key
/// store that cannot be used only means that the person signs in again.
pub fn chosen(data: &Path) -> Option<Team> {
    let address = address(&std::fs::read_to_string(data.join(FILE)).ok()?)?;
    let session = keys::get(&key(&address)).ok().flatten();
    Some(Team { address, session })
}

/// Remembers a team server.
pub fn choose(data: &Path, address: &str) -> Result<Team, String> {
    let place = data.join(FILE);
    let new = data.join("team.new");
    std::fs::File::create(&new)
        .and_then(|mut file| {
            file.write_all(address.as_bytes())
                .and_then(|()| file.sync_all())
        })
        .and_then(|()| std::fs::rename(&new, &place))
        .map_err(|error| error.to_string())?;
    Ok(Team {
        address: address.to_string(),
        session: keys::get(&key(address)).ok().flatten(),
    })
}

/// Goes back to this computer alone, and forgets the session.
pub fn leave(data: &Path) -> Result<(), String> {
    if let Some(team) = chosen(data)
        && team.session.is_some()
    {
        keys::delete(&key(&team.address))?;
    }
    match std::fs::remove_file(data.join(FILE)) {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(error.to_string()),
        _ => Ok(()),
    }
}

/// Keeps a session. Without a key store it lasts until the app is closed.
pub fn signed_in(address: &str, session: &str) {
    if let Err(error) = keys::set(&key(address), session) {
        eprintln!("{error}");
    }
}

/// Joins the team server to which the data of this computer went.
pub fn moved(data: &Path, to: &str, session: &str) -> Option<Team> {
    let to = address(to)?;
    signed_in(&to, session);
    match choose(data, &to) {
        Ok(team) => Some(Team {
            session: Some(session.to_string()),
            ..team
        }),
        Err(error) => {
            eprintln!("The team server cannot be remembered: {error}");
            None
        }
    }
}

/// A page to sign in on, which the browser of the person opens.
pub fn page_to_sign_in(page: &str) -> Option<&str> {
    let host = page.strip_prefix("https://")?;
    let good = page.len() <= 4000
        && host
            .bytes()
            .next()
            .is_some_and(|b| b.is_ascii_alphanumeric())
        && !host.split(['/', '?', '#']).next()?.contains('@')
        && page
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-._~:/?#[]@!$&()*+,;=%".contains(&b));
    good.then_some(page)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_is_a_host_with_https() {
        for (text, wanted) in [
            ("https://team.example.com", Some("https://team.example.com")),
            (" Team.Example.com/ ", Some("https://team.example.com")),
            (
                "team.example.com:8443",
                Some("https://team.example.com:8443"),
            ),
            ("http://127.0.0.1:4700", Some("http://127.0.0.1:4700")),
            ("http://team.example.com", None),
            ("https://team.example.com/path", None),
            ("https://me@team.example.com", None),
            ("https://team.example.com:0", None),
            ("https://team..com", None),
            ("file:///etc/passwd", None),
            ("", None),
        ] {
            assert_eq!(address(text).as_deref(), wanted, "{text}");
        }
    }

    #[test]
    fn only_web_pages_are_opened_to_sign_in() {
        for good in [
            "https://github.com/login/oauth/authorize?client_id=a&state=b%20c",
            "https://corp.example:8443/auth",
        ] {
            assert_eq!(page_to_sign_in(good), Some(good));
        }
        for bad in [
            "http://github.com/login",
            "https://",
            "https://github.com@evil.example/",
            "https://github.com/`x`",
            "-a Calculator",
            "file:///etc/passwd",
        ] {
            assert_eq!(page_to_sign_in(bad), None, "{bad}");
        }
    }

    #[test]
    fn the_choice_is_kept_until_it_is_left() {
        let folder = std::env::temp_dir().join(format!(
            "asmodeus-team-{}",
            crate::programs::new_secret().unwrap()
        ));
        std::fs::create_dir(&folder).unwrap();
        assert!(chosen(&folder).is_none());
        choose(&folder, "https://team.invalid").unwrap();
        assert_eq!(chosen(&folder).unwrap().address, "https://team.invalid");
        leave(&folder).unwrap();
        leave(&folder).unwrap();
        assert!(chosen(&folder).is_none());
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
