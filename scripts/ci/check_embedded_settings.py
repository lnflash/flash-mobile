#!/usr/bin/env python3
"""Checks what a build really copied from .env against config/embedded-settings.json.

react-native-config writes the settings into generated source files, which are
compiled into the app. This reads those files after a build, so it also catches
a lost or outdated patch (patches/react-native-config+*.patch).

It prints how many settings are wrong, not which: CI logs are public. Add
--names on your own machine.

Usage: python3 scripts/ci/check_embedded_settings.py android|ios [--debug] [--names]
"""
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
ANDROID = "android/app/build/generated"
IOS = "node_modules/react-native-config/ios/ReactNativeConfig/GeneratedDotEnv.m"
# What the Android Gradle and React Native plugins add to BuildConfig themselves.
BUILT_IN = {
    "APPLICATION_ID", "BUILD_TYPE", "DEBUG", "FLAVOR", "IS_EDGE_TO_EDGE_ENABLED",
    "IS_HERMES_ENABLED", "IS_NEW_ARCHITECTURE_ENABLED", "VERSION_CODE", "VERSION_NAME",
}


def android_names(root, variant):
    config = list((root / ANDROID).glob(f"source/buildConfig/{variant}/**/BuildConfig.java"))
    values = list((root / ANDROID).glob(f"res/resValues/{variant}/**/*.xml"))
    if not config or not values:
        raise FileNotFoundError(f"no generated settings of a {variant} build")
    names = set()
    for file in config:
        names |= set(re.findall(r"public static final \S+ (\w+) =", file.read_text()))
    for file in values:
        # Plugins add lower-case resources of their own; settings are upper case.
        names |= {
            name
            for name in re.findall(r'<string name="([^"]+)"', file.read_text())
            if name == name.upper()
        }
    return names - BUILT_IN


def ios_names(root):
    text = (root / IOS).read_text()
    if "#define DOT_ENV" not in text:
        raise ValueError("the generated settings file is not in the expected form")
    # Every key and value is an @"..." literal; a key is one followed by a colon.
    return set(re.findall(r'@"((?:[^"\\]|\\.)*)"\s*:', text))


def unlisted(root, platform, debug):
    listed = json.loads((root / "config/embedded-settings.json").read_text())
    allowed = set(listed["every"]) | (set(listed["debugOnly"]) if debug else set())
    if platform == "android":
        names = android_names(root, "debug" if debug else "release")
    else:
        names = ios_names(root)
    return sorted(names - allowed), len(names)


def main(args, root=ROOT):
    platforms = [arg for arg in args if not arg.startswith("--")]
    if platforms not in (["android"], ["ios"]) or set(args) - {*platforms, "--debug", "--names"}:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        wrong, total = unlisted(root, platforms[0], "--debug" in args)
    except (OSError, ValueError, KeyError) as error:
        print(f"::error::check_embedded_settings: cannot check this build ({type(error).__name__})")
        return 1
    if total == 0:
        # The library ships an empty settings file, and every build has a setting.
        print("::error::check_embedded_settings: this build generated no settings, so there is nothing to check")
        return 1
    if wrong:
        print(f"::error::This build embeds {len(wrong)} setting(s) that config/embedded-settings.json does not allow in it. Do not publish it.")
        if "--names" in args:
            print("\n".join(wrong))
        return 1
    print(f"check_embedded_settings: all {total} embedded setting(s) are listed")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
