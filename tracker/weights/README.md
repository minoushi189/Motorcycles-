# Broomhead YOLO weights

YOLO11n, one class `broomhead`, trained at imgsz 480 on CPU. Copied from `runs/detect/runs/<run>/weights/`;
each folder also keeps that run's `args.yaml` (training settings) and `results.csv` (per-epoch metrics).

| Folder | What it is | Use it? |
| --- | --- | --- |
| `broomhead_still/` | Fine-tuned on still, slow, exit, rowing and empty takes of both brooms (green-teal and lime). Held-out video: still heads 15/20, full 515/538, partial exits 74/85, false boxes on 3/210 empty frames, mAP50 0.984. | **Yes: the live model** (`best.pt`) |
| `broomhead/` | The original model, green-teal broom only. Held-out: still 9/20, full 443/538, exits 64/85, mAP50 0.883. | Fallback |
| `broomhead_ft/` | Earlier fine-tune with hard negatives; under-confident on sharp, still heads. | No |
| `broomhead_tint/` | Same training as `broomhead_still` plus blue/purple/pink colour-gel copies. Held-out: still 13/20, full 508/538, exits 71/85, false boxes on 0/210 empty frames, mAP50 0.980. Slightly fewer heads than `broomhead_still`, no false boxes. | If the scene has coloured lighting |

`best.pt` is the epoch with the best validation fitness; `last.pt` is the final epoch.

```powershell
# from tracker/
& "$env:LOCALAPPDATA\broomhead\venv\Scripts\python.exe" -B broom_camera.py --camera 1 --weights weights\broomhead_still\best.pt --imgsz 480 --frame-size 1280x720
```
