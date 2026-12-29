#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod commands;
mod credentials;
mod desktop;
#[cfg(feature = "diagnostics")]
mod diagnostics;
mod providers;
mod speech;
mod state;
mod storage;
mod text_delivery;
mod verification;

use std::io::{self, Read};

fn main() {
    if std::env::args().any(|argument| argument == "--store-openrouter-key") {
        let mut secret = String::new();
        if io::stdin().read_to_string(&mut secret).is_err()
            || credentials::set("openrouter", providers::OPENROUTER, secret.trim()).is_err()
        {
            std::process::exit(1);
        }
        return;
    }
    let arguments: Vec<String> = std::env::args().collect();
    #[cfg(not(feature = "diagnostics"))]
    if arguments.iter().any(|argument| {
        matches!(
            argument.as_str(),
            "--verify-windows" | "--verify-startup" | "--reuse-startup"
        )
    }) {
        eprintln!("Windows verification requires a build with the diagnostics feature enabled.");
        std::process::exit(2);
    }
    if arguments
        .iter()
        .any(|argument| argument == "--verify-language")
    {
        if let Err(error) = tauri::async_runtime::block_on(verification::language()) {
            eprintln!("Language check failed: {error}");
            std::process::exit(1);
        }
        return;
    }
    if let Some(index) = arguments
        .iter()
        .position(|argument| argument == "--verify-cloud")
    {
        let Some(path) = arguments.get(index + 1) else {
            eprintln!("Provide a synthetic WAV test file.");
            std::process::exit(1);
        };
        if let Err(error) =
            tauri::async_runtime::block_on(verification::cloud(std::path::Path::new(path)))
        {
            eprintln!("Provider check failed: {error}");
            std::process::exit(1);
        }
        return;
    }
    desktop::run();
}
