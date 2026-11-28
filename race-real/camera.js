// Shared camera and world layout for race-real/. Units: metres and CSS pixels.
//
// Camera after pulfrich_canal/pulfrich_canal.py (the 30° seagull video): focal length 1000 px at 720 px tall
// (65° wide), but raised to 2.1 m (video: 1.45 m) with the horizon 52% down (video: 56%), so it looks down on the
// boat a little more steeply while the far bank stays on the same screen row. Cambridge starts 11.0 m away (Oxford
// rows 16.8 m away), centred and side-on; the player steers it (up to 30° either way), so it comes nearer or goes
// further, but it never slides sideways. The camera travels with Cambridge, so Cambridge holds still on the screen
// plane and everything else streams backward: screen speed = vBankPx * Z_BANK / Z (nearer = faster).
//
// The world is drawn in a "forward = +x" frame. main.js mirrors it when the grey filter is on the left eye, so the
// scenery always streams in the direction that the brain reads as BEHIND the screen.

export const cam = {
  w: 0, h: 0,
  F: 0,          // focal length in px
  HOR: 0,        // horizon y in px
  CAM_H: 2.1,    // camera height above the water (m): a little above the video's 1.45, looking down on the boat
};

// Distances from the camera (m).
export const Z_PLAYER = 11.0, X_PLAYER = 0;     // Cambridge's centre at the start (it steers nearer or further)
export const Z_OXFORD = 16.8;                   // Oxford's line: further out (it can be shoved towards the buoys)
export const Z_BANK = 21;                       // far waterline (towpath edge)
export const Z_PANO = 32;                       // the photo's trees and houses (for their scroll speed)
export const BUOY_LINES = [20.4];               // a line of regatta buoys between the boats and the bank
export const Z_NEAR_LIMIT = 5.6;                // the near blades bump the camera's bank here (nearest / farthest
                                                // boat distance ≈ 2.1, so its size changes about 2× across the river)
export const FAR_GAP = 0.5;                     // the far blades bump the buoys this far in front of them

export function resizeCamera(w, h) {
  cam.w = w; cam.h = h;
  cam.F = (1000 / 720) * h;
  cam.HOR = 0.52 * h;           // tilted down a little more, so the far bank stays on the same row
}

// Screen y of the waterline at distance Z, and px per metre there.
export const yAt = (Z) => cam.HOR + (cam.F * cam.CAM_H) / Z;
export const pxPerM = (Z) => cam.F / Z;
// Distance of the water seen at screen row y (y below the horizon).
export const zAtY = (y) => (cam.F * cam.CAM_H) / (y - cam.HOR);
