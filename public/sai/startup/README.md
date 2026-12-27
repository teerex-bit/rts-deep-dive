# SAI participant opening assets

The participant conversation must not open a paid Live session until both fixed
Gleam clips are present, decoded, and available to the browser audio graph.

- `greeting.mp3`: "Hi, I'm Sai, your AI formation guide. I'm getting things ready. Let me know when you're ready."
- `followup.mp3`: "I'm ready. Are you ready?"

Supply clean, dedicated recordings made with the approved GPT-Live 1.1 Gleam
voice, not participant/session recordings, browser text-to-speech, or improvised
model output. Verify the exact words and both clip hashes before committing
them. The application will play the second clip once, after five quiet seconds,
and keep the provider waiting for real microphone speech. The clips are
generic approved guide assets and must never contain participant words or
protected curriculum. Missing/invalid assets intentionally prevent startup.
