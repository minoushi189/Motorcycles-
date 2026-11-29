# Broomhead camera tracker

## Quick start: browser demo (no model, no Python)

Run `python3 -m http.server 8000` in the repo root and open http://localhost:8000/tracker/broom.html in Chrome.
It starts on a synthetic sweep, so it works with no camera. Click **Webcam** (allow access, pick the camera from the
list) or **Choose file** for a recording. In **Colour lock** mode, click the broomhead once. **Motion** mode tracks
the largest moving thing instead. Press **Z** to set x₀ with the head fully visible, and **P** to pause.

The tracking is `broom_track.js`, a line-for-line port of `broom_track.py`: same settings, states, prediction, exit
alerts and velocity fit. `node test_broom_track.mjs` runs the same cases as `test_broom_track.py`. Only the detector
differs: colour or motion blobs instead of YOLO, so it needs no training data. On the synthetic sweep it measures
peak speed within 0.3% and position within about 1 px.

## YOLO version (needs trained weights)

This prototype uses a single stationary, ground-mounted camera. It reports horizontal image motion in px/s, positive to the right. It needs custom YOLO weights for the single class `broomhead`. Footage and the generated dataset stay out of git (`datasets/`, `runs/`, `recordings/`). Trained weights are committed in [`weights/`](weights/README.md): use `weights/broomhead_still/best.pt`. Other `*.pt` files stay ignored; rebuild or retrain with the steps below.

## Prepare and train YOLO11n

1. Fix the camera low to the ground and frame the expected sweep. Record several independent takes from this view. Include changes in pose, distance, lighting, motion blur, and partial exits at both sides. Include background-only footage and people or handles without a visible head.
2. Assign entire recordings to training or validation before extracting frames. Keep all sampled frames from each source recording in that recording's split.
3. Draw tight boxes around the broomhead itself, including the bristles and head body. Exclude the handle and person. When the head crosses the frame edge, annotate the visible extent up to the edge. Leave frames without a visible head unlabeled. Export YOLO detection labels as `0 x_center y_center width height`, with coordinates and sizes normalized to the image dimensions.
4. Put images under `tracker/datasets/broomhead/images/train` and `images/val` within the same dataset directory. Put the matching text labels under `labels/train` and `labels/val`. Image and label filenames must have the same stem. Use distinct recording prefixes to prevent collisions.

From the repo root, use a Python 3.11 or 3.12 environment and run these commands from `tracker/`.

```sh
cd tracker
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
yolo detect train model=yolo11n.pt data="$PWD/broomhead.yaml" imgsz=640 epochs=50 project=runs name=broomhead
yolo detect predict model=runs/broomhead/weights/best.pt source=/path/to/held-out.mp4
```

The first training run downloads the pretrained YOLO11n checkpoint. Use the run directory printed by Ultralytics if that name already exists. Review performance on held-out recordings, especially clipped and blurred heads. [Ultralytics detection dataset format](https://docs.ultralytics.com/datasets/detect/) · [YOLO11 training reference](https://docs.ultralytics.com/models/yolo11/)

## Windows: train from recorded videos (green broomhead)

Use native PowerShell from `tracker/`, with a venv on the Windows drive (one on the `\\wsl.localhost` share is slow):

```powershell
py -m venv $env:LOCALAPPDATA\broomhead\venv
$py = "$env:LOCALAPPDATA\broomhead\venv\Scripts\python.exe"
& $py -m pip install -r requirements.txt
# 1. Auto-label: colour mask of the green-teal head, static green removed, handle opened away.
#    Every 3rd frame at 960 px; the last 20% of each video is validation, with a 1 s gap.
& $py broom_autolabel.py (Get-ChildItem "$env:USERPROFILE\Pictures\Camera Roll\WIN_*_Pro.mp4").FullName
# 2. Review or fix boxes (green = saved box). --all starts at the first frame.
& $py broom_label.py --split train --all
# 3. Augment the training split only: rotation/scale/shift with the box recomputed from the mask,
#    Gaussian noise on the background, brightness/contrast, blur, plus empty median-background frames.
& $py broom_augment.py
# 4. Train on CPU (about 2.6 min per epoch on a Ryzen 7 5700U). Ultralytics 8.4 saves to runs\detect\runs\broomhead.
#    If interrupted: yolo detect train resume model=runs\detect\runs\broomhead\weights\last.pt
& "$env:LOCALAPPDATA\broomhead\venv\Scripts\yolo.exe" detect train model=yolo11n.pt data=broomhead.yaml imgsz=480 epochs=15 close_mosaic=5 batch=16 workers=4 device=cpu cache=ram degrees=5 project=runs name=broomhead exist_ok=True
# 5. Live tracker. Close the Windows Camera app and any browser tab using the webcam first.
& $py broom_camera.py --camera 1 --weights runs\detect\runs\broomhead\weights\best.pt --imgsz 480 --frame-size 1280x720
```

The colour thresholds in `broom_autolabel.py` (`HSV_LOW`, `HSV_HIGH`) are measured on this green-teal broomhead; re-measure them for a different head. Re-run `broom_augment.py` after editing labels: hand-drawn boxes without a mask are kept for training but not augmented. To add live snapshots instead, `broom_capture.py --camera 1 --split train` saves a frame on Space (B toggles a 3 fps burst, N starts a new take).

### Adding new photos and fine-tuning

New photos go into `datasets/broomhead/images/train` as `wa_<session>_<nn>.jpg` with hand-drawn labels, except
one whole capture session that is kept apart in `datasets/broomhead_eval/images/val` for evaluation (plus edge
crops of its heads as partial exits). Never augment or train on that folder.

```powershell
# Review: Space accepts what is shown (the box, or "no broomhead"); drag to redraw.
& $py broom_label.py --split train --match "wa_?_??.jpg" --all
& $py broom_label.py --dataset datasets\broomhead_eval --split val --all
# Augment again: noise, rotation, scale, cut-out patches and partial-exit crops; boxes are recomputed
# from the head mask (rebuilt from the box for hand-labelled photos). 12 variants per new photo.
& $py broom_augment.py --copies 1 --boost wa_=12
# Fine-tune from the first model into a separate run (the original best.pt is untouched).
& "$env:LOCALAPPDATA\broomhead\venv\Scripts\yolo.exe" detect train model=runs\detect\runs\broomhead\weights\best.pt data=broomhead.yaml imgsz=480 epochs=12 close_mosaic=4 optimizer=AdamW lr0=0.001 warmup_epochs=1 batch=16 workers=4 device=cpu cache=ram degrees=5 project=runs name=broomhead_ft
# Compare both on the same held-out images, split into full heads, partial exits (edge) and no head.
& $py broom_compare.py --model old=runs\detect\runs\broomhead\weights\best.pt --model new=runs\detect\runs\broomhead_ft\weights\best.pt --images datasets\broomhead_eval\images\val --images datasets\broomhead\images\val
```

### Recording takes from the live camera

Close the tracker first (only one program can use the webcam), then record each take with **R**:

```powershell
& $py broom_record.py --name still        # also: slow, exits, rowing, empty, heldout
& $py broom_autolabel.py --split train (Get-ChildItem recordings\still-*.mp4, recordings\slow-*.mp4, recordings\exits-*.mp4, recordings\rowing-*.mp4, recordings\empty-*.mp4).FullName
& $py broom_autolabel.py --split val --dataset datasets\broomhead_eval (Get-ChildItem recordings\heldout-*.mp4).FullName
& $py broom_augment.py --copies 1 --boost wa_=12 --empty-copies 2
```

`broom_compare.py` reports barely moving heads as `still`, separately from moving ones.

## Check the external webcam

Plug the webcam into the computer running the preview. From `tracker/`, run `python3 -m http.server 8000 --bind 127.0.0.1` and open [the local camera check](http://localhost:8000/camera-check.html) in that computer's browser. Click **Start preview** and allow camera access. If the built-in camera opens, select the external webcam by name and click **Start preview** again. Confirm the low-angle view, then click **Stop preview** before opening the camera in the tracker. This camera check displays the raw feed locally and needs no model or Python packages. [Browser camera permissions](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)

On Linux, `ls -l /dev/v4l/by-id/` shows named USB devices when the operating system exposes them. Prefer the capture device (often the entry ending in `video-index0`). Pass its full path to `--camera` to select the same webcam consistently, or use its `/dev/videoN` index. On other systems, use the camera index. A browser's camera ID is distinct from the OpenCV camera index.

## Run the tracker

From `tracker/` with the environment active and a desktop available for the OpenCV window:

```sh
# USB webcam. Use the appropriate camera index.
python broom_camera.py --camera 0 --weights runs/broomhead/weights/best.pt --start-distance-m 1.5

# Prerecorded video.
python broom_camera.py --video /path/to/take.mp4 --weights runs/broomhead/weights/best.pt --start-distance-m 1.5
```

Start with the broomhead fully visible at the measured distance. With the preview focused, press **Z** to record its current centre as `x₀`. File input pauses on its first frame so you can zero before playback. Press **Q** or **Esc** to quit. The measured distance is displayed as setup information. Displacement and velocity are reported in image pixels and px/s.

The thick green outline is the associated YOLO detection. Yellow is the estimated full box and centre, with off-frame portions clipped by the preview. The blue line marks `x₀`. Fully visible detections update the box dimensions using a recent median. Edge-clipped detections use the visible sides to correct position and preserve the estimated extent. A short weighted fit of recent centres estimates velocity. A brief outward dropout near an edge is shown as `predicted`, including projected velocity. A mid-frame gap clears the motion history and displays velocity as unavailable until a new track has enough samples.

Webcam timing uses the host clock sampled immediately after frame acquisition. File input uses decoder timestamps, with nominal frame rate as a fallback if the backend omits them. The console timestamps exits in UTC for webcam input and in media seconds for file input.

| Option | Default | Purpose |
| --- | --- | --- |
| `--confidence` | 0.45 | Minimum YOLO confidence |
| `--exit-fraction` | 0.25 | Maximum fraction of the full box still visible at exit |
| `--hold-ms` | 200 | Time continuously at or below the exit threshold |
| `--rearm-fraction` | 0.60 | Minimum visibility on two consecutive associated detections to clear the alert |
| `--prediction-ms` | 350 | Maximum time to extrapolate after the last detection |
| `--velocity-window-ms` | 150 | Smoothing window, with two samples required for velocity |

Use `python broom_camera.py --help` for all options. If detection usually drops before the visibility threshold, the prediction interval has to cover both the remaining travel to the threshold and the hold time for the alert to fire.

## Verification

Run `python -m unittest -v test_broom_track` from `tracker/`. The tests use synthetic detections and check signed left/right velocity, zeroing, association with a competing detection, clipped box sizing, partial clipping without an alert, a short threshold crossing, a sustained exit during extrapolation, one alert per exit, re-entry and a second exit, mid-frame loss and velocity reset, and video timestamp handling. Real-footage inference and webcam operation are pending trained weights and camera or sample footage.
