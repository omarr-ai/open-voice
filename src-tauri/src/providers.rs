//! Model transport. Local connections never fall back to a cloud provider.

use crate::credentials;
use base64::{Engine, engine::general_purpose::STANDARD};
use reqwest::{Client, multipart};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::Duration;
use url::{Host, Url};

pub const OPENROUTER: &str = "https://openrouter.ai/api/v1";

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Model {
    pub id: String,
    pub endpoint: String,
    pub model: String,
    pub kind: String,
    #[serde(default)]
    pub transport: String,
}

pub fn validate_endpoint(endpoint: &str, local: bool) -> Result<Url, String> {
    let url = Url::parse(endpoint).map_err(|_| "Enter a valid model base URL.")?;
    if !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(
            "The base URL cannot contain credentials, query parameters, or fragments.".into(),
        );
    }
    let loopback = match url.host() {
        Some(Host::Domain(name)) => name.eq_ignore_ascii_case("localhost"),
        Some(Host::Ipv4(ip)) => ip.is_loopback(),
        Some(Host::Ipv6(ip)) => ip.is_loopback(),
        _ => false,
    };
    if local && !loopback {
        return Err("Local mode requires a localhost or loopback endpoint.".into());
    }
    if url.scheme() != "https" && !(url.scheme() == "http" && loopback) {
        return Err("Use HTTPS for cloud providers or HTTP for a local loopback server.".into());
    }
    Ok(url)
}

pub fn client() -> Result<Client, String> {
    Client::builder()
        .no_proxy()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(180))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Could not initialize model networking.".into())
}

fn request(
    client: &Client,
    model: &Model,
    method: reqwest::Method,
    suffix: &str,
) -> Result<reqwest::RequestBuilder, String> {
    validate_endpoint(
        &model.endpoint,
        model.transport == "local" || model.transport == "whispercpp",
    )?;
    let mut request = client.request(
        method,
        format!("{}{suffix}", model.endpoint.trim_end_matches('/')),
    );
    if let Some(secret) = credentials::get(&model.id, &model.endpoint)? {
        request = request.bearer_auth(secret);
    } else if model.endpoint == OPENROUTER {
        return Err("Add your OpenRouter API key in model settings first.".into());
    }
    if model.endpoint == OPENROUTER {
        request = request.header("X-OpenRouter-Title", "Open Voice");
    }
    Ok(request)
}

async fn response_json(response: reqwest::Response) -> Result<Value, String> {
    let status = response.status();
    if !status.is_success() {
        return Err(match status.as_u16() {
            401 | 403 => {
                "Model authentication failed. Check the saved API key and provider permissions."
                    .into()
            }
            402 => "The cloud provider has insufficient credit.".into(),
            404 => "The model or endpoint was not found. Check the model ID and base URL.".into(),
            429 => "The model is rate limited. Please try again shortly.".into(),
            _ => format!(
                "The model provider returned HTTP {}. Your saved content is safe.",
                status.as_u16()
            ),
        });
    }
    response
        .json()
        .await
        .map_err(|_| "The provider returned an unsupported response format.".into())
}

fn network_error(error: reqwest::Error) -> String {
    if error.is_timeout() {
        "The model request timed out. Check that your local server is running or try a shorter recording.".into()
    } else {
        "Could not reach the model server. Check its address, network connection, and whether it is running.".into()
    }
}

pub async fn models(client: &Client, model: &Model) -> Result<Vec<String>, String> {
    if model.transport == "whispercpp" {
        let health = response_json(
            request(client, model, reqwest::Method::GET, "/health")?
                .send()
                .await
                .map_err(network_error)?,
        )
        .await?;
        if health["status"] != "ok" {
            return Err(
                "The local speech server is not ready. Wait for its model to finish loading."
                    .into(),
            );
        }
        return Ok(vec![model.model.clone()]);
    }
    let suffix = if model.endpoint == OPENROUTER && model.kind == "transcription" {
        "/models?output_modalities=transcription"
    } else {
        "/models"
    };
    let result = response_json(
        request(client, model, reqwest::Method::GET, suffix)?
            .send()
            .await
            .map_err(network_error)?,
    )
    .await?;
    let entries = result["data"]
        .as_array()
        .ok_or("The endpoint does not provide a compatible model list.")?;
    Ok(entries
        .iter()
        .filter_map(|entry| entry["id"].as_str().map(str::to_owned))
        .collect())
}

pub async fn chat(client: &Client, model: &Model, messages: Vec<Value>) -> Result<String, String> {
    if messages.is_empty() || messages.len() > 50 {
        return Err("Provide between 1 and 50 conversation messages.".into());
    }
    let result = response_json(
        request(client, model, reqwest::Method::POST, "/chat/completions")?
            .json(
                &json!({"model":model.model,"messages":messages,"stream":false,"max_tokens":2048}),
            )
            .send()
            .await
            .map_err(network_error)?,
    )
    .await?;
    result["choices"][0]["message"]["content"]
        .as_str()
        .filter(|text| !text.trim().is_empty())
        .map(str::to_owned)
        .ok_or_else(|| "The model did not return a text answer.".into())
}

pub fn transcription_body(model: &str, audio: &[u8], format: &str, language: &str) -> Value {
    let mut body =
        json!({"model":model,"input_audio":{"data":STANDARD.encode(audio),"format":format}});
    if language != "auto" && !language.is_empty() {
        body["language"] = json!(language);
    }
    body
}

pub async fn transcribe(
    client: &Client,
    model: &Model,
    audio: Vec<u8>,
    mime: &str,
    language: &str,
) -> Result<String, String> {
    if audio.len() > 25 * 1024 * 1024 {
        return Err("Use a recording smaller than 25 MB for transcription.".into());
    }
    if language != "auto"
        && !(language.len() == 2 && language.bytes().all(|byte| byte.is_ascii_lowercase()))
    {
        return Err("Choose Auto or a supported two-letter language code.".into());
    }
    let format = match mime.split(';').next().unwrap_or(mime) {
        "audio/wav" | "audio/x-wav" => "wav",
        "audio/mp4" | "audio/m4a" => "m4a",
        "audio/mpeg" | "audio/mp3" => "mp3",
        "audio/ogg" => "ogg",
        "audio/flac" => "flac",
        _ => "webm",
    };
    let response = if model.endpoint == OPENROUTER {
        request(
            client,
            model,
            reqwest::Method::POST,
            "/audio/transcriptions",
        )?
        .json(&transcription_body(&model.model, &audio, format, language))
        .send()
        .await
    } else {
        let mut form = multipart::Form::new()
            .part(
                "file",
                multipart::Part::bytes(audio)
                    .file_name(format!("recording.{format}"))
                    .mime_str(mime)
                    .map_err(|_| "Unsupported audio type.")?,
            )
            .text("model", model.model.clone())
            .text("response_format", "json");
        if language != "auto" {
            form = form.text("language", language.to_owned());
        }
        let suffix = if model.transport == "whispercpp" {
            "/inference"
        } else {
            "/audio/transcriptions"
        };
        request(client, model, reqwest::Method::POST, suffix)?
            .multipart(form)
            .send()
            .await
    }
    .map_err(network_error)?;
    let result = response_json(response).await?;
    result["text"]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| "The speech model did not return a transcript.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        sync::mpsc,
        thread,
    };

    fn test_server(response: &'static str) -> (String, mpsc::Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!("http://{}/v1", listener.local_addr().unwrap());
        let (sender, request) = mpsc::channel();
        thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(10)))
                .unwrap();
            let mut bytes = Vec::new();
            let mut buffer = [0; 4096];
            loop {
                let count = stream.read(&mut buffer).unwrap();
                if count == 0 {
                    break;
                }
                bytes.extend_from_slice(&buffer[..count]);
                if let Some(header_end) = bytes.windows(4).position(|window| window == b"\r\n\r\n")
                {
                    let headers = String::from_utf8_lossy(&bytes[..header_end]);
                    let length: usize = headers
                        .lines()
                        .find_map(|line| {
                            line.to_lowercase()
                                .strip_prefix("content-length:")
                                .map(|length| length.trim().parse().unwrap())
                        })
                        .unwrap_or(0);
                    if bytes.len() >= header_end + 4 + length {
                        break;
                    }
                }
            }
            let _ = sender.send(String::from_utf8_lossy(&bytes).to_string());
            write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", response.len(), response).unwrap();
        });
        (endpoint, request)
    }

    fn local_model(endpoint: String, kind: &str) -> Model {
        Model {
            id: uuid::Uuid::new_v4().to_string(),
            endpoint,
            kind: kind.into(),
            model: "installed-model".into(),
            transport: "local".into(),
        }
    }

    #[test]
    fn local_chat_uses_the_selected_server_without_cloud_authentication() {
        let (endpoint, request) =
            test_server(r#"{"choices":[{"message":{"content":"Local answer"}}]}"#);
        let model = local_model(endpoint, "assistant");
        let result = tauri::async_runtime::block_on(chat(
            &client().unwrap(),
            &model,
            vec![json!({"role":"user","content":"A local question"})],
        ))
        .unwrap();
        assert_eq!(result, "Local answer");
        let request = request.recv_timeout(Duration::from_secs(10)).unwrap();
        assert!(request.starts_with("POST /v1/chat/completions"));
        assert!(request.contains("installed-model"));
        assert!(!request.to_lowercase().contains("authorization:"));
    }

    #[test]
    fn local_speech_uses_multipart_and_an_explicit_language_hint() {
        let (endpoint, request) = test_server(r#"{"text":"Local transcript"}"#);
        let model = local_model(endpoint, "transcription");
        let result = tauri::async_runtime::block_on(transcribe(
            &client().unwrap(),
            &model,
            vec![1, 2, 3],
            "audio/wav",
            "ar",
        ))
        .unwrap();
        assert_eq!(result, "Local transcript");
        let request = request.recv_timeout(Duration::from_secs(10)).unwrap();
        assert!(request.starts_with("POST /v1/audio/transcriptions"));
        assert!(request.contains("multipart/form-data"));
        assert!(request.contains("name=\"language\"\r\n\r\nar"));
        assert!(!request.to_lowercase().contains("authorization:"));
    }
    #[test]
    fn endpoint_boundaries() {
        assert!(validate_endpoint("http://localhost:11434/v1", true).is_ok());
        assert!(validate_endpoint("http://127.0.0.1:1234/v1", true).is_ok());
        assert!(validate_endpoint("https://example.com/v1", true).is_err());
        assert!(validate_endpoint("http://example.com/v1", false).is_err());
        assert!(validate_endpoint("https://key@example.com/v1", false).is_err());
        assert!(validate_endpoint(OPENROUTER, false).is_ok());
    }
    #[test]
    fn automatic_language_is_omitted() {
        let auto = transcription_body("test", &[1, 2, 3], "wav", "auto");
        assert!(auto.get("language").is_none());
        assert_eq!(auto["input_audio"]["data"], "AQID");
        assert_eq!(
            transcription_body("test", &[], "wav", "ar")["language"],
            "ar"
        );
    }
}
