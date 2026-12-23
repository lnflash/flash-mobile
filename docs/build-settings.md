# Settings in the app build

The app gets settings from `.env` in two ways:

- `react-native-config` (`Config.NAME`) copies them into the native app.
- `react-native-dotenv` (`import { NAME } from "@env"`) writes the ones a file imports into the JS bundle. It also replaces `process.env.NAME`, which the list does not cover, so app code may read only `NODE_ENV` and Jest's own variables that way (a test checks this).

Whatever is copied can be read by anyone who has the app, so **a secret never belongs in a build**. Keep secrets on the backend.

`config/embedded-settings.json` lists every setting a build may copy:

| List | Where it goes |
|---|---|
| `every` | All builds, store builds included |
| `debugOnly` | Native debug builds only |
| `localBundleOnly` | The JS bundle of local phone builds; `check-store-env.sh` refuses them in a store build |

The native app gets nothing else from `.env`. The build log says how many settings were left out, but not which.

To add a setting, put it in the list and use it. `__tests__/ci/embedded-settings.spec.ts` fails when the list and the code disagree.

How it is enforced:

- `patches/react-native-config+1.7.2.patch` filters what the library reads, on Android and iOS. When you upgrade the library, carry the patch over.
- `babel.config.js` passes the list to `react-native-dotenv`, which refuses to import any other name, the `debugOnly` ones included.
- `scripts/ci/check_embedded_settings.py` reads what a build really embedded. The store lanes run it before they upload, `yarn aab-android` and `yarn apk-android` run it after they build, and the Build Check workflow runs it on every pull request. After an Xcode archive made by hand, run `python3 scripts/ci/check_embedded_settings.py ios`.
