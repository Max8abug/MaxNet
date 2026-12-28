"""Builds and path-traces the hidden room behind the smashed monitor (/hearth).

    python cellar.py <workdir> <width> <samples> <assets folder>

Writes cellar.webp (embers only), cellar-fire.webp (the same view in firelight,
laid over it and flickered by the page) and cellar.json (where the corkboard
and the fireplace opening land, as fractions).
Shares the materials and shapes defined at the top of render.py.
"""
import os, sys
assets = sys.argv.pop()
here = os.path.dirname(os.path.abspath(__file__))
exec(open(f"{here}/render.py").read().split("\nROWS = ")[0])

# ---------------------------------------------------------------- materials
def per_piece(n, a, b):
    """A colour between a and b for every separate piece of a mesh."""
    return n.mix(n.add("ShaderNodeNewGeometry").outputs["Random Per Island"], a, b)

def brick(name, a, b, soot):
    n = Nodes(name).set(Roughness=.88)
    c = n.mix(n.ramp(n.noise(9, 8, .7), .35, .75), per_piece(n, a, b), (.035, .028, .024, 1))
    c = n.mix(n.ramp(n.noise(3, 9, .7), .56, .64), c, (.20, .185, .16, 1))              # old whitewash
    c = n.mix(n.ramp(n.noise(4, 7, .7, (1, 1, .15)), .5, .72), c, (.018, .017, .013, 1))  # damp running down
    c = n.mix(soot, c, (.008, .007, .006, 1))
    n.color(c); n.bump(n.noise(55, 10, .75), .8, .006)
    return n.mat
WALL = brick("wall", (.15, .062, .038, 1), (.075, .042, .034, 1), .12)
BREAST = brick("breast", (.19, .075, .042, 1), (.10, .048, .034, 1), 0)
SOOT = brick("soot", (.06, .035, .026, 1), (.035, .026, .022, 1), .55)
MORTAR = Nodes("mortar").set(Roughness=.95, Base_Color=(.055, .05, .043, 1)).mat

def wood(name, a, b, scale=(1, 14, 14)):
    n = Nodes(name).set(Roughness=.72)
    c = n.mix(n.ramp(n.noise(7, 9, .7, scale), .3, .72), a, b)
    c = n.mix(n.ramp(n.noise(5, 8, .7), .5, .8), c, (.018, .012, .008, 1))
    n.color(n.dust(c, .35)[0]); n.bump(n.noise(16, 9, .7, scale), .7, .004)
    return n.mat
BEAM = wood("beam", (.12, .062, .03, 1), (.035, .02, .012, 1))
FRAME = wood("frame", (.16, .085, .04, 1), (.06, .033, .018, 1))
UPRIGHT = wood("upright", (.16, .085, .04, 1), (.06, .033, .018, 1), (14, 14, 1))

n = Nodes("cork").set(Roughness=.95)
c = n.mix(n.ramp(n.noise(130, 5, .8), .38, .66), (.20, .115, .055, 1), (.085, .042, .018, 1))
n.color(n.mix(n.ramp(n.noise(4, 8, .7), .45, .75), c, (.05, .028, .014, 1))); n.bump(n.noise(150, 4, .8), .7, .003)
CORK = n.mat

n = Nodes("stone").set(Roughness=.8)
c = n.mix(n.ramp(n.noise(6, 9, .7), .3, .7), per_piece(n, (.12, .115, .105, 1), (.075, .072, .068, 1)), (.03, .028, .025, 1))
n.color(n.dust(c, .3)[0]); n.bump(n.noise(20, 10, .72), .8, .006)
STONE = n.mat

n = Nodes("bark").set(Roughness=.95)
char = n.ramp(n.noise(26, 8, .75), .40, .56)
n.color(n.mix(char, (.012, .010, .009, 1), (.055, .032, .018, 1))); n.bump(n.noise(30, 9, .75), 1, .012)
ember = n.ramp(n.noise(17, 9, .75), .55, .66)
n.link(n.mix(ember, (0, 0, 0, 1), (1, .13, .012, 1)), n.bsdf.inputs["Emission Color"]); n.bsdf.inputs["Emission Strength"].default_value = 5
BURNT = n.mat
n = Nodes("coals").set(Roughness=.95, Base_Color=(.02, .017, .015, 1))
n.link(n.mix(n.ramp(n.noise(45, 6, .7), .46, .62), (0, 0, 0, 1), (1, .16, .015, 1)), n.bsdf.inputs["Emission Color"]); n.bsdf.inputs["Emission Strength"].default_value = 7
COALS = n.mat
LOG = wood("log", (.13, .085, .05, 1), (.05, .032, .02, 1), (14, 14, 1))
n = Nodes("wax").set(Base_Color=(.42, .36, .25, 1), Roughness=.45, Subsurface_Weight=.4); WAX = n.mat
n = Nodes("flame"); n.set(Base_Color=(0, 0, 0, 1), Emission_Color=(1, .55, .16, 1), Emission_Strength=14); FLAME = n.mat
n = Nodes("paint").set(Roughness=.7, Emission_Strength=.5)
worn = n.ramp(n.noise(38, 9, .8), .40, .60)
n.color(n.mix(worn, (.20, .07, .34, 1), (.075, .040, .036, 1))); n.link(n.mix(worn, (.26, .05, .62, 1), (.012, .004, .02, 1)), n.bsdf.inputs["Emission Color"]); PAINT = n.mat

# ---------------------------------------------------------------- brickwork
FLOOR = .13
def bricks(x1, x2, z1, z2, y, mat, skip=None, w=.118, h=.040, depth=.05, gap=.007):
    """A running-bond wall facing the viewer, one mesh; skip(x1, x2, z) leaves holes."""
    v, f = [], []
    def add(a, b, z):
        if b - a < .012: return
        d, t = rng.uniform(-.0035, .0035), rng.uniform(-.0016, .0016)
        k = len(v)
        for x in (a + gap / 2, b - gap / 2):
            for yy in (y + d, y + depth):
                for zz in (z + gap / 2, z + h - gap / 2): v.append((x, yy, zz + (t if x == a + gap / 2 else -t)))
        f.extend(tuple(k + i for i in q) for q in [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    row = 0; z = z1
    while z < z2 - .01:
        x = x1 - (w / 2 if row % 2 else 0)
        while x < x2:
            a, b = max(x, x1), min(x + w, x2)
            for a, b in (skip(a, b, z + h / 2) if skip else [(a, b)]): add(a, b, z)
            x += w
        z += h; row += 1
    o = obj("bricks", v, f, mat); bevel(o, .0035, 2)
    return o

bricks(-1.9, 1.9, FLOOR - .02, 2.0, 0, WALL); box((0, .045, 1), (4, .06, 2.4), MORTAR)

# chimney breast with an arched opening. Everything from here to the corkboard is
# built around x = 0 and then moved to the right-hand end of the wall.
FX = .84
before = set(scene.objects)
BX, BY, OW, SPRING, RISE = .50, -.20, .315, .63, .11
ARC = (OW ** 2 + RISE ** 2) / (2 * RISE); ARC_Z = SPRING + RISE - ARC          # a shallow arc of a circle
def around(a, b, z):
    half = OW if z < SPRING else math.sqrt(max(0, (ARC + .080) ** 2 - (z - ARC_Z) ** 2))
    return [(p, q) for p, q in ((a, min(b, -half)), (max(a, half), b)) if q > p] if half else [(a, b)]
bricks(-BX, BX, FLOOR + .09, 2.0, BY, BREAST, around)
for s in (-1, 1):
    box((s * (BX - .008), BY / 2 + .02, 1), (.012, -BY - .01, 2.2), MORTAR)
    for row in range(48):  # brick ends down the sides
        box((s * (BX - .004), BY / 2 + .012, FLOOR + .11 + row * .04), (.018, .168, .033), BREAST, round_=.003)
    box((s * (BX + OW) / 2, BY + .03, .45), (BX - OW - .01, .02, .7), MORTAR)
SPREAD = math.asin(OW / ARC)
for i in range(15):  # soldier course over the arch
    a = SPREAD * ((i + .5) / 7.5 - 1)
    box(((ARC + .042) * math.sin(a), BY + .012, ARC_Z + (ARC + .042) * math.cos(a)), (.045, .075, .084), BREAST, round_=.004, rot=(0, a, 0))
v = []; f = []                               # mortar filling behind the arch
for i in range(41):
    a = SPREAD * (i / 20 - 1); v += [(ARC * math.sin(a), BY + .035, ARC_Z + ARC * math.cos(a)), (BX * (i / 20 - 1), BY + .035, 1.05)]
for i in range(40): f.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
obj("spandrel", v, f, MORTAR)

# firebox
bricks(-.40, .40, FLOOR, 1.0, .17, SOOT)
for s in (-1, 1): box((s * (OW + .03), .025, .5), (.05, .36, .9), SOOT)
box((0, .03, .95), (.8, .36, .05), SOOT)
box((0, -.02, FLOOR + .06), (.72, .42, .06), SOOT)

# hearth stones and floor
for i in range(4): box((-.465 + i * .31, -.38, FLOOR + .045), (.303, .40, .09), STONE, round_=.010, rot=(0, 0, rng.uniform(-.012, .012)))
for i in range(-9, 10):
    for j in range(6):
        box((i * .24 + (.12 if j % 2 else 0), -.12 - j * .24, FLOOR - .03 + rng.uniform(-.003, .003)), (.232, .232, .06), STONE, round_=.007)

# mantel: one heavy beam on two stone brackets
bevel(box((0, BY - .075, .985), (1.22, .21, .085), BEAM), .009, 2)
for s in (-1, 1): box((s * .43, BY - .05, .90), (.09, .12, .09), STONE, round_=.012)

# ---------------------------------------------------------------- fire
def log(x, y, z, length, radius, yaw, pitch, mat=BURNT):
    n = 26; m = 12; verts = []; faces = []
    lumps = [1 + rng.uniform(-.09, .09) for _ in range(n)]
    for j in range(m + 1):
        for i in range(n):
            a = math.tau * i / n; r = radius * lumps[i] * (1 + .05 * math.sin(j * 1.3 + i * .5))
            verts.append(((j / m - .5) * length, r * math.cos(a), r * math.sin(a)))
    for j in range(m):
        for i in range(n): faces.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
    faces += [tuple(range(n))[::-1], tuple(range(m * n, (m + 1) * n))]
    o = obj("log", verts, faces, mat, True); o.location = (x, y, z); o.rotation_euler = (0, math.radians(pitch), math.radians(yaw))
    o.modifiers.new("split", "EDGE_SPLIT").split_angle = math.radians(45)
BED = FLOOR + .10
for _ in range(150):
    s = rng.uniform(.010, .026); x = rng.gauss(0, .11)
    box((max(-.26, min(.26, x)), rng.uniform(-.12, .08), BED + rng.uniform(0, .022) * (1 - abs(x) * 2)), (s, s, s * .8), COALS, round_=.003, rot=[rng.uniform(0, 3) for _ in range(3)])
def lean(foot, top, radius):  # a log from one point to another
    way = Vector(top) - Vector(foot); middle = (Vector(top) + Vector(foot)) / 2
    log(*middle, way.length, radius, math.degrees(math.atan2(way.y, way.x)), -math.degrees(math.asin(way.z / way.length)))
for x, y, r in ((-.165, -.045, .024), (.170, -.035, .026), (-.075, -.115, .021), (.085, -.112, .022), (-.105, .075, .023), (.110, .080, .021)):
    lean((x, y, BED + .012), (-x * .16 + rng.uniform(-.012, .012), -y * .2, BED + .255 + rng.uniform(-.02, .03)), r)
log(-.02, .02, BED + .030, .30, .028, 14, 0)
for i in range(13):  # ring of stones, open at the back
    a = math.radians(-205 + i * 230 / 12); w = rng.uniform(.030, .040)
    o = box((.238 * math.cos(a), .02 + .165 * math.sin(a), BED + .010), (w * 1.75, w * 1.4, w * 1.35), STONE, None, .013, (rng.uniform(-.2, .2), rng.uniform(-.2, .2), a + math.pi / 2 + rng.uniform(-.3, .3)))
    o.modifiers["bevel"].segments = 4
IRON = Nodes("iron").set(Base_Color=(.018, .017, .016, 1), Metallic=.7, Roughness=.55).mat

# firewood by the wall, and a poker
for row, count in enumerate((4, 3, 2)):
    for i in range(count):
        r = .036 + rng.uniform(-.004, .004)
        cylinder((-.07 - FX + (i - (count - 1) / 2) * .08, -.17 + rng.uniform(-.02, .02), FLOOR + .037 + row * .066), r, .26, LOG, None, "Y", 11, .004)
cable([(-.555, -.05, .72), (-.54, -.09, .45), (-.525, -.14, FLOOR + .01)], .006, IRON); cable([(-.555, -.05, .72), (-.562, -.045, .76), (-.55, -.04, .775), (-.54, -.045, .755)], .005, IRON)

# ---------------------------------------------------------------- on and above the mantel
LIGHTS = []
def candle(x, h, r=.017, y=BY - .08):
    base = 1.0275; cylinder((x, y, base + h / 2), r, h, WAX, None, "Z", 30, .003); cylinder((x, y, base + .003), r * 1.9, .006, IRON, None, "Z", 30)
    for i in range(4):
        a = rng.uniform(0, 6.28); k = rng.uniform(.3, .8) * h
        cable([(x + r * math.cos(a), y + r * math.sin(a), base + h - .001), (x + (r + .002) * math.cos(a), y + (r + .002) * math.sin(a), base + h - k)], .0032, WAX)
    cable([(x, y, base + h), (x + .001, y, base + h + .009)], .0009, DARK)
    v = []; f = []; rings = 10
    for j in range(rings + 1):
        t = j / rings; q = .0068 * math.sin(math.pi * min(1, t ** .62)) + .0001
        for i in range(12): v.append((x + q * math.cos(math.tau * i / 12), y + q * math.sin(math.tau * i / 12), base + h + .006 + t * .034))
    for j in range(rings):
        for i in range(12): f.append((j * 12 + i, j * 12 + (i + 1) % 12, (j + 1) * 12 + (i + 1) % 12, (j + 1) * 12 + i))
    obj("flame", v, f, FLAME, True)
    data = bpy.data.lights.new("candle", "POINT"); data.energy = .22; data.color = (1, .55, .2); data.shadow_soft_size = .012
    o = bpy.data.objects.new("candle", data); scene.collection.objects.link(o); o.location = (x, y - .03, base + h + .03)
candle(-.50, .10); candle(-.445, .055, .02); candle(-.39, .13, .015); candle(.47, .08, .019); candle(.41, .045, .016)

# an onion daubed on the bricks, with the layers showing
def daub(points, radius=.0075):
    o = cable([(x * .92, BY - .0045, 1.34 + z * .92) for x, z in points], radius, PAINT, .003); o.scale = (1, .0, 1); o.location.y = BY - .006
for k, r in ((1, .0085), (.66, .0065), (.33, .0055)):
    side = [(0, .175), (.022 * k, .125), (.075 * k, .075), (.135 * k, .0), (.115 * k, -.085), (.045 * k, -.13), (0, -.138)]
    daub(side, r); daub([(-x, z) for x, z in side], r)
daub([(-.03, .225), (-.006, .19), (0, .165)]); daub([(.035, .215), (.008, .185), (0, .165)]); daub([(.002, .24), (0, .165)], .006)
for s in (-.035, 0, .035): daub([(s * .4, -.138), (s, -.175)], .0045)

for o in set(scene.objects) - before: o.location.x += FX

# ---------------------------------------------------------------- corkboard
PX, PZ, PW, PH = -.07, 1.04, .54, .76
box((PX, -.012, PZ), (PW, .02, PH), CORK)
for s in (-1, 1):
    bevel(box((PX, -.02, PZ + s * (PH / 2 + .014)), (PW + .09, .04, .045), FRAME), .004)
    bevel(box((PX + s * (PW / 2 + .014), -.021, PZ), (.045, .04, PH - .015), UPRIGHT), .004)

# ---------------------------------------------------------------- cables and ceiling
for x, z, end in ((-1.32, 1.9, 1.64), (-.42, 1.9, 1.52), (.24, 1.9, 1.40)): cable([(x, -.1, z), (x + .02, -.09, (z + end) / 2), (x - .015, -.1, end)], .005, RUBBER["black"])
cable([(-1.9, -.06, 1.62), (-1.0, -.05, 1.66), (-.1, -.06, 1.61), (.32, -.10, 1.69), (FX, -.26, 1.66), (1.36, -.10, 1.70), (1.9, -.05, 1.68)], .0065, RUBBER["black"])
box((0, -1.6, 2.1), (6, 4, .05), CONCRETE)

# ---------------------------------------------------------------- light and camera
def lamp(kind, location, energy, color, size, target=None):
    data = bpy.data.lights.new("lamp", kind); data.energy = energy; data.color = color
    if kind == "AREA": data.shape = "DISK"; data.size = size
    else: data.shadow_soft_size = size
    o = bpy.data.objects.new("lamp", data); scene.collection.objects.link(o); o.location = location
    if target: o.rotation_euler = (Vector(target) - Vector(location)).to_track_quat("-Z", "Y").to_euler()
    o.visible_camera = o.visible_glossy = False
    return o
lamp("AREA", (-1.0, -3.0, 1.9), 13, (.45, .60, 1.0), 1.2, (0, 0, .9))          # what little there is besides the fire
lamp("POINT", (-1.05, -.45, .95), 1.1, (.52, .18, 1.0), .2)                     # from the chat box floating on the left
fire = [lamp("POINT", (FX - .08, -.03, BED + .30), 5, (1, .36, .08), .07), lamp("POINT", (FX + .09, -.05, BED + .22), 4, (1, .33, .07), .06),
        lamp("POINT", (FX - .05, -.50, .62), 9, (1, .42, .13), .16),
        lamp("AREA", (.45, -1.9, .75), 18, (1, .45, .16), .7, (-.25, 0, 1.0))]                       # its glow on the rest of the room
world = bpy.data.worlds.new("world"); scene.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (.006, .007, .011, 1)

camera = bpy.data.cameras.new("camera"); cam = bpy.data.objects.new("camera", camera); scene.collection.objects.link(cam); scene.camera = cam
cam.location = (0, -3.35, .87); cam.rotation_euler = (math.pi / 2, 0, 0); camera.lens = 43
r = scene.render; r.engine = "CYCLES"; r.resolution_x = width; r.resolution_y = round(width * .625)
c = scene.cycles; c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = .02; c.use_denoising = True
c.max_bounces = 6; c.diffuse_bounces = 3; c.glossy_bounces = 2; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 3
scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Medium High Contrast"; scene.view_settings.exposure = .5

bpy.context.view_layer.update()
def place(x1, x2, z1, z2, y):
    a, b = (world_to_camera_view(scene, cam, Vector(p)) for p in ((x1, y, z2), (x2, y, z1)))
    return dict(zip(("left", "top", "right", "bottom"), (round(v, 5) for v in (a.x, 1 - a.y, b.x, 1 - b.y))))
json.dump({"board": place(PX - PW / 2, PX + PW / 2, PZ - PH / 2, PZ + PH / 2, -.022),
           "fire": place(FX - OW, FX + OW, BED, SPRING + RISE, 0)}, open(f"{assets}/cellar.json", "w"), indent=1)

from PIL import Image
for name, lit in (("cellar", False), ("cellar-fire", True)):
    for o in fire: o.hide_render = not lit
    r.filepath = f"{out}/{name}.png"; bpy.ops.render.render(write_still=True)
    Image.open(r.filepath).convert("RGB").save(f"{assets}/{name}.webp", method=6, quality=82)
