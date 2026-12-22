// React Native installs these at start-up; its jest preset does not.
global.requestIdleCallback = (callback) =>
  setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 50 }), 0)
global.cancelIdleCallback = (id) => clearTimeout(id)
