//! Explicit, opt-in smoke checks against a configured provider using synthetic test audio.

use crate::{providers, providers::Model};
use serde_json::json;
use std::path::Path;

pub async fn language() -> Result<(), String> {
    let client = providers::client()?;
    let secret = crate::credentials::get("openrouter", providers::OPENROUTER)?
        .ok_or("Add the OpenRouter key before running a live check.")?;
    let phrase = "\u{0645}\u{0631}\u{062d}\u{0628}\u{0627}\u{060c} \u{0647}\u{0630}\u{0627} \u{0627}\u{062e}\u{062a}\u{0628}\u{0627}\u{0631} \u{0644}\u{062a}\u{062d}\u{0648}\u{064a}\u{0644} \u{0627}\u{0644}\u{0635}\u{0648}\u{062a} \u{0625}\u{0644}\u{0649} \u{0646}\u{0635} \u{0628}\u{0627}\u{0644}\u{0644}\u{063a}\u{0629} \u{0627}\u{0644}\u{0639}\u{0631}\u{0628}\u{064a}\u{0629}.";
    let response = client.post(format!("{}/audio/speech", providers::OPENROUTER)).bearer_auth(secret).json(&json!({"model":"elevenlabs/eleven-multilingual-v2","voice":"sarah","input":phrase,"response_format":"mp3"})).send().await.map_err(|_| "Could not generate synthetic language test audio.")?;
    if !response.status().is_success() {
        return Err(format!(
            "Synthetic speech generation returned HTTP {}.",
            response.status().as_u16()
        ));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|_| "Could not read synthetic test audio.")?
        .to_vec();
    let model = Model {
        id: "cloud-speech".into(),
        endpoint: providers::OPENROUTER.into(),
        model: "openai/gpt-transcribe".into(),
        kind: "transcription".into(),
        transport: "cloud".into(),
    };
    for language in ["auto", "ar"] {
        let transcript =
            providers::transcribe(&client, &model, bytes.clone(), "audio/mpeg", language).await?;
        if !transcript.contains("\u{0627}\u{0644}\u{0639}\u{0631}\u{0628}\u{064a}\u{0629}") {
            return Err(
                "The language check did not recognize the expected synthetic test phrase.".into(),
            );
        }
        println!("Arabic speech with {language} language selection: passed");
    }
    Ok(())
}

pub async fn cloud(audio_path: &Path) -> Result<(), String> {
    let client = providers::client()?;
    let assistant = Model {
        id: "cloud-assistant".into(),
        endpoint: providers::OPENROUTER.into(),
        model: "openai/gpt-4.1-mini".into(),
        kind: "assistant".into(),
        transport: "cloud".into(),
    };
    let answer = providers::chat(
        &client,
        &assistant,
        vec![json!({"role":"user","content":"Reply with exactly: Open Voice connection verified"})],
    )
    .await?;
    if !answer.contains("Open Voice connection verified") {
        return Err("The provider responded but did not pass the connection check.".into());
    }
    println!("Assistant inference: passed");
    let speech = Model {
        id: "cloud-speech".into(),
        endpoint: providers::OPENROUTER.into(),
        model: "openai/gpt-transcribe".into(),
        kind: "transcription".into(),
        transport: "cloud".into(),
    };
    let bytes = std::fs::read(audio_path).map_err(|_| "Could not read synthetic test audio.")?;
    let transcript = providers::transcribe(&client, &speech, bytes, "audio/wav", "auto").await?;
    if !transcript.to_lowercase().contains("open voice") {
        return Err("The speech provider returned a transcript but did not recognize the synthetic test phrase.".into());
    }
    println!("Speech inference with automatic language: passed");
    Ok(())
}
