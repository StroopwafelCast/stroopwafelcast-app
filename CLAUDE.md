# StroopwafelCast for phones

The phone app for the StroopwafelCast server (`StroopwafelCast/stroopwafelcast`, cloned next to this repo at `../marquee`). What it is and how it's built: `README.md`. The server's side (tokens, the user agent, what the app plays): the server's `docs/phone-app.md`, which also records the user's choices for the app.

## Rules

- **Shell:** Node, the JDK and the Android SDK aren't on PATH in non-interactive shells: `export PATH=$HOME/.nvm/versions/node/v26.13.0/bin:$PATH JAVA_HOME=$HOME/Android/jdk-17 ANDROID_HOME=$HOME/Android/Sdk` and add `$JAVA_HOME/bin`, `$ANDROID_HOME/platform-tools` and `$ANDROID_HOME/emulator` to PATH.
- **Expo changes every SDK:** before using an Expo or React Native API, read the docs for this SDK (`https://docs.expo.dev/versions/v58.0.0/`, index at `https://docs.expo.dev/llms.txt`) rather than memory. Add packages with `npx expo install`. `android/` and `ios/` are generated (`npx expo prebuild`): change `app.config.ts` or a config plugin in `plugins/`, never the generated files. No EAS: everything builds here and on GitHub Actions.
- **Branches** (as in the server's repo): `dev` is the default branch; each change gets a branch off `dev` (`feature/…`, `fix/…`) and a pull request into `dev`, merged as a merge commit. Push only when the user asks; after a push, follow CI with `gh run watch` and fix what fails.
- **Checks:** `npm run typecheck`, `npm run lint` and `npm test` before a commit. **Every test fixture is made up**: invented titles and names, `*.test` hosts, arbitrary ids, nothing of the user's own.
- **The emulator runs headless** (`emulator -avd phone -no-window`): never open a window on the user's display. Look at it with `adb exec-out screencap -p > shot.png`, drive it with `adb shell input`. It reaches a server on this machine at `10.0.2.2`. Checks against a server use a scratch data folder with generated media (ffmpeg `testsrc2`, invented names), with TMDB, the TV stick and the RTL-SDR turned off as the server's `scripts/e2e.sh` does.
- **The API:** after the server's API changes, `npm run gen:api` and commit `src/api/openapi.json` and `schema.d.ts`. Every request goes through `src/api/client.ts` (`serverHeaders()` for the player and images): the Bearer token, the user agent and `X-StroopwafelCast-Request: 1`.
- **UI:** dark, compact and quick, like the web app, but sized for fingers: 14 body text, 12 small print, controls 40 high (`src/theme.ts`). No explainer text under forms or buttons: labels, buttons and errors only. Never show this machine's paths, devices or names as placeholders.
- **Playback failures:** ask the user for a screenshot of the failure rather than guessing.
- **Public repo:** never name real films or series in code, commits or pull requests.
