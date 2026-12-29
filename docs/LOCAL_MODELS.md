# Local models

Open Voice can use models served by a runtime already running on the same device. You do not need a cloud subscription for those connections. Model and runtime licenses, language coverage, hardware requirements, and supported endpoints vary.

## Ollama

1. Start Ollama and install the assistant model you want to use.
2. In Open Voice, open Settings and choose **Connect local model**.
3. Choose **Ollama · local**. The default base URL is `http://127.0.0.1:11434/v1`.
4. Choose **Discover models**, select an installed model, and save the connection.
5. Select the connection as your assistant in Settings.

Ollama exposes an [OpenAI-compatible API](https://docs.ollama.com/api/openai-compatibility). Use a speech-capable model only if the runtime supports its transcription endpoint. Chat model weights alone cannot transcribe recordings.

## LM Studio

Start LM Studio's local server and load an assistant model. Choose **LM Studio · local**, using `http://127.0.0.1:1234/v1`, then discover and select a model. LM Studio documents its [compatible endpoints](https://lmstudio.ai/docs/developer/openai-compat).

## Local speech recognition

Use a speech runtime such as whisper.cpp or an OpenAI-compatible Whisper server with an installed multilingual speech model.

- **whisper.cpp:** run `whisper-server` with the desired model. Choose **whisper.cpp · local speech**, set its base address (default `http://127.0.0.1:8080`), and enter a descriptive model ID. Open Voice calls `/health` to check readiness and `/inference` to transcribe.
- **Other local server:** choose **Other local server** and use its `/v1` base URL. It should implement `/audio/transcriptions` with a multipart audio file and return JSON containing `text`.

Select this connection under **Speech recognition** in Settings. Auto language lets the speech model detect the language; an explicit selection sends a two-letter ISO language hint.

## Privacy and failure handling

Local endpoints must resolve from an explicit localhost or loopback address. Local mode does not contact a cloud fallback. If a server is stopped, the app reports the error and keeps the saved audio so you can retry.

Discovery verifies the server's model list, not recognition accuracy. Test a short recording in the languages and recording conditions that matter to you. For whisper.cpp, use a model that supports your spoken languages rather than an English-only model.

## Model files

Open Voice does not yet load a bare `.gguf` or Whisper model file directly. Load it through its compatible runtime first, then connect that runtime. Direct model loading and managed downloads can be added behind a separate inference adapter later.
