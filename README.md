# Pulfrich Arcade
A boat race that looks 3D through one grey lens, because the eye behind the lens sees a few milliseconds late.

## Run
Needs Python 3 and Chrome. Nothing to install or build.

```bash
python3 race-real/server.py
```
Open http://localhost:8000/race-real/ and press **F** for fullscreen. Hold the grey filter over one eye, keep
both eyes open. Stop the server with Ctrl+C.

**Controls:** Space = one stroke (the first stroke starts the race) · E = switch which eye has the lens (before the
start) · H = HUD · D = debug (fps, slow frames) · after the finish: N or Enter = leaderboard, R = race again.
`?drift=-4` in the URL adds a current (-10..10).

**Port 8000 busy:** `python3 race-real/server.py 8010`.

**Leaderboard:** saved on this laptop in `leaderboard/` (git-ignored). Delete the folder to clear it.

## Row with a phone camera
The phone films the rower and sends each stroke to the race over Wi-Fi. Nothing to install on the phone.

1. **Same network.** Put the laptop and phone on one Wi-Fi. If the venue Wi-Fi blocks devices from reaching each
   other (eduroam does), turn on the phone's hotspot and join it from the laptop.
2. **Start the server with `--lan`:**
   - Windows (also when you work in WSL): double-click `race-real\start-phone-camera.cmd`. A server started inside
     WSL can't be reached from the phone.
   - Mac / Linux: `python3 race-real/server.py --lan`
3. **Windows, once per laptop:** open PowerShell as Administrator and run:
   ```powershell
   Get-NetFirewallRule -Direction Inbound -Action Block | Where-Object { ($_ | Get-NetFirewallApplicationFilter).Program -eq 'C:\Program Files\Python313\python.exe' } | Remove-NetFirewallRule
   New-NetFirewallRule -DisplayName 'Pulfrich phone camera' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8443 -Program 'C:\Program Files\Python313\python.exe' -Profile Any
   ```
4. **Pair:** on the laptop open http://localhost:8000/tracker/pair.html and scan the QR code with the phone. At the
   "not private" warning tap **Advanced → Proceed** (Chrome) or **Show Details → visit this website** (Safari).
   Tap **Start camera** and allow it.
5. **Place the phone** side-on to the rower, 2-3 m away, head to hips in view, plugged in. The pair page and the
   race's start card say when the phone is connected and can see the rower. Space keeps working.

**Watch the strokes arriving:** `python race-real/watch.py` (add `--csv` to save them). Use the same Python as the
server.

**No phone:** open http://localhost:8000/tracker/ in a second Chrome window to use the laptop's webcam instead.
