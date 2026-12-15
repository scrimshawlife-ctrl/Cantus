# Cantus

Cantus turns a local recording into an editable architectural concept. Choose a vaulted or terraced hall and export layered DXF drawings, a Blender scene, an OBJ mesh and shareable JPEGs. Audio processing and rendering run on your computer.

![Two halls generated from the same Bach performance, with a frequency map showing their shared tower position](Comparison.jpg)

The recording drives bay spacing, aisle width, roof height, window divisions and tower placement. The example contains only spectral measurements. Open [the illustrated guide](Guide.html) locally for the architectural precedents and design rules.

## Start on Windows

1. Install [Python with Tk](https://www.python.org/downloads/) and [Blender](https://www.blender.org/download/). Clone this repository or extract its ZIP and keep the folder together.
2. Double-click **Start Cantus.cmd**. The launcher uses Python 3 with Tk and starts a separate Blender process in the background. You can also run Cantus.pyw directly.
3. Choose a WAV, FLAC or MP3, or leave the built-in example selected. Choose a style and click **Build project**. A dated folder is created under `Projects/` unless you choose another destination. Generated projects are excluded from Git.
4. Open **Blueprint** to view the concept sheet, **3D scene** to work in Blender or **Open image** to view the JPEG. Nothing is posted.

The tested environment is Windows with Python 3.14, Tk 9 and Blender 5.3. Standard Python with Tk and a Blender 5.3 installation are the only runtime requirements. There are no pip dependencies or online services. If Blender is elsewhere, select its executable in Blender settings or set CANTUS_BLENDER. On macOS or Linux use python3 Cantus.pyw. Those platforms have not been tested.

To regenerate both sample projects, run `python cantus.py --style vault --quality fine --views 3` and `python cantus.py --style terrace --quality fine --views 2`. See [Share.txt](Share.txt) for the comparison caption and alt text. Each new project includes vector drawings in DXF and SVG.

## CLI

```sh
python cantus.py
python cantus.py "C:/Music/recording.wav" --style terrace --bays 9 --scale 1.0 --quality share --views 2 --output "C:/Projects"
python check_project.py "C:/Projects/your-generated-folder"
```

- Styles are vault and terrace. Choose 7 to 12 bays, a uniform scale from 0.5 to 2 and one to three views.
- Draft, share and fine quality produce 1280, 1920 and 2560 pixel wide JPEGs. The viewpoints in order are Exterior, Aerial and Entrance.
- Plan.dxf is a floor plan in millimetres with the entrance at the origin. Blueprint.dxf places several orthographic drawings, a bay schedule and frequency traces in model space. Select millimetres if prompted. Check the 36,000 mm hall length at scale 1.
- Open Cantus.blend in Blender or import Building.obj with its adjacent Building.mtl. The building group names begin with 0. The staged landscape groups begin with 9. The OBJ uses metres and a Y-up exchange convention.
- check_project.py is a local read-back check for this app's DXF subset and project data. It is not a general-purpose CAD checker.
- engine/design.py contains the audio analysis and design rules. engine/geometry.py generates the building. engine/drawings.py lays out the vector drawings. engine/scene.py sets up materials, environment, cameras and renders. engine/build.py orchestrates the exports. cantus.py manages the background worker.

The geometry is for concept studies. Wall and glazing assemblies, joints, clearances, foundations, egress, loads and buildability require separate professional design and review. The scene uses intersecting architectural meshes and display surfaces. It is not a watertight fabrication solid, a BIM model or a construction set.

## Privacy and attribution

Files stay on this computer. The worker reads the selected recording in sections, measures its spectrum and produces silent outputs. A project includes numerical summaries of the recording. The app does not distribute any music. Failed builds may leave diagnostic logs with file paths. Share the rendered JPEGs directly to avoid including project metadata.

The bundled data came from a synthesized piano adaptation of J. S. Bach's Prelude in C major, BWV 846, based on the 1866 Bach-Gesellschaft edition edited by Franz Kroll. The visuals are modern design experiments. See Guide.html for the historical discussion and links.

External runtime tools are open source. Python and Tk provide the local interface. Blender runs the script in its bundled Python and supplies NumPy, Audaspace, Cycles and Open Image Denoise. No external binaries, fonts, sample libraries or hosted models are included.

## Development

See [Contributing](CONTRIBUTING.md) for the pinned development environment, automated tests and local Blender checks. Use [Security and privacy](SECURITY.md) for reporting guidance.
