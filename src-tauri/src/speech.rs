//! Uses the operating system's installed voices without sending text to a provider.

use std::{
    io::Write,
    process::{Child, Command, Stdio},
};

pub fn speak(text: &str) -> Result<Child, String> {
    if text.chars().count() > 20_000 {
        return Err("Choose an answer shorter than 20,000 characters for read aloud.".into());
    }
    #[cfg(target_os = "windows")]
    let mut command = {
        use std::os::windows::process::CommandExt;
        let root =
            std::env::var("SystemRoot").map_err(|_| "Could not find the system speech runtime.")?;
        let mut command = Command::new(
            std::path::Path::new(&root).join("System32/WindowsPowerShell/v1.0/powershell.exe"),
        );
        command.creation_flags(0x0800_0000);
        // The script is constant. User text is passed only through standard input.
        command.args(["-NoProfile", "-NonInteractive", "-Command", "[Console]::InputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Speech; $spokenText=[Console]::In.ReadToEnd(); $speaker=New-Object System.Speech.Synthesis.SpeechSynthesizer; $speaker.Speak($spokenText); $speaker.Dispose()"]);
        command
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("/usr/bin/say");
        command.args(["-f", "-"]);
        command
    };
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let mut command = Command::new("espeak");
    let mut process = command
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(
            |_| "System speech is unavailable. Install an operating system voice and try again.",
        )?;
    let written = process
        .stdin
        .take()
        .ok_or("Could not open system speech input.")?
        .write_all(text.as_bytes());
    if written.is_err() {
        let _ = process.kill();
        return Err("Could not start speech playback.".into());
    }
    Ok(process)
}

pub fn stop(process: &mut Option<Child>) {
    if let Some(mut child) = process.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}
