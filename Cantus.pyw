"""Desktop interface for Cantus. All file selection and rendering stay local."""

import sys

sys.dont_write_bytecode = True
import json
import tkinter as tk
from pathlib import Path
from queue import SimpleQueue
from threading import Event, Thread
from tkinter import filedialog, messagebox, ttk

from cantus import HERE, find_blender, generate, reveal

NAVY = "#0c2032"
SLATE = "#173247"
MUTED = "#b8cbd7"
WHITE = "#f6f8f7"
GOLD = "#edb973"
MINT = "#8ad6cc"


def font(size, bold=False):
    return ("TkDefaultFont", -size, "bold" if bold else "normal")


class App:
    def __init__(self, root):
        self.root = root
        root.title("Cantus   /   Sound into architecture")
        root.configure(bg=NAVY)
        root.resizable(False, False)
        self.messages = SimpleQueue()
        self.stop = Event()
        self.busy = False
        self.close_when_done = False
        self.project = None
        self.tune = None
        self.blender = find_blender()
        self.destination = HERE / "Projects"
        self.style = tk.StringVar(value="vault")
        self.bays = tk.StringVar(value="9")
        self.scale = tk.StringVar(value="100%")
        self.views = tk.StringVar(value="2")
        self.quality = tk.StringVar(value="Share  ·  1920 px")
        self.status = tk.StringVar(value="Ready" if self.blender else "Locate Blender to start")
        self.source = tk.StringVar(value="Bach  /  Prelude in C major")
        self.out = tk.StringVar(value=self.short(self.destination))
        self.caption = tk.StringVar(value="EXAMPLE     /     VAULTED HALL")
        self.summary = tk.StringVar(value="Bach   •   117 seconds   •   9 bays")
        ttk.Style(root).theme_use("clam")
        ttk.Style(root).configure("TCombobox", padding=5, fieldbackground=WHITE)
        tk.Frame(root, height=3, bg=GOLD).pack(fill="x")
        bar = tk.Frame(root, bg=NAVY)
        bar.pack(fill="x", padx=24, pady=(18, 14))
        self.text(bar, "C A N T U S", 23, WHITE, True).pack(side="left")
        self.text(bar, "Recording to architecture", 14, MUTED).pack(side="left", padx=16)
        self.btn(bar, "Blender settings", self.pick_app).pack(side="right")
        self.btn(bar, "Guide", lambda: self.open_path(HERE / "Guide.html")).pack(
            side="right", padx=7
        )
        self.btn(bar, "Cantus Live", self.open_live, True).pack(side="right")
        body = tk.Frame(root, bg=NAVY)
        body.pack(fill="x", padx=24)
        left = tk.Frame(body, width=307, height=470, bg=NAVY)
        left.pack_propagate(False)
        left.pack(side="left", anchor="n", padx=(0, 24))

        def section(s, pad):
            self.text(left, s, 12, GOLD, True).pack(anchor="w", pady=(pad, 7))

        section("01    RECORDING", 4)
        self.text(left, self.source, 15, WHITE, True).pack(anchor="w")
        row = self.row(left, 9)
        self.choose = self.btn(row, "Choose audio", self.pick_file)
        self.choose.pack(side="left")
        self.example = self.btn(row, "Use example", lambda: self.set_source(None))
        self.example.pack(side="left", padx=7)
        section("02    ARCHITECTURE", 22)
        row = self.row(left)
        self.radios = []
        for key, caption in [("vault", "Vaulted hall"), ("terrace", "Terraced hall")]:
            btn = tk.Radiobutton(
                row,
                text=caption,
                variable=self.style,
                value=key,
                bg=NAVY,
                fg=WHITE,
                selectcolor=SLATE,
                activebackground=NAVY,
                activeforeground=MINT,
                font=font(14),
                command=self.preview_style,
                anchor="w",
                borderwidth=0,
            )
            btn.pack(side="left", padx=(0, 12))
            self.radios.append(btn)
        self.combos = []
        row = self.row(left, 10)
        self.combo(row, "Bays", self.bays, [str(i) for i in range(7, 13)], 6)
        self.combo(row, "Scale", self.scale, ["50%", "75%", "100%", "125%", "150%", "200%"], 7)
        self.combo(row, "Views", self.views, ["1", "2", "3"], 5)
        row = self.row(left, 11)
        self.combo(
            row,
            "Render quality",
            self.quality,
            ["Draft  ·  1280 px", "Share  ·  1920 px", "Fine  ·  2560 px"],
            26,
        )
        section("03    SAVE NEW PROJECT IN", 19)
        self.text(left, self.out, 12, MUTED).pack(anchor="w")
        self.folder = self.btn(left, "Choose folder", self.pick_folder)
        self.folder.pack(anchor="w", pady=(6, 0))
        right = tk.Frame(body, bg=NAVY)
        right.pack(side="left", anchor="n")
        self.text(right, self.caption, 12, GOLD, True).pack(anchor="w", pady=(4, 7))
        self.picture = tk.Label(right, bg=SLATE, bd=0, highlightthickness=0)
        self.picture.pack()
        self.preview_style()
        self.text(right, self.summary, 14, MUTED).pack(anchor="w", pady=(10, 12))
        actions = self.row(right)
        self.openers = []
        for label, rel in [
            ("Project folder", ""),
            ("Blueprint", "Blueprint.svg"),
            ("3D scene", "Cantus.blend"),
            ("Open image", "Exterior.jpg"),
        ]:
            b = self.btn(actions, label, lambda r=rel: self.open_path(self.project / r))
            b.configure(state="disabled")
            b.pack(side="left", padx=(0, 7))
            self.openers.append(b)
        tk.Frame(root, height=1, bg=SLATE).pack(fill="x", padx=24)
        footer = tk.Frame(root, bg=NAVY)
        footer.pack(fill="x", padx=24, pady=(15, 18))
        self.start = self.btn(footer, "Build project", self.trigger, True)
        self.start.pack(side="right")
        self.bar = ttk.Progressbar(footer, mode="indeterminate", length=120)
        self.bar.pack(side="right", padx=16)
        self.text(footer, self.status, 14, MINT).pack(side="left")
        self.root.protocol("WM_DELETE_WINDOW", self.on_close)
        self.root.after(130, self.poll)

    def row(self, parent, pad=0):
        row = tk.Frame(parent, bg=NAVY)
        row.pack(anchor="w", pady=(pad, 0))
        return row

    def text(self, parent, s, size, color, bold=False):
        props = {"textvariable": s} if isinstance(s, tk.Variable) else {"text": s}
        return tk.Label(
            parent, **props, bg=NAVY, fg=color, font=font(size, bold), bd=0, padx=0, pady=0
        )

    def btn(self, parent, label, command, primary=False):
        return tk.Button(
            parent,
            text=label,
            command=command,
            font=font(14, primary),
            padx=14 if primary else 10,
            pady=8 if primary else 6,
            bd=0,
            highlightthickness=1,
            highlightbackground=SLATE,
            relief="flat",
            fg=NAVY if primary else WHITE,
            bg=GOLD if primary else SLATE,
            activebackground=MINT,
            activeforeground=NAVY,
            disabledforeground="#829baa",
        )

    def combo(self, parent, label, var, choices, width):
        col = tk.Frame(parent, bg=NAVY)
        col.pack(side="left", padx=(0, 12))
        self.text(col, label, 13, MUTED).pack(anchor="w", pady=(0, 4))
        cb = ttk.Combobox(
            col, textvariable=var, values=choices, state="readonly", font=font(14), width=width
        )
        self.combos.append(cb)
        cb.pack()

    def short(self, p):
        s = str(p)
        return s if len(s) < 35 else "…" + s[-33:]

    def show(self, source):
        self.photo = tk.PhotoImage(file=str(source), master=self.root)
        self.picture.configure(image=self.photo)

    def preview_style(self):
        key = self.style.get()
        self.show(HERE / "examples" / (key + ".png"))
        self.caption.set(
            "EXAMPLE     /     " + ("VAULTED HALL" if key == "vault" else "TERRACED HALL")
        )
        self.summary.set("Bach   •   117 seconds   •   9 bays")
        for b in getattr(self, "openers", []):
            b.configure(state="disabled")

    def open_path(self, path):
        try:
            reveal(path)
        except OSError as exc:
            messagebox.showerror("Cannot open file", str(exc))
            return False
        return True

    def open_live(self):
        live = HERE / "Cantus Live.html"
        if not live.is_file():
            messagebox.showinfo(
                "Cantus Live",
                "Open the packaged release or run npm ci and npm run build in this source checkout.",
            )
            return
        if self.open_path(live):
            self.status.set("Open Archive in Cantus Live to import a project’s spectrum.csv.")

    def pick_app(self):
        filters = [("All files", "*")]
        if sys.platform == "darwin":
            filters.insert(0, ("Applications", "*.app"))
        elif sys.platform == "win32":
            filters.insert(0, ("Blender", "blender.exe blender"))
        s = filedialog.askopenfilename(
            title="Choose Blender.app" if sys.platform == "darwin" else "Choose Blender",
            filetypes=filters,
        )
        if s:
            try:
                self.blender = find_blender(s)
            except OSError as exc:
                messagebox.showerror("Blender settings", str(exc))
                return
            self.status.set("Using " + self.short(s))

    def set_source(self, p):
        self.tune = p
        self.source.set(self.short(Path(p).name) if p else "Bach  /  Prelude in C major")

    def pick_file(self):
        p = filedialog.askopenfilename(
            title="Choose a local recording",
            filetypes=[
                ("Audio", "*.wav *.flac *.mp3 *.ogg *.m4a *.aif *.aiff"),
                ("All files", "*"),
            ],
        )
        if p:
            self.set_source(p)

    def pick_folder(self):
        s = filedialog.askdirectory(title="Choose a project destination")
        if s:
            self.destination = Path(s)
            self.out.set(self.short(s))

    def set_busy(self, value):
        self.busy = value
        for b in self.radios + [self.example, self.folder, self.choose]:
            b.configure(state="disabled" if value else "normal")
        for b in self.combos:
            b.configure(state="disabled" if value else "readonly")
        self.start.configure(text="Cancel" if value else "Build project", state="normal")
        if value:
            self.bar.start(12)
        else:
            self.bar.stop()

    def on_close(self):
        if self.busy:
            self.close_when_done = True
            self.stop.set()
        else:
            self.root.destroy()

    def trigger(self):
        if self.busy:
            self.stop.set()
            self.status.set("Stopping Blender…")
            self.start.configure(state="disabled")
            return
        if not self.blender:
            self.pick_app()
        if not self.blender:
            return
        args = dict(
            audio=self.tune,
            style=self.style.get(),
            bays=int(self.bays.get()),
            scale=int(self.scale.get()[:-1]) / 100,
            quality=self.quality.get().split()[0].lower(),
            views=int(self.views.get()),
            output=self.destination,
            blender=self.blender,
            progress=lambda s: self.messages.put(("status", s)),
            stop=self.stop,
        )
        self.stop.clear()
        self.set_busy(True)

        def task():
            try:
                self.messages.put(("complete", generate(**args)))
            except InterruptedError as e:
                self.messages.put(("stop", str(e)))
            except Exception as e:
                self.messages.put(("error", str(e)))

        Thread(target=task, daemon=False).start()

    def poll(self):
        while not self.messages.empty():
            event, value = self.messages.get()
            if event == "status":
                self.status.set(value)
                continue
            self.set_busy(False)
            if self.close_when_done:
                self.root.destroy()
                return
            if event == "complete":
                self.project = value
                self.show(value / "Preview.png")
                d = json.loads((value / "design.json").read_text("utf-8"))
                self.caption.set("COMPLETED     /     " + value.name)
                self.summary.set(
                    f"{d['seconds']:.1f} seconds   •   {len(d['bays'])} bays   •   {36 * d['scale']:.1f} m hall   •   {d['top'] * d['scale']:.1f} m high"
                )
                for b in self.openers:
                    b.configure(state="normal")
                self.status.set("Ready to view   /   Saved in " + self.short(value))
            elif event == "stop":
                self.status.set("Build cancelled")
            else:
                self.status.set("Build failed")
                messagebox.showerror("Cantus", value)
        self.root.after(130, self.poll)


if __name__ == "__main__":
    window = tk.Tk()
    App(window)
    window.mainloop()
