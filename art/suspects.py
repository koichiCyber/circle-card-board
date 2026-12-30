"""Builds suspects s1-s5 and renders their card portraits. (s0 is lady_evelyn.py.)

  blender --background --python art/suspects.py -- s1 [out.webp|out.png] [--view front|card] [--draft] [--save]
"""
import os, sys, math, random
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.dont_write_bytecode = True
from bust import *

ARGS = sys.argv[sys.argv.index('--') + 1:]
WHO = ARGS[0]
OUT = os.path.abspath(ARGS[1] if len(ARGS) > 1 and not ARGS[1].startswith('--') else os.path.join(HERE, '..', 'public', 'cards', WHO + '.webp'))
random.seed(7)
SHORT = [(0, .74), (.6, .72), (.9, .56), (1.08, .15), (1.22, -.22), (1.42, -.24), (1.52, .16), (1.78, .16), (1.95, -.25), (2.4, -.50), (PI, -.56)]

def graves():
    """Inspector Graves: bowler, monocle, heavy grey moustache, tweed."""
    tweed = material('Tweed', '#4a4238', .9, sheen=.4, weave=('#7d6f58', 42)); dark = material('Felt', '#15161b', .55, sheen=.5)
    hair = material('Hair', '#5d5a58', .45, coat=.15); tie = material('Tie', '#5a1a20', .4, sheen=.5)
    b = Body('#e6b79b', neck=1.30, broad=1.06)
    b.shell(WHITE); b.collar(WHITE); b.tie(tie)
    b.coat(material('Vest', '#2e2a28', .8, sheen=.3), off=.075, top=-2.0, v_top=.30, v_bot=.02, v_z=-2.6, name='Vest', thick=.02)
    b.coat(tweed, off=.13, v_top=.40, v_bot=.10, v_z=-2.95, pad=.05); b.lapels(tweed)
    body = set(scene.objects)
    h = Head(skin='#e6b79b', jaw=.30, chin=1.3, nose=1.25, nose_w=1.22, hook=.5, brow=1.7, folds=1, lines=.9, lips=.55, smile=-.025, mouth=.23,
             blush_amt=.45, open=.058, lower=.066, tilt=-.012, iris=('#2a3630', '#7f9a8c'), brow_mat=hair, brow_r=.015, brow_h=.27, brow_arch=.03, brow_slope=.05)
    h.build(); h.cap(SHORT, hair, .035); h.locks_down(SHORT, hair)
    h.moustache(hair, [(-.035, -.40), (.16, -.43), (.31, -.50), (.42, -.47), (.48, -.38)], n=20, r=.023, spread=.050, bulge=.075)
    H = Hat(tilt=-.03, lift=.02)
    H.shell([(.001, 1.50), (.30, 1.49), (.62, 1.40), (.86, 1.17), (.985, .85), (1.0, .56)], dark)
    def curl(v, r, t): v.z += .11 * sm(1.0, 1.36, r) * math.sin(t) ** 2; return v
    H.shell([(.99, .56), (1.12, .525), (1.27, .53), (1.35, .57), (1.355, .62)], dark, curl)
    H.band(.56, .72, 1.02, material('Ribbon', '#08080b', .25, sheen=.3))
    e = h.eye_pos[1]; c = Vector((e.x, e.y - h.eye - .125, e.z + .005))
    ring('Monocle', c, .195, .019, GOLD); ball('MonLoop', c + Vector((.205, 0, -.03)), .024, GOLD)
    p0 = c + Vector((.215, 0, -.04))
    tube('MonChain', [p0.lerp(Vector((.70, -.42, -1.55)), k / 30) + Vector((.05 * math.sin(PI * k / 30), .16 * math.sin(PI * k / 30) * -.4, -.12 * math.sin(PI * k / 30))) for k in range(31)], .009, GOLD)
    return body, dict(yaw=-14, roll=2, pitch=-3)

def montgomery():
    """Dr. Montgomery: swept silver hair, round spectacles, trimmed beard, white coat, stethoscope."""
    silver = material('Silver', '#c9cbd0', .38, coat=.2, sheen=.2); coat = material('LabCoat', '#dcdfe2', .75, sheen=.3)
    b = Body('#eec3a9', neck=1.18, broad=1.0)
    b.shell(material('Shirt', '#8fa9c4', .7, sheen=.3)); b.collar(material('ShirtC', '#9db5ce', .7, sheen=.3))
    bow = material('Bow', '#1f2a4d', .4, sheen=.6)
    for sx in (-1, 1):
        rows = []
        for i in range(17):
            u = i / 16; hh = .045 + .085 * sm(0, .8, u)
            rows.append([b.at(sx * .27 * u, -1.95 + hh * q / 4, .10 + .035 * (1 - (q / 4) ** 2) + .012 * math.cos(q * 2.4)) for q in range(-4, 5)])
        grid('Bow', rows, bow, thick=.05, subsurf=1)
    ball('BowKnot', b.at(0, -1.95, .14), .062, bow, (.9, .7, 1.1))
    b.buttons(PEARL, (-2.20, -2.38, -2.56))
    b.coat(coat, off=.12, v_top=.40, v_bot=.14, v_z=-3.1); b.lapels(coat, wmax=.36)
    rub = material('Rubber', '#15181c', .35, coat=.4)
    for sx in (-1, 1):
        tube('Steth', [b.at(sx * (.42 + .10 * math.sin(PI * k / 30) - .16 * (k / 30)), -1.80 - .95 * k / 30, .235) for k in range(31)], .034, rub)
    tube('StethBack', [b.pt(-1.80 + .10 * math.sin(PI * k / 40), .92 + (2 * PI - 1.84) * k / 40, .22) for k in range(41)], .034, rub)
    body = set(scene.objects)
    h = Head(skin='#eec3a9', jaw=.10, chin=.9, nose=1.12, nose_w=1.08, brow=1.15, folds=1.1, lines=1.1, lips=.6, smile=.025, mouth=.22, hollow=1.5,
             open=.070, lower=.074, tilt=-.02, iris=('#2f3b4a', '#8fb0c4'), brow_mat=silver, brow_r=.013, brow_h=.325, brow_arch=.05, brow_slope=.02, gaze=(-.13, -.03))
    h.build()
    line = [(0, .80), (.3, .80), (.55, .78), (.75, .66), (.95, .46), (1.1, .15), (1.22, -.25), (1.42, -.25), (1.52, .16), (1.78, .16), (1.95, -.25), (2.4, -.50), (PI, -.56)]
    h.cap(line, silver, .03); h.locks_down(line, silver, off=.07, n=230, r=.020)
    L_ = []
    for i in range(110):                                    # combed back over the top
        t = -1.25 + 2.5 * (i + .5) / 110; z0 = curve(line, abs(t)); p = h.pt(z0, t, .0, relief=False); pts = []
        for k in range(17):
            u = k / 16; a = u * 2.35                        # arc over the skull
            R = 1.03 + .13 * math.sin(PI * min(1, u * 1.15 + .02)) ** .7 + random.uniform(-.006, .006)
            x = p.x * (1 - .10 * u); lim = math.sqrt(max(.05, 1 - (x / .84) ** 2))
            y0 = math.acos(max(-1, min(1, -p.y / (.90 * lim)))) if abs(p.y) < .90 * lim else 0
            y = -.90 * lim * math.cos(y0 + (PI - y0 - .35) * u) + .06 * u; z = 1.16 * lim * math.sin(y0 + (PI - y0 - .35) * u)
            q = Vector((x, y, max(z, z0 if u < .15 else -9))) * R
            pts.append(p.lerp(q, sm(0, .22, u)))
        L_.append(pts)
    tubes('Swept', L_, .032, silver, LOCK)
    def region(x, z, t):
        ax = abs(x)
        if ax < .235 and -.70 < z < -.44: return 0
        jaw = sm(-.56, -.70, z) * sm(1.45, 1.25, abs(t)); side = sm(.95, 1.10, abs(t)) * sm(1.42, 1.32, abs(t)) * sm(.0, -.1, z)
        return max(jaw, side)
    h.beard(silver, region, n=1700, r=.014, length=.095, out=.05)
    h.moustache(silver, [(-.03, -.41), (.12, -.44), (.22, -.51), (.29, -.62), (.31, -.74)], n=16, r=.018, spread=.034, bulge=.045)
    fr = material('Frames', '#b88a3c', .25, metal=1); y = min(e.y for e in h.eye_pos.values()) - h.eye - .13
    for sx in (-1, 1):
        ring('Lens', (sx * .315, y, .045), .200, .017, fr)
        tube('Temple', [Vector((sx * (.515 + .30 * sm(0, .5, k / 12)), y + (.12 - y) * k / 12, .07)) for k in range(13)], .013, fr)
    tube('Bridge', [Vector((-.118 + .236 * k / 10, y - .015, .06 + .045 * math.sin(PI * k / 10))) for k in range(11)], .015, fr)
    return body, dict(yaw=12, roll=-3, pitch=2)

def miller():
    """Detective Miller: fedora pulled low, stubble, trench coat with the collar up, loose tie."""
    trench = material('Trench', '#a87f4f', .8, sheen=.3, weave=('#98713f', 60)); felt = material('Fedora', '#4a2f1f', .75, sheen=.2)
    hair = material('Hair', '#2b1a12', .4, coat=.2); tie = material('Tie', '#23303f', .45, sheen=.5)
    b = Body('#e3b18f', neck=1.24, broad=1.04)
    b.shell(WHITE); b.collar(WHITE, gap=.34, top=-1.56, spread=.13, point=.17); b.tie(tie, z0=-1.93, skew=.02, w=(.10, .21))
    b.coat(trench, off=.13, v_top=.52, v_bot=.10, v_z=-3.0, pad=.04); b.lapels(trench, wmax=.44, notch=-2.22, wtop=.30)
    rows = []                                               # turned-up collar
    for j in range(121):
        t = .74 + (2 * PI - 1.48) * j / 120; fr = max(0, math.cos(t)); row = []
        for k in range(13):
            u = k / 12; p = b.pt(-1.86 + .02 * fr, t, .16 + .10 * u + .16 * fr * u); p.z += (.50 - .10 * fr) * u; row.append(p)
        rows.append(row)
    grid('UpCollar', rows, trench, thick=.05, subsurf=1)
    body = set(scene.objects)
    h = Head(skin='#e3b18f', jaw=.26, chin=1.25, nose=1.12, nose_w=1.05, hook=.3, brow=1.55, folds=.75, lines=.5, lips=.65, smile=.012, mouth=.24, hollow=1.6,
             stubble='#5b4639', open=.046, lower=.070, tilt=-.008, iris=('#2b1a0e', '#8a5a30'), brow_mat=hair, brow_r=.014, brow_h=.27, brow_arch=.025, brow_slope=.03, brow_raise=.03)
    h.build(); h.cap(SHORT, hair, .03); h.locks_down(SHORT, hair)
    H = Hat(tilt=.07, roll=.07, lift=.0)
    def crown(v, r, t):
        k = sm(.95, .55, r)
        v.z -= .17 * g(v.x, .17) * k * (1 - .35 * sm(.2, .8, v.y))        # centre crease
        fr = max(0, math.cos(t)); v.x *= 1 - .20 * fr ** 1.2 * sm(.75, 1.2, v.z)   # front pinch
        v.z += .07 * fr * sm(.75, 1.2, v.z); return v
    H.shell([(.001, 1.36), (.40, 1.37), (.70, 1.33), (.86, 1.20), (.95, .90), (1.0, .56)], felt, crown)
    def brim(v, r, t):
        k = sm(1.0, 1.55, r); v.z += k * (.10 * math.sin(t) ** 2 + .10 * max(0, -math.cos(t)) - .13 * max(0, math.cos(t))); return v
    H.shell([(.99, .56), (1.14, .535), (1.34, .53), (1.52, .53)], felt, brim, thick=.028)
    H.band(.56, .76, 1.02, material('Ribbon', '#15100e', .3, sheen=.4))
    return body, dict(yaw=-16, roll=5, pitch=-1)

def vance():
    """Baroness Vance: finger-waved bob, crimson hat with gold feathers, emerald wrap with a fur collar."""
    hair = material('Hair', '#15131d', .28, coat=.4); red = material('HatRed', '#a3141f', .5, sheen=.9); em = material('Emerald', '#0b6b4c', .35, sheen=.8)
    gem = material('EmGem', '#0a8f55', .05, coat=1); fur = material('Fur', '#2a211f', .75, sheen=.5); tip = material('FurTip', '#6f5a4c', .75, sheen=.5)
    b = Body('#f3d3bf', neck=.98, broad=.97)
    b.coat(em, off=.10, top=-2.12, v_top=.52, v_bot=.06, v_z=-2.9)
    for m_, n, L0 in ((fur, 6500, .19), (tip, 2200, .21)):
        L_ = []
        for i in range(n):
            t = random.uniform(.42, 2 * PI - .42); a = random.uniform(-.7, PI + .3); fr = max(0, math.cos(t))
            c = b.pt(-2.10 - .42 * fr ** 2, t, .12); o = Vector((c.x, c.y - .1, 0)).normalized()
            d = o * math.cos(a) + Vector((0, 0, 1)) * math.sin(a); L = L0 * random.uniform(.7, 1.15)
            j = Vector([random.uniform(-.35, .35) for _ in range(3)]); p = c + d * .16
            L_.append([p, p + (d + j * .5) * L * .5, p + (d * .8 + j + Vector((0, 0, -.45))) * L])
        tubes('Fur', L_, .0095, m_, lambda t: 1.1 - .95 * t)
    for z, r in ((-1.60, .040), (-1.68, .040)):
        for j in range(44): ball('Choker', b.pt(z, 2 * PI * j / 44, .03), r * .95, PEARL, seg=12)
    p = b.pt(-1.73, 0, .075); ball('ChokerGem', p, .075, gem, (.9, .5, 1.2)); ring('ChokerSet', p, .080, .014, GOLD, (.95, 1.25, 1))
    body = set(scene.objects)
    h = Head(skin='#f3d3bf', lip='#8c1020', lip_amt=.95, blush_amt=.40, jaw=.02, chin=.9, nose=.98, nose_w=.92, hook=.35, folds=.25, smile=.018, mouth=.225, hollow=1.6,
             makeup=True, eye=.208, open=.060, lower=.078, tilt=.032, gaze=(-.13, -.03), iris=('#173a2a', '#58a878'), brow_mat=hair, brow_h=.345, brow_arch=.10, brow_raise=.035)
    h.build()
    bob = [(0, .70), (.3, .62), (.6, .40), (.85, .10), (1.0, -.25), (1.1, -.55), (1.35, -.62), (PI, -.66)]
    wv = lambda z, t: .045 * abs(math.sin(z * 7.5 + 1.1 * math.sin(t * 1.5))) + .05 * sm(-.1, -.45, z)
    h.cap(bob, hair, .10, wv)
    L_ = []
    for i in range(170):
        t = .55 + (2 * PI - 1.1) * i / 169; tt = abs(((t + PI) % (2 * PI)) - PI); z0 = curve(bob, tt); sg = math.copysign(1, PI - t)
        L_.append([h.pt(.80 + (z0 - .80) * k / 26, t + sg * .055 * math.sin((.80 + (z0 - .80) * k / 26) * 7.5), .105 + wv(.80 + (z0 - .80) * k / 26, tt), relief=False) for k in range(27)])
    tubes('Waves', L_, .021, hair, lambda t: 1 - .3 * t)
    for sx in (-1, 1):                                      # kiss curls and earrings
        c = h.on(sx * .60, -.16, .06)
        tube('KissCurl', [c + Vector((sx * (.02 + (.12 - .10 * k / 40) * math.cos(k / 40 * 7 + .5)), -.03, (.12 - .10 * k / 40) * math.sin(k / 40 * 7 + .5))) for k in range(41)], .028, hair, lambda t: 1 - .5 * t)
        ball('Stud', (sx * .80, -.24, -.60), .040, GOLD); ball('Drop', (sx * .80, -.24, -.74), .068, PEARL, (.9, .9, 1.3))
    ball('BeautyMark', h.on(-.27, -.38, .002), .016, LASH, (1, .5, 1), 12)
    H = Hat(tilt=-.10, roll=.20, lift=.10)
    H.shell([(.001, 1.27), (.35, 1.26), (.70, 1.17), (.94, .95), (1.03, .70), (1.05, .56)], red)
    H.shell([(1.03, .60), (1.15, .56), (1.26, .60), (1.30, .68)], red, lambda v, r, t: v)
    H.band(.62, .76, 1.075, material('HatBand', '#3a060c', .3, sheen=.6))
    q0 = H.p(1.10, .74, .75); ball('Brooch', q0, .085, gem, (1, .6, 1.1)); ring('BroochSet', q0 + Vector((0, -.01, 0)), .092, .016, GOLD)
    fm = material('Feather', '#d9a441', .4, sheen=.8); fm2 = material('Feather2', '#8c0f1a', .5, sheen=.8)
    for a, L, m_ in ((.05, .92, fm), (.30, .80, fm2), (-.30, .74, fm)):
        q = []
        for k in range(41):
            u = k / 40; q.append(q0 + Vector((L * (.62 * u + .22 * u * u) * math.cos(a * .6), .75 * u * L * .6, L * (.52 * math.sin(u * 2.4) * (1 + a) - .12 * u))))
        tube('Quill', q, .013, GOLD, lambda t: 1 - .7 * t); L_ = []
        for k in range(2, 40):
            d = (q[k + 1] - q[k]).normalized(); sd = d.cross(Vector((.2, -1, .1))).normalized(); wd = .17 * math.sin(PI * min(1, k / 40 * .9 + .1)) ** .7
            for sg in (-1, 1):
                for e in (0, .5):
                    p = q[k].lerp(q[k + 1], e); L_.append([p, p + (sd * sg * .6 + d * .5) * wd * .6, p + (sd * sg + d * 1.0) * wd + Vector((0, 0, -.03))])
        tubes('Barbs', L_, .010, m_, lambda t: 1.1 - .8 * t)
    return body, dict(yaw=13, roll=-4, pitch=3)

def callahan():
    """Sheriff Callahan: stetson, horseshoe moustache, sunburnt, red bandana, gold stars."""
    felt = material('Stetson', '#8a6238', .75, sheen=.6); hair = material('Hair', '#6b4022', .42, coat=.15)
    leather = material('Leather', '#5b3015', .45, coat=.15, weave=('#49250f', 14)); denim = material('Shirt', '#b9a27c', .8, sheen=.3, weave=('#a78f68', 70))
    b = Body('#d3946c', neck=1.34, broad=1.10)
    b.shell(denim, off=.05)
    b.buttons(PEARL, (-2.25, -2.42, -2.59), off=.075)
    b.coat(leather, off=.13, v_top=.52, v_bot=.16, v_z=-3.2, top=-1.92, pad=.04)
    ban = material('Bandana', '#a5191d', .75, sheen=.5); rows = []
    for i in range(25):
        u = i / 24; z = -1.70 - .60 * u; hw = .50 * (1 - u) ** .75 + .012
        rows.append([b.at(hw * q / 10, z + .07 * (abs(q) / 10) ** 2, .15 + .035 * math.sin(q * 1.35 + u * 3) * (1 - u) + .06 * (1 - u)) for q in range(-10, 11)])
    grid('Bandana', rows, ban, thick=.022, subsurf=1)
    for k in range(3):
        tube('BandRoll', [b.pt(-1.64 - .075 * k + .02 * math.sin(j / 60 * 2 * PI * 5 + k), 2 * PI * j / 60, .10 + .022 * k) for j in range(60)], .058, ban, cyclic=True)
    q = b.at(.74, -2.17, .19); star('Badge', q, .150, GOLD, (.25, -1, .45))
    body = set(scene.objects)
    h = Head(skin='#d3946c', lip='#a85c48', jaw=.36, chin=1.35, nose=1.15, nose_w=1.18, brow=1.6, folds=.9, lines=.8, lips=.6, smile=.02, mouth=.24, blush='#c4583f', blush_amt=.5,
             stubble='#7a4a30', open=.050, lower=.060, tilt=-.012, iris=('#1d3850', '#6fa3c8'), brow_mat=hair, brow_r=.015, brow_h=.275, brow_arch=.03, brow_slope=.075, gaze=(-.12, -.03))
    h.build(); h.cap(SHORT, hair, .035); h.locks_down(SHORT, hair)
    h.moustache(hair, [(-.035, -.40), (.15, -.42), (.28, -.50), (.345, -.66), (.35, -.88)], n=24, r=.023, spread=.050, bulge=.065)
    H = Hat(tilt=-.06, roll=-.04, lift=.02)
    def crown(v, r, t):
        k = sm(.98, .5, r); v.z -= .20 * g(v.x, .15) * k
        fr = max(0, math.cos(t)); v.x *= 1 - .22 * fr ** 1.5 * sm(.8, 1.3, v.z)
        v.z += .06 * abs(math.cos(t)) * k; return v
    H.shell([(.001, 1.53), (.42, 1.54), (.72, 1.49), (.88, 1.32), (.96, .95), (1.0, .56)], felt, crown)
    def brim(v, r, t):
        k = sm(1.05, 1.80, r); v.z += k * (.42 * abs(math.sin(t)) ** 2.4 - .10 * math.cos(t) ** 2); v.x *= 1 - .10 * k * abs(math.sin(t)); return v
    H.shell([(.99, .56), (1.16, .53), (1.45, .52), (1.80, .54)], felt, brim, thick=.030, n=10)
    H.band(.56, .70, 1.02, leather)
    star('HatStar', H.p(1.0, .86, 0) + Vector((0, -.045, 0)), .125, GOLD, (0, -1, .15))
    return body, dict(yaw=11, roll=-4, pitch=-2)

body, pose = {'s1': graves, 's2': montgomery, 's3': miller, 's4': vance, 's5': callahan}[WHO]()
stage(body, OUT, 'front' if 'front' in ARGS else 'card', '--draft' in ARGS,
      save=os.path.join(HERE, WHO + '.blend') if '--save' in ARGS else None, **pose)
