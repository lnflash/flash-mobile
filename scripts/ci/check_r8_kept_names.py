#!/usr/bin/env python3
"""Checks that a release APK still has the code that is only reached by name.

R8 removes or renames what it cannot see being used. A missing keep rule does
not fail the build: the app breaks, or quietly loses a feature, on the phone.

Usage: python3 scripts/ci/check_r8_kept_names.py <apk>
"""
import re
import struct
import sys
import zipfile

# class name -> names of fields and methods it must still declare
REQUIRED = {
    # react-native-config: the .env values, of which .env.example has one
    "com.lnflash.BuildConfig": ["VERSION_NAME", "FLASH_VOICE_PACK_BASE_URL"],
    # React Native and the JNI bridge
    "com.facebook.react.runtime.ReactInstance": [],
    "com.facebook.jni.HybridData": [],
    # Databases that Room creates by name; the first one while the app starts
    "androidx.work.impl.WorkDatabase_Impl": ["<init>"],
    "app.notifee.core.database.NotifeeCoreDatabase_Impl": ["<init>"],
    # Breez: wallet
    "com.breeztech.breezsdkspark.BreezSdkSparkReactNativeModule": [],
    # Animation, navigation, camera
    "com.swmansion.reanimated.NativeProxy": [],
    "com.swmansion.gesturehandler.react.RNGestureHandlerModule": [],
    "com.swmansion.rnscreens.Screen": ["getContainer", "getFragment", "getActivityState"],
    "com.mrousavy.camera.frameprocessors.VisionCameraInstaller": [],
    # On-device voice
    "com.lnflash.speech.NeuralRenderer": [],
    # Captcha at sign-up, bank linking
    "com.geetest.sdk.GT3GeetestUtils": [],
    "com.plaid.link.result.LinkSuccess": ["publicToken", "metadata"],
    # Date picker of the transaction report
    "com.henninghall.date_picker.generated.NumberPicker": ["changeValueByOne", "mSelectorWheelPaint"],
    # Hermes: number and date formatting
    "com.facebook.hermes.intl.NumberFormat": ["format"],
}


def _uleb(data, pos):
    value = shift = 0
    while True:
        byte = data[pos]
        pos += 1
        value |= (byte & 0x7F) << shift
        if byte < 0x80:
            return value, pos
        shift += 7


def dex_members(data):
    """{class name: set of field and method names} for the classes a dex defines."""
    if not re.match(rb"dex\n\d{3}\0", data[:8]):
        raise ValueError("not a dex file")
    header = struct.unpack_from("<12I", data, 56)
    (_, strings_at, _, types_at, _, _, _, fields_at, _, methods_at,
     class_count, classes_at) = header

    def string(index):
        at = struct.unpack_from("<I", data, strings_at + 4 * index)[0]
        _, at = _uleb(data, at)
        return data[at:data.index(b"\0", at)].decode("utf-8", "replace")

    def type_name(index):
        descriptor = string(struct.unpack_from("<I", data, types_at + 4 * index)[0])
        return descriptor[1:-1].replace("/", ".")

    def member_name(table, index):
        return string(struct.unpack_from("<I", data, table + 8 * index + 4)[0])

    found = {}
    for i in range(class_count):
        entry = struct.unpack_from("<8I", data, classes_at + 32 * i)
        names = found.setdefault(type_name(entry[0]), set())
        pos = entry[6]
        if not pos:
            continue
        counts = []
        for _ in range(4):
            count, pos = _uleb(data, pos)
            counts.append(count)
        # static fields, instance fields, direct methods, virtual methods
        for group, count in enumerate(counts):
            table = fields_at if group < 2 else methods_at
            index = 0
            for _ in range(count):
                step, pos = _uleb(data, pos)
                index += step
                names.add(member_name(table, index))
                for _ in range(1 if group < 2 else 2):
                    _, pos = _uleb(data, pos)
    return found


def problems(members):
    out = []
    for name, wanted in REQUIRED.items():
        if name not in members:
            out.append(f"{name}: class removed or renamed")
            continue
        out += [f"{name}.{m}: removed or renamed" for m in wanted if m not in members[name]]
    return out


def main(path):
    members = {}
    with zipfile.ZipFile(path) as apk:
        for entry in apk.namelist():
            if re.fullmatch(r"classes\d*\.dex", entry):
                members.update(dex_members(apk.read(entry)))
    found = problems(members)
    for problem in found:
        print(f"::error::{problem}. Add a rule to android/app/proguard-rules.pro.")
    print(f"{len(members)} classes, {len(REQUIRED)} checked, {len(found)} problems")
    return 1 if found else 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1]))
