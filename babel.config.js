// eslint-disable-next-line @typescript-eslint/no-var-requires
const embeddedSettings = require("./config/embedded-settings.json")

// Production bundles only: console.log, .info and .debug are left out, in our own
// code and in the libraries. They cost time on the JS thread, and what they print
// reaches the phone's system log. console.warn and console.error stay.
const quietProduction = [
  "babel-plugin-transform-remove-console",
  { exclude: ["error", "warn"] },
]

module.exports = (api) => ({
  presets: ["module:@react-native/babel-preset"],
  plugins: [
    [
      "module:react-native-dotenv",
      {
        moduleName: "@env",
        path: ".env",
        blocklist: null,
        allowlist: [...embeddedSettings.every, ...embeddedSettings.localBundleOnly],
        safe: false,
        allowUndefined: true,
      },
    ],
    [
      "module-resolver",
      {
        root: ["./app"],
        alias: {
          "^@app/(.+)": "./app/\\1",
        },
      },
    ],
    ...(api.env("production") ? [quietProduction] : []),
    // Reanimated's plugin has to stay last.
    [
      "react-native-reanimated/plugin",
      {
        globals: ["__scanCodes"],
      },
    ],
  ],
})
