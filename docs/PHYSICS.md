# Physics model (physics/boat.js + physics/stability.js)
Units SI. rho=1000 kg/m³, nu=1.14e-6 m²/s, g=9.81. Scale lam=50.

## From the object
L,B,H = measured cm/100·lam;  m = massKg·lam³ (Froude scaling)
Cb by shape (0.45 spoon … 0.95 box);  form factor (1+k): 1.1 streamlined … 2.2 bluff
Draft T = min(m/(rho·L·B·Cb), 0.9·H)     // all objects float
Wetted area S = 1.7·L·T + (m/rho)/T
Hull speed vh = sqrt(g·L/(2π))
Gate: valid only if 3 ≤ L/B ≤ 15 and 1 ≤ B/T ≤ 6, else "not boat-shaped"

## Surge
(m + 0.1m)·du/dt = X − R(u)
R(u) = ½·rho·u²·S·[CF·(1+k) + 0.002·exp(4·(u/vh − 1))]
CF = 0.075/(log10(Re) − 2)²,  Re = max(u·L/nu, 1e3)

## Sway + yaw (linear, prime system: Y' = Y/(½·rho·U²·L²), N' = N/(½·rho·U²·L³),
## m' = m/(½·rho·L³), I'z = m'·0.25²)
(m' − Y'vd)·v̇ − Y'rd·ṙ − Y'v·v − (Y'r − m')·r = Y'ext
−N'vd·v̇ + (I'z − N'rd)·ṙ − N'v·v − N'r·r     = N'ext
Clarke derivatives, p = π(T/L)²:
Y'v  = −p(1 + 0.40·Cb·B/T)          Y'r  = −p(−0.5 + 2.2·B/L − 0.080·B/T)
N'v  = −p(0.5 + 2.4·T/L)            N'r  = −p(0.25 + 0.039·B/T − 0.56·B/L)
Y'vd = −p(1 + 0.16·Cb·B/T − 5.1(B/L)²)   Y'rd = −p(0.67·B/L − 0.0033(B/T)²)
N'vd = −p(1.1·B/L − 0.041·B/T)           N'rd = −p(1/12 + 0.017·Cb·B/T − 0.33·B/L)

## Fin (approximate): area A = f·L·T at x = −0.45 (fraction of L, aft)
a = 2π·f·(T/L);  Y'v −= a;  N'v −= a·x;  Y'r −= a·x;  N'r −= a·x²

## Stability test (testStability)
C = Y'v·N'r − N'v·(Y'r − m')  → stable if C > 0
Also eigenvalues of A = −M⁻¹K (M = mass matrix above, K = damping matrix);
stable if all Re(λ) < 0. Dimensional λ = λ'·U/L. Yaw settle ≈ 4/min|Re λ|.
Step response: thrust X = 0.03·m·g on at t=0, 2% side imbalance
N_ext = 0.02·X·B/2, gust at t=3 s. RK4, dt=0.01, 60 s. Surge settled = within
±2% of final. Return series {t,u,r} for the graphs.
Fin search: if unstable, try f = 0.01…0.08 step 0.005, pick the smallest that
makes it stable; none → reject.

## Race (createBoat.step, fixed dt = 1/120 s, RK4)
Crew: bow side, 28 spm, force pulse Fc (half-sine over drive = 35% of cycle).
Judge: pulse Fj = Fc·power, starts at each detected catch.
Timing gap φ = 2π·(t_judge_catch − t_crew_catch)/period
eta = 0.5 + 0.7·(1 − cos φ)/2      // in time ×0.5, opposite ×1.2 (Mismatch theme)
X = eta·(Fc + Fj);  N = (Fj − Fc)·d,  d = B/2 + 1.2 m (oar reach)
Plus Oxford wash and gusts as extra Y/N. Steering assist: if |Fj−Fc| < 10% of Fc,
add a small yaw damping term.
Expected results (check): pen, banana stable bare; spoon, remote, bottle need
a fin; phone, book, mug rejected.

## Note
Clarke formulas are fitted to ships; fin term is approximate. Numbers are
plausible, not exact. Say so if a judge asks.
