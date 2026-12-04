# Offline spoken feedback

ElevenLabs voice `CwhRBWXzGAHq8TQ4Fs17` is recorded once for the phrases in `manifest.json`. English and Indonesian MP3 files are embedded in the desktop binary. Playback uses the configured speaker and response volume and respects Read replies aloud.

Mode changes, appearance changes, readiness, thanks, and voice tests use these recordings. Exact basic replies from the agent also reuse them. Other replies use live speech synthesis with the selected ElevenLabs voice.

Say “Hey Kaji, test your voice,” “use agent mode,” or “change your appearance into white mode.” Commands also support Assist, Guide, dark and system themes, polite prefixes, and Indonesian equivalents.

For a real headset/microphone walkthrough in the main window, run `bun app/scripts/verify-voice-commands.ts`, wait for Ready, and speak the requested commands. It checks live capture, transcription, mode/theme changes, and audio hashes against the bundled recordings. It uses the Windows default microphone and the provisioned gateway login for transcription.

To verify the recordings without provider calls:

```sh
bun app/scripts/generate-voice-assets.ts
```

To generate missing recordings, provide the provisioned runtime gateway token through `KAJI_GATEWAY_TOKEN` and run:

```sh
bun app/scripts/generate-voice-assets.ts --generate
```

Generation requires FFmpeg for validation and spends credits only for missing files. Existing recordings are never regenerated automatically during builds. Speech recognition still uses the configured transcription service.
