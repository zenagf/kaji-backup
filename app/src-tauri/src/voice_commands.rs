use crate::assist::Mode;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Command {
    Mode(Mode),
    Theme(&'static str),
    Dwell(bool),
    Head(bool),
    ComposerPosition(&'static str),
    Reply(&'static str),
}

pub fn normalize(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .map(|c| {
            if c == '’' {
                '\''
            } else if c.is_alphanumeric() || c == '\'' {
                c
            } else {
                ' '
            }
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn parse_spoken(text: &str) -> Option<Command> {
    // Whisper can hear the app's "agent mode" as "agile mode".
    parse(
        &normalize(text)
            .replace("agile mode", "agent mode")
            .replace("mode agile", "mode agent")
            .replace("joel list", "dwell"),
    )
}

pub fn parse(text: &str) -> Option<Command> {
    let normalized = normalize(text);
    let mut text = normalized.as_str();
    for prefix in [
        "hey kaji ",
        "hi kaji ",
        "hello kaji ",
        "kaji ",
        "hai kaji ",
        "halo kaji ",
    ] {
        if let Some(rest) = text.strip_prefix(prefix) {
            text = rest;
            break;
        }
    }
    for prefix in [
        "please ",
        "tolong ",
        "can you ",
        "could you ",
        "would you ",
        "bisa kamu ",
        "bisakah kamu ",
    ] {
        if let Some(rest) = text.strip_prefix(prefix) {
            text = rest;
        }
    }
    text = text.strip_prefix("please ").unwrap_or(text);
    for suffix in [" please", " for me", " now", " sekarang", " ya"] {
        text = text.strip_suffix(suffix).unwrap_or(text);
    }

    let reply = match text {
        "hey kaji" | "hi kaji" | "hello kaji" | "kaji" | "hai kaji" | "halo kaji" | "hi"
        | "hello" | "hey" | "ready" | "are you ready" | "are you there" | "halo" | "hai"
        | "siap" | "sudah siap" | "kamu siap" => Some("ready"),
        "sorry" | "maaf" => Some("sorry"),
        "thank you" | "thanks" | "thanks kaji" | "thank you kaji" | "terima kasih" | "makasih" => {
            Some("anything_else")
        }
        "test" | "testing" | "voice test" | "test voice" | "test your voice" | "test audio"
        | "test your audio" | "test sound" | "tes suara" | "uji suara" => Some("voice_test"),
        _ => None,
    };
    if let Some(reply) = reply {
        return Some(Command::Reply(reply));
    }

    for (target, head) in [
        ("dwell", false),
        ("dwell clicking", false),
        ("dwell click", false),
        ("head control", true),
        ("head tracking", true),
        ("kontrol kepala", true),
    ] {
        for (enabled, prefixes, suffix) in [
            (
                true,
                &[
                    "turn on ",
                    "switch on ",
                    "enable ",
                    "activate ",
                    "start ",
                    "aktifkan ",
                ][..],
                "on",
            ),
            (
                false,
                &[
                    "turn off ",
                    "switch off ",
                    "disable ",
                    "deactivate ",
                    "stop ",
                    "matikan ",
                ][..],
                "off",
            ),
        ] {
            if prefixes.iter().any(|prefix| {
                text == format!("{prefix}{target}") || text == format!("{prefix}the {target}")
            }) || text == format!("turn {target} {suffix}")
                || text == format!("turn the {target} {suffix}")
            {
                return Some(if head {
                    Command::Head(enabled)
                } else {
                    Command::Dwell(enabled)
                });
            }
        }
    }

    for (target, position) in [
        ("top island", "top"),
        ("floating window", "floating"),
        ("taskbar dock", "taskbar"),
    ] {
        if [
            "use ",
            "switch to ",
            "move to ",
            "put the command bar position in the ",
            "put the command bar in the ",
            "move the command bar to the ",
            "move the command bar to ",
            "set command bar position to ",
            "set the command bar position to ",
        ]
        .iter()
        .any(|prefix| text.strip_prefix(prefix) == Some(target))
        {
            return Some(Command::ComposerPosition(position));
        }
    }

    for (name, mode) in [
        ("agent", Mode::Agent),
        ("assist", Mode::Assist),
        ("guide", Mode::Guide),
        ("agen", Mode::Agent),
        ("bantuan", Mode::Assist),
        ("panduan", Mode::Guide),
    ] {
        for target in [format!("{name} mode"), format!("mode {name}")] {
            if text == target
                || [
                    "use ",
                    "switch to ",
                    "switch into ",
                    "change to ",
                    "change into ",
                    "set ",
                    "set mode to ",
                    "enable ",
                    "activate ",
                    "enter ",
                    "go to ",
                    "ganti ke ",
                    "ubah ke ",
                    "gunakan ",
                    "aktifkan ",
                    "masuk ke ",
                ]
                .iter()
                .any(|prefix| text.strip_prefix(prefix) == Some(target.as_str()))
            {
                return Some(Command::Mode(mode));
            }
        }
    }

    for (names, theme) in [
        (&["light", "white", "terang", "putih"][..], "light"),
        (&["dark", "black", "gelap", "hitam"][..], "dark"),
        (&["system", "automatic", "sistem", "otomatis"][..], "system"),
    ] {
        for name in names {
            for target in [
                format!("{name} mode"),
                format!("{name} theme"),
                format!("mode {name}"),
                format!("tema {name}"),
                name.to_string(),
            ] {
                if (text == target && target != *name)
                    || [
                        "use ",
                        "switch to ",
                        "change to ",
                        "change into ",
                        "enable ",
                        "activate ",
                        "turn on ",
                        "set theme to ",
                        "set your theme to ",
                        "change theme to ",
                        "change your theme to ",
                        "change appearance to ",
                        "change appearance into ",
                        "change your appearance to ",
                        "change your appearance into ",
                        "set appearance to ",
                        "set your appearance to ",
                        "ganti ke ",
                        "ubah ke ",
                        "gunakan ",
                        "aktifkan ",
                        "ubah tampilan ke ",
                        "ganti tampilan ke ",
                        "ubah temamu ke ",
                        "ubah tampilanmu ke ",
                    ]
                    .iter()
                    .any(|prefix| text.strip_prefix(prefix) == Some(target.as_str()))
                {
                    return Some(Command::Theme(theme));
                }
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spoken_app_controls_accept_wake_words_and_politeness() {
        for (text, expected) in [
            (
                "Hey Kaji, can you use agent mode please?",
                Command::Mode(Mode::Agent),
            ),
            (
                "Could you switch to guide mode?",
                Command::Mode(Mode::Guide),
            ),
            ("Please activate assist mode.", Command::Mode(Mode::Assist)),
            (
                "Hey Kaji change your appearance into white mode",
                Command::Theme("light"),
            ),
            (
                "Kaji, please set your theme to dark.",
                Command::Theme("dark"),
            ),
            ("Use system theme please", Command::Theme("system")),
            (
                "Kaji, tolong aktifkan mode agen",
                Command::Mode(Mode::Agent),
            ),
            ("Ubah tampilan ke tema putih", Command::Theme("light")),
            ("Hey Kaji!", Command::Reply("ready")),
            (
                "Can you test your voice please?",
                Command::Reply("voice_test"),
            ),
            ("Terima kasih", Command::Reply("anything_else")),
        ] {
            assert_eq!(parse(text), Some(expected), "{text}");
        }
    }

    #[test]
    fn ordinary_requests_and_negative_or_compound_commands_stay_with_agent() {
        for text in [
            "What is agent mode?",
            "Don't use agent mode",
            "Can you explain dark mode?",
            "Switch to agent mode and open Word",
            "Write a guide about white mode",
            "Tell me you're ready",
            "Type 'use agent mode' into Notepad",
            "Use agent mode? No thanks.",
            "Change the website to dark mode",
            "white",
            "approve",
            "reject",
            "I'll do it",
        ] {
            assert_eq!(parse(text), None, "{text}");
        }
    }

    #[test]
    fn spoken_mode_correction_is_limited_to_the_observed_transcription_error() {
        assert_eq!(
            parse_spoken("Use agile mode, please."),
            Some(Command::Mode(Mode::Agent))
        );
        assert_eq!(parse("Use agile mode, please."), None);
        assert_eq!(parse_spoken("Explain agile mode"), None);
        assert_eq!(parse_spoken("Don't use agile mode"), None);
        assert_eq!(
            parse_spoken("Can you turn on the JOEL list?"),
            Some(Command::Dwell(true))
        );
        assert_eq!(parse("Can you turn on the JOEL list?"), None);
        assert_eq!(parse_spoken("Write about the JOEL list"), None);
        assert_eq!(
            parse("Hey Kaji, turn on dwell please"),
            Some(Command::Dwell(true))
        );
        assert_eq!(
            parse("Turn the head control off"),
            Some(Command::Head(false))
        );
        assert_eq!(
            parse("Can you put the command bar position in the top island?"),
            Some(Command::ComposerPosition("top"))
        );
        assert_eq!(parse("Don't turn on dwell"), None);
    }
}
