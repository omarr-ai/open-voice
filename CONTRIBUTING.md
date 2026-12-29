# Contributing

Keep changes focused. All source identifiers, interface copy, comments, documentation, and development discussion should be in English. Multilingual user content is supported.

## Before submitting a change

1. Run the formatter, interface tests, Rust tests, and Clippy commands in the README.
2. Explain the concrete behavior that changed, how it was verified, and any remaining platform limitations.
3. Test native audio, shortcuts, tray behavior, and permissions on each affected operating system.
4. Keep credentials, private recordings, databases, caches, installers, and generated build output out of source control.
5. Keep model transport separate from view code. Never make provider requests or store API keys in renderer code.

Prefer small modules and explicit error paths. Add tests for behavior across boundaries, including invalid inputs and provider failures. Avoid tests that merely repeat implementation details.
