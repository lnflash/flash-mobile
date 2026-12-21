"""App icons from the 0.9.5 film's 3D bolt (Dread, 2026-12-21: "that should be the app logo").

Render the bolt still first (on the Mac, about 30 s):
  blender -b -P bolt_spin.py -- --out icon --px 2048 --samples 128 --still --look shiny --emit 0.0 --world 0.06
Then, from the repo root:
  python3 scripts/success-bolt/make_icons.py icon/rest.png
It writes the iOS app and watch icons, the Android launcher, round and adaptive-foreground icons
at every density, and the Play Store icon. The look is the bolt on black with a faint gold glow,
like the old flat icon.
"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFilter

src = Image.open(sys.argv[1]).convert("RGBA")
BOLT = src.crop(src.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox())


def icon(size, frac, glow=0.35):
    """The bolt, `frac` of the icon tall, centred on black."""
    c = Image.new("RGBA", (size, size), (0, 0, 0, 255))
    h = round(size * frac); w = round(BOLT.width * h / BOLT.height)
    b = BOLT.resize((w, h), Image.LANCZOS); at = ((size - w) // 2, (size - h) // 2)
    sil = Image.new("RGBA", b.size, (255, 200, 0, 255)); sil.putalpha(b.getchannel("A"))
    g = Image.new("RGBA", (size, size), (0, 0, 0, 0)); g.alpha_composite(sil, at)
    g = g.filter(ImageFilter.GaussianBlur(size * 0.06)); g.putalpha(g.getchannel("A").point(lambda a: int(a * glow)))
    c.alpha_composite(g); c.alpha_composite(b, at)
    return c


def big(size, frac):
    """Large masters are drawn at 1024 or more and scaled down, so small sizes stay crisp."""
    m = icon(max(size, 1024), frac)
    return m if m.width == size else m.resize((size, size), Image.LANCZOS)


# iOS: opaque, every file the asset catalogue names
IOS = "ios/LNFlash/Images.xcassets/AppIcon.appiconset"
master = big(1024, 0.74).convert("RGB")
for im in json.load(open(f"{IOS}/Contents.json"))["images"]:
    if "filename" not in im: continue
    px = round(float(im["size"].split("x")[0]) * int(im["scale"][0]))
    master.resize((px, px), Image.LANCZOS).save(f"{IOS}/{im['filename']}")
master.save("ios/FlashWatch Watch App/Assets.xcassets/AppIcon.appiconset/flash_logo_1024.png")

# Android: legacy square and round icons, and the adaptive foreground (bolt inside the 66% safe zone)
RES = "android/app/src/main/res"
for d, n in (("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)):
    big(n, 0.66).save(f"{RES}/mipmap-{d}/ic_launcher.png")
    r = big(n, 0.6); mask = Image.new("L", (n * 4, n * 4), 0); ImageDraw.Draw(mask).ellipse((0, 0, n * 4 - 1, n * 4 - 1), fill=255)
    r.putalpha(mask.resize((n, n), Image.LANCZOS)); r.save(f"{RES}/mipmap-{d}/ic_launcher_round.png")
    f = round(n * 2.25); big(f, 0.56).save(f"{RES}/mipmap-{d}/ic_launcher_foreground.png")

big(512, 0.7).save("fastlane/metadata/android/en-US/images/icon.png")
print("done")
