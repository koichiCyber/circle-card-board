"""Builds the six investigators who sit at the table (i0-i5). The suspects are only on the cards.

  blender --background --python art/investigators.py -- i0 out.png [--view front|card] [--draft] [--save]
"""
import os, sys, math, random
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.dont_write_bytecode = True
from bust import *

ARGS = sys.argv[sys.argv.index('--') + 1:]
WHO, OUT = ARGS[0], os.path.abspath(ARGS[1])
random.seed(11)
SHORT = [(0, .74), (.6, .72), (.9, .56), (1.08, .15), (1.22, -.22), (1.42, -.24), (1.52, .16), (1.78, .16), (1.95, -.25), (2.4, -.50), (PI, -.56)]
BOB = [(0, .66), (.3, .60), (.6, .42), (.85, .12), (1.0, -.25), (1.1, -.55), (1.35, -.64), (PI, -.70)]

def spectacles(h, mat, r=.200, bridge=.06, temples=True, z=.045):
    y = min(e.y for e in h.eye_pos.values()) - h.eye - .13
    for sx in (-1, 1):
        ring('Lens', (sx * .315, y, z), r, .018, mat)
        if temples: tube('Temple', [Vector((sx * (.515 + .30 * sm(0, .5, k / 12)), y + (.12 - y) * k / 12, z + .025)) for k in range(13)], .014, mat)
    e = .315 - r
    tube('Bridge', [Vector((-e + 2 * e * k / 10, y - .015, z + bridge * math.sin(PI * k / 10))) for k in range(11)], .016, mat)
    return y

def stand_collar(b, mat, z0=-1.90, height=.30, off=.075, gap=.03, name='Collar'):
    return grid(name, [[b.pt(z0 + height * k / 6, gap + (2 * PI - 2 * gap) * j / 100, off + .01 * k / 6) for j in range(101)] for k in range(7)], mat, thick=.035, subsurf=1)

def apron(b, mat, top=-2.30, half=.62, off=.17):
    """Bib over the chest with two straps over the shoulders."""
    grid('Apron', [[b.at(half * (1 + .55 * i / 24) * q / 14, top - (3.4 + top) * i / 24, off) for q in range(-14, 15)] for i in range(25)], mat, thick=.025)
    for sx in (-1, 1):
        tube('Strap', [b.at(sx * (half - .06 - .14 * k / 12), top - .02 + (-1.82 - top) * k / 12, off + .01) for k in range(13)], .045, mat)

def bow_tie(b, mat, z=-1.86, off=.12):
    for sx in (-1, 1):
        grid('Bow', [[b.at(sx * .25 * i / 12, z + (.045 + .075 * sm(0, .8, i / 12)) * q / 4, off + .035 * (1 - (q / 4) ** 2)) for q in range(-4, 5)] for i in range(13)], mat, thick=.05, subsurf=1)
    ball('BowKnot', b.at(0, z, off + .04), .060, mat, (.9, .7, 1.1))

def constable():
    """Constable Briggs: tall custodian helmet, navy tunic, ginger hair, keen young face."""
    navy = material('Tunic', '#2b3d66', .8, sheen=.35); helm = material('Helmet', '#1c2440', .7, sheen=.4)
    hair = material('Hair', '#a4512a', .45, coat=.15); strap = material('StrapL', '#0e0f14', .4)
    b = Body('#f2c6ab', neck=1.16, broad=1.04)
    b.coat(navy, off=.13, v_top=.02, v_bot=.012, v_z=-3.2, pad=.05); stand_collar(b, navy, off=.095)
    b.buttons(STEEL, (-2.02, -2.24, -2.46, -2.68, -2.90, -3.12), off=.165, r=.050)
    for sx in (-1, 1):
        for k in range(2): b.buttons(STEEL, (-1.76,), x=sx * (.13 + .08 * k), off=.135, r=.022)
        tube('Epaulette', [b.at(sx * (.55 + .62 * k / 10), -1.90 - .20 * (k / 10) ** 2 - .02, .22) for k in range(11)], .045, helm)
    tube('WhistleChain', [b.at(.02 + .40 * k / 24, -2.24 - .16 * math.sin(PI * k / 24), .185) for k in range(25)], .017, STEEL)
    body = set(scene.objects)
    h = Head(skin='#f2c6ab', jaw=.20, chin=1.15, nose=1.0, nose_w=1.05, brow=1.15, folds=.2, lips=.7, smile=.03, mouth=.235, blush='#e07a62', blush_amt=.6,
             open=.076, lower=.076, iris=('#1f4030', '#6fae7e'), brow_mat=hair, brow_r=.014, brow_h=.315, brow_arch=.05)
    h.build(); h.cap(SHORT, hair, .03); h.locks_down(SHORT, hair)
    H = Hat(tilt=-.02, lift=-.02)
    H.shell([(.001, 1.98), (.24, 1.96), (.55, 1.84), (.82, 1.50), (.97, 1.02), (1.03, .62), (1.03, .55)], helm)
    def brim(v, r, t): v.z -= sm(1.0, 1.28, r) * (.10 * max(0, math.cos(t)) + .13 * max(0, -math.cos(t))); return v
    H.shell([(1.02, .57), (1.12, .53), (1.24, .49), (1.28, .47)], helm, brim, thick=.03)
    H.band(.58, .68, 1.055, strap)
    ball('HelmKnob', H.p(0, 2.00, 0), .085, STEEL); ring('HelmRose', H.p(0, 1.965, 0), .10, .022, STEEL, rot=(0, 0, 0))
    q = H.p(.965, 1.06, 0) + Vector((0, -.05, 0)); star('HatStar', q, .23, STEEL, (0, -1, .28), thick=.05)
    ball('HatBoss', q + Vector((0, -.05, 0)), .085, GOLD, (1, .5, 1))
    for sx in (-1, 1):
        tube('ChinStrap', [h.pt(.56 - 1.60 * u, sx * 1.36 * (1 - u ** 3.2), .022, relief=u < .5) + Vector((0, -.02 * u, 0)) for u in (k / 30 for k in range(31))], .026, strap)
    return body

def journalist():
    """Miss Harlow: mustard cloche with a press card, copper bob, round glasses, green tie."""
    mustard = material('HatFelt', '#c98a1e', .7, sheen=.6); hair = material('Hair', '#9c3f1c', .35, coat=.3)
    check = material('Jacket', '#8a5a35', .85, sheen=.3, weave=('#b98a55', 26)); green = material('Tie', '#1f6b4a', .45, sheen=.5)
    b = Body('#f5cfb8', neck=.98, broad=.95)
    b.shell(WHITE); b.collar(WHITE, point=.16); b.tie(green, w=(.06, .13))
    b.coat(check, off=.12, v_top=.42, v_bot=.08, v_z=-2.9); b.lapels(check, wmax=.34)
    body = set(scene.objects)
    h = Head(skin='#f5cfb8', lip='#b8382f', lip_amt=.85, blush_amt=.45, jaw=.02, chin=.9, nose=.86, nose_w=.95, smile=.045, mouth=.235, hollow=.8,
             makeup=True, eye=.210, open=.082, lower=.082, tilt=.02, iris=('#3a2a12', '#a87a3a'), brow_mat=hair, brow_h=.36, brow_arch=.06, brow_raise=.03)
    h.build(); h.cap(BOB, hair, .11, lambda z, t: .05 * sm(-.1, -.5, z))
    L_ = []
    for i in range(170):
        t = .60 + (2 * PI - 1.2) * i / 169; tt = abs(((t + PI) % (2 * PI)) - PI); z0 = curve(BOB, tt); sg = math.copysign(1, PI - t)
        L_.append([h.pt(.80 + (z0 - .80) * k / 14, t - sg * .16 * (k / 14) ** 3, .115 + .05 * sm(-.1, -.5, .80 + (z0 - .80) * k / 14), relief=False) for k in range(15)])
    tubes('Waves', L_, .024, hair, lambda t: 1.05 - .4 * t)
    for i in range(26):
        x = .06 + .62 * random.random(); s_ = random.choice((-1, 1))
        ball('Freckle', h.on(s_ * x * .8, -.10 - .16 * random.random(), .001), .010, material('Fr', '#c9835f', .6) if i == 0 else bpy.data.materials['Fr'], (1, .4, 1), 8)
    spectacles(h, material('Tortoise', '#4a2411', .25, coat=.6), r=.215)
    H = Hat(tilt=-.13, roll=-.07, lift=.05)
    def crown(v, r, t):
        k = sm(.95, .55, r); v.z -= .15 * g(v.x, .16) * k; fr = max(0, math.cos(t))
        v.x *= 1 - .17 * fr ** 1.2 * sm(.75, 1.2, v.z); v.z += .05 * fr * sm(.75, 1.2, v.z); return v
    H.shell([(.001, 1.38), (.40, 1.39), (.72, 1.34), (.90, 1.18), (1.02, .88), (1.08, .56)], mustard, crown)
    def brim(v, r, t): v.z += sm(1.08, 1.50, r) * (.13 * math.sin(t) ** 2 + .16 * max(0, -math.cos(t)) - .05 * max(0, math.cos(t))); return v
    H.shell([(1.07, .56), (1.20, .535), (1.36, .53), (1.48, .53)], mustard, brim, thick=.028)
    H.band(.56, .78, 1.10, material('Ribbon', '#3a1d14', .6, sheen=.3))
    q = H.p(1.06, .86, .55); n = Vector((.52, -.84, .12)).normalized(); rot = Vector((0, -1, 0)).rotation_difference(n).to_euler()
    card = mesh_obj('PressCard', [(-.25, 0, -.14), (.25, 0, -.14), (.25, 0, .14), (-.25, 0, .14)], [(0, 1, 2, 3)], WHITE, .02); card.location = q + n * .06; card.rotation_euler = rot
    bpy.ops.object.text_add(); t = bpy.context.object; t.data.body = 'PRESS'; t.data.size = .165; t.data.align_x = 'CENTER'; t.data.align_y = 'CENTER'; t.data.extrude = .004; t.data.resolution_u = 2
    bpy.ops.object.convert(target='MESH'); t = bpy.context.object; t.name = 'PressText'; t.data.materials.clear(); t.data.materials.append(LASH)
    t.rotation_euler = (rot.to_matrix() @ Matrix.Rotation(PI / 2, 3, 'X')).to_euler(); t.location = q + n * .082
    tube('Pencil', [Vector((-.90, -.42 + .62 * k / 6, -.02 + .20 * k / 6)) for k in range(7)], .030, material('PencilY', '#e0a92a', .4))
    return body

def coroner():
    """Dr. Crane: bald and gaunt, head mirror, pince-nez, thin moustache, oxblood rubber apron."""
    rub = material('Apron', '#6b2a2a', .38, coat=.4); shirt = material('Shirt', '#b9c4c9', .75, sheen=.3); black = material('BlackHair', '#1d1b20', .4, coat=.2)
    b = Body('#dfc3ae', neck=1.0, broad=.94)
    b.shell(shirt, off=.06); b.collar(WHITE); bow_tie(b, material('BowBlack', '#15151b', .4, sheen=.5)); apron(b, rub, top=-2.22)
    body = set(scene.objects)
    h = Head(skin='#dfc3ae', lip='#9a6a5e', blush_amt=.12, jaw=.04, chin=1.05, chin_len=.86, nose=1.28, nose_w=.92, hook=.8, brow=1.5, folds=1.0, lines=1.1, lips=.4, smile=-.012, mouth=.21,
             hollow=2.6, open=.056, lower=.072, tilt=-.02, iris=('#2a3440', '#9ab4c0'), brow_mat=black, brow_r=.012, brow_h=.30, brow_arch=.075, brow_slope=.02)
    h.build(); h_top = ball('Crown', (0, .035, .55), 1, material('CrownSkin', '#dfc3ae', .45, sss=.18), (.722, .792, .588), 48); L_ = []
    for i in range(230):                                    # a fringe round the back and sides only
        t = 1.22 + (2 * PI - 2.44) * (i + random.random()) / 230; tt = abs(((t + PI) % (2 * PI)) - PI)
        z1 = .42 - .12 * sm(1.7, 1.25, tt); z0 = min(z1 - .12, curve(SHORT, tt)); sg = math.copysign(1, PI - t)
        L_.append([h.pt(z1 + (z0 - z1) * k / 8, t + sg * .16 * k / 8, .012 + .055 * math.sin(PI * min(1, .1 + k / 9)), relief=False) for k in range(9)])
    tubes('ShortHair', L_, .021, black, LOCK)
    h.moustache(black, [(-.02, -.43), (.10, -.44), (.20, -.47), (.27, -.52)], n=8, r=.013, spread=.022, bulge=.02)
    y = spectacles(h, STEEL, r=.172, temples=False, z=.02)
    tube('MonChain', [Vector((.49, y, .0)).lerp(Vector((.86, -.10, -.30)), k / 20) + Vector((0, -.05 * math.sin(PI * k / 20), -.30 * math.sin(PI * k / 20))) for k in range(21)], .009, STEEL)
    H = Hat(tilt=-.10); H.band(.52, .64, .985, material('Strap', '#241a16', .5))
    q = H.p(1.0, .66, .32); n = Vector((.28, -1, .22)).normalized(); r_ = Vector((0, 0, 1)).rotation_difference(n).to_euler()
    m = ball('Mirror', q + n * .08, .235, STEEL, (1, 1, .16)); m.rotation_euler = r_
    ring('MirrorRim', q + n * .09, .235, .022, material('MirrorEdge', '#2b2d33', .3, metal=1), rot=r_); m = ball('MirrorHole', q + n * .115, .042, LASH, (1, 1, .3), 12); m.rotation_euler = r_
    return body

def lawyer():
    """Mr. Adeyemi: barrister's horsehair wig, white bands, black robe, short grey beard."""
    robe = material('Robe', '#2d2b38', .7, sheen=.6); wig = material('WigHair', '#d9d2c0', .75, sheen=.3); grey = material('GreyHair', '#8b8480', .6)
    b = Body('#7a4a30', neck=1.24, broad=1.08)
    b.shell(WHITE); stand_collar(b, WHITE, z0=-1.86, height=.30, off=.05, gap=.10)
    b.coat(material('Vest', '#1b1a22', .8, sheen=.3), off=.075, top=-2.05, v_top=.24, v_bot=.02, v_z=-2.6, name='Vest', thick=.02)
    b.coat(robe, off=.15, v_top=.40, v_bot=.24, v_z=-3.2, pad=.08); b.lapels(robe, wmax=.30, notch=-1.9, bottom=-3.3)
    for sx in (-1, 1):                                      # the two white bands
        grid('Bands', [[b.at(sx * (.10 + .055 * i / 12) + (.055 + .035 * i / 12) * q / 4, -1.80 - .56 * i / 12, .125 + .01 * (1 - (q / 4) ** 2)) for q in range(-4, 5)] for i in range(13)], WHITE, thick=.02)
    body = set(scene.objects)
    h = Head(skin='#7a4a30', lip='#7c4038', lip_amt=.55, blush='#8f4a36', blush_amt=.25, jaw=.24, chin=1.2, nose=1.08, nose_w=1.32, brow=1.35, folds=.9, lines=.7, lips=1.15, smile=.02, mouth=.25,
             open=.062, lower=.070, iris=('#1c0f08', '#5a3318'), brow_mat=grey, brow_r=.015, brow_h=.30, brow_arch=.045)
    h.build()
    def region(x, z, t):
        if abs(x) < .24 and -.72 < z < -.44: return 0
        return max(sm(-.62, -.74, z) * sm(1.3, 1.1, abs(t)), .8 * sm(.98, 1.08, abs(t)) * sm(1.35, 1.25, abs(t)) * sm(-.05, -.2, z))
    h.beard(grey, region, n=1300, r=.013, length=.060, out=.035)
    line = [(0, .66), (.35, .66), (.65, .60), (.88, .42), (1.0, .10), (1.08, -.40), (1.2, -.62), (PI, -.80)]
    h.cap(line, wig, .13, lambda z, t: .030 * math.sin(z * 24) * sm(1.12, .95, z), name='Wig')
    for sx in (-1, 1):                                      # rolled curls down both sides
        for k in range(5):
            z = .40 - .255 * k
            for c in range(3):
                t0 = 1.10 + .42 * c; p = [h.pt(z - .02 * c, sx * (t0 + .36 * j / 8), .20, relief=False) for j in range(9)]
                tube('Curl', p, .118, wig, lambda t: .82 + .25 * math.sin(PI * t))
                ball('CurlEye', p[0] + Vector((0, -.095, 0)), .050, grey, (.9, .3, .9), 10)
    tube('WigRoll', [h.pt(.70 - .06 * (abs(j) / 14) ** 2, j / 14 * .80, .14, relief=False) for j in range(-14, 15)], .085, wig, lambda t: .75 + .35 * math.sin(PI * t))
    return body

def housekeeper():
    """Mrs. Pike: frilled white cap, grey parted hair, high black collar, cameo, apron and keys."""
    dress = material('Dress', '#33384a', .8, sheen=.4); hair = material('Hair', '#a9a49e', .45, coat=.15); lace = material('Lace', '#efeae0', .8, sheen=.4)
    b = Body('#f0c2a8', neck=1.16, broad=1.04)
    b.shell(dress, off=.10, top=-1.80); stand_collar(b, dress, z0=-1.90, height=.36, off=.07)
    tube('CollarLace', [b.pt(-1.53 + .018 * math.sin(j / 120 * 2 * PI * 24), 2 * PI * j / 120, .095 + .012 * math.cos(j / 120 * 2 * PI * 24)) for j in range(120)], .026, lace, cyclic=True)
    apron(b, lace, top=-2.34, half=.60, off=.15)
    for sx in (-1, 1):                                      # frills over the shoulders
        grid('Frill', [[b.at(sx * (.56 + .22 * q / 6), -1.96 - .42 * i / 30, .15 + .05 * (q / 6) * math.sin(i * 1.3) + .06 * q / 6) for q in range(7)] for i in range(31)], lace, thick=.018)
    p = b.at(0, -1.76, .13); ball('Cameo', p, .095, material('CameoBlue', '#c06a50', .3, coat=.6), (.85, .4, 1.1)); ring('CameoSet', p, .098, .018, GOLD, (.85, 1.1, 1)); ball('CameoFace', p + Vector((0, -.035, .005)), .050, PEARL, (.75, .4, 1), 12)
    q = b.at(.34, -2.50, .22); ring('KeyRing', q, .10, .016, STEEL)
    for i, a in enumerate((-.35, .0, .38)):
        d = Vector((math.sin(a), 0, -math.cos(a))); s0 = q + d * .10 + Vector((0, -.02 * i, 0)); sd = Vector((d.z, 0, -d.x))
        tube('Key', [s0, s0 + d * .15, s0 + d * .30], .018, GOLD if i == 1 else STEEL); ring('KeyBow', s0 + d * .02, .045, .014, GOLD if i == 1 else STEEL)
        tube('KeyBit', [s0 + d * .27, s0 + d * .27 + sd * .08], .020, GOLD if i == 1 else STEEL)
    body = set(scene.objects)
    h = Head(skin='#f0c2a8', lip='#b8605a', jaw=.22, chin=1.0, nose=.95, nose_w=1.2, folds=1.0, lines=.7, lips=.6, smile=.03, mouth=.22, hollow=.2, blush='#de6f60', blush_amt=.65, brow=.9,
             open=.066, lower=.066, tilt=-.012, iris=('#22384a', '#7f9fb6'), brow_mat=hair, brow_r=.011, brow_h=.325, brow_arch=.05)
    h.build()
    line = [(0, .72), (.25, .66), (.55, .48), (.85, .20), (1.05, -.10), (1.3, -.20), (1.5, .05), (1.75, .0), (2.0, -.35), (PI, -.50)]
    h.cap(line, hair, .06); L_ = []
    for sx in (-1, 1):
        for i in range(70):                                 # parted in the middle, drawn back over the ears
            u0 = i / 69; pts = []
            for k in range(15):
                u = k / 14; t = .04 + (1.75 + .3 * u0) * u; z = .98 - .50 * u0 - (.55 + .10 * u0) * u ** 1.4
                pts.append(h.pt(max(z, curve(line, t) + .01), sx * t, .075 + .03 * math.sin(PI * u), relief=False))
            L_.append(pts)
    tubes('Waves', L_, .022, hair, LOCK)
    H = Hat(tilt=-.17, lift=.0); fr = lambda v, r, t: v + Vector((0, 0, .045 * sm(1.0, 1.25, r) * math.sin(t * 26)))
    def puff(v, r, t): k = sm(.3, .9, r); v.x *= 1 + .022 * k * math.sin(t * 26); v.y *= 1 + .022 * k * math.sin(t * 26); return v
    H.shell([(.001, 1.50), (.45, 1.47), (.86, 1.32), (1.06, 1.06), (1.08, .84), (1.0, .70)], lace, puff, seg=208)
    H.shell([(1.0, .72), (1.12, .70), (1.27, .69)], lace, fr, thick=.018, seg=208, name='Frill')
    return body

def private_eye():
    """Miss Rhodes: plum beret, tight dark curls, gold hoops, cream roll-neck, teal trench."""
    plum = material('Beret', '#7a2350', .8, sheen=.25); hair = material('Curls', '#1f1512', .5, coat=.15); teal = material('TrenchT', '#2f6470', .75, sheen=.35, weave=('#27545f', 60)); cream = material('Knit', '#e3d5b8', .85, sheen=.5)
    b = Body('#8f5a3a', neck=.98, broad=.98)
    b.shell(cream, off=.05)
    for k in range(3): tube('RollNeck', [b.pt(-1.76 + .105 * k, 2 * PI * j / 60, .075 - .006 * k) for j in range(60)], .072, cream, cyclic=True)
    b.coat(teal, off=.13, v_top=.50, v_bot=.10, v_z=-3.0, pad=.03); b.lapels(teal, wmax=.42, notch=-2.22, wtop=.30)
    q = b.at(0, -2.50, .20); ring('Glass', q, .135, .024, GOLD); ball('GlassLens', q, .125, material('LensGlass', '#bcd8e0', .08, coat=1), (1, .15, 1), 16)
    tube('GlassGrip', [q + Vector((.095, 0, -.095)), q + Vector((.20, -.01, -.20)), q + Vector((.26, -.01, -.26))], .030, LASH)
    for sx in (-1, 1): tube('GlassChain', [b.at(sx * (.02 + .30 * k / 20), -2.37 + .50 * (k / 20) ** 1.2, .125) for k in range(21)], .012, GOLD)
    body = set(scene.objects)
    h = Head(skin='#8f5a3a', lip='#7a2030', lip_amt=.9, blush='#a34a38', blush_amt=.3, jaw=.05, chin=.95, nose=.90, nose_w=1.18, folds=.12, lips=1.3, smile=.032, mouth=.24, hollow=1.1,
             makeup=True, eye=.208, open=.068, lower=.078, tilt=.035, iris=('#2a1408', '#8a5526'), brow_mat=hair, brow_h=.335, brow_arch=.085, brow_raise=.05)
    h.build()
    line = [(0, .66), (.4, .60), (.7, .40), (.95, .08), (1.08, -.30), (1.3, -.42), (PI, -.62)]
    h.cap(line, hair, .10); L_ = []
    for i in range(330):                                    # tight ringlets all round the sides and back
        t = .50 + (2 * PI - 1.0) * random.random(); tt = abs(((t + PI) % (2 * PI)) - PI); z0 = curve(line, tt); z = z0 + (.72 - z0) * random.random() ** 1.1
        c = h.pt(z, t, .15 + .06 * random.random(), relief=False); n = Vector((c.x, c.y - .1, 0)).normalized(); sd = n.cross(Vector((0, 0, 1))); a0 = random.random() * 6
        L_.append([c + (sd * math.cos(a0 + k * .85) + Vector((0, 0, 1)) * math.sin(a0 + k * .85)) * .062 + n * (.012 * k - .03) for k in range(10)])
    tubes('Ringlets', L_, .030, hair, lambda t: 1.05 - .4 * t)
    for sx in (-1, 1): ring('Hoop', (sx * .90, -.16, -.62), .135, .020, GOLD, rot=(PI / 2, 0, sx * .5))
    H = Hat(tilt=-.12, roll=.16, lift=.08)
    def slouch(v, r, t): k = sm(.62, .95, v.z); v.x += .17 * k; v.z -= .16 * k * sm(-.2, 1.2, v.x); return v
    H.shell([(.001, 1.24), (.50, 1.25), (1.0, 1.18), (1.30, 1.0), (1.28, .84), (1.10, .70), (1.05, .58)], plum, slouch)
    H.band(.54, .64, 1.085, material('BeretBand', '#3d0f28', .5, sheen=.5)); tube('Stalk', [slouch(H.p(0, 1.23, 0), 0, 0), slouch(H.p(0, 1.23, 0), 0, 0) + Vector((.03, 0, .12))], .030, plum)
    return body

body = dict(i0=constable, i1=journalist, i2=coroner, i3=lawyer, i4=housekeeper, i5=private_eye)[WHO]()
stage(body, OUT, 'card' if 'card' in ARGS else 'front', '--draft' in ARGS, save=os.path.join(HERE, WHO + '.blend') if '--save' in ARGS else None)
