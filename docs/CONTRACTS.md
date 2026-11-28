# Contracts (all parts talk through these, never change without telling the team)
All messages use BroadcastChannel 'pulfrich' (see shared/channel.js).

## Towing tank → race  (also saved to localStorage 'pulfrich-boat-v1')
{type:'boat', label, lengthCm, beamCm, heightCm, massKg,
 scale:50, fin:{areaM2, x}|null,
 derivs:{Yv,Yr,Nv,Nr,Yvd,Yrd,Nvd,Nrd},
 stable:true, topSpeed, surgeSettleS, yawSettleS}

## Camera (object) → towing tank
{type:'object', label, confidence, lengthCm, beamCm, heightCm, massKg}

## Tracker → race
{type:'stroke', t, power}      // at each catch; power ≈ 1.0 is normal
{type:'arm', t, phase0to1}     // about 30 per second, animates the judge's oars

## Physics API (physics/boat.js and physics/stability.js, used by tank AND race)
createBoat(params) → {step(dt, {Fcrew, Fjudge, eta, Next}), state:{x,y,psi,u,v,r}}
testStability(params) → {valid, stable, C, eig, finSize, series:{t,u,r}}

## Fake data until the real parts exist
- Towing tank: dropdown of banana (19×3.5×3.5 cm, 0.12 kg), spoon (17×4×2, 0.04),
  remote (18×5×2.5, 0.15), mug (9×9×10, 0.25). Keep it as a backup later.
- Race: Space = stroke, longer hold = more power. Keep it as a backup later.
- Race: simple built-in boat until physics/boat.js exists.
