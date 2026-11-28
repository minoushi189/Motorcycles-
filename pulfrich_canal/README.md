# Pulfrich canal: generator code and porting notes

Renders `pulfrich_eight_30deg_seagull_zoom.mp4`: a coxed eight at 30° on a canal, a camera
travelling with the boat, and a seagull flying toward the viewer. It's designed for a dark
lens on the **right** eye.

## Running it

```
pip install pycairo            # also needs ffmpeg on PATH
python pulfrich_canal.py stills 4.0 11.8      # PNG stills at those times
python pulfrich_canal.py video out.mp4        # full 20 s, 1280x720, 60 fps (about 8 min)
```

| File | What's in it |
|---|---|
| `pulfrich_canal.py` | Main script: camera, the 30° world layout, the scenery, water, the gull, the render loop |
| `eight.py` | The coxed eight: hull, riggers, 8 rowers and cox, stroke cycle, oar kinematics |
| `canal.py` | Narrowboats, swans, ducks, house rows, the "right eye dark" badge |
| `scroll_head.py` | Shared constants and 2D tree, bush, lamp, bench and walker drawings (used as sprites) |

This is 2D drawing (pycairo) with hand-rolled perspective projection, not a 3D engine. In a
game with 3D assets you won't port the drawing code. Port the **camera, motion and timing
numbers** below, and swap in your models.

## Units and axes

Metres and seconds. Most positions are in **boat frame**: `u` points along the boat toward the
bow, `v` points across toward starboard (the camera side), and `h` is height above the water.
`to_world()` / `proj()` in `pulfrich_canal.py` convert to camera space (X right, Y up, Z forward).

## Camera (the part that matters most)

| Setting | Value |
|---|---|
| Parenting | Camera is a child of the boat: it moves with the boat, no rotation |
| Offset from the boat's centre | u = −8.57 m (toward the stern), v = +10.64 m (starboard), h = 1.45 m |
| Yaw | The boat's heading is 30° from the camera's right axis, angled away from the camera. Equivalently, the camera looks 60° off the bow, across to the far bank |
| Pitch | About 2.5° up (the horizon sits 56% of the way down the frame) |
| Field of view | 65.2° horizontal, 39.6° vertical (focal length 1000 px at 1280×720) |
| Frame rate | 60 fps. Dropped frames turn directly into depth jitter, so keep frame timing rock steady |

## World layout (boat frame; negative v = the far bank)

- **Boat speed:** 7 m/s along +u. The world streams past at 7 m/s.
- **Far bank:** the water's edge is at v = −8.5 m, with a 0.3 m stone edge.
- **Towpath:** from v = −8.5 to −11.5 m. Lamp posts at −12, benches at −12.3, walkers at −9.3 to −11.2.
- **Trees:** three bands at v −13…−21, −21…−30 and −30…−46. The back trees are drawn 1.55–2.0× the height of the drawn tree models, so 13–22 m tall like London plane trees. The near trees are 1.2–1.5×.
- **Houses:** facades at v = −52 m, 7–15 m tall with pitched roofs.
- **Far tree line:** v −70…−95. The skyline is at v −260…−320.
- **Moored narrowboats:** v −6.3 to −8.2, 14–19 m long. Swans and ducks are at v −4.4…−5.6.
- **Lily pads:** v +5…+9, between the boat and the camera.

## The eight (`eight.py`)

| Setting | Value |
|---|---|
| Length | 17.6 m |
| Stroke | 1.9 s (about 32 strokes a minute). The drive is the first 36% of the cycle |
| Oar sweep | +52° at the catch to −38° at the finish (measured toward the bow from square-out) |
| Inboard / outboard | 1.12 m / 2.62 m. The blade centre is 0.2 m further out |
| Pin | 0.84 m out from the centreline, 0.36 m up |
| Blade during the drive | Square and buried 0.10 m |
| Blade on the recovery | Feathered, lifted up to 0.30 m |
| Seat slide | 0.55 m |
| Body lean | 24° toward the stern at the catch, 20° back at the finish |
| Sides | Seat 8 (stroke) on port, then alternating |
| Puddles | Each blade leaves a swirl where it comes out of the water. The swirl stays fixed in the water, so it drifts backward at boat speed |

## Seagull (`gull_pos` in `pulfrich_canal.py`)

The gull is scripted so that its on-screen size grows steadily: 1/Z changes linearly in time,
from Z = 75 m to Z = 2.6 m, between t = 6.0 and 13.5 s. Its screen path (k from 0 to 1):

- x = 240 + 1330·k^2.2
- y = 245 − 150·k^1.5

That is in 1280×720 pixels. In camera space: X = (x − 640)·Z/1000 and Y = 1.45 − (y − 403)·Z/1000.
Wingspan is 1.44 m. It moves left to right on screen, the opposite way to the scenery, and
accelerates near the end. With the lens on the right eye, that should pop it out in front of the screen.

## Pulfrich rules this follows (lens on the right eye)

- Leftward motion on screen appears **behind** the screen, and rightward motion appears **in front**.
  Speed sets how far.
- Anything with zero on-screen motion sits at the screen plane. Here that's the eight.
- Only horizontal on-screen motion makes depth.

## Known limitation: depth order within the scenery is inverted

Because the camera **travels** with the boat (it doesn't orbit), nearer scenery moves faster on
screen. I measured it in this setup:

| Point | Distance | On-screen speed |
|---|---|---|
| Water's edge, left of frame | 17 m | about −450 px/s |
| Houses, right of frame | 90 m | about −50 px/s |

So the right-eye lens pushes the **near** bank deeper than the far houses. That's inside-out
compared with what size, haze and overlap say. The boat-in-front-of-background impression still
works, but the scenery's internal depth fights the other cues. This is the "side-scroller inverts
depth" trap from your friend's chat.

Options for the game:

1. **Orbit, don't just travel.** Add a slow yaw so the camera circles Oxford's boat at radius R.
   A still point at distance Z then moves at about f·Ω·(1 − R/Z). Speed rises with distance, so the
   depth order comes out right. This is what the original Tom Scott video does. The catch: viewers
   notice the rotation, which is why we dropped it for the video.
2. **Fake the orbit law without rotating.** Drive each scenery layer's horizontal screen speed from
   v(z) = −V·(1 − Z_boat/Z), while drawing it at its true size and height. This is what the second
   video version did. It reads as "rotation" too.
3. **Flip the direction.** Have scenery move rightward (the boat rows leftward). Near things then
   come out in front in the correct order, but the boat (zero motion) sinks to the far plane. That's
   wrong for a race.
4. **Accept it (current video).** Keep the travelling camera and rely on the strong boat-vs-scenery
   separation, as the flat-scroll version did. It's simplest, and it was the version you liked most.

For a race where the player's boat must come forward, option 1 or 2 is the physically consistent
choice. Ease any change in camera rate over several seconds, because it shifts every object's depth at once.
