// Jest takes one resolver, and two packages need their own: React Native's preset
// lets tests mock react-native's inner files, and Reanimated's picks the parts that
// run without a native side. This chains the two.
/* eslint-disable @typescript-eslint/no-var-requires */
const reactNativeResolver = require("@react-native/jest-preset/jest/resolver.js")
const reanimatedResolver = require("react-native-reanimated/jest/resolver.js")

module.exports = (request, options) =>
  reanimatedResolver(request, {
    ...options,
    defaultResolver: (path, nextOptions) =>
      reactNativeResolver(path, {
        ...nextOptions,
        defaultResolver: options.defaultResolver,
      }),
  })
