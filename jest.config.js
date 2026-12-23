module.exports = {
  preset: "@react-native/jest-preset",
  resolver: "<rootDir>/jest.resolver.js",
  setupFiles: [
    "<rootDir>/jest-ts-auto-mock-config.ts",
    "<rootDir>/jest.setup-globals.js",
    "./node_modules/react-native-gesture-handler/jestSetup.js",
    "<rootDir>/jest.setup-screen-footer.js",
  ],
  setupFilesAfterEnv: [
    "@testing-library/jest-native/extend-expect",
    "<rootDir>/jest.setup-testing-library.js",
  ],
  transform: {
    // Published as ES modules in TypeScript, which ts-jest leaves as ES modules.
    "node_modules/react-native-(reanimated|worklets)/.*\\.tsx?$": "babel-jest",
    "\\.(ts|tsx)$": [
      "ts-jest",
      {
        tsconfig: "tsconfig.jest.json",
        diagnostics: false,
        astTransformers: {
          before: [
            {
              path: "./test/ts-auto-mock-transformer.js",
              options: {
                cacheBetweenTests: false,
                features: ["random"],
              },
            },
          ],
        },
      },
    ],
    "^.+\\.(js|jsx)$": "babel-jest",
    "^.+\\.svg$": "jest-transform-stub",
  },
  testRegex: "(/__tests__/.*\\.(test|spec))\\.(ts|tsx|js)$",
  moduleFileExtensions: ["ts", "tsx", "js", "jsx", "json", "node"],
  rootDir: ".",
  moduleNameMapper: {
    "^@app/utils/breez-sdk$": ["<rootDir>__mocks__/breez-sdk.js"],
    "^react-native-config$": ["<rootDir>__mocks__/react-native-config.js"],
    "^react-native-securerandom$": ["<rootDir>__mocks__/react-native-securerandom.js"],
    "^@app/(.*)$": ["<rootDir>app/$1"],
    "^@mocks/(.*)$": ["<rootDir>__mocks__/$1"],
    "^@env$": ["<rootDir>__mocks__/@env.js"],
    "\\.(png|jpg|jpeg|gif|webp)$": "jest-transform-stub",
  },
  transformIgnorePatterns: [
    "node_modules/(?!(react-native" +
      "|@react-native-community" +
      "|@react-native-firebase" +
      "|@react-native-firebase/auth" +
      "|@react-native" +
      "|@react-navigation" +
      "|@noble" +
      "|@scure" +
      "|@cashu" +
      "|react-native-animatable" +
      "|react-native-camera" +
      "|react-native-country-picker-modal" +
      "|react-native-error-boundary" +
      "|react-native-extended-stylesheet" +
      "|react-native-haptic-feedback" +
      "|react-native-indicators" +
      "|react-native-keyboard-aware-scroll-view" +
      "|react-native-modal" +
      "|react-native-phone-number-input" +
      "|react-native-ratings" +
      "|react-native-reanimated" +
      "|react-native-worklets" +
      "|react-native-linear-gradient" +
      "|react-native-root-siblings" +
      "|react-native-screens" +
      "|react-native-size-matters" +
      "|react-native-splash-screen" +
      "|react-native-toast-message" +
      "|react-native-vector-icons" +
      "|react-navigation-tabs" +
      "|@rneui" +
      "|immer" +
      "|react-redux" +
      "|uuid" +
      "|rn-qr-generator" +
      "|react-native-image-crop-picker" +
      "|react-native-currency-picker" +
      "|react-native-status-bar-height" +
      "|react-native-auto-height-image" +
      "|react-native-nfc-manager" +
      "|nostr-tools" +
      ")/)",
  ],
}
