//! Links of the form `asmodeus://`. Anybody can make one, so a link only ever
//! names a page to open.

const START: &str = "asmodeus://open";
const LONGEST: usize = 512;

/// The page a link opens, or nothing for every other link.
pub fn page_of(link: &str) -> Option<String> {
    page(link.strip_prefix(START)?)
}

/// The same check for a page, such as `/tickets/T-1?tab=files`.
pub fn page(page: &str) -> Option<String> {
    if page.len() > LONGEST {
        return None;
    }
    let (path, query) = match page.split_once('?') {
        Some((path, query)) => (path, Some(query)),
        None => (page, None),
    };
    let mut parts = path.strip_prefix('/')?.split('/').peekable();
    while let Some(part) = parts.next() {
        // Only the last part may be empty, after a slash at the end.
        let empty = part.is_empty() && parts.peek().is_some();
        if empty || part == "." || part == ".." || !plain(part) {
            return None;
        }
    }
    if let Some(query) = query {
        for pair in query.split('&') {
            let (key, value) = pair.split_once('=')?;
            if key.is_empty() || !plain(key) || !plain(value) {
                return None;
            }
        }
    }
    Some(page.to_string())
}

fn plain(text: &str) -> bool {
    text.bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn good_links_name_a_page() {
        for (link, page) in [
            ("asmodeus://open/", "/"),
            ("asmodeus://open/tickets", "/tickets"),
            ("asmodeus://open/tickets/", "/tickets/"),
            ("asmodeus://open/tickets/T-12", "/tickets/T-12"),
            ("asmodeus://open/a_b/c.d", "/a_b/c.d"),
            ("asmodeus://open/board?ticket=T-1", "/board?ticket=T-1"),
            (
                "asmodeus://open/board?ticket=T-1&tab=x",
                "/board?ticket=T-1&tab=x",
            ),
        ] {
            assert_eq!(page_of(link).as_deref(), Some(page), "{link}");
        }
    }

    #[test]
    fn other_links_are_ignored() {
        let long = format!("asmodeus://open/{}", "a".repeat(600));
        for link in [
            "",
            "asmodeus://",
            "asmodeus://open",
            "asmodeus://open/../x",
            "asmodeus://open/x/..",
            "asmodeus://open/./x",
            "asmodeus://open//x",
            "asmodeus://open/x//y",
            "asmodeus://openx/a",
            "asmodeus://run/a",
            "asmodeus://open.evil.test/a",
            "asmodeus://user@open/a",
            "asmodeus://open:80/a",
            "asmodeus:open/a",
            "ASMODEUS://open/a",
            "https://open/a",
            "javascript:alert(1)",
            "asmodeus://open/javascript:alert(1)",
            "asmodeus://open/%2e%2e/x",
            "asmodeus://open/a%20b",
            "asmodeus://open/a b",
            "asmodeus://open/a\\b",
            "asmodeus://open/a\n",
            "asmodeus://open/ä",
            "asmodeus://open/a#b",
            "asmodeus://open/a?",
            "asmodeus://open/a?ticket",
            "asmodeus://open/a?=1",
            "asmodeus://open/a?to=//evil.test",
            "asmodeus://open/a?b=1?c=2",
            long.as_str(),
        ] {
            assert_eq!(page_of(link), None, "{link:?}");
        }
    }
}
