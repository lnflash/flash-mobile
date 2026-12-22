import * as Keychain from "react-native-keychain"
import { forgetPublicKey } from "@app/nostr/signer/public-key-memo"
import { nip19, generateSecretKey, getPublicKey } from "nostr-tools"
import { clearAllDmCaches } from "@app/utils/nostr/dm-cache"
import {
  createContactListEvent,
  ensureContactListExists,
  setPreferredRelay,
} from "@app/utils/nostr"
import { npubLinkState } from "@app/nostr/npub-link"
import {
  ensureProfileExists,
  markProfileKnown,
  profileContentForEdit,
} from "@app/nostr/ensure-profile"
import {
  clearNostrKeyOwners,
  getNostrKeyOwner,
  setNostrKeyOwner,
} from "@app/nostr/key-owner"
import {
  markNostrKeyGeneratedHere,
  wasNostrKeyGeneratedHere,
} from "@app/nostr/key-origin"
import {
  getSigner,
  createSignerFromKey,
  clearSigner,
  NostrSigner,
} from "@app/nostr/signer"
import {
  publishEventToRelays,
  verifyEventOnRelays,
  getPublishingRelays,
} from "@app/utils/nostr/publish-helpers"
import { useHomeAuthedQuery, useUserUpdateNpubMutation } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useAppConfig } from "./use-app-config"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { pool } from "@app/utils/nostr/pool"
import {
  generateRoboHashAvatar,
  generateGradientBanner,
} from "@app/utils/nostr/image-generation"
import { uploadToNostrBuild } from "@app/utils/nostr/media-upload"
import Config from "react-native-config"

export interface ChatInfo {
  pubkeys: string[]
  subject?: string
  id: string
}

export type MessageType = {
  id: string
  text: string
  author: { id: string }
  type: string
  createdAt: number
}

const useNostrProfile = () => {
  const KEYCHAIN_NOSTRCREDS_KEY = "nostr_creds_key"

  const isAuthed = useIsAuthed()

  const { data: dataAuthed } = useHomeAuthedQuery({
    skip: !isAuthed,
    fetchPolicy: "network-only",
    errorPolicy: "all",
  })
  const {
    appConfig: {
      galoyInstance: { lnAddressHostname: lnDomain },
    },
  } = useAppConfig()
  const relays = [
    "wss://relay.flashapp.me",
    "wss://relay.islandbitcoin.com",
    "wss://relay.damus.io",
  ]

  const [userUpdateNpubMutation] = useUserUpdateNpubMutation()

  const deleteNostrKeys = async () => {
    await Keychain.resetInternetCredentials({ server: KEYCHAIN_NOSTRCREDS_KEY })
    await clearNostrKeyOwners()
    await forgetPublicKey()
    // With the key gone, its decrypted direct messages go too.
    await clearAllDmCaches()
  }

  const deleteNostrData = async () => {
    await deleteNostrKeys()
    const keys = await AsyncStorage.getAllKeys()
    const lastSeenKeys = keys.filter((key) => key.startsWith("lastSeen_"))
    AsyncStorage.multiRemove(lastSeenKeys)
  }

  const saveNewNostrKey = async (
    progressCallback?: (message: string) => void,
    additionalContent?: any,
    // The name screen calls this right after setting the username, before
    // the HomeAuthed query has refetched it.
    options?: { username?: string },
  ) => {
    // Only the signer lookup may fall through to generation. Anything that
    // fails *after* a local key is known to exist must never regenerate over
    // it: every DM ever encrypted to that key would become unreadable.
    let existingSigner: NostrSigner | null = null
    try {
      existingSigner = await getSigner()
    } catch {
      // No local key — proceed with generation below.
    }

    if (existingSigner) {
      // A local key already exists. If the account advertises no npub at all,
      // register this one — otherwise DMs to this username are encrypted to
      // nothing. Only `unregistered` is repaired here: `mismatch` means
      // another install holds the registered key, and replacing it is the
      // user's call (the NostrKeyEnsurer prompt, or Reconnect in advanced
      // settings). `me` must be loaded first — while the network-only query
      // is in flight an undefined backend npub reads as unregistered and
      // would relink against unknown state. A key another account on this
      // device generated is also left alone: the keychain survives logout,
      // so registering it here would strand that account (see key-owner.ts).
      // The npub the backend holds for this account once the relink below is
      // done; a profile is published only for a key that is linked.
      let registeredNpub: string | null = null
      try {
        const localNpub = nip19.npubEncode(await existingSigner.getPublicKey())
        const me = dataAuthed?.me
        if (me && npubLinkState(localNpub, me.npub) === "linked")
          registeredNpub = localNpub
        if (me && npubLinkState(localNpub, me.npub) === "unregistered") {
          const owner = await getNostrKeyOwner(localNpub)
          if (owner && owner !== me.id) {
            console.warn("Local nostr key belongs to another account; not relinking")
          } else {
            const { data } = await userUpdateNpubMutation({
              variables: { input: { npub: localNpub } },
            })
            const errors = data?.userUpdateNpub?.errors ?? []
            if (errors.length > 0) {
              console.warn("Backend refused to relink local npub:", errors[0]?.code)
            } else {
              registeredNpub = localNpub
              await setNostrKeyOwner(localNpub, me.id)
            }
          }
        }
      } catch (e) {
        // Network/GraphQL failure. The key on this device is still the right
        // one; the ensurer retries the relink on the next session start.
        console.error("Failed to relink local npub with backend:", e)
      }
      // Only a key this app generated gets a first contact list on its own.
      // An imported key may have a list we cannot see, and creating one would
      // replace it (key-origin.ts).
      // If the key cannot be read, nothing is created.
      const generatedHere = await existingSigner
        .getPublicKey()
        .then((pubkey) => wasNostrKeyGeneratedHere(nip19.npubEncode(pubkey)))
        .catch(() => false)
      if (generatedHere) await ensureContactListExists(existingSigner)
      // Signup created this key without a profile; publish one if none exists.
      if (registeredNpub) {
        const result = await ensureProfileExists(
          existingSigner,
          {
            username: options?.username ?? dataAuthed?.me?.username,
            npub: registeredNpub,
          },
          lnDomain,
        )
        console.log("Profile check for existing key:", result)
      }
      return
    }

    const username = options?.username || dataAuthed?.me?.username || undefined
    let lud16
    if (username) lud16 = `${username}@${lnDomain}`
    let secretKey = generateSecretKey()
    const nostrSecret = nip19.nsecEncode(secretKey)
    let newNpub = nip19.npubEncode(getPublicKey(secretKey))

    console.log("🔑 Creating new Nostr key...")
    console.log("Username:", username || "(no username yet)")
    console.log("NPub:", newNpub)
    progressCallback?.("Creating Nostr profile...")

    const { data } = await userUpdateNpubMutation({
      variables: {
        input: {
          npub: newNpub,
        },
      },
    })

    await Keychain.setInternetCredentials(
      KEYCHAIN_NOSTRCREDS_KEY,
      KEYCHAIN_NOSTRCREDS_KEY,
      nostrSecret,
    )
    if (dataAuthed?.me?.id) await setNostrKeyOwner(newNpub, dataAuthed.me.id)
    await markNostrKeyGeneratedHere(newNpub).catch(() => undefined)
    // Clear the signer singleton so it reloads the newly stored key
    clearSigner()
    const signer = createSignerFromKey(secretKey)
    await setPreferredRelay(signer)
    await createContactListEvent(signer)

    // Generate profile images automatically
    let pictureUrl: string | undefined
    let bannerUrl: string | undefined

    console.log("\n🎨 Generating profile images...")
    progressCallback?.("Generating profile picture...")

    try {
      const pubKey = getPublicKey(secretKey)

      // Generate avatar
      console.log("Generating RoboHash avatar...")
      const avatarUri = await generateRoboHashAvatar(pubKey)

      // Generate banner
      progressCallback?.("Generating banner image...")
      console.log("Generating gradient banner...")
      const bannerUri = await generateGradientBanner(pubKey)

      // Upload avatar
      progressCallback?.("Uploading profile picture...")
      console.log("Uploading avatar to nostr.build...")
      pictureUrl = await uploadToNostrBuild(avatarUri, nostrSecret, false)
      console.log("Avatar uploaded:", pictureUrl)

      // Upload banner
      progressCallback?.("Uploading banner image...")
      console.log("Uploading banner to nostr.build...")
      bannerUrl = await uploadToNostrBuild(bannerUri, nostrSecret, false)
      console.log("Banner uploaded:", bannerUrl)
    } catch (error) {
      console.error(
        "Failed to generate/upload images, continuing with text-only profile:",
        error,
      )
      // Silently continue without images
    }

    // Always publish a profile, even if minimal
    console.log("\n📝 Publishing initial profile...")
    progressCallback?.("Publishing profile to relays...")

    try {
      const baseProfileContent = username
        ? {
            name: username,
            username,
            // Nostr profile field name, read by other clients; must stay snake_case.
            // eslint-disable-next-line camelcase
            flash_username: username,
            lud16,
            nip05: `${username}@${lnDomain}`,
            ...(pictureUrl && { picture: pictureUrl }),
            ...(bannerUrl && { banner: bannerUrl }),
          }
        : {
            name: "Flash User",
            about: "Flash wallet user",
            ...(pictureUrl && { picture: pictureUrl }),
            ...(bannerUrl && { banner: bannerUrl }),
          }

      // Merge with any additional content passed in (e.g., from username screen)
      const profileContent = {
        ...baseProfileContent,
        ...additionalContent,
        // Ensure images are not overwritten if they were generated
        ...(pictureUrl && { picture: pictureUrl }),
        ...(bannerUrl && { banner: bannerUrl }),
      }

      console.log(
        "Final profile content with images:",
        JSON.stringify(profileContent, null, 2),
      )

      // Create and publish the profile event
      const pubKey = getPublicKey(secretKey)
      markProfileKnown(pubKey)
      const kind0Event = {
        kind: 0,
        pubkey: pubKey,
        content: JSON.stringify(profileContent),
        tags: [],
        created_at: Math.floor(Date.now() / 1000),
      }

      const signedKind0Event = await signer.signEvent(kind0Event)
      console.log("Profile event signed with ID:", signedKind0Event.id)

      // Get appropriate relays and publish
      const publicRelays = getPublishingRelays("profile")
      const publishResult = await publishEventToRelays(
        pool,
        signedKind0Event,
        publicRelays,
        "Initial Profile (kind-0)",
      )

      if (publishResult.successCount === 0) {
        console.error("❌ CRITICAL: Failed to publish initial profile to ANY relay")
      } else {
        console.log(
          `✅ Initial profile successfully published to ${publishResult.successCount} relays`,
        )
      }

      progressCallback?.("Profile created successfully!")

      // Verify after a short delay
      setTimeout(async () => {
        const verification = await verifyEventOnRelays(
          pool,
          signedKind0Event.id,
          [
            "wss://relay.damus.io",
            "wss://relay.primal.net",
            "wss://nos.lol",
            "wss://relay.islandbitcoin.com",
          ],
          0,
        )
        if (verification.found) {
          console.log("✅ Initial profile verified on major relays")
        } else {
          console.log("⚠️ Initial profile verification failed - may need to republish")
        }
      }, 3000)
    } catch (error) {
      console.error("Failed to publish initial profile:", error)
      // Don't throw - key creation succeeded even if profile publishing failed
    }

    return secretKey
  }

  /**
   * Publishes a minimal profile for this device's key when the account has a
   * username, the key is linked to it, and no profile exists. Throws only when
   * there is no local key. An imported key never gets a profile on its own,
   * so only the Create profile button passes `userRequested`; a side effect
   * of another action (choosing a Lightning address) must not.
   */
  const ensureProfile = async (
    username?: string,
    options?: { userRequested?: boolean },
  ) => {
    const signer = await getSigner()
    return ensureProfileExists(
      signer,
      { username: username ?? dataAuthed?.me?.username, npub: dataAuthed?.me?.npub },
      lnDomain,
      { userRequested: options?.userRequested === true },
    )
  }

  const generateProfileImages = async (
    existingProfileContent?: any,
    progressCallback?: (message: string) => void,
  ): Promise<{ picture?: string; banner?: string } | null> => {
    try {
      progressCallback?.("Generating profile picture...")

      const signer = await getSigner()
      const pubKey = await signer.getPublicKey()
      const nsec = signer.getSecretKeyNsec ? await signer.getSecretKeyNsec() : ""

      // Generate images
      console.log("Generating RoboHash avatar...")
      const avatarUri = await generateRoboHashAvatar(pubKey)

      progressCallback?.("Generating banner image...")
      console.log("Generating gradient banner...")
      const bannerUri = await generateGradientBanner(pubKey)

      // Upload to nostr.build
      progressCallback?.("Uploading profile picture...")
      console.log("Uploading avatar to nostr.build...")
      const pictureUrl = await uploadToNostrBuild(avatarUri, nsec, false)

      progressCallback?.("Uploading banner image...")
      console.log("Uploading banner to nostr.build...")
      const bannerUrl = await uploadToNostrBuild(bannerUri, nsec, false)

      // Update profile with new images
      progressCallback?.("Updating profile...")
      // Only the images: the save lays them over the profile on the relays,
      // so unsaved or unloaded form fields never ride along.
      await updateNostrProfile({ content: { picture: pictureUrl, banner: bannerUrl } })

      progressCallback?.("Images generated successfully!")
      return { picture: pictureUrl, banner: bannerUrl }
    } catch (error) {
      console.error("Error generating profile images:", error)
      throw error
    }
  }

  const fetchNostrUser = async (npub: `npub1${string}`) => {
    const nostrProfile = await pool.get(relays, {
      kinds: [0],
      authors: [nip19.decode(npub).data],
    })
    if (!nostrProfile?.content) {
      return { pubkey: npub }
    }
    try {
      return {
        ...JSON.parse(nostrProfile.content),
        pubkey: nostrProfile.pubkey,
      }
    } catch (error) {
      console.error("Error parsing nostr profile: ", error)
      throw error
    }
  }

  // Retry mechanism for failed relay publishing
  const retryFailedRelays = async (event: any, failedRelays: string[]) => {
    if (failedRelays.length === 0) return { successCount: 0, successfulRelays: [] }

    const successfulRelays: string[] = []
    const retryPromises = failedRelays.map(async (relay) => {
      try {
        // pool.publish returns an array of promises
        const publishResults = pool.publish([relay], event)
        await Promise.all(publishResults)
        successfulRelays.push(relay)
        return { relay, success: true }
      } catch (error) {
        return { relay, success: false }
      }
    })

    await Promise.allSettled(retryPromises)
    return { successCount: successfulRelays.length, successfulRelays }
  }

  // Verify profile propagation across critical relays
  const verifyProfile = async (pubkey: string) => {
    const criticalRelays = [
      "wss://relay.flashapp.me",
      "wss://relay.islandbitcoin.com",
      "wss://relay.damus.io",
    ]

    const verificationPromises = criticalRelays.map(async (relay) => {
      try {
        const profile = await pool.get([relay], {
          kinds: [0],
          authors: [pubkey],
        })
        return { relay, found: !!profile }
      } catch (error) {
        return { relay, found: false }
      }
    })

    const results = await Promise.all(verificationPromises)
    const foundCount = results.filter((r) => r.found).length

    return foundCount
  }

  const updateNostrProfile = async ({
    content,
  }: {
    content: {
      name?: string
      username?: string
      nip05?: string
      flash_username?: string
      lud16?: string
      picture?: string
      banner?: string
      about?: string
      website?: string
    }
  }) => {
    console.log("\n🚀 Starting Nostr profile update...")
    console.log("Profile content to publish:", JSON.stringify(content, null, 2))

    // Get appropriate relays for profile publishing
    const publicRelays = getPublishingRelays("profile")
    console.log(`📡 Will publish to ${publicRelays.length} relays`)

    let signer
    try {
      signer = await getSigner()
    } catch {
      if (dataAuthed && dataAuthed.me && !dataAuthed.me.npub) {
        console.log("No secret key found, creating new profile with provided content...")
        await saveNewNostrKey(undefined, content)
        console.log("Profile created with images and content, returning early")
        return { successCount: 1, totalRelays: 1, successfulRelays: [] }
      } else {
        throw Error("Could not verify npub")
      }
    }
    const pubKey = await signer.getPublicKey()
    console.log(`🔑 Publishing with pubkey: ${pubKey}`)
    // A kind 0 is replaced whole: lay the edit over the newest profile so
    // fields written by other apps survive, and publish nothing when that
    // profile cannot be confirmed (throws ProfileUnconfirmedError).
    // It also holds off the automatic minimal profile while it looks.
    const mergedContent = await profileContentForEdit(pubKey, content)

    const kind0Event = {
      kind: 0,
      pubkey: pubKey,
      content: mergedContent,
      tags: [],
      created_at: Math.floor(Date.now() / 1000),
    }

    const signedKind0Event = await signer.signEvent(kind0Event)
    console.log(`✍️ Event signed with id: ${signedKind0Event.id}`)

    // Use the new helper function for publishing
    const publishResult = await publishEventToRelays(
      pool,
      signedKind0Event,
      publicRelays,
      "Profile (kind-0)",
    )

    const successfulRelays = publishResult.successfulRelays
    const failedRelays = publishResult.failedRelays
    const successCount = publishResult.successCount

    // Ensure at least one core relay succeeded
    const coreRelays = ["wss://relay.flashapp.me", "wss://relay.islandbitcoin.com"]
    const coreSuccess = successfulRelays.some((relay) => coreRelays.includes(relay))
    console.log(
      `\n🎯 Core relay status: ${
        coreSuccess
          ? "✅ At least one core relay succeeded"
          : "⚠️ No core relays succeeded"
      }`,
    )

    if (!coreSuccess && failedRelays.length > 0) {
      // Retry core relays if none succeeded
      const coreRelaysToRetry = coreRelays.filter((r) => failedRelays.includes(r))
      console.log(`🔄 Retrying ${coreRelaysToRetry.length} core relays...`)
      const retryResults = await retryFailedRelays(signedKind0Event, coreRelaysToRetry)
      if (retryResults.successCount > 0) {
        successfulRelays.push(...retryResults.successfulRelays)
        console.log(
          `✅ Core relay retry successful! Added ${retryResults.successCount} relays`,
        )
      } else {
        console.log("⚠️ Core relay retry failed")
      }
    }

    if (successfulRelays.length === 0) {
      console.error("❌ CRITICAL: Failed to publish profile to ANY relays!")
      throw new Error("Failed to publish profile to any relays")
    }

    return { successCount, totalRelays: publicRelays.length, successfulRelays }
  }

  return {
    fetchNostrUser,
    updateNostrProfile,
    saveNewNostrKey,
    ensureProfile,
    deleteNostrKeys,
    deleteNostrData,
    verifyProfile,
    generateProfileImages,
  }
}

export default useNostrProfile
