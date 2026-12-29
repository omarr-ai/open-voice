<p align="center">
  <img src="docs/images/recordings.jpg" alt="Open Voice's recordings page: a saved recording with its waveform and transcript, and an assistant conversation on the right." width="100%">
</p>

# Open Voice

**Hold a shortcut, speak, let go, and your words appear in the app you were using.**

Open Voice is an open-source voice workspace for your desktop, inspired by dictation apps like Wispr Flow. It is an independent project with no connection to them.

A few ideas shape it:

- **You choose the models.** Speech and assistant models are picked separately, from the cloud or from your own computer. Reading aloud uses your system's own voices.
- **Local stays local.** A local connection never falls back to the cloud.
- **Your recordings are kept, not thrown away.** You can search them, replay them and use them again.
- **There is an assistant beside every screen,** and it can work with what you said.

| Home                                                                                                   | Models                                                                                                                 |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/images/home.jpg" alt="The home screen, with four ways to start and recent recordings."> | <img src="docs/images/models.jpg" alt="The models screen, with local and cloud models for speech, writing and voice."> |
| **Templates**                                                                                          | **Messages**                                                                                                           |
| <img src="docs/images/templates.jpg" alt="The templates screen, with three saved instructions.">       | <img src="docs/images/messages.jpg" alt="The messages screen, with saved conversations and an open chat.">             |

<sub>The pictures show the real interface with invented sample data.</sub>

## What leaves your computer

Audio files, transcripts and conversations are saved on your computer. If you choose a **cloud** model, it receives what you send to it: the recording for speech, or the text for the assistant. If you choose **local** models for both, those requests go only to your own machine. A new workspace starts with cloud models selected, and they do nothing until you add your own key.

## What works today

- **Dictation anywhere.** Hold `Control + Shift + Space`, speak, release. The transcript is copied and pasted into the active app. It never presses Enter for you.
- **A library of your recordings.** Search them, play them back on their real waveform, edit the text, transcribe again, or import audio you already have.
- **An assistant beside your words.** Ask about a recording, or turn it into an email or meeting notes.
- **Templates you can call by voice.** Say "use template one", in English or Arabic.
- **Your choice of models.** Use a cloud provider with your own key, or a local server such as Ollama, LM Studio or whisper.cpp. Speech and assistant models are chosen separately.
- **Dark, light and automatic themes.**

## What doesn't work yet

- **macOS is untested.** The code is written for Windows and macOS, but I have only run it on Windows.
- **No ready installer.** You build it yourself, and the build is unsigned.
- **It doesn't run model files directly.** For local use, start Ollama, LM Studio or whisper.cpp first, then connect to it.
- **It doesn't learn your writing style.** I want it to. Today it only uses the templates and preferences you write yourself.
- **The local database isn't encrypted by the app.** API keys are kept apart, in the system's credential store.

## Run it

You need [Node.js LTS](https://nodejs.org), Rust 1.90 or newer, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your system.

```sh
npm ci
npm run dev
```

To build an installer for the system you are on:

```sh
npm run build
```

There is no `.env` file to fill in. Add a model in **Settings → Models & processing**. Keys go into Windows Credential Manager or macOS Keychain, never into the database or an export. For models on your own machine, see [local models](docs/LOCAL_MODELS.md).

## How it's built

- **Core:** Rust and Tauri 2. It owns the microphone, shortcuts, network, clipboard, keys and storage.
- **Interface:** plain HTML, CSS and JavaScript, with no framework. It has no direct access to model providers.
- **Storage:** SQLite, on your computer
- **Tests:** Node's test runner for the interface, and Rust tests for the core

The [architecture notes](docs/ARCHITECTURE.md) go deeper.

## Two problems worth explaining

### 1. Pasting into someone else's app

When you release the shortcut, your fingers may still be on `Control` or `Shift`. Paste too early and the other app receives a different shortcut. And if you have already started a new recording, the old text could land in the wrong place.

So Open Voice **waits until the keys are really up**, then checks that no newer recording has started, and only then pastes. On Windows it presses the V key itself rather than typing the letter "v", because that letter doesn't exist on an Arabic keyboard layout.

**The trade-off:** the text can arrive a moment later, and sometimes it isn't pasted at all. When that happens it is still saved and copied, so nothing is lost.

### 2. Making "local" mean local

Many apps quietly use the cloud when a local model fails. Then "local" is only a preference.

Here it's a rule in the core. **A local connection may only reach your own machine.** Redirects are refused, and there is no cloud fallback. If your local server is off, you see an error.

**The trade-off:** it's less convenient. A failure stays a failure until you fix it, and you can't use a model server on another computer in your home as a local model. I prefer that to a promise with exceptions.

## Contributing

Issues and pull requests are welcome. Trying it on macOS would help the most. Start with the [contribution guide](CONTRIBUTING.md).

## Who made this

I'm Omar, an AI researcher from Jordan. You can find me on [GitHub](https://github.com/omarr-ai).

## License

[MIT](LICENSE). The bundled Inter font has its own license, the [SIL Open Font License](frontend/assets/licenses/Inter-OFL.txt).
