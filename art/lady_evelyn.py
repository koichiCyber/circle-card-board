"""Builds Lady Evelyn (card s0) from nothing and renders her card portrait.

  blender --background --python art/lady_evelyn.py -- [out.webp|out.png] [--view front|side|card] [--draft] [--save]

Units: the head is about 2.3 tall, centred on the origin, looking towards -Y.
"""
import bpy, math, os, sys, random
from mathutils import Vector, Matrix

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = ARGS[0] if ARGS and not ARGS[0].startswith('--') else os.path.join(HERE, '..', 'public', 'cards', 's0.webp')
VIEW = ARGS[ARGS.index('--view') + 1] if '--view' in ARGS else 'card'
DRAFT = '--draft' in ARGS
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------------------------------------------------------------- helpers
def lin(hexs):
    c = [int(hexs[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple((v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v in c) + (1,)

def material(name, color, rough=.5, metal=0, sss=0, coat=0, sheen=0, vcol=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = lin(color)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Subsurface Weight'].default_value = sss
    b.inputs['Subsurface Radius'].default_value = (.12, .05, .03)
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Sheen Weight'].default_value = sheen
    if vcol:
        a = m.node_tree.nodes.new('ShaderNodeVertexColor')
        a.layer_name = 'Col'
        m.node_tree.links.new(a.outputs['Color'], b.inputs['Base Color'])
    return m

def mesh_obj(name, verts, faces, mat, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    me.materials.append(mat)
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    return o

def paint(obj, fn):
    a = obj.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for i, v in enumerate(obj.data.vertices):
        a.data[i].color = fn(v.co)

def tube(name, pts, radius, mat, taper=None, cyclic=False):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = radius
    cu.bevel_resolution = 3
    cu.use_fill_caps = True
    sp = cu.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (*p, 1)
        sp.points[i].radius = taper(i / (len(pts) - 1)) if taper else 1
    sp.use_cyclic_u = cyclic
    sp.use_smooth = True
    o = bpy.data.objects.new(name, cu)
    scene.collection.objects.link(o)
    cu.materials.append(mat)
    return o

def ball(name, loc, r, mat, scale=(1, 1, 1), seg=24):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=seg, ring_count=seg // 2)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return o

def curve(table, z):
    """Smooth lookup in [(z, value), ...]."""
    if z <= table[0][0]: return table[0][1]
    if z >= table[-1][0]: return table[-1][1]
    for i in range(len(table) - 1):
        z0, v0 = table[i]; z1, v1 = table[i + 1]
        if z0 <= z <= z1:
            t = (z - z0) / (z1 - z0)
            m0 = (v1 - table[i - 1][1]) / (z1 - table[i - 1][0]) if i > 0 else (v1 - v0) / (z1 - z0)
            m1 = (table[i + 2][1] - v0) / (table[i + 2][0] - z0) if i + 2 < len(table) else (v1 - v0) / (z1 - z0)
            h = z1 - z0
            return ((2*t**3 - 3*t**2 + 1) * v0 + (t**3 - 2*t**2 + t) * h * m0
                    + (-2*t**3 + 3*t**2) * v1 + (t**3 - t**2) * h * m1)

def g(d, s): return math.exp(-(d / s) ** 2)
def sm(a, b, x):
    t = max(0, min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
def mix(a, b, t): return tuple(a[i] * (1 - t) + b[i] * t for i in range(3)) + (1,)

# ---------------------------------------------------------------- materials
SKIN = lin('#efc4a8')
M_SKIN = material('Skin', '#efc4a8', .42, sss=.18, vcol=True)
M_LID = material('Lid', '#d9a58c', .45, sss=.1)
M_EYE = material('Eye', '#ffffff', .08, coat=1, vcol=True)
M_HAIR = material('Hair', '#2a1712', .34, coat=.25)
M_LASH = material('Lash', '#120a0a', .6)
M_BROW = material('Brow', '#2e1a14', .7)
M_GOLD = material('Gold', '#e2b04a', .2, metal=1)
M_PEARL = material('Pearl', '#f6ead8', .18, coat=.8, sheen=.3)
M_SAPH = material('Sapphire', '#1550d8', .05, coat=1)
M_GOWN = material('Gown', '#7c1220', .38, sheen=.7)
M_LACE = material('Lace', '#1b0d10', .6, sheen=.4)

# ---------------------------------------------------------------- head
W = [(-1.15, .08), (-1.08, .20), (-.95, .32), (-.72, .49), (-.4, .665), (0, .755), (.4, .79), (.75, .68), (1.0, .44), (1.15, .02)]
F = [(-1.15, .55), (-1.08, .68), (-.95, .755), (-.72, .765), (-.4, .80), (0, .83), (.4, .85), (.75, .72), (1.0, .46), (1.15, .02)]
B = [(-1.15, -.30), (-1.08, -.20), (-.95, -.02), (-.72, .20), (-.4, .52), (0, .82), (.4, .93), (.75, .80), (1.0, .50), (1.15, .02)]
EX, EZ = .315, .05          # eye centre
EYE_R = .215

def face_relief(x, z):
    ax = abs(x)
    d = -.105 * g(ax - EX, .22) * g(z - EZ, .16)            # eye sockets
    d += .035 * g(ax - .27, .24) * g(z - .30, .10)          # brow
    d -= .03 * g(x, .07) * g(z - .14, .10)                  # bridge dip
    if -.42 < z < .30:                                      # nose
        t = max(0, min(1, (.24 - z) / .50))
        h = .030 + .165 * t ** 1.5
        h *= 1 - sm(-.24, -.35, z) if z < -.24 else 1
        h *= sm(.30, .16, z)
        d += h * g(x, .058 + .040 * t)
    d += .06 * g(ax - .085, .045) * g(z + .262, .05)        # nostril wings
    d += .045 * g(ax - .46, .20) * g(z + .16, .17)          # cheekbones
    d -= .03 * g(ax - .42, .15) * g(z + .56, .17)           # under cheek
    z -= .040 * min(1.5, (ax / .25) ** 2)                   # corners turn up
    bow = .018 * g(ax - .05, .045)
    lw = sm(.235, .10, ax)
    d += .055 * lw * g(z + .515 - bow, .042)                # upper lip
    d += .066 * lw * g(z + .615, .05)                       # lower lip
    d -= .042 * sm(.25, .16, ax) * g(z + .562 - .012 * sm(.1, .22, ax), .016)
    d -= .03 * g(x, .16) * g(z + .72, .05)                  # under lip
    d -= .012 * g(x, .02) * g(z + .44, .04)
    d += .045 * g(x, .13) * g(z + .94, .10)                  # chin
    return d

def head_point(z, t, off=0.0, relief=True):
    w, f, b = curve(W, z), curve(F, z), curve(B, z)
    c, r = (b - f) / 2, (f + b) / 2
    s, k = math.sin(t), math.cos(t)
    p = .92
    x = (w + off) * math.copysign(abs(s) ** p, s)
    y = c - (r + off) * math.copysign(abs(k) ** p, k)
    if relief and k > 0:
        y -= face_relief(x, z) * sm(.05, .45, k)
    if z < -.66: z = -.66 + (z + .66) * .76                 # shorter chin
    return Vector((x, y, z))

def surf_y(x, z):
    """Front surface y at (x, z)."""
    lo, hi = 0, math.pi / 2
    for _ in range(40):
        m = (lo + hi) / 2
        if head_point(z, m).x < abs(x): lo = m
        else: hi = m
    return head_point(z, lo).y

NR, NS = 220, 240
verts, faces = [], []
for i in range(NR + 1):
    u = i / NR
    z = -1.15 + 2.3 * u
    for j in range(NS):
        a = 2 * math.pi * j / NS
        a -= .42 * math.sin(a)                              # more vertices on the face
        verts.append(head_point(z, a))
for i in range(NR):
    for j in range(NS):
        k = (j + 1) % NS
        faces.append((i * NS + j, i * NS + k, (i + 1) * NS + k, (i + 1) * NS + j))
faces.append(tuple(reversed(range(NS))))
faces.append(tuple(NR * NS + j for j in range(NS)))
head = mesh_obj('Head', verts, faces, M_SKIN)

LIP, BLUSH, SHADOW = lin('#a31f2c'), lin('#e08a78'), lin('#8a5048')
def skin_paint(p):
    c = SKIN
    ax = abs(p.x)
    if p.y > -.2: return c
    c = mix(c, BLUSH, .42 * g(ax - .46, .17) * g(p.z + .20, .15))
    c = mix(c, BLUSH, .25 * g(p.x, .09) * g(p.z + .27, .08))
    c = mix(c, SHADOW, .55 * g(ax - EX - .02, .17) * g(p.z - EZ - .10, .075))
    bow = .022 * g(ax - .055, .045)
    half = .25
    top = -.562 + (.098 + bow - .02 * g(p.x, .02)) * max(0, 1 - (ax / half) ** 1.9)
    bot = -.562 - .115 * max(0, 1 - (ax / half) ** 2.1)
    curl = .040 * min(1.5, (ax / .25) ** 2)
    top += curl; bot += curl
    lip = sm(half, half - .02, ax) * sm(top + .008, top - .008, p.z) * sm(bot - .008, bot + .008, p.z)
    c = mix(c, LIP, .95 * lip)
    return mix(c, lin('#4a0d14'), .8 * lip * g(p.z + .562 - curl, .013))
paint(head, skin_paint)

# ---------------------------------------------------------------- eyes
for sx in (-1, 1):
    ey = surf_y(EX, EZ) + EYE_R - .062
    ec = Vector((sx * EX, ey, EZ))
    eye = ball('Eye', (0, 0, 0), EYE_R, M_EYE, seg=96)
    gaze = Vector(((.13 if VIEW == 'card' else 0) + sx * .075, -1, -.03)).normalized()
    def eye_paint(p, gaze=gaze):
        a = math.degrees(p.normalized().angle(gaze))
        c = lin('#f3ece6')
        c = mix(c, lin('#16324f'), 1 - sm(25.5, 27.5, a))
        c = mix(c, lin('#5fa0d8'), 1 - sm(17, 25, a))
        return mix(c, (.003, .003, .005, 1), 1 - sm(10, 11.5, a))
    paint(eye, eye_paint)
    eye.location = ec

    # Lids: shells round the eyeball, open in an almond shape.
    def lid_edge(u, upper):                                 # u: -1 inner .. 1 outer
        e = max(0, 1 - abs(u) ** 2.2)
        tilt = .045 * u
        return (.078 * e + tilt) if upper else (-.088 * e + tilt)
    for upper in (True, False):
        R = EYE_R + (.016 if upper else .010)
        vs, fs = [], []
        NU, NV = 40, 12
        for a in range(NU + 1):
            u = -1 + 2 * a / NU
            x = u * .208
            z0 = lid_edge(u, upper)
            z1 = .205 if upper else -.185
            for b in range(NV + 1):
                z = z0 + (z1 * math.sqrt(max(0, 1 - (u * .8) ** 2)) - z0) * b / NV
                rr = R * R - x * x - z * z
                y = -math.sqrt(max(rr, 0.0004))
                vs.append(ec + Vector((sx * x, y, z)))
        for a in range(NU):
            for b in range(NV):
                q = a * (NV + 1) + b
                f = (q, q + 1, q + NV + 2, q + NV + 1)
                fs.append(f if (sx > 0) == upper else f[::-1])
        lid = mesh_obj('Lid', vs, fs, M_LID)
        so = lid.modifiers.new('s', 'SOLIDIFY'); so.thickness = .014; so.offset = 0
        edge = []
        for a in range(NU + 1):
            u = -1 + 2 * a / NU
            x, z = u * .208, lid_edge(u, upper)
            edge.append(ec + Vector((sx * x, -math.sqrt(max(R * R - x * x - z * z, .0004)) - .006, z)))
        if upper:
            tip = edge[-1] + Vector((sx * .05, .02, .035))
            tube('LashLine', edge + [tip], .0135, M_LASH, taper=lambda t: .35 + 1.1 * t if t < .93 else .3)
            for a in range(6, NU + 1, 3):
                u = -1 + 2 * a / NU
                p = edge[a]
                L = .045 + .035 * (u + 1) / 2
                q = p + Vector((sx * L * (.15 + .6 * u), -L * .75, L * .55))
                r = p + Vector((sx * L * (.25 + .9 * u), -L * .8, L * 1.15))
                tube('Lash', [p, q, r], .0055, M_LASH, taper=lambda t: 1 - .85 * t)
        else:
            tube('LowerLine', edge, .0045, M_LASH, taper=lambda t: .3 + .7 * t)

    # Brow
    pts = []
    for i in range(17):
        t = i / 16
        x = .14 + .42 * t
        z = .325 + (.03 if sx > 0 else 0) + .085 * math.sin(math.pi * min(1, t * .80 + .08)) - .055 * t * t
        pts.append(Vector((sx * x, surf_y(x, z) - .002, z)))
    b = tube('Brow', pts, .024, M_BROW, taper=lambda t: (.55 + .6 * math.sin(math.pi * min(1, t + .22))) * (1 - .75 * t))

    # Ear + earring
    ball('Ear', (sx * .765, .10, -.10), .16, M_LID, scale=(.35, .75, 1.15))
    ball('EarStud', (sx * .80, .02, -.27), .034, M_GOLD)
    ball('EarDrop', (sx * .81, .01, -.42), .062, M_SAPH, scale=(.8, .8, 1.45))
    bpy.ops.mesh.primitive_torus_add(location=(sx * .81, .01, -.42), rotation=(math.pi / 2, 0, 0), major_radius=.082, minor_radius=.012)
    t_ = bpy.context.object; t_.scale = (.85, 1.35, 1); t_.data.materials.append(M_GOLD)

# ---------------------------------------------------------------- hair
def hairline(t):
    """Lowest hair height at angle t (0 = face front, pi = back)."""
    a = abs(((t + math.pi) % (2 * math.pi)) - math.pi)
    return curve([(0, .80), (.2, .765), (.5, .66), (.8, .50), (1.10, .24), (1.35, -.04), (1.6, .04), (1.9, -.30), (2.4, -.55), (math.pi, -.62)], a)

vs, fs = [], []
HA, HB = 160, 40
for a in range(HA):
    t = 2 * math.pi * a / HA
    z0 = hairline(t)
    for b in range(HB + 1):
        s = b / HB
        z = z0 + (1.149 - z0) * s
        vs.append(head_point(z, t, .012 + .085 * sm(0, .22, s), relief=False))
for a in range(HA):
    n = (a + 1) % HA
    for b in range(HB):
        fs.append((a * (HB + 1) + b, n * (HB + 1) + b, n * (HB + 1) + b + 1, a * (HB + 1) + b + 1))
mesh_obj('HairCap', vs, fs, M_HAIR)

BUN = Vector((0, .34, 1.30))
# Locks swept up from the hairline into the bun
N = 118
for i in range(N):
    t = 2 * math.pi * (i + .5) / N
    z0 = hairline(t)
    pts = []
    swirl = .30 * math.sin(t) * -1
    for k in range(15):
        s = k / 14
        z = z0 + (1.12 - z0) * s ** .9
        lift = .015 + .11 * math.sin(math.pi * min(1, s * 1.05)) ** .6 + random.uniform(-.008, .008)
        p = head_point(z, t + swirl * s, lift, relief=False)
        p = p.lerp(BUN + Vector((p.x * .35, (p.y - .3) * .25, -.12)), sm(.72, 1, s))
        pts.append(p)
    tube('Lock', pts, random.uniform(.030, .042), M_HAIR, taper=lambda t: .45 + .75 * math.sin(math.pi * (.12 + .8 * t)))
# Bun: a wound coil
ball('BunCore', BUN, .33, M_HAIR, scale=(1.12, 1, .80))
for strand in range(9):
    ph = 2 * math.pi * strand / 9
    pts = []
    for k in range(40):
        s = k / 39
        th = ph + s * 3.6
        el = -1.0 + 2.45 * s
        R = .37 + .012 * math.sin(strand * 2.1)
        pts.append(BUN + Vector((1.12 * R * math.cos(el) * math.cos(th), R * math.cos(el) * math.sin(th), .84 * R * math.sin(el))))
    tube('Coil', pts, .058, M_HAIR, taper=lambda t: .55 + .5 * math.sin(math.pi * t))
# Loose ringlets at the temples
for sx in (-1, 1):
    for n, (tx, length, r0) in enumerate(((.70, .98, .050), (.765, .74, .042))):
        pts = []
        for k in range(70):
            s = k / 69
            th = s * 2 * math.pi * 4.6 + n * 2
            r = r0 * sm(0, .25, s) * (1 - .35 * s)
            pts.append(Vector((sx * (tx + .06 * math.sin(math.pi * s) + r * math.cos(th)), -.24 + n * .12 + r * math.sin(th), .22 - length * s)))
        tube('Ringlet', pts, .021, M_HAIR, taper=lambda t: .5 + .7 * math.sin(math.pi * (.15 + .75 * t)))

# ---------------------------------------------------------------- tiara
def tiara_pt(a, up=0, out=0):
    return Vector(((.735 + out) * math.sin(a), .02 - (.80 + out) * math.cos(a), .80 + .17 * math.cos(a) + up))
SPAN = 1.25
for up, r in ((0, .024), (.075, .013)):
    tube('Band', [tiara_pt(-SPAN + 2 * SPAN * i / 60, up) for i in range(61)], r, M_GOLD)
for i in range(-6, 7):
    a = i * .185
    h = .30 * (1 - abs(i) / 8.5) + (.10 if i == 0 else 0)
    if i % 2 == 0:
        L, R_, T = tiara_pt(a - .09, .07), tiara_pt(a + .09, .07), tiara_pt(a, .07 + h, .02)
        for side in (L, R_):
            m = side.lerp(T, .5) + (side - tiara_pt(a, .07)) * .35
            tube('Scroll', [side, side.lerp(m, .6), m, m.lerp(T, .6), T], .012, M_GOLD)
        ball('TPearl', T + Vector((0, 0, .03)), .036 if i else .046, M_PEARL)
        ball('Gem', tiara_pt(a, .07 + h * .42, .015), .040 if i else .078, M_SAPH, scale=(.85, .5, 1.25))
        if i == 0:
            bpy.ops.mesh.primitive_torus_add(location=tiara_pt(a, .07 + h * .42, .015), rotation=(math.pi / 2, 0, 0), major_radius=.082, minor_radius=.013)
            o = bpy.context.object; o.scale = (.88, 1.25, 1); o.data.materials.append(M_GOLD)
    else:
        ball('BPearl', tiara_pt(a, .12, .01), .028, M_PEARL)

# ---------------------------------------------------------------- neck, shoulders, gown
TW = [(-3.4, 1.18), (-2.9, 1.30), (-2.55, 1.42), (-2.28, 1.36), (-2.08, 1.02), (-1.92, .62), (-1.75, .42), (-1.4, .345), (-1.0, .36), (-.6, .40)]
TF = [(-3.4, .82), (-2.9, .84), (-2.55, .74), (-2.28, .56), (-2.08, .42), (-1.92, .33), (-1.75, .27), (-1.4, .27), (-1.0, .30), (-.6, .30)]
TB = [(-3.4, .62), (-2.9, .66), (-2.55, .66), (-2.28, .62), (-2.08, .54), (-1.92, .48), (-1.75, .44), (-1.4, .42), (-1.0, .42), (-.6, .42)]
def torso_point(z, t, off=0):
    w, f, b = curve(TW, z), curve(TF, z), curve(TB, z)
    s, k = math.sin(t), math.cos(t)
    r = f if k > 0 else b
    x, y = (w + off) * s, .10 - (r + off) * k
    if k > 0:                                               # collarbones, hollow of the throat
        ax = abs(x)
        y -= .035 * g(z - (-2.03 + .10 * ax), .045) * sm(.08, .2, ax) * sm(1.0, .6, ax)
        y += .035 * g(x, .09) * g(z + 1.98, .08)
        y -= .02 * g(ax - (.10 + .10 * (z + 1.9)), .05) * sm(-1.95, -1.7, z) * sm(-1.1, -1.4, z)
    return Vector((x, y, z))
def tubegrid(name, zs, off, mat, n=128, wave=None):
    vs, fs = [], []
    for z in zs:
        for j in range(n):
            t = 2 * math.pi * j / n
            zz = z(t) if callable(z) else z
            vs.append(torso_point(zz, t, off + (wave(zz, t) if wave else 0)))
    for i in range(len(zs) - 1):
        for j in range(n):
            k = (j + 1) % n
            fs.append((i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j))
    return mesh_obj(name, vs, fs, mat)
body = tubegrid('Body', [-3.0 + 2.4 * i / 90 for i in range(91)], 0, M_SKIN)
paint(body, lambda p: SKIN)

def neckline(t):
    return -2.42 - .13 * max(0, math.cos(t)) ** 3 + .06 * abs(math.sin(t))
tubegrid('Gown', [(lambda t, i=i: neckline(t) + (-3.4 - neckline(t)) * i / 30) for i in range(31)], .035, M_GOWN, n=200,
         wave=lambda z, t: .012 * math.sin(t * 34) * sm(-2.5, -2.9, z))
# Ruffled lace edge and gold piping
for row, (dz, off, mat) in enumerate(((.03, .055, M_LACE), (-.045, .085, M_GOWN))):
    vs, fs, n = [], [], 480
    for j in range(n):
        t = 2 * math.pi * j / n
        wv = math.sin(t * 46 + row)
        for q in range(5):
            s = q / 4
            vs.append(torso_point(neckline(t) + dz + .055 - .15 * s, t, off + .040 * wv * s + .03 * s))
    for j in range(n):
        k = (j + 1) % n
        for q in range(4):
            fs.append((j * 5 + q, j * 5 + q + 1, k * 5 + q + 1, k * 5 + q))
    r = mesh_obj('Ruffle', vs, fs, mat)
    so = r.modifiers.new('s', 'SOLIDIFY'); so.thickness = .010
tube('Piping', [torso_point(neckline(2 * math.pi * j / 160) + .075, 2 * math.pi * j / 160, .055) for j in range(160)], .014, M_GOLD, cyclic=True)
# Puffed sleeves with gathers
for sx in (-1, 1):
    vs, fs, a_, b_ = [], [], 120, 40
    c = Vector((sx * 1.44, .12, -2.74))
    for i in range(b_ + 1):
        ph = math.pi * i / b_
        for j in range(a_):
            th = 2 * math.pi * j / a_
            r = .46 * (1 + .045 * math.sin(th * 15) * math.sin(ph) ** .5)
            v = Vector((r * math.sin(ph) * math.cos(th), r * math.sin(ph) * math.sin(th), .46 * math.cos(ph)))
            vs.append(c + Matrix.Rotation(sx * .5, 3, 'Y') @ v)
    for i in range(b_):
        for j in range(a_):
            k = (j + 1) % a_
            fs.append((i * a_ + j, (i + 1) * a_ + j, (i + 1) * a_ + k, i * a_ + k))
    mesh_obj('Sleeve', vs, fs, M_GOWN)

# Pearls: a choker and a longer strand with a sapphire
def strand(z, drop, n, r):
    for j in range(n):
        t = 2 * math.pi * j / n
        zz = z - drop * max(0, math.cos(t)) ** 2
        ball('Pearl', torso_point(zz, t, r * .8), r, M_PEARL, seg=16)
strand(-1.72, .05, 44, .036)
strand(-1.86, .27, 52, .044)
p = torso_point(-2.24, 0, .05)
ball('Pendant', p, .075, M_SAPH, scale=(.85, .5, 1.25), seg=32)
bpy.ops.mesh.primitive_torus_add(location=p, rotation=(math.pi / 2, 0, 0), major_radius=.082, minor_radius=.014)
o = bpy.context.object; o.scale = (.88, 1.25, 1); o.data.materials.append(M_GOLD)

# Shorten the neck
for ob in scene.objects:
    if ob.name.split('.')[0] in ('Body', 'Gown', 'Ruffle', 'Piping', 'Sleeve', 'Pearl', 'Pendant') or ob == o:
        ob.location.z += .56

# Pose: turn and tilt the head a little (everything above the neck)
KEEP = ('Body', 'Gown', 'Ruffle', 'Piping', 'Sleeve', 'Pearl', 'Pendant')
rig = bpy.data.objects.new('HeadPivot', None)
rig.location = (0, .1, -.9)
scene.collection.objects.link(rig)
pendant_ring = o
bpy.context.view_layer.update()
for ob in list(scene.objects):
    if ob in (rig, pendant_ring) or ob.name.split('.')[0] in KEEP: continue
    ob.parent = rig
    ob.matrix_parent_inverse = rig.matrix_world.inverted()
rig.scale = (1, 1, .94)
if VIEW == 'card':
    rig.rotation_euler = (math.radians(-2), math.radians(4), math.radians(-13))

# ---------------------------------------------------------------- backdrop, lights, camera
back = bpy.data.materials.new('Backdrop'); back.use_nodes = True
nt = back.node_tree
bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
bs.inputs['Base Color'].default_value = lin('#3a1416'); bs.inputs['Roughness'].default_value = .9
bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 4.5, 0), rotation=(math.pi / 2, 0, 0))
bpy.context.object.data.materials.append(back)

def area(name, loc, target, power, size, color):
    l = bpy.data.lights.new(name, 'AREA'); l.energy = power; l.size = size; l.color = lin(color)[:3]
    o = bpy.data.objects.new(name, l); o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)
area('Key', (-3.6, -5.2, 3.0), (0, 0, -.3), 420, 2.0, '#ffdcb0')
area('Fill', (4.5, -5, -.5), (0, 0, -.6), 70, 4, '#a9bfff')
area('Rim', (3.4, 3.2, 3.2), (0, 0, 0), 520, 1.4, '#ffb070')
area('RimL', (-3.6, 3.0, 1.6), (0, 0, 0), 220, 1.4, '#8fb0ff')
area('Glow', (0, 2.2, -.6), (0, 4.5, .2), 90, 1.2, '#ffb25a')
w = bpy.data.worlds.new('W'); scene.world = w; w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs[0].default_value = (.05, .045, .06, 1); bg.inputs[1].default_value = 1

cam = bpy.data.cameras.new('Cam'); co = bpy.data.objects.new('Cam', cam); scene.collection.objects.link(co)
scene.camera = co
cam.lens = 73 if VIEW == 'card' else 85
loc, tgt = {'card': ((.9, -11.6, .10), (0, 0, -.14)), 'front': ((0, -13, 0), (0, 0, -.5)), 'side': ((-13, 0, 0), (0, 0, -.5))}[VIEW]
co.location = loc
co.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()

r = scene.render
r.engine = 'CYCLES'
scene.cycles.samples = 24 if DRAFT else 160
scene.cycles.use_denoising = True
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            if any(d.type == kind for d in prefs.devices):
                for d in prefs.devices: d.use = True
                scene.cycles.device = 'GPU'
                break
        except TypeError:
            pass
except Exception as e:
    print('CPU render:', e)
r.resolution_x, r.resolution_y = (840, 532) if VIEW == 'card' else (640, 640)
scene.view_settings.view_transform = 'AgX'
try: scene.view_settings.look = 'AgX - Medium High Contrast'
except TypeError: pass
scene.view_settings.exposure = .35
r.image_settings.file_format = 'WEBP' if OUT.endswith('.webp') else 'PNG'
r.image_settings.quality = 90
r.filepath = os.path.abspath(OUT)
if '--save' in ARGS:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'lady_evelyn.blend'))
bpy.ops.render.render(write_still=True)
print('DONE', r.filepath)
