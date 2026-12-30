"""Turns a suspect (s0-s5) or investigator (i0-i5) bust (.blend) into a light, seated .glb for the game.

  blender --background --python art/export_seated.py -- s1        (s0 = lady_evelyn.blend)

Output matches player_parlor.glb: metres, feet of the figure at y = 0, facing +Z,
with a BodyGroup and a HeadGroup the game can tilt.
"""
import bpy, math, os, sys
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__))
WHO = sys.argv[sys.argv.index('--') + 1]
SRC, DST = ('lady_evelyn' if WHO == 's0' else WHO) + '.blend', WHO + '.glb'
# cloth: main clothes; sleeve / hand: material names; iris: eye colours; w, d: waist half width and depth; nip: how far it narrows
CFG = dict(
    s0=dict(cloth='Gown', sleeve=None, hand='glove', glove='#e6dcc8', iris=('#16324f', '#5fa0d8'), w=1.20, d=.74, nip=.36),
    s1=dict(cloth='Tweed', sleeve='Tweed', hand='BodySkin', cuff=True, iris=('#2a3630', '#7f9a8c'), w=1.40, d=.97, nip=.10),
    s2=dict(cloth='LabCoat', sleeve='LabCoat', hand='BodySkin', cuff=False, iris=('#2f3b4a', '#8fb0c4'), w=1.32, d=.96, nip=.08),
    s3=dict(cloth='Trench', sleeve='Trench', hand='BodySkin', cuff=False, iris=('#2b1a0e', '#8a5a30'), w=1.38, d=.97, nip=.20),
    s4=dict(cloth='Emerald', sleeve='Emerald', hand='glove', glove='#17141a', low=1, iris=('#173a2a', '#58a878'), w=1.26, d=.94, nip=.30),
    s5=dict(cloth='Leather', sleeve='Shirt', hand='BodySkin', cuff=False, iris=('#1d3850', '#6fa3c8'), w=1.45, d=.97, nip=.06),
    i0=dict(cloth='Tunic', sleeve='Tunic', hand='glove', glove='#e9e6de', iris=('#1f4030', '#6fae7e'), w=1.40, d=.97, nip=.10),
    i1=dict(cloth='Jacket', sleeve='Jacket', hand='BodySkin', cuff=True, iris=('#3a2a12', '#a87a3a'), w=1.24, d=.95, nip=.24),
    i2=dict(cloth='Apron', sleeve='Shirt', hand='glove', glove='#4a2323', iris=('#2a3440', '#9ab4c0'), w=1.24, d=.97, nip=.06),
    i3=dict(cloth='Robe', sleeve='Robe', hand='BodySkin', cuff=True, iris=('#1c0f08', '#5a3318'), w=1.46, d=1.0, nip=.02),
    i4=dict(cloth='Dress', sleeve='Dress', hand='BodySkin', cuff='Lace', iris=('#22384a', '#7f9fb6'), w=1.36, d=.97, nip=.14),
    i5=dict(cloth='TrenchT', sleeve='TrenchT', hand='BodySkin', cuff=False, iris=('#2a1408', '#8a5526'), w=1.28, d=.96, nip=.26),
)[WHO]
bpy.ops.wm.open_mainfile(filepath=os.path.join(HERE, SRC))
scene = bpy.context.scene
SCALE, HEAD_Y = .30, 1.42           # model units -> metres; height of the head centre
PI = math.pi

# Triangle budget per object, by name. Everything else gets DEFAULT.
BUDGET = dict(Head=4600, HairCap=900, Lock=36, Coil=90, Ringlet=230, BunCore=150, Eye=220, Lid=130, Brow=60, LashLine=70, Lash=8,
              LowerLine=24, Ear=90, Body=1300, Gown=1500, Ruffle=1500, Sleeve=800, Piping=500, Band=220, Scroll=22, Gem=60, Pendant=90,
              Shirt=420, Vest=420, Coat=1900, Lapel=220, Collar=420, UpCollar=500, Tie=110, Bow=90, Bandana=300, BandRoll=260, Steth=90, StethBack=130,
              Hat=900, ShortHair=12, Swept=24, Moustache=22, Beard=9, Fur=5, Barbs=6, Quill=40, Waves=26, KissCurl=90, Temple=30, Bridge=30, Lens=150, Monocle=170,
              MonChain=40, Brow_=0, BeautyMark=12, Button=24, Badge=40, BadgeTip=12, HatStar=40, HatStarTip=12, EarIn=50, Helix=70,
              Wig=1500, Curl=150, CurlEye=16, WigRoll=140, Press=0, PressText=420, PressCard=12, Apron=360, Frill=700, CollarLace=420, RollNeck=280, Ringlets=20,
              Crown=420, Mirror=150, MirrorRim=130, MirrorHole=24, Freckle=8, ChinStrap=110, Bands=60, KeyRing=90, KeyBow=40, Glass=150, Hoop=120, GlassChain=60)
# Parts of the investigators are listed last. Hair made of very many strands: keep a share of them, thicker
THIN = dict(Beard=(.40, 1.6), Fur=(.34, 1.9), Barbs=(.55, 1.6), ShortHair=(.75, 1.2), Brow=(.45, 1.5))
DEFAULT = 70
rig = bpy.data.objects['HeadPivot']; rig.rotation_euler = (0, 0, 0)
bpy.context.view_layer.update()
for o in list(scene.objects):
    if o.type in ('LIGHT', 'CAMERA') or o.name.startswith('Plane'): bpy.data.objects.remove(o)

def srgb(v): return max(0, min(1, v * 12.92 if v <= .0031308 else 1.055 * v ** (1 / 2.4) - .055))
def image(name, w, h, px):
    im = bpy.data.images.new(name, w, h); im.pixels.foreach_set(px); im.update(); im.pack(); return im

# ---- few materials, so few draw calls: face, eyes, clothes, and matt / shiny / metal with colours per vertex
mats = {}
def base_of(src):
    n = src.node_tree.nodes; b = next(x for x in n if x.type == 'BSDF_PRINCIPLED')
    ramp = next((x for x in n if x.type == 'VALTORGB'), None)
    c = list(b.inputs['Base Color'].default_value)
    if ramp: c = [(p + q) / 2 for p, q in zip(ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color)]
    return c, b.inputs['Roughness'].default_value, b.inputs['Metallic'].default_value
def shared(kind):
    if kind not in mats:
        m = bpy.data.materials.new('X' + kind); m.use_nodes = True
        p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        p.inputs['Roughness'].default_value, p.inputs['Metallic'].default_value = dict(Matt=(.55, 0), Shiny=(.24, 0), Metal=(.25, .9))[kind]
        a = m.node_tree.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Tint'; m.node_tree.links.new(a.outputs['Color'], p.inputs['Base Color'])
        mats[kind] = m
    return mats[kind]
def pick(src, d):
    """Material for a mesh, tinting its vertices when it shares one."""
    if src.name == CFG['cloth']: return plain(src)
    c, rough, metal = base_of(src)
    a = d.color_attributes.new('Tint', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', c * len(d.vertices))
    return shared('Metal' if metal > .5 else 'Shiny' if rough < .36 else 'Matt')
def plain(src, img=None):
    key = src.name + ('T' if img else '')
    if key in mats: return mats[key]
    c_, r_, m_ = base_of(src)
    m = bpy.data.materials.new('X' + src.name); m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    p.inputs['Base Color'].default_value = c_; p.inputs['Roughness'].default_value = max(r_, .4); p.inputs['Metallic'].default_value = m_
    if img:
        t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img
        m.node_tree.links.new(t.outputs['Color'], p.inputs['Base Color'])
    mats[key] = m; return m

# ---- face colours: the head is a regular grid, so its vertex colours are already a picture
head = bpy.data.objects['Head']; me = head.data; NS = 240 if len(me.vertices) == 221 * 240 else 220; NR = len(me.vertices) // NS
col = me.color_attributes['Col'].data; px = []
for i in range(NR):
    for j in range(NS): px += [srgb(c) for c in col[i * NS + j].color[:3]] + [1]
uv = me.uv_layers.new(name='UV')
for p in me.polygons:
    js = [me.loops[l].vertex_index % NS for l in p.loop_indices]; wrap = max(js) - min(js) > NS / 2
    for l, j in zip(p.loop_indices, js):
        uv.data[l].uv = (((j + NS if wrap and j < NS / 2 else j) + .5) / NS, (me.loops[l].vertex_index // NS + .5) / NR)
face_mat = plain(me.materials[0], image('Face', NS, NR, px))

# ---- eyes: drawn flat, looking straight across the table
def eye_image():
    n = 128; px = []
    M = lambda a, b, t: [a[k] * (1 - t) + b[k] * t for k in range(3)]
    S = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(max(0, min(1, (x - a) / (b - a))))
    L = lambda h: [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    for y in range(n):
        for x in range(n):
            r = math.hypot((x + .5) / n * 2 - 1, (y + .5) / n * 2 - 1); a = math.degrees(math.asin(min(1, r)))
            c = M(L('#f3ece6'), L(CFG['iris'][0]), 1 - S(25.5, 27.5, a)); c = M(c, L(CFG['iris'][1]), 1 - S(17, 25, a)); c = M(c, [.01, .01, .02], 1 - S(10, 11.5, a))
            hl = math.hypot((x + .5) / n * 2 - 1 + .13, (y + .5) / n * 2 - 1 - .17)
            px += M(c, [1, 1, 1], .9 * (1 - S(.05, .08, hl))) + [1]     # catch-light
    return image('Eye', n, n, px)
eye_im = eye_image()
R_ = lambda o: max(v.co.length for v in o.data.vertices)
for o in [o for o in scene.objects if o.name.split('.')[0] == 'Eye']:
    m = o.data; r = R_(o); lay = m.uv_layers.active or m.uv_layers.new(name='UV'); sx = 1 if o.location.x > 0 else -1
    for l in m.loops:
        v = m.vertices[l.vertex_index].co / r; lay.data[l.index].uv = ((v.x - sx * .05) / 2 + .5, v.z / 2 + .5) if v.y < 0 else (.02, .02)

# ---- extra parts for sitting: waist, arms, evening gloves
def new_mesh(name, rows, mat, group_body=True):
    n = len(rows[0]); vs = [v for r in rows for v in r]
    fs = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(rows) - 1) for j in range(n)]
    d = bpy.data.meshes.new(name); d.from_pydata(vs, [], fs); d.update()
    o = bpy.data.objects.new(name, d); scene.collection.objects.link(o); d.materials.append(mat)
    d.polygons.foreach_set('use_smooth', [True] * len(d.polygons)); return o
def limb(name, pts, radii, mat, n=10, sub=5):
    P = [Vector(p) for p in pts]; path, rad = [], []
    Q = [P[0]] + P + [P[-1]]; RR = [radii[0]] + list(radii) + [radii[-1]]
    cr = lambda a, b, c, d, t: .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
    for i in range(1, len(Q) - 2):
        for k in range(sub): path.append(cr(*Q[i - 1:i + 3], k / sub)); rad.append(cr(*RR[i - 1:i + 3], k / sub))
    path.append(P[-1]); rad.append(radii[-1]); rows = []; side = Vector((0, 0, 1))
    for i, p in enumerate(path):
        d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        a = (side - d * side.dot(d)); a = (a if a.length > .1 else Vector((1, 0, 0)) - d * d.x).normalized(); b = d.cross(a)
        rows.append([p + (a * math.cos(2 * PI * j / n) + b * math.sin(2 * PI * j / n)) * rad[i] for j in range(n)])
    rows.append([path[-1]] * n); return new_mesh(name, rows, mat)
gown = bpy.data.materials[CFG['cloth']]; skin = bpy.data.objects['Body'].data.materials[0]
glove = bpy.data.materials.new('Glove'); glove.use_nodes = True
gb = next(n for n in glove.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); gb.inputs['Base Color'].default_value = [((int(CFG.get('glove', '#ffffff')[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5)] + [1]; gb.inputs['Roughness'].default_value = .5
rows = []
for k in range(15):                                         # bodice down to the lap
    u = k / 14; z = -2.80 - 2.2 * u; w = CFG['w'] - CFG['nip'] * math.sin(PI * min(1, u * 1.25)) + .45 * max(0, u - .7); d = CFG['d'] - .45 * CFG['nip'] * math.sin(PI * min(1, u * 1.25)) + .35 * max(0, u - .7)
    rows.append([Vector((w * math.sin(2 * PI * j / 40), .10 - d * math.cos(2 * PI * j / 40), z)) for j in range(40)])
new_mesh('Waist', rows, gown)
for s in (-1, 1):
    if CFG['sleeve']:
        sl = bpy.data.materials[CFG['sleeve']]; glove = glove if CFG['hand'] == 'glove' else skin
        limb('UpperArm', [(s * 1.22, .12, -2.40), (s * 1.40, .10, -2.55), (s * 1.62, .02, -3.00)] [:2 * CFG.get('low', 0)] + [(s * 1.22, .12, -1.98), (s * 1.52, .10, -2.38)][:2 * (1 - CFG.get('low', 0))] + [(s * 1.70, .02, -3.00), (s * 1.76, -.22, -3.58), (s * 1.60, -.80, -3.70), (s * 1.26, -1.48, -3.44), (s * 1.12, -1.74, -3.35)],
             [.30, .42, .36, .32, .285, .225, .21], sl, 14, 4)
        if CFG.get('cuff'): limb('UpperArm', [(s * 1.17, -1.64, -3.38), (s * 1.08, -1.83, -3.31)], [.175, .165], bpy.data.materials['Linen' if CFG['cuff'] is True else CFG['cuff']], 12, 2)
        limb('Glove', [(s * 1.15, -1.68, -3.36), (s * 1.02, -1.92, -3.28)], [.13, .115], glove, 10, 3)
    else: limb('UpperArm', [(s * 1.52, .12, -2.45), (s * 1.66, .05, -2.95), (s * 1.74, -.10, -3.30)], [.26, .225, .19], skin)
    if not CFG['sleeve']: limb('Glove', [(s * 1.70, -.02, -3.12), (s * 1.78, -.22, -3.62), (s * 1.62, -.80, -3.72), (s * 1.22, -1.55, -3.42), (s * 1.02, -1.92, -3.28)], [.258, .240, .21, .155, .115], glove, 12)
    h = Vector((s * .92, -2.10, -3.24))
    limb('Palm', [(s * 1.03, -1.88, -3.28), h, h + Vector((-s * .10, -.20, .0))], [.115, .16, .12], glove, 10, 4)
    for f in range(4):
        a = h + Vector((s * (.10 - .085 * f), -.16 - .02 * (f in (1, 2)), .02))
        limb('Finger', [a, a + Vector((-s * .06, -.16, .03)), a + Vector((-s * .11, -.27, -.07))], [.050, .046, .034], glove, 6, 2)
    limb('Finger', [h + Vector((-s * .10, .02, .04)), h + Vector((-s * .22, -.08, .10)), h + Vector((-s * .27, -.20, .08))], [.055, .05, .036], glove, 6, 2)
KEEP = {'Waist', 'UpperArm', 'Glove', 'Palm', 'Finger'}

# ---- simplify
bpy.context.view_layer.update()
in_head = lambda o: o.parent == rig
dg = None; groups = {}
for o in [o for o in scene.objects if o.type in ('MESH', 'CURVE')]:
    base = o.name.split('.')[0]; wc = o.matrix_world @ (sum((Vector(c) for c in o.bound_box), Vector()) / 8)
    if base in ('Pearl', 'BPearl', 'TPearl', 'Choker'):
        if wc.y > .35: continue                             # behind the neck, never seen
        r = o.dimensions.x / 2; bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r * 1.06, location=wc)
        q = bpy.context.object; q.data.materials.append(o.data.materials[0]); q.data.polygons.foreach_set('use_smooth', [True] * 80); mt = pick(o.data.materials[0], q.data); q.data.materials[0] = mt
        groups.setdefault((in_head(o), mt), []).append((q, None)); continue
    n_splines = 1
    if o.type == 'CURVE':
        if base in THIN:
            share, fat = THIN[base]
            for i, sp in enumerate(list(o.data.splines)):
                if (i * share) % 1 >= share: o.data.splines.remove(sp)
            o.data.bevel_depth *= fat
        o.data.bevel_resolution = 0; n_splines = len(o.data.splines)
    for m in list(o.modifiers): o.modifiers.remove(m)
    dg = bpy.context.evaluated_depsgraph_get(); d = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
    q = bpy.data.objects.new(base + 'L', d); scene.collection.objects.link(q); q.matrix_world = o.matrix_world.copy()
    src = o.data.materials[0]; mat = face_mat if base == 'Head' else plain(src, eye_im) if base == 'Eye' else None
    for a in [a.name for a in d.color_attributes]: d.color_attributes.remove(d.color_attributes[a])
    mat = mat or pick(src, d)
    d.materials.clear(); d.materials.append(mat); d.polygons.foreach_set('material_index', [0] * len(d.polygons)); d.polygons.foreach_set('use_smooth', [True] * len(d.polygons))
    if d.uv_layers: d.uv_layers[0].name = 'UV'
    tris = sum(len(p.vertices) - 2 for p in d.polygons); want = BUDGET.get(base, DEFAULT) * n_splines
    if base not in KEEP and tris > want:
        mod = q.modifiers.new('d', 'DECIMATE'); mod.ratio = want / tris
        bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
        nd = bpy.data.meshes.new_from_object(q.evaluated_get(dg), depsgraph=dg); q.modifiers.clear(); q.data = nd
    groups.setdefault((in_head(o), mat), []).append((q, base))

# ---- join by material under the two groups
body = bpy.data.objects.new('BodyGroup', None); hg = bpy.data.objects.new('HeadGroup', None)
for e in (body, hg): scene.collection.objects.link(e)
hg.location = (0, .1, -.9)                                  # nods from the neck
keep = [body, hg]; total = 0
bpy.context.view_layer.update()
for (is_head, mat), obs in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for q, _ in obs: q.select_set(True)
    q = obs[0][0]; bpy.context.view_layer.objects.active = q
    if len(obs) > 1: bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if not next((n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE'), None):
        while q.data.uv_layers: q.data.uv_layers.remove(q.data.uv_layers[0])
    q.name = ('Head' if is_head else 'Body') + mat.name[1:]
    q.parent = hg if is_head else body; q.matrix_parent_inverse = q.parent.matrix_world.inverted()
    n = sum(len(p.vertices) - 2 for p in q.data.polygons); total += n; print('PART', q.name, n); keep.append(q)
for m in mats.values(): m.name = 'SuspectCloth' if m.name[1:] == CFG['cloth'] else 'Suspect' + m.name[1:]
for o in list(scene.objects):
    if o not in keep: bpy.data.objects.remove(o)
root = bpy.data.objects.new('Suspect', None); scene.collection.objects.link(root)
for e in (body, hg): e.parent = root
root.scale = (SCALE,) * 3; root.location = (0, 0, HEAD_Y)
out = os.path.abspath(os.path.join(HERE, '..', 'public', 'models', DST))
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=False, export_animations=False, export_yup=True)
print('TOTAL', total, 'triangles', os.path.getsize(out), 'bytes')
