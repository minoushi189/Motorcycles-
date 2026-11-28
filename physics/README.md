# physics/ (Person B, branch `physics`)
Shared boat physics used by both the towing tank (towtank/) and the race (race3d/).
API and messages: see docs/CONTRACTS.md. Plan: docs/PLAN-v2.md.

- `boat.js`: `createBoat(params) → {step(dt, {Fcrew, Fjudge, eta, Next}), state:{x,y,psi,u,v,r}}`
  (surge-sway-yaw, RK4 at 1/120 s, ITTC 1957 drag, Clarke derivatives, optional fin).
- `stability.js`: `testStability(params) → {valid, stable, C, eig, finSize, series:{t,u,r}}`
  (eigenvalue check, step response, smallest-fin search, reject if L/B < 3 or B/T > 6).
