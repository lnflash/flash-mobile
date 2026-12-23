package com.lnflash

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.bridge.ReactContext
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.internal.featureflags.ReactNativeFeatureFlags
import com.facebook.react.internal.featureflags.ReactNativeNewArchitectureFeatureFlagsDefaults
import com.lnflash.assistant.AssistantModelBridgePackage
import com.lnflash.paymentflight.PaymentFlightPackage
import com.lnflash.widget.WidgetBridgePackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
            context = applicationContext,
            packageList =
                PackageList(this).packages.apply {
                  // Packages that cannot be autolinked yet can be added manually here, for example:
                  // add(MyReactNativePackage())
                  add(WidgetBridgePackage())
                  add(AssistantModelBridgePackage())
                  add(PaymentFlightPackage())
                },
        )
        .apply {
          addReactInstanceEventListener(
              object : ReactInstanceEventListener {
                override fun onReactContextInitialized(context: ReactContext) {
                  context.addExtraWindowEventListener(ModalKeyboardInsets)
                }
              })
        }
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
    keepStylesOfLateViews()
  }

  /**
   * React Native makes no Android view for a `View` that draws nothing. When such a view gets
   * a background later, React Native creates it with only the style that changed, so its rounded
   * corners are lost: https://github.com/react/react-native/issues/52415. This flag makes it
   * remember the earlier styles too. Remove it once React Native does so by default.
   *
   * It must run before React Native starts, and after `loadReactNative`, which sets the flags of
   * a stable release. Those are repeated here because an override replaces all of them.
   */
  private fun keepStylesOfLateViews() {
    ReactNativeFeatureFlags.dangerouslyForceOverride(
        object : ReactNativeNewArchitectureFeatureFlagsDefaults() {
          override fun enableAccumulatedUpdatesInRawPropsAndroid(): Boolean = true
        })
  }
}
