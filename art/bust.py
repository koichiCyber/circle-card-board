"""Shared parts for the suspect busts: head, eyes, hair, hats, clothes, lights, render.

Same proportions, light and backdrop as lady_evelyn.py. Units: the head is about
2.3 tall, centred on the origin, looking towards -Y. Used by suspects.py.
"""
import bpy, math, random
from mathutils import Vector, Matrix

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
PI = math.pi

# ---------------------------------------------------------------- basics
def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple((v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v in c) + (1,)
def g(d, s): return math.exp(-(d / s) ** 2)
def sm(a, b, x):
    t = max(0, min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
def mix(a, b, t): return tuple(a[i] * (1 - t) + b[i] * t for i in range(3)) + (1,)

def curve(tb, z):
    if z <= tb[0][0]: return tb[0][1]
    if z >= tb[-1][0]: return tb[-1][1]
    for i in range(len(tb) - 1):
        z0, v0 = tb[i]; z1, v1 = tb[i + 1]
        if z0 <= z <= z1:
            h = z1 - z0; t = (z - z0) / h
            m0 = (v1 - tb[i - 1][1]) / (z1 - tb[i - 1][0]) if i > 0 else (v1 - v0) / h
            m1 = (tb[i + 2][1] - v0) / (tb[i + 2][0] - z0) if i + 2 < len(tb) else (v1 - v0) / h
            return ((2*t**3 - 3*t**2 + 1) * v0 + (t**3 - 2*t**2 + t) * h * m0
                    + (-2*t**3 + 3*t**2) * v1 + (t**3 - t**2) * h * m1)

def material(name, color, rough=.5, metal=0, sss=0, coat=0, sheen=0, vcol=False, weave=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    for k, v in (('Base Color', lin(color)), ('Roughness', rough), ('Metallic', metal), ('Subsurface Weight', sss),
                 ('Subsurface Radius', (.12, .05, .03)), ('Coat Weight', coat), ('Sheen Weight', sheen)):
        b.inputs[k].default_value = v
    if vcol:
        a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
        nt.links.new(a.outputs['Color'], b.inputs['Base Color'])
    if weave:                                               # flecked cloth: (second colour, scale)
        tc = nt.nodes.new('ShaderNodeTexCoord')
        n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = weave[1]; n.inputs['Detail'].default_value = 4
        r = nt.nodes.new('ShaderNodeValToRGB')
        r.color_ramp.elements[0].position = .42; r.color_ramp.elements[0].color = lin(color)
        r.color_ramp.elements[1].position = .62; r.color_ramp.elements[1].color = lin(weave[0])
        bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .25
        nt.links.new(tc.outputs['Object'], n.inputs['Vector'])
        nt.links.new(n.outputs[0], r.inputs[0]); nt.links.new(r.outputs[0], b.inputs['Base Color'])
        nt.links.new(n.outputs[0], bump.inputs['Height']); nt.links.new(bump.outputs[0], b.inputs['Normal'])
    return m

GOLD = material('Gold', '#e2b04a', .2, metal=1)
STEEL = material('Steel', '#b9c0c8', .22, metal=1)
PEARL = material('Pearl', '#f6ead8', .18, coat=.8, sheen=.3)
LASH = material('Lash', '#120a0a', .6)
WHITE = material('Linen', '#e9e4d8', .7, sheen=.3)

def mesh_obj(name, verts, faces, mat, thick=0, subsurf=0):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
    me.materials.append(mat)
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if thick:
        s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = thick; s.offset = 0
    if subsurf:
        s = o.modifiers.new('u', 'SUBSURF'); s.render_levels = subsurf
    return o

def grid(name, rows, mat, closed=False, thick=0, subsurf=0):
    n = len(rows[0]); vs = [v for r in rows for v in r]; fs = []
    for i in range(len(rows) - 1):
        for j in range(n if closed else n - 1):
            k = (j + 1) % n
            fs.append((i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j))
    return mesh_obj(name, vs, fs, mat, thick, subsurf)

def paint(o, fn):
    a = o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for i, v in enumerate(o.data.vertices): a.data[i].color = fn(v.co)

def tubes(name, lines, radius, mat, taper=None, cyclic=False):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'
    cu.bevel_depth = radius; cu.bevel_resolution = 2; cu.use_fill_caps = True
    for pts in lines:
        sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
        for i, p in enumerate(pts):
            sp.points[i].co = (*p, 1); sp.points[i].radius = taper(i / (len(pts) - 1)) if taper else 1
        sp.use_cyclic_u = cyclic; sp.use_smooth = True
    o = bpy.data.objects.new(name, cu); scene.collection.objects.link(o); cu.materials.append(mat)
    return o
def tube(name, pts, *a, **k): return tubes(name, [pts], *a, **k)
LOCK = lambda t: .4 + .75 * math.sin(PI * (.12 + .82 * t))

def ball(name, loc, r, mat, scale=(1, 1, 1), seg=24):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=seg, ring_count=seg // 2)
    o = bpy.context.object; o.name = name; o.scale = scale; o.data.materials.append(mat); bpy.ops.object.shade_smooth()
    return o
def ring(name, loc, R, r, mat, scale=(1, 1, 1), rot=(PI / 2, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(location=loc, rotation=rot, major_radius=R, minor_radius=r, major_segments=64)
    o = bpy.context.object; o.name = name; o.scale = scale; o.data.materials.append(mat); bpy.ops.object.shade_smooth()
    return o
def star(name, loc, r, mat, normal=(0, -1, 0), thick=.035):
    vs = [Vector((0, -.35 * r, 0))]
    for i in range(10):
        a = PI * i / 5; q = r if i % 2 == 0 else r * .45
        vs.append(Vector((q * math.sin(a), 0, q * math.cos(a))))
    o = mesh_obj(name, vs, [(0, i + 1, (i + 1) % 10 + 1) for i in range(10)], mat, thick)
    o.data.polygons.foreach_set('use_smooth', [False] * 10)
    o.location = loc; o.rotation_euler = Vector((0, -1, 0)).rotation_difference(Vector(normal)).to_euler()
    for i in range(5):
        a = 2 * PI * i / 5
        ball(name + 'Tip', Vector(loc) + o.rotation_euler.to_matrix() @ Vector((r * math.sin(a), 0, r * math.cos(a))), r * .13, mat, seg=12)
    return o

# ---------------------------------------------------------------- head
W = [(-1.15, .08), (-1.08, .20), (-.95, .32), (-.72, .49), (-.4, .665), (0, .755), (.4, .79), (.75, .68), (1.0, .44), (1.15, .02)]
F = [(-1.15, .55), (-1.08, .68), (-.95, .755), (-.72, .765), (-.4, .80), (0, .83), (.4, .85), (.75, .72), (1.0, .46), (1.15, .02)]
B = [(-1.15, -.30), (-1.08, -.20), (-.95, -.02), (-.72, .20), (-.4, .52), (0, .82), (.4, .93), (.75, .80), (1.0, .50), (1.15, .02)]

class Head:
    def __init__(s, **k):
        d = dict(skin='#efc4a8', lip='#b5695a', lip_amt=.6, blush='#e08a78', blush_amt=.3, jaw=.0, chin=1.0, chin_len=.76,
                 nose=1.0, nose_w=1.0, hook=0.0, brow=1.0, folds=0.0, lines=0.0, lips=1.0, smile=.03, mouth=.25,
                 stubble=None, hollow=1.0, eye=.200, iris=('#16324f', '#5fa0d8'), open=.075, lower=.078, tilt=.02,
                 gaze=(.13, -.03), makeup=False, brow_mat=None, brow_r=.012, brow_h=.31, brow_arch=.05, brow_slope=0.0, brow_raise=0.0)
        d.update(k); s.__dict__.update(d)
        s.EX, s.EZ = .315, .05

    def relief(s, x, z):
        ax = abs(x)
        d = -.105 * g(ax - s.EX, .22) * g(z - s.EZ, .16)
        d += .035 * s.brow * g(ax - .25, .26) * g(z - .29, .10) + .012 * (s.brow - 1) * g(x, .1) * g(z - .27, .08)
        d -= .03 * g(x, .07) * g(z - .14, .10)
        if -.42 < z < .30:
            t = max(0, min(1, (.24 - z) / .50))
            h = (.030 + .165 * s.nose * t ** 1.5) + .05 * s.hook * g(z - .03, .09)
            h *= 1 - sm(-.24, -.35, z) if z < -.24 else 1
            h *= sm(.30, .16, z)
            d += h * g(x, (.058 + .040 * t) * s.nose_w)
        d += .06 * s.nose_w * g(ax - .085 * s.nose_w, .045 * s.nose_w) * g(z + .262, .05)
        d += .045 * g(ax - .46, .20) * g(z + .16, .17)
        d -= .03 * s.hollow * g(ax - .42, .15) * g(z + .56, .17)
        # smile folds, forehead lines, bags under the eyes
        if s.folds:
            fx = .14 + .55 * max(0, -.22 - z)
            d -= .022 * s.folds * g(ax - fx, .022) * sm(-.60, -.48, z) * sm(-.18, -.28, z)
            d -= .014 * s.folds * g(z - (s.EZ - .185 + .5 * (ax - s.EX) ** 2), .018) * g(ax - s.EX, .14)
        if s.lines:
            for lz in (.50, .585, .67): d -= .010 * s.lines * g(z - lz - .02 * math.cos(ax * 7), .011) * g(x, .36)
            d -= .016 * s.lines * g(ax - .05, .012) * g(z - .30, .06)
        zz = z - (s.smile + .0) * min(1.5, (ax / s.mouth) ** 2)
        bow = .018 * g(ax - .05, .045); lw = sm(s.mouth - .015, .10, ax)
        d += .055 * s.lips * lw * g(zz + .515 - bow, .042) + .066 * s.lips * lw * g(zz + .615, .05)
        d -= .042 * sm(s.mouth, s.mouth - .09, ax) * g(zz + .562 - .012 * sm(.1, .22, ax), .016)
        d -= .03 * g(x, .16) * g(zz + .72, .05)
        d -= .012 * g(x, .02) * g(z + .44, .04)
        d += .045 * s.chin * g(x, .13 * s.chin) * g(z + .94, .10)
        return d

    def pt(s, z, t, off=0.0, relief=True):
        w = curve(W, z) * (1 + s.jaw * sm(-.15, -.7, z)); f, b = curve(F, z), curve(B, z)
        c, r = (b - f) / 2, (f + b) / 2
        sn, k = math.sin(t), math.cos(t); p = .92 - .5 * s.jaw * sm(-.3, -.8, z)
        x = (w + off) * math.copysign(abs(sn) ** p, sn); y = c - (r + off) * math.copysign(abs(k) ** p, k)
        if relief and k > 0: y -= s.relief(x, z) * sm(.05, .45, k)
        if z < -.66: z = -.66 + (z + .66) * s.chin_len
        return Vector((x, y, z))

    def on(s, x, z, off=0.0):
        """Point on the face at (x, z), pushed out by off."""
        lo, hi = 0, PI / 2
        for _ in range(26):
            m = (lo + hi) / 2
            if s.pt(z, m, relief=False).x < abs(x): lo = m
            else: hi = m
        p = s.pt(z, math.copysign(lo, x))
        n = Vector((x * .9, p.y - .1, 0)).normalized()
        return p + n * off

    def build(s):
        NR, NS = 200, 220
        rows = []
        for i in range(NR + 1):
            z = -1.15 + 2.3 * i / NR
            rows.append([s.pt(z, a - .42 * math.sin(a)) for a in (2 * PI * j / NS for j in range(NS))])
        o = grid('Head', rows, material('Skin', s.skin, .45, sss=.18, vcol=True), closed=True)
        skin, lip, blush = lin(s.skin), lin(s.lip), lin(s.blush)
        shadow = mix(skin, lin('#6b3328'), .75)
        def col(p):
            c, ax = skin, abs(p.x)
            z = p.z if p.z > -.66 else -.66 + (p.z + .66) / s.chin_len
            if s.stubble:
                m = sm(-.30, -.46, z - .55 * max(0, ax - .25)) * sm(.35, .05, p.y)
                c = mix(c, lin(s.stubble), .62 * m * (.8 + .4 * random.random()))
            if p.y > -.2: return c
            c = mix(c, blush, s.blush_amt * g(ax - .46, .17) * g(z + .20, .15))
            c = mix(c, blush, s.blush_amt * .9 * g(p.x, .10) * g(z + .27, .08))
            c = mix(c, shadow, (.55 if s.makeup else .30) * g(ax - s.EX - .02, .17) * g(z - s.EZ - .08, .08))
            c = mix(c, shadow, .28 * s.folds * g(ax - s.EX, .15) * g(z - s.EZ + .17, .04))
            curl = s.smile * min(1.5, (ax / s.mouth) ** 2); h = s.mouth; k = .55 + .45 * s.lips
            top = -.562 + k * (.098 + .022 * g(ax - .055, .045) - .02 * g(p.x, .02)) * max(0, 1 - (ax / h) ** 1.9) + curl
            bot = -.562 - k * .115 * max(0, 1 - (ax / h) ** 2.1) + curl
            m = sm(h, h - .02, ax) * sm(top + .008, top - .008, z) * sm(bot - .008, bot + .008, z)
            c = mix(c, lip, s.lip_amt * m)
            return mix(c, lin('#3a1012'), .8 * sm(h + .005, h - .02, ax) * g(z + .562 - curl, .013))
        paint(o, col)
        s.eyes(); s.ears()
        return o

    def eyes(s):
        R0 = s.eye; hw = R0 * .967
        eye_m = material('Eye', '#ffffff', .08, coat=1, vcol=True)
        lid_m = material('Lid', '#%02x%02x%02x' % tuple(int(int(s.skin[i:i + 2], 16) * f) for i, f in ((1, .90), (3, .84), (5, .82))), .5, sss=.1)
        s.eye_pos = {}
        for sx in (-1, 1):
            ec = Vector((sx * s.EX, s.on(s.EX, s.EZ).y + R0 - .062, s.EZ)); s.eye_pos[sx] = ec
            e = ball('Eye', (0, 0, 0), R0, eye_m, seg=80)
            gz = Vector((s.gaze[0] + sx * .075, -1, s.gaze[1])).normalized()
            def ep(p, gz=gz):
                a = math.degrees(p.normalized().angle(gz)); c = lin('#ece4da')
                c = mix(c, lin(s.iris[0]), 1 - sm(25.5, 27.5, a)); c = mix(c, lin(s.iris[1]), 1 - sm(17, 25, a))
                return mix(c, (.003, .003, .005, 1), 1 - sm(10, 11.5, a))
            paint(e, ep); e.location = ec
            for up in (True, False):
                R = R0 + (.016 if up else .010)
                def edge(u): return (s.open if up else -s.lower) * max(0, 1 - abs(u) ** 2.2) + s.tilt * u
                rows, line = [], []
                for a in range(41):
                    u = -1 + a / 20; x = u * hw; z0 = edge(u); z1 = .95 * R0 if up else -.86 * R0
                    row = []
                    for b in range(13):
                        z = z0 + (z1 * math.sqrt(max(0, 1 - (u * .8) ** 2)) - z0) * b / 12
                        row.append(ec + Vector((sx * x, -math.sqrt(max(R * R - x * x - z * z, .0004)), z)))
                    rows.append(row); line.append(row[0] + Vector((0, -.006, 0)))
                grid('Lid', rows, lid_m, thick=.014)
                if s.makeup and up:
                    tube('LashLine', line + [line[-1] + Vector((sx * .06, .02, .045))], .0145, LASH, lambda t: .35 + 1.1 * t if t < .93 else .3)
                    L_ = []
                    for a in range(6, 41, 3):
                        u = -1 + a / 20; p = line[a]; L = .045 + .035 * (u + 1) / 2
                        L_.append([p, p + Vector((sx * L * (.15 + .6 * u), -L * .75, L * .55)), p + Vector((sx * L * (.25 + .9 * u), -L * .8, L * 1.15))])
                    tubes('Lash', L_, .0055, LASH, lambda t: 1 - .85 * t)
                else:
                    tube('LidLine', line, .0065 if up else .004, LASH, lambda t: .4 + .6 * math.sin(PI * t))
            # brows: many short hairs along an arc
            L_ = []; rows_ = 1 if s.makeup else 5
            for q in range(rows_):
                for i in range(1 if s.makeup else 24):
                    def bp(t, q=q):
                        x = .12 + .42 * t
                        z = s.brow_h + (s.brow_raise if sx > 0 else 0) + s.brow_arch * math.sin(PI * min(1, t * .85 + .05)) + s.brow_slope * (t - .3) - .05 * t * t
                        z += (q - (rows_ - 1) / 2) * .017 * (1 - .75 * t)
                        return s.on(sx * x, z, .004 + .010 * (not s.makeup))
                    if s.makeup: L_.append([bp(k / 16) for k in range(17)])
                    else:
                        t0 = i / 24 + random.uniform(-.02, .02); L_.append([bp(t0) , bp(t0 + .07) + Vector((0, -.006, .006)), bp(t0 + .14)])
            tubes('Brow', L_, .022 if s.makeup else s.brow_r, s.brow_mat,
                  (lambda t: (.55 + .6 * math.sin(PI * min(1, t + .22))) * (1 - .75 * t)) if s.makeup else (lambda t: 1 - .7 * t))

    def ears(s):
        m = material('EarSkin', s.skin, .5, sss=.15)
        inner = material('EarInner', '#%02x%02x%02x' % tuple(int(int(s.skin[i:i + 2], 16) * f) for i, f in ((1, .72), (3, .58), (5, .55))), .6)
        for sx in (-1, 1):
            ball('Ear', (sx * .775, .10, -.09), .17, m, (.35, .72, 1.2))
            ball('EarIn', (sx * .815, .065, -.07), .11, inner, (.3, .60, 1.1))
            ring('Helix', (sx * .80, .09, -.05), .135, .026, m, (.72, 1.12, 1), (PI / 2, 0, PI / 2 - sx * .25))

    # ---------------------------------------------------------------- hair on this head
    def cap(s, hairline, mat, off=.05, wave=None, name='HairCap'):
        rows = []
        for a in range(160):
            t = 2 * PI * a / 160; tt = abs(((t + PI) % (2 * PI)) - PI); z0 = curve(hairline, tt); row = []
            for b in range(41):
                u = b / 40; z = z0 + (1.149 - z0) * u
                row.append(s.pt(z, t, .008 + off * sm(0, .15, u) + (wave(z, tt) * sm(0, .1, u) if wave else 0), relief=False))
            rows.append(row)
        rows.append(rows[0])
        return grid(name, rows, mat)

    def locks_down(s, hairline, mat, n=190, r=.017, off=.045):
        """Short hair combed down the sides and back, for under a hat."""
        L_ = []
        for i in range(n):
            t = .75 + (2 * PI - 1.5) * (i + random.random()) / n; tt = abs(((t + PI) % (2 * PI)) - PI)
            z0 = curve(hairline, tt) + random.uniform(-.03, .02); lean = .10 * math.copysign(1, PI - t)
            L_.append([s.pt(.85 + (z0 - .85) * k / 8, t + lean * (k / 8) ** 2, off * (1.1 - .5 * (k / 8) ** 3), relief=False) for k in range(9)])
        return tubes('ShortHair', L_, r, mat, LOCK)

    def moustache(s, mat, path, n=16, r=.020, spread=.05, bulge=.045):
        """path: [(x, z), ...] centre line from under the nose outwards (one side)."""
        L_ = []
        for sx in (-1, 1):
            for i in range(n):
                f = (i % 4) / 3 - .5; lay = i // 4; m = 1 - .12 * random.random(); pts = []
                for k in range(14):
                    u = k / 13 * m * (len(path) - 1); a = min(int(u), len(path) - 2); q = u - a
                    x = path[a][0] * (1 - q) + path[a + 1][0] * q; z = path[a][1] * (1 - q) + path[a + 1][1] * q
                    wd = spread * (1 - .55 * k / 13)
                    pts.append(s.on(sx * x, z + f * 2 * wd - lay * .006, .018 + bulge * math.sin(PI * (.15 + .75 * k / 13)) * (1 - 1.6 * f * f) * (.55 + .16 * lay)))
                L_.append(pts)
        return tubes('Moustache', L_, r, mat, LOCK)

    def beard(s, mat, region, n=1100, r=.015, length=.15, out=.06):
        L_ = []
        while len(L_) < n:
            z, t = random.uniform(-1.14, .05), random.uniform(-1.75, 1.75); p = s.pt(z, t)
            if random.random() > region(p.x, z, t): continue
            nrm = Vector((p.x * 1.1, p.y - .05, -.25 if z < -.9 else 0)).normalized(); dn = Vector((p.x * .12, -.05, -1))
            L = length * random.uniform(.7, 1.2)
            L_.append([p, p + nrm * out * .7 + dn * L * .4, p + nrm * out + dn * L])
        return tubes('Beard', L_, r, mat, lambda t: 1.1 - .7 * t)

# ---------------------------------------------------------------- hats
def resample(pts, n):
    P = [Vector((*p, 0)) for p in pts]; P = [P[0]] + P + [P[-1]]; out = []
    for i in range(1, len(P) - 2):
        a, b, c, d = P[i - 1:i + 3]
        for k in range(n):
            t = k / n
            out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return [(v.x, v.y) for v in out] + [tuple(P[-1])[:2]]

class Hat:
    """Lathe over an oval head. crown/brim: [(radius multiple, z), ...]; warp bends points."""
    A, BB, CY = .835, .945, .04
    def __init__(s, tilt=0, roll=0, lift=0):
        s.M = Matrix.Translation((0, 0, .55 + lift)) @ Matrix.Rotation(tilt, 4, 'X') @ Matrix.Rotation(roll, 4, 'Y') @ Matrix.Translation((0, 0, -.55))
    def p(s, r, z, t, warp=None):
        v = Vector((s.A * r * math.sin(t), s.CY - s.BB * r * math.cos(t), z))
        if warp: v = warp(v, r, t)
        return s.M @ v
    def shell(s, prof, mat, warp=None, thick=.03, n=8, seg=120, name='Hat'):
        return grid(name, [[s.p(r, z, 2 * PI * j / seg, warp) for j in range(seg)] for r, z in resample(prof, n)], mat, closed=True, thick=thick, subsurf=1)
    def band(s, z0, z1, r, mat, warp=None):
        return grid('Band', [[s.p(r - .02 * k / 5, z0 + (z1 - z0) * k / 5, 2 * PI * j / 120, warp) for j in range(120)] for k in range(6)], mat, closed=True, thick=.02)

# ---------------------------------------------------------------- body and clothes
class Body:
    TW = [(-3.4, 1.18), (-2.9, 1.30), (-2.55, 1.42), (-2.28, 1.36), (-2.08, 1.02), (-1.92, .62), (-1.75, .42), (-1.4, .345), (-1.0, .36), (-.6, .40)]
    TF = [(-3.4, .82), (-2.9, .84), (-2.55, .74), (-2.28, .56), (-2.08, .42), (-1.92, .33), (-1.75, .27), (-1.4, .27), (-1.0, .30), (-.6, .30)]
    TB = [(-3.4, .62), (-2.9, .66), (-2.55, .66), (-2.28, .62), (-2.08, .54), (-1.92, .48), (-1.75, .44), (-1.4, .42), (-1.0, .42), (-.6, .42)]
    def __init__(s, skin, neck=1.0, broad=1.0):
        s.neck, s.broad = neck, broad
        s.skin = material('BodySkin', skin, .45, sss=.18)
        grid('Body', [[s.pt(-3 + 2.4 * i / 80, 2 * PI * j / 120) for j in range(120)] for i in range(81)], s.skin, closed=True)
    def dims(s, z):
        k = s.neck + (1 - s.neck) * sm(-1.6, -2.0, z); m = k * (1 + (s.broad - 1) * sm(-1.8, -2.2, z))
        return curve(s.TW, z) * m, curve(s.TF, z) * k, curve(s.TB, z)
    def pt(s, z, t, off=0):
        w, f, b = s.dims(z); sn, k = math.sin(t), math.cos(t)
        return Vector(((w + off) * sn, .10 - ((f if k > 0 else b) + off) * k, z))
    def at(s, x, z, off=0):
        w = s.dims(z)[0] + off
        return s.pt(z, math.asin(max(-1, min(1, x / w))), off)
    def shell(s, mat, off=.03, top=-1.72, bottom=-3.4, name='Shirt', wave=None):
        return grid(name, [[s.pt(top + (bottom - top) * i / 50, 2 * PI * j / 140, off + (wave(top + (bottom - top) * i / 50, 2 * PI * j / 140) if wave else 0)) for j in range(140)] for i in range(51)], mat, closed=True)
    def coat(s, mat, off=.09, top=-1.78, v_top=.36, v_bot=.04, v_z=-2.85, name='Coat', pad=.0, thick=.05):
        """Jacket with a V opening. Remembers the opening for lapels."""
        s.vx = lambda z: v_top + (v_bot - v_top) * max(0, min(1, (z - top) / (v_z - top))); s.coat_off, s.coat_top = off, top
        rows = []
        for i in range(61):
            z = top + (-3.4 - top) * i / 60; w = s.dims(z)[0] + off; t0 = math.asin(min(.98, s.vx(z) / w)); row = []
            for j in range(161):
                t = t0 + (2 * PI - 2 * t0) * j / 160
                row.append(s.pt(z, t, off + pad * abs(math.sin(t)) ** 6 * sm(-2.0, -2.25, z)))
            rows.append(row)
        return grid(name, rows, mat, thick=thick)
    def lapels(s, mat, wmax=.34, notch=-2.16, off=.065, bottom=-2.8, wtop=.26):
        for sx in (-1, 1):
            rows = []
            for i in range(61):
                z = s.coat_top + (bottom - s.coat_top) * i / 60
                w = wtop * sm(s.coat_top + .02, s.coat_top - .15, z) if z > notch else wmax * (1 - .93 * ((notch - z) / (notch - bottom)) ** 1.2)
                if abs(z - notch) < .022: w = wtop * .55
                x0 = s.vx(z) - .015
                rows.append([s.at(sx * (x0 + w * q / 8), z, s.coat_off + off * (.35 + .65 * math.sin(PI * (.15 + .6 * q / 8)))) for q in range(9)])
            grid('Lapel', rows, mat, thick=.03)
    def collar(s, mat, gap=.22, top=-1.52, base=-1.80, spread=.10, point=.13, name='Collar', thick=.022):
        rows = []
        for j in range(101):
            t = gap + (2 * PI - 2 * gap) * j / 100; fr = max(0, math.cos(t)) ** 5; row = []
            for k in range(13):
                u = k / 12
                if u < .5: row.append(s.pt(base + (top - base) * u * 2, t, .035 + .02 * u))
                else:
                    q = (u - .5) * 2; row.append(s.pt(top + .012 * math.sin(PI * q) - (top - base + point * fr) * q, t, .05 + spread * q ** .7))
            rows.append(row)
        return grid(name, rows, mat, thick=thick, subsurf=1)
    def tie(s, mat, z0=-1.78, off=.085, w=(.075, .17), skew=0):
        rows = []
        for i in range(41):
            u = i / 40; z = z0 - 1.5 * u; hw = w[0] + (w[1] - w[0]) * u
            rows.append([s.at(q / 6 * hw + skew * math.sin(u * 4), z, off + .035 * (1 - (q / 6) ** 2) + .02 * sm(.2, 0, u)) for q in range(-6, 7)])
        grid('Tie', rows, mat, thick=.02)
        ball('Knot', s.at(0, z0 + .015, off + .035), .098, mat, (1.0, .62, .95))
    def buttons(s, mat, zs, x=0, off=.05, r=.032):
        for z in zs: ball('Button', s.at(x, z, off), r, mat, (1, .45, 1), 16)

# ---------------------------------------------------------------- stage
def stage(body_objs, out, view='card', draft=False, yaw=-13, roll=4, pitch=-2, save=None):
    bpy.context.view_layer.update()
    rig = bpy.data.objects.new('HeadPivot', None); rig.location = (0, .1, -.9)
    head = [o for o in scene.objects if o not in body_objs]
    scene.collection.objects.link(rig); bpy.context.view_layer.update()
    for o in body_objs: o.location.z += .56
    for o in head: o.parent = rig; o.matrix_parent_inverse = rig.matrix_world.inverted()
    rig.scale = (1, 1, .94)
    if view == 'card': rig.rotation_euler = tuple(math.radians(a) for a in (pitch, roll, yaw))
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 4.5, 0), rotation=(PI / 2, 0, 0))
    bpy.context.object.data.materials.append(material('Backdrop', '#3a1416', .9))
    def area(name, loc, tgt, power, size, color):
        l = bpy.data.lights.new(name, 'AREA'); l.energy = power; l.size = size; l.color = lin(color)[:3]
        o = bpy.data.objects.new(name, l); o.location = loc
        o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); scene.collection.objects.link(o)
    area('Key', (-3.6, -5.2, 3.0), (0, 0, -.3), 420, 2.0, '#ffdcb0')
    area('Fill', (4.5, -5, -.5), (0, 0, -.6), 70, 4, '#a9bfff')
    area('Rim', (3.4, 3.2, 3.2), (0, 0, 0), 520, 1.4, '#ffb070')
    area('RimL', (-3.6, 3.0, 1.6), (0, 0, 0), 220, 1.4, '#8fb0ff')
    area('Glow', (0, 2.2, -.6), (0, 4.5, .2), 90, 1.2, '#ffb25a')
    w = bpy.data.worlds.new('W'); scene.world = w; w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (.05, .045, .06, 1); bg.inputs[1].default_value = 1
    cam = bpy.data.cameras.new('Cam'); co = bpy.data.objects.new('Cam', cam); scene.collection.objects.link(co); scene.camera = co
    cam.lens = 73 if view == 'card' else 85
    loc, tgt = {'card': ((.9, -11.6, .10), (0, 0, -.14)), 'front': ((0, -13, 0), (0, 0, -.5))}[view]
    co.location = loc; co.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    r = scene.render; r.engine = 'CYCLES'
    scene.cycles.samples = 24 if draft else 160; scene.cycles.use_denoising = True
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
        try:
            prefs.compute_device_type = kind; prefs.get_devices()
        except TypeError: continue
        if any(d.type == kind for d in prefs.devices):
            for d in prefs.devices: d.use = True
            scene.cycles.device = 'GPU'; break
    r.resolution_x, r.resolution_y = (840, 532) if view == 'card' else (640, 640)
    scene.view_settings.view_transform = 'AgX'
    try: scene.view_settings.look = 'AgX - Medium High Contrast'
    except TypeError: pass
    scene.view_settings.exposure = .35
    r.image_settings.file_format = 'WEBP' if out.endswith('.webp') else 'PNG'; r.image_settings.quality = 90
    r.filepath = out
    if save: bpy.ops.wm.save_as_mainfile(filepath=save)
    bpy.ops.render.render(write_still=True)
    print('DONE', out)
