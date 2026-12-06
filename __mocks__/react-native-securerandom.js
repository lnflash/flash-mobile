// The package ships untranspiled ESM and calls a native module that tests do
// not have. Node's crypto stands in with the same signature.
const { randomBytes } = require("crypto")

module.exports = {
  generateSecureRandom: async (length) => new Uint8Array(randomBytes(length)),
}
