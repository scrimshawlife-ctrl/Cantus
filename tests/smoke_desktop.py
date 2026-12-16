"""Open the real Tk app without desktops, browsers or dialogs stealing focus."""

import runpy
import sys
import tempfile
import tkinter as tk
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import cantus


def main():
    root = tk.Tk()
    root.withdraw()
    try:
        with patch.object(cantus, "reveal") as opened:
            app = runpy.run_path(str(ROOT / "Cantus.pyw"))["App"](root)
            root.update_idletasks()
            for style in ("vault", "terrace"):
                app.style.set(style)
                app.preview_style()
                assert app.photo.width() > 0 and app.photo.height() > 0
                assert style.upper() in app.caption.get()
            live = ROOT / "Cantus Live.html"
            assert live.is_file(), "Run npm run build first"
            app.open_live()
            opened.assert_called_once_with(live)
            with tempfile.TemporaryDirectory(prefix="Cantus test # ") as scratch:
                if sys.platform == "darwin":
                    choice = Path(scratch) / "Blender.app"
                    target = choice / "Contents/MacOS/Blender"
                    target.parent.mkdir(parents=True)
                    target.touch(mode=0o755)
                elif sys.platform == "win32":
                    choice = target = Path(sys.executable).resolve()
                else:
                    choice = target = Path(scratch) / "blender"
                    choice.symlink_to(sys.executable)
                with patch("tkinter.filedialog.askopenfilename", return_value=str(choice)):
                    app.pick_app()
                assert app.blender == target
            app.set_busy(True)
            assert app.start.cget("text") == "Cancel"
            app.set_busy(False)
            assert app.start.cget("text") == "Build project"
            print(sys.platform, "Tk", tk.TkVersion, "previews, Live path and Blender picker passed")
    finally:
        root.destroy()


if __name__ == "__main__":
    main()
