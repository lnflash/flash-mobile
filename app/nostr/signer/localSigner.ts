import {
  getPublicKey,
  finalizeEvent,
  nip04,
  nip44,
  nip19,
  EventTemplate,
} from "nostr-tools"
import { NostrSigner } from "./types"

export class LocalSigner implements NostrSigner {
  private publicKey?: Promise<string>
  private readonly sk: Uint8Array
  private readonly derive: (sk: Uint8Array) => string | Promise<string>

  constructor(sk: Uint8Array, derive: LocalSigner["derive"] = getPublicKey) {
    this.sk = sk
    this.derive = derive
  }

  async getPublicKey() {
    if (!this.publicKey) this.publicKey = Promise.resolve(this.derive(this.sk))
    return this.publicKey
  }

  async signEvent(event: EventTemplate) {
    return finalizeEvent(event, this.sk)
  }

  async getSecretKeyNsec() {
    return nip19.nsecEncode(this.sk)
  }

  nip04 = {
    encrypt: async (pubkey: string, plaintext: string) =>
      nip04.encrypt(this.sk, pubkey, plaintext),

    decrypt: async (pubkey: string, ciphertext: string) =>
      nip04.decrypt(this.sk, pubkey, ciphertext),
  }

  nip44 = {
    encrypt: async (pubkey: string, plaintext: string) => {
      const conversationKey = nip44.getConversationKey(this.sk, pubkey)
      return nip44.encrypt(plaintext, conversationKey)
    },

    decrypt: async (pubkey: string, ciphertext: string) => {
      const conversationKey = nip44.getConversationKey(this.sk, pubkey)
      return nip44.decrypt(ciphertext, conversationKey)
    },
  }
}
