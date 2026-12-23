# R8 rules for release builds. R8 removes and renames whatever it cannot see
# being used, so everything found by name (from C++, or by reflection) is listed
# here. Libraries that ship their own rules (React Native, Reanimated, SVG,
# Notifee, flash-speech) are not repeated.
#
# scripts/ci/check_r8_kept_names.py checks the most important of these in CI.

# Crash reports: keep line numbers; Crashlytics and Play undo the renaming with
# the mapping file that each build uploads.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
# R8 merges similar exception classes, and the mapping file cannot tell them
# apart again: a Firebase error was reported as a camera error.
-keep public class * extends java.lang.Exception

# react-native-config reads the .env values from the fields of this class.
# Without it every Config value is undefined and nothing reports an error.
-keep class com.lnflash.BuildConfig { *; }

# TurboModule packages look up their generated module list by class name.
-keep class **$$ReactModuleInfoProvider { <init>(); }

# Called from C++.
-keep class com.facebook.hermes.** { *; }
-keep class com.facebook.jni.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }
-keep class com.mrousavy.camera.core.types.** { *; }
-keep class com.mrousavy.camera.frameprocessors.** { *; }
-keep class ai.onnxruntime.** { *; }

# Reanimated reaches into these by method and field name.
-keep class com.swmansion.reanimated.** { *; }
-keep class com.swmansion.worklets.** { *; }
-keep class com.swmansion.gesturehandler.react.RNGestureHandlerModule { *; }
-keep class com.swmansion.rnscreens.** { *; }
-keepclassmembers class * extends android.graphics.drawable.Drawable {
    public int getColor();
}

# react-native-svg finds properties by field name.
-keep public class com.horcrux.svg.** { *; }

# GeeTest is already obfuscated and must not be renamed again.
-dontwarn com.geetest.sdk.**
-keep class com.geetest.sdk.** { *; }

# Plaid's results reach JS through Gson, which names each JSON key after the
# Kotlin field.
-keep class com.plaid.link.result.** { *; }
-keep class com.plaid.link.event.** { *; }
-keep class com.plaid.gson.** { *; }

# react-native-inappbrowser-reborn: EventBus handlers, and the toolbar colour
# setters it calls by name.
-keepattributes *Annotation*
-keepclassmembers class * {
    @org.greenrobot.eventbus.Subscribe <methods>;
}
-keep enum org.greenrobot.eventbus.ThreadMode { *; }
-keepclassmembers class androidx.browser.customtabs.CustomTabsIntent$Builder {
    public *** set*(int);
}

# react-native-device-info asks Play services through reflection.
-keep class com.android.installreferrer.api.** { *; }
-keep class com.google.android.gms.common.GoogleApiAvailability { public *; }

# Fresco loads its GIF support and native decoders by name.
-keep class com.facebook.animated.** { *; }
-keep class com.facebook.fresco.animation.factory.** { *; }
-keep class com.facebook.imagepipeline.memory.** { *; }
-keep class com.facebook.imagepipeline.nativecode.** { *; }

# The date picker's calendar library finds its Android set-up and its time zones
# by name.
-keep class net.time4j.android.** { *; }
-keep class net.time4j.tz.olson.** { *; }

# Its wheels call these by name. Without them the AM/PM wheel stays on AM when
# the hour passes noon.
-keep class com.henninghall.date_picker.generated.NumberPicker {
    void changeValueByOne(boolean);
    android.graphics.Paint mSelectorWheelPaint;
}

# Fingerprint readers of older Samsung and Meizu phones. Their system classes
# exist only on those phones.
-keep class com.samsung.android.sdk.** { *; }
-dontwarn com.samsung.android.fingerprint.**
-keep class com.fingerprints.service.** { *; }
-dontwarn com.fingerprints.service.**
# The fingerprint library uses this class below Android 6 only, which the app does not
# run on. Android's SDK 37, which the app compiles against, no longer has it.
-dontwarn android.hardware.fingerprint.FingerprintManager
-dontwarn android.hardware.fingerprint.FingerprintManager$*

# Optional parts of the PDF and encryption libraries that Android does not have.
-dontwarn javax.naming.**
-dontwarn com.gemalto.jp2.**

# Firebase Performance starts screen traces only if this class is found.
-keep class androidx.core.app.FrameMetricsAggregator { *; }
