"""Desktop path and launch regressions. No GUI or Blender installation needed."""

import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import cantus


class BlenderDiscoveryTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="Cantus – music # ")
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.bundle = self.root / "Applications/Blender.app"
        self.binary = self.bundle / "Contents/MacOS/Blender"
        self.binary.parent.mkdir(parents=True)
        self.binary.touch(mode=0o755)

    def test_macos_bundle_from_picker_or_environment(self):
        with (
            patch.object(sys, "platform", "darwin"),
            patch.dict(os.environ, CANTUS_BLENDER=str(self.bundle)),
        ):
            self.assertEqual(cantus.find_blender(self.bundle), self.binary)
            self.assertEqual(cantus.find_blender(self.binary), self.binary)
            self.assertEqual(cantus.find_blender(), self.binary)

    def test_macos_user_applications_and_invalid_bundle(self):
        with (
            patch.object(sys, "platform", "darwin"),
            patch.object(Path, "home", return_value=self.root),
            patch.dict(os.environ, CANTUS_BLENDER="", PATH=""),
        ):
            self.assertEqual(cantus.find_blender(), self.binary)
            empty = self.root / "Empty.app"
            empty.mkdir()
            with self.assertRaises(FileNotFoundError):
                cantus.find_blender(empty)

    def test_linux_path_preserves_dispatcher_alias(self):
        # A Snap alias needs argv[0] to end in 'blender', even if it targets 'snap'.
        alias = self.root / "blender"
        alias.touch(mode=0o755)
        with (
            patch.object(sys, "platform", "linux"),
            patch.dict(os.environ, CANTUS_BLENDER=""),
            patch.object(cantus.shutil, "which", return_value=str(alias)),
            patch.object(Path, "resolve", return_value=self.root / "snap"),
        ):
            self.assertEqual(cantus.find_blender(), alias)
            self.assertEqual(cantus.find_blender(alias), alias)

    def test_non_executable_rejected_before_project_creation(self):
        dest = self.root / "output"
        with (
            patch.object(sys, "platform", "linux"),
            patch.object(os, "access", return_value=False),
            self.assertRaises(PermissionError),
        ):
            cantus.generate(blender=self.binary, output=dest)
        self.assertFalse(dest.exists())

    def test_openers_keep_file_paths_as_one_argument(self):
        drawing = self.root / "étude #1/Blueprint.svg"
        for platform, program in [("darwin", "open"), ("linux", "xdg-open")]:
            with (
                self.subTest(platform=platform),
                patch.object(sys, "platform", platform),
                patch.object(cantus.shutil, "which", side_effect=lambda name: name),
                patch.object(cantus.subprocess, "Popen") as run,
            ):
                cantus.reveal(drawing)
                run.assert_called_once_with([program, str(drawing)])

    def test_linux_gio_fallback(self):
        with (
            patch.object(sys, "platform", "linux"),
            patch.object(cantus.shutil, "which", side_effect={"xdg-open": None, "gio": "gio"}.get),
            patch.object(cantus.subprocess, "Popen") as run,
        ):
            cantus.reveal(self.root)
            run.assert_called_once_with(["gio", "open", str(self.root)])
