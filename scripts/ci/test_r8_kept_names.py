import pathlib
import struct
import tempfile
import unittest
import zipfile

from check_r8_kept_names import REQUIRED, dex_members, main, problems


def dex(class_name, field, method):
    """The smallest dex: one class with one static field and one virtual method."""
    strings = [f"L{class_name.replace('.', '/')};", field, method]
    strings_at = 112
    types_at = strings_at + 4 * len(strings)
    fields_at = types_at + 4
    methods_at = fields_at + 8
    classes_at = methods_at + 8
    class_data_at = classes_at + 32
    # one static field, no instance field, no direct method, one virtual method
    class_data = bytes([1, 0, 0, 1, 0, 9, 0, 1, 0])
    text_at = class_data_at + len(class_data)

    offsets, text = [], b""
    for value in strings:
        offsets.append(text_at + len(text))
        text += bytes([len(value)]) + value.encode() + b"\0"

    sizes = (len(strings), strings_at, 1, types_at, 0, 0, 1, fields_at, 1, methods_at,
             1, classes_at)
    header = b"dex\n035\0" + bytes(48) + struct.pack("<12I", *sizes) + bytes(8)
    return b"".join([
        header,
        struct.pack("<3I", *offsets),
        struct.pack("<I", 0),
        struct.pack("<HHI", 0, 0, 1),
        struct.pack("<HHI", 0, 0, 2),
        struct.pack("<8I", 0, 1, 0, 0, 0, 0, class_data_at, 0),
        class_data,
        text,
    ])


class R8KeptNamesTest(unittest.TestCase):
    def test_reads_classes_fields_and_methods(self):
        self.assertEqual(
            dex_members(dex("com.lnflash.BuildConfig", "API_KEY", "read")),
            {"com.lnflash.BuildConfig": {"API_KEY", "read"}},
        )

    def test_rejects_other_files(self):
        with self.assertRaises(ValueError):
            dex_members(b"PK\3\4" + bytes(200))

    def test_reports_a_renamed_class_and_a_renamed_field(self):
        members = {name: set(wanted) for name, wanted in REQUIRED.items()}
        self.assertEqual(problems(members), [])
        members["com.lnflash.BuildConfig"].remove("VERSION_NAME")
        del members["com.facebook.jni.HybridData"]
        self.assertEqual(problems(members), [
            "com.lnflash.BuildConfig.VERSION_NAME: removed or renamed",
            "com.facebook.jni.HybridData: class removed or renamed",
        ])

    def test_fails_an_apk_without_the_classes(self):
        with tempfile.TemporaryDirectory() as folder:
            apk = pathlib.Path(folder) / "app.apk"
            with zipfile.ZipFile(apk, "w") as archive:
                archive.writestr("classes.dex", dex("a.b", "c", "d"))
            self.assertEqual(main(str(apk)), 1)


if __name__ == "__main__":
    unittest.main()
