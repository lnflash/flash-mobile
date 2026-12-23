#import "AppDelegate.h"
#import <AVFoundation/AVFoundation.h>
#import <UserNotifications/UserNotifications.h>
#import "RNFBAppCheckModule.h"
#import "Firebase.h"

#import <React/RCTBundleURLProvider.h>
#import <React/RCTLinkingManager.h>
#import <RCTAppDependencyProvider.h>
#import <WatchConnectivity/WatchConnectivity.h>

#import "RNBootSplash.h"
// Only the main target includes WatchConnectivityBridge. Both app targets
// now compile Swift for voice input, so header existence alone is insufficient.
#if FLASH_HAS_WATCH_CONNECTIVITY && __has_include("Flash-Swift.h")
#import "Flash-Swift.h"
#endif

@interface AppDelegate ()
@property (nonatomic, copy) NSDictionary *pendingLaunchOptions;
@end

@interface FlashSceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic, strong) UIWindow *window;
@end

@implementation AppDelegate

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions
{
  [RNFBAppCheckModule sharedInstance];
  [FIRApp configure];
#if FLASH_HAS_WATCH_CONNECTIVITY && __has_include("Flash-Swift.h")
  [WatchConnectivityBridge activateSession];
#endif

  self.moduleName = @"LNFlash";
  self.dependencyProvider = [RCTAppDependencyProvider new];
  // You can add your custom initial props in the dictionary below.
  // They will be passed down to the ViewController used by React Native.
  self.initialProps = @{};

  // UIKit now supplies the window scene after application launch. Configure React once
  // here and mount its root once the window belongs to that foreground scene.
  self.automaticallyLoadReactNativeWindow = NO;
  self.pendingLaunchOptions = launchOptions;
  return [super application:application didFinishLaunchingWithOptions:launchOptions];
}

- (NSURL *)sourceURLForBridge:(RCTBridge *)bridge
{
  return [self bundleURL];
}
 
- (NSURL *)bundleURL
{
  #if DEBUG
    return [[RCTBundleURLProvider sharedSettings] jsBundleURLForBundleRoot:@"index"];
    //return [NSURL URLWithString:@"http://100.116.189.124:8081/index.bundle?platform=ios&dev=true"];
    // return [NSURL URLWithString:@"http://localhost:8081/index.bundle?platform=ios&dev=true"];
  #else
    return [[NSBundle mainBundle] URLForResource:@"main" withExtension:@"jsbundle"];
  #endif
}

@end

@implementation FlashSceneDelegate
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session
      options:(UISceneConnectionOptions *)options
{
  if (![scene isKindOfClass:UIWindowScene.class]) return;
  AppDelegate *app = (AppDelegate *)UIApplication.sharedApplication.delegate;
  UIWindowScene *windowScene = (UIWindowScene *)scene;
  if (app.window.rootViewController != nil) {
    self.window = app.window;
    self.window.windowScene = windowScene;
    [self.window makeKeyAndVisible];
    [self scene:scene openURLContexts:options.URLContexts];
    for (NSUserActivity *activity in options.userActivities) [self scene:scene continueUserActivity:activity];
    return;
  }
  NSMutableDictionary *launch = [app.pendingLaunchOptions mutableCopy] ?: [NSMutableDictionary new];
  UIOpenURLContext *link = options.URLContexts.anyObject;
  if (link.URL) launch[UIApplicationLaunchOptionsURLKey] = link.URL;
  if (link.options.sourceApplication) launch[UIApplicationLaunchOptionsSourceApplicationKey] = link.options.sourceApplication;
  for (NSUserActivity *activity in options.userActivities) {
    if ([activity.activityType isEqualToString:NSUserActivityTypeBrowsingWeb] && activity.webpageURL) {
      launch[UIApplicationLaunchOptionsUserActivityDictionaryKey] = @{
        UIApplicationLaunchOptionsUserActivityTypeKey: activity.activityType,
        @"UIApplicationLaunchOptionsUserActivityKey":activity
      };
      break;
    }
  }
  NSDictionary *push = options.notificationResponse.notification.request.content.userInfo;
  if (push) launch[UIApplicationLaunchOptionsRemoteNotificationKey] = push;
  self.window = [[UIWindow alloc] initWithWindowScene:windowScene];
  app.window = self.window;
  UIView *root = [app.rootViewFactory viewWithModuleName:app.moduleName initialProperties:app.initialProps launchOptions:launch];
  UIViewController *controller = [app createRootViewController];
  [app setRootView:root toRootViewController:controller];
  self.window.rootViewController = controller;
  [RNBootSplash initWithStoryboard:@"BootSplash" rootView:root];
  [self.window makeKeyAndVisible];
  app.pendingLaunchOptions = nil;
}

// These are the scene calls on purpose. In an app with scenes, React Native ignores links
// handed to its application:openURL: and application:continueUserActivity: methods.
- (void)scene:(UIScene *)scene openURLContexts:(NSSet<UIOpenURLContext *> *)contexts
{
  // One at a time: React Native passes on only the first link of a set.
  for (UIOpenURLContext *link in contexts) {
    [RCTLinkingManager scene:scene openURLContexts:[NSSet setWithObject:link]];
  }
}

- (void)scene:(UIScene *)scene continueUserActivity:(NSUserActivity *)activity
{
  [RCTLinkingManager scene:scene continueUserActivity:activity];
}
@end
