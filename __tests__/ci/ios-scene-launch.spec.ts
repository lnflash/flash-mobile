import * as fs from "fs"
import * as path from "path"

// Apps built with the iOS 27 SDK must adopt the UIScene lifecycle: without a
// scene manifest UIKit stops the app at launch
// (_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption). The Flash
// and Flash Alt targets share ios/LNFlash/Info.plist, and the scene delegate
// named there lives in AppDelegate.mm, where it mounts React Native once the
// window scene exists and forwards links. This spec keeps both halves in place.

const repoRoot = path.join(__dirname, "../..")
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), "utf8")

describe("iOS scene launch", () => {
  const plist = read("ios/LNFlash/Info.plist")
  const appDelegate = read("ios/LNFlash/AppDelegate.mm")

  it("declares a single-scene manifest with the Flash scene delegate", () => {
    const manifest = plist.match(
      /<key>UIApplicationSceneManifest<\/key>\s*<dict>([\s\S]*?)<\/dict>\s*<\/dict>/,
    )
    expect(manifest).not.toBeNull()
    const body = manifest?.[1] ?? ""
    expect(body).toMatch(/<key>UIApplicationSupportsMultipleScenes<\/key>\s*<false\/>/)
    expect(body).toMatch(/<key>UIWindowSceneSessionRoleApplication<\/key>/)
    expect(body).toMatch(
      /<key>UISceneDelegateClassName<\/key>\s*<string>FlashSceneDelegate<\/string>/,
    )
  })

  it("implements that scene delegate and lets it own the React Native window", () => {
    expect(appDelegate).toMatch(
      /@interface FlashSceneDelegate : UIResponder <UIWindowSceneDelegate>/,
    )
    expect(appDelegate).toMatch(/@implementation FlashSceneDelegate/)
    expect(appDelegate).toMatch(/self\.automaticallyLoadReactNativeWindow = NO;/)
    expect(appDelegate).toMatch(/willConnectToSession:/)
  })

  it("forwards URL opens and universal links from the scene to React Native", () => {
    expect(appDelegate).toMatch(/\[RCTLinkingManager scene:scene openURLContexts:/)
    expect(appDelegate).toMatch(/\[RCTLinkingManager scene:scene continueUserActivity:/)
    // React Native drops links handed to these in an app that has scenes.
    expect(appDelegate).not.toMatch(/\[RCTLinkingManager application:/)
  })
})
