"""The Flash success bolt, rendered from the 0.9.5 release film's own Blender model.

The bolt is built exactly as the film builds it (nanoclaw flash-095-release-film-1213, work/blend/scene.py,
`wordmark()`): round tubes along the Logo-Final stroke path, a gold front run and a green run behind it,
with the film's end-card "lit" materials and rim lights. Here it stands alone on a transparent film and
spins about its upright axis, five turns slowing to rest, with Eevee motion blur.

blender -b -P bolt_spin.py -- --out DIR [--px 576] [--samples 32] [--frames 34] [--turns 5] [--still]
Writes DIR/spin_NN.png (RGBA) for each frame and DIR/rest.png (the still, face on, no blur).
For the app: 576 px frames, packed at 288 px into a 6 x 6 sheet (art/bolt-spin.png, quantized with
libimagequant at 256 colours, dithered) and rest.png kept as art/bolt-rest.png. Tested on Blender 5.2.
"""
import bpy, math, os, re, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(k, d=None): return argv[argv.index(k) + 1] if k in argv else d
OUT = os.path.abspath(arg('--out', 'bolt-out')); os.makedirs(OUT, exist_ok=True)
PX = int(arg('--px', '576')); SAMPLES = int(arg('--samples', '32'))
FRAMES = int(arg('--frames', '34')); TURNS = float(arg('--turns', '5')); STILL = '--still' in argv
LOOK = arg('--look', 'shiny')   # shiny: the film's bolt_gold/bolt_green with studio softboxes; lit: the end card's glow
EMIT = float(arg('--emit', '0.12')); WORLD = float(arg('--world', '0.12'))
R = math.radians

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
eng = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
sc.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in eng else 'BLENDER_EEVEE_NEXT'
sc.render.resolution_x = sc.render.resolution_y = PX; sc.render.resolution_percentage = 100
sc.render.fps = 30; sc.render.film_transparent = True
ee = sc.eevee
for k, v in (('taa_render_samples', SAMPLES), ('use_raytracing', True), ('use_shadows', True),
             ('fast_gi_method', 'GLOBAL_ILLUMINATION'), ('motion_blur_steps', 12), ('use_motion_blur', True)):
    try: setattr(ee, k, v)
    except Exception as e: print('eevee skip', k, e)
for k, v in (('use_motion_blur', True), ('motion_blur_shutter', 0.9)):
    try: setattr(sc.render, k, v)
    except Exception as e: print('render skip', k, e)
try: ee.motion_blur_shutter = 0.9
except Exception: pass
sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
sc.render.image_settings.color_depth = '8'
world = bpy.data.worlds.new('W'); sc.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs[0].default_value = (WORLD, WORLD, WORLD * 1.05, 1) if LOOK == 'shiny' else (0.05, 0.05, 0.055, 1); bg.inputs[1].default_value = 1.0

def link(o): sc.collection.objects.link(o); return o
def mat(name, base=(0, 0, 0), metal=0.0, rough=0.3, coat=0.0, emit=None, es=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*base, 1); p.inputs['Metallic'].default_value = metal; p.inputs['Roughness'].default_value = rough
    if coat: p.inputs['Coat Weight'].default_value = coat; p.inputs['Coat Roughness'].default_value = 0.03
    if emit: p.inputs['Emission Color'].default_value = (*emit, 1); p.inputs['Emission Strength'].default_value = es
    return m

# ---------------------------------------------------------------- the film's bolt (scene.py wordmark(), bolt part)
P_BOLT = "M790 190L754 290H842L802 400"
def parse(d):
    tok = re.findall(r'[MLHV]|-?\d*\.?\d+', d); i = 0; pts = []; x = y = 0.0
    while i < len(tok):
        c = tok[i]; i += 1
        if c in 'ML': x, y = float(tok[i]), float(tok[i + 1]); i += 2
        elif c == 'H': x = float(tok[i]); i += 1
        elif c == 'V': y = float(tok[i]); i += 1
        pts.append((x, y))
    return pts
LS = 2.04 / 1098.0
CX, CY = 798, 295   # the bolt's box centre in the wordmark's units: the spin axis
def W3(p, dy=0.0, ox=0.0, oy=0.0): return Vector(((p[0] + ox - CX) * LS, dy, (CY - p[1] - oy) * LS))
def tube(name, pts, r, m, parent, dy=0.0, ox=0.0, oy=0.0):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 10; cu.use_fill_caps = True
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for k, p in enumerate(pts): v = W3(p, dy, ox, oy); sp.points[k].co = (v.x, v.y, v.z, 1)
    o = link(bpy.data.objects.new(name, cu)); o.data.materials.append(m); o.parent = parent
    for p in (pts[0], pts[-1]):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=20, radius=r, location=W3(p, dy, ox, oy))
        s = bpy.context.active_object; s.data.materials.append(m); s.parent = parent
        for f in s.data.polygons: f.use_smooth = True
if LOOK == 'lit':   # the end card's lit materials at rest (after the strike's decay): gold glows 1.3, green 0.8
    M_BOLT = mat('lit_bolt', (1.0, 0.85, 0.1), 0.0, 0.1, coat=1.0, emit=(1.0, 0.86, 0.2), es=1.3)
    M_GREEN = mat('lit_green', (0.05, 0.6, 0.3), 0.0, 0.12, coat=1.0, emit=(0.1, 0.8, 0.4), es=0.8)
else:   # the film's own bolt_gold / bolt_green, with a breath of the glow so it stays warm
    M_BOLT = mat('bolt_gold', (1.0, 0.80, 0.06), 0.25, 0.12, coat=1.0, emit=(1.0, 0.82, 0.15), es=EMIT)
    M_GREEN = mat('bolt_green', (0.03, 0.55, 0.22), 0.2, 0.16, coat=1.0, emit=(0.05, 0.7, 0.3), es=EMIT * 0.6)
BOLT = link(bpy.data.objects.new('bolt', None))
b = parse(P_BOLT)
for k in range(len(b) - 1):   # each straight run its own tube with round ends: the stroke's round joins
    tube(f'b{k}', [b[k], b[k + 1]], 32 * LS, M_BOLT, BOLT, dy=-0.03)
    tube(f'g{k}', [b[k], b[k + 1]], 32 * LS, M_GREEN, BOLT, dy=0.05, ox=-14, oy=10)

# ---------------------------------------------------------------- the end card's lights, scaled to the bolt
def light(kind, name, energy, color=(1, 1, 1), size=1.0):
    ld = bpy.data.lights.new(name, kind); ld.energy = energy; ld.color = color
    if kind == 'AREA': ld.size = size
    if kind in ('SPOT', 'POINT'): ld.shadow_soft_size = size
    return link(bpy.data.objects.new(name, ld))
def aim(o, loc, tgt=(0, 0, 0)): o.location = Vector(loc); o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
S = 0.35   # the film lit a 2-unit wordmark from ~4 units; the bolt is ~0.6 units
RIMW = light('SPOT', 'rimWarm', 900 * S * S, (1.0, 0.70, 0.40), 0.2 * S); RIMW.data.spot_size = R(40); RIMW.data.spot_blend = 0.8
RIMS = light('SPOT', 'rimSea', 800 * S * S, (0.25, 0.85, 0.75), 0.2 * S); RIMS.data.spot_size = R(40); RIMS.data.spot_blend = 0.8
KEYO = light('AREA', 'keyO', 35 * S * S, (1.0, 0.96, 0.92), 1.2 * S)
KICK = light('AREA', 'kick', 300 * S * S, (1.0, 0.98, 0.95)); KICK.data.shape = 'RECTANGLE'; KICK.data.size = 0.06 * S; KICK.data.size_y = 5.0 * S
aim(RIMW, Vector((3.2, 2.6, 2.4)) * S); aim(RIMS, Vector((-3.2, 2.6, 2.0)) * S); aim(KEYO, Vector((-2.4, -3.4, 2.2)) * S)
aim(KICK, Vector((-0.6, -2.6, 1.0)) * S)

if LOOK == 'shiny':   # studio softboxes and strips: the long crisp highlights of a product shot
    KEYO.data.energy = 0; KICK.data.energy = 0
    def box(name, e, loc, w, h, col=(1, 1, 1)):
        l = light('AREA', name, e, col); l.data.shape = 'RECTANGLE'; l.data.size = w; l.data.size_y = h; aim(l, loc); return l
    box('key', 60, (-0.9, -1.6, 1.2), 0.9, 0.9, (1.0, 0.97, 0.92))
    box('stripL', 25, (-1.3, -0.9, 0.1), 0.06, 1.8)
    box('stripR', 18, (1.3, -1.0, 0.3), 0.06, 1.8)
    box('top', 30, (0.0, -0.4, 1.6), 1.2, 0.3)
    box('front', 8, (0.2, -2.0, -0.4), 1.4, 0.5, (1.0, 0.98, 0.95))

# ---------------------------------------------------------------- camera: straight on, the 320-unit box fills the frame
CAM_D = bpy.data.cameras.new('cam'); CAM_D.type = 'ORTHO'; CAM_D.ortho_scale = 320 * LS
CAM = link(bpy.data.objects.new('cam', CAM_D)); sc.camera = CAM; aim(CAM, (0, -6, 0))

# ---------------------------------------------------------------- the spin: angle = 360*TURNS*(1-p)^4, keyed per frame
def angle(f): p = min(1.0, f / (FRAMES - 1)); return 360 * TURNS * (1 - p) ** 4
sc.frame_start, sc.frame_end = 0, FRAMES - 1
for f in range(-1, FRAMES + 1):
    BOLT.rotation_euler = (0, 0, R(angle(max(0, f)) if f >= 0 else angle(0) + (angle(0) - angle(1))))
    BOLT.keyframe_insert('rotation_euler', index=2, frame=f)
def _fcurves(ad):
    act = ad.action
    if hasattr(act, 'fcurves'): return act.fcurves          # Blender < 5
    from bpy_extras.anim_utils import action_get_channelbag_for_slot  # Blender 5 slotted actions
    return action_get_channelbag_for_slot(act, ad.action_slot).fcurves
for fc in _fcurves(BOLT.animation_data):
    for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'

if not STILL:
    for f in range(FRAMES):
        sc.frame_set(f); sc.render.filepath = os.path.join(OUT, f'spin_{f:02d}.png'); bpy.ops.render.render(write_still=True)
for k, v in (('use_motion_blur', False),):
    for o in (sc.render, ee):
        try: setattr(o, k, v)
        except Exception: pass
sc.frame_set(FRAMES - 1); sc.render.filepath = os.path.join(OUT, 'rest.png'); bpy.ops.render.render(write_still=True)
print('DONE', OUT)
