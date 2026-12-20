//
//  PaymentFlight.m
//  LNFlash
//
//  Exposes the Swift `PaymentFlight` class to the React Native bridge.
//

#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(PaymentFlight, NSObject)

RCT_EXTERN_METHOD(isEnabled:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(track:(NSString *)key
                  attributes:(NSDictionary *)attributes
                  stage:(nonnull NSNumber *)stage
                  outcome:(nonnull NSNumber *)outcome
                  note:(NSString *)note
                  choice:(BOOL)choice
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(followUsdt:(NSString *)key amountMinor:(nonnull NSNumber *)amountMinor stage:(nonnull NSNumber *)stage receiptId:(NSString *)receiptId endpoint:(NSString *)endpoint wallet:(NSString *)wallet address:(NSString *)address network:(NSString *)network hideAmount:(BOOL)hideAmount resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(stopAllUsdt:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(stopUsdt:(NSString *)key resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)

@end
