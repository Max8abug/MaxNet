"""Builds and path-traces the monitor storeroom used by the /room test page.

    python render.py <workdir> <width> <samples>

<workdir> holds screen-*.png from screens.cjs and receives
  room.png    the picture (skipped when <samples> is 0)
  room.json   where each lit screen lands in the picture, as fractions
  masks.png   red: visible lit glass (not wires in front), green: distance
Run pack.py afterwards to turn these into the site's files.
Needs the `bpy` package (Blender 5.2).
"""
import bpy, json, math, random, sys
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

out, width, samples = sys.argv[-3], int(sys.argv[-2]), int(sys.argv[-1])
rng = random.Random(11)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------------------------------------------------------------- materials
class Nodes:
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.tree = self.mat.node_tree
        self.bsdf = next(n for n in self.tree.nodes if n.type == "BSDF_PRINCIPLED")
    def add(self, kind, **values):
        node = self.tree.nodes.new(kind)
        for key, value in values.items():
            if key in node.inputs: node.inputs[key].default_value = value
            else: setattr(node, key, value)
        return node
    def link(self, a, b): self.tree.links.new(a, b)
    def set(self, **values):
        for key, value in values.items(): self.bsdf.inputs[key.replace("_", " ")].default_value = value
        return self
    def noise(self, scale, detail=6, rough=.6, stretch=None):
        coord = self.add("ShaderNodeTexCoord")
        mapping = self.add("ShaderNodeMapping")
        info = self.add("ShaderNodeObjectInfo")
        self.link(coord.outputs["Object"], mapping.inputs["Vector"])
        self.link(info.outputs["Location"], mapping.inputs["Location"])
        if stretch: mapping.inputs["Scale"].default_value = stretch
        node = self.add("ShaderNodeTexNoise", Scale=scale, Detail=detail, Roughness=rough)
        self.link(mapping.outputs["Vector"], node.inputs["Vector"])
        return node.outputs[0]
    def ramp(self, source, low, high, a=(0, 0, 0, 1), b=(1, 1, 1, 1)):
        node = self.add("ShaderNodeValToRGB")
        node.color_ramp.elements[0].position, node.color_ramp.elements[1].position = low, high
        node.color_ramp.elements[0].color, node.color_ramp.elements[1].color = a, b
        self.link(source, node.inputs[0])
        return node.outputs[0]
    def mix(self, factor, a, b, blend="MIX"):
        node = self.add("ShaderNodeMix", data_type="RGBA", blend_type=blend)
        for index, value in ((0, factor), (6, a), (7, b)):
            if hasattr(value, "links"): self.link(value, node.inputs[index])
            else: node.inputs[index].default_value = value
        return node.outputs[2]
    def bump(self, source, strength, distance=.001):
        node = self.add("ShaderNodeBump", Strength=strength, Distance=distance)
        self.link(source, node.inputs["Height"])
        self.link(node.outputs[0], self.bsdf.inputs["Normal"])
    def dust(self, color, amount):
        """Settles on upward faces, in patches."""
        normal = self.add("ShaderNodeNewGeometry").outputs["Normal"]
        split = self.add("ShaderNodeSeparateXYZ"); self.link(normal, split.inputs[0])
        up = self.ramp(split.outputs["Z"], .25, .95)
        patch = self.ramp(self.noise(14), .2, .62, (.6, .6, .6, 1), (1, 1, 1, 1))
        factor = self.mix(1, up, patch, "MULTIPLY")
        factor = self.mix(1, factor, (amount,) * 3 + (1,), "MULTIPLY")
        return self.mix(factor, color, (.30, .285, .25, 1)), factor
    def color(self, source): self.link(source, self.bsdf.inputs["Base Color"])

def plastic(name, rgb, dust=.8):
    n = Nodes(name).set(Roughness=.42, Specular_IOR_Level=.45)
    # uneven yellowing, handling grime, dirt in every crease
    tint = n.mix(n.ramp(n.noise(3.5, 3), .35, .7), rgb + (1,), tuple(c * k for c, k in zip(rgb, (.86, .72, .48))) + (1,))
    smudge = n.ramp(n.noise(22, 8, .7), .5, .78)
    tint = n.mix(n.mix(1, smudge, (.62,) * 3 + (1,), "MULTIPLY"), tint, (.11, .085, .05, 1))
    drips = n.ramp(n.noise(26, 4, .6, (1, 1, .08)), .56, .75)
    tint = n.mix(n.mix(1, drips, (.6,) * 3 + (1,), "MULTIPLY"), tint, (.13, .095, .05, 1))
    ao = n.add("ShaderNodeAmbientOcclusion", Distance=.022, samples=6)
    crease = n.ramp(ao.outputs["AO"], .35, .85, (.24, .19, .13, 1), (1, 1, 1, 1))
    tint = n.mix(1, tint, crease, "MULTIPLY")
    tint, _ = n.dust(tint, dust)
    n.color(tint)
    n.link(n.ramp(n.noise(30, 8, .7), .3, .75, (.34,) * 3 + (1,), (.62,) * 3 + (1,)), n.bsdf.inputs["Roughness"])
    n.bump(n.noise(900, 2), .22, .0006)
    return n.mat

BEIGE = [plastic(f"beige{i}", c) for i, c in enumerate([(.56, .47, .31), (.52, .41, .235), (.60, .53, .39), (.47, .355, .19), (.55, .49, .36)])]
DARK = Nodes("dark").set(Base_Color=(.012, .011, .009, 1), Roughness=.6).mat
BUTTON = plastic("button", (.42, .36, .25), .5)
RUBBER = {}
for name, rgb in {"black": (.012, .012, .013), "grey": (.10, .10, .095), "beige": (.36, .31, .21)}.items():
    n = Nodes("cable-" + name).set(Roughness=.48)
    n.color(n.dust(n.mix(n.ramp(n.noise(40), .4, .8), rgb + (1,), tuple(c * .55 + .015 for c in rgb) + (1,)), .55)[0])
    RUBBER[name] = n.mat
METAL = Nodes("metal").set(Base_Color=(.55, .53, .48, 1), Metallic=1, Roughness=.33).mat

n = Nodes("steel").set(Roughness=.5, Metallic=.0)
paint = n.mix(n.ramp(n.noise(5), .3, .7), (.115, .135, .125, 1), (.08, .095, .09, 1))
rust = n.ramp(n.noise(11, 10, .72), .50, .60)
paint = n.mix(rust, paint, n.mix(n.ramp(n.noise(60), .3, .7), (.16, .062, .02, 1), (.055, .022, .01, 1)))
n.color(n.dust(paint, .85)[0]); n.bump(n.noise(70, 8), .35, .0012)
STEEL = n.mat

n = Nodes("concrete").set(Roughness=.9)
wall = n.mix(n.ramp(n.noise(1.6, 9, .65), .3, .72), (.17, .175, .155, 1), (.085, .09, .08, 1))
wall = n.mix(n.ramp(n.noise(4.5, 7, .72, (1, 1, .10)), .44, .66), wall, (.030, .031, .022, 1))   # water running down
wall = n.mix(n.ramp(n.noise(2.3, 10, .7), .57, .63), wall, (.055, .062, .030, 1))                  # mould
wall = n.mix(n.ramp(n.noise(3.1, 12, .68), .60, .615), wall, (.27, .255, .215, 1))                 # flaked paint
n.color(n.mix(n.ramp(n.noise(60, 8), .45, .8), wall, (.21, .205, .18, 1))); n.bump(n.noise(16, 12, .72), .7, .012)
CONCRETE = n.mat

def glass(name, image=None, strength=0):
    n = Nodes(name)
    if not image:  # an unpowered tube is grey-green phosphor behind thick glass
        n.set(Roughness=.32, Coat_Weight=1, Coat_Roughness=.045, Coat_IOR=1.55)
        base = n.mix(n.ramp(n.noise(9, 7), .35, .8), (.040, .047, .041, 1), (.085, .085, .066, 1))
        n.color(n.mix(n.ramp(n.noise(5, 9, .7, (1, 1, .35)), .45, .8, (0, 0, 0, 1), (.6, .6, .6, 1)), base, (.17, .155, .12, 1)))
        n.link(n.ramp(n.noise(13, 9, .75), .35, .75, (.03,) * 3 + (1,), (.17,) * 3 + (1,)), n.bsdf.inputs["Coat Roughness"])
        return n.mat
    n.set(Base_Color=(.01, .01, .01, 1), Roughness=.3, Coat_Weight=1, Coat_Roughness=.05)
    tex = n.add("ShaderNodeTexImage"); tex.image = bpy.data.images.load(f"{out}/screen-{image}.png")
    uv = n.add("ShaderNodeUVMap"); n.link(uv.outputs[0], tex.inputs[0])
    split = n.add("ShaderNodeSeparateXYZ"); n.link(uv.outputs[0], split.inputs[0])
    wave = n.add("ShaderNodeMath", operation="SINE"); scale = n.add("ShaderNodeMath", operation="MULTIPLY")
    scale.inputs[1].default_value = 190 * math.tau
    n.link(split.outputs["Y"], scale.inputs[0]); n.link(scale.outputs[0], wave.inputs[0])
    lines = n.ramp(wave.outputs[0], 0, 1, (.62,) * 3 + (1,), (1, 1, 1, 1))
    middle = n.add("ShaderNodeVectorMath", operation="DISTANCE"); middle.inputs[1].default_value = (.5, .5, 0)
    n.link(uv.outputs[0], middle.inputs[0])
    falloff = n.ramp(middle.outputs["Value"], .12, .74, (1, 1, 1, 1), (.16,) * 3 + (1,))
    n.link(n.mix(1, n.mix(1, tex.outputs[0], lines, "MULTIPLY"), falloff, "MULTIPLY"), n.bsdf.inputs["Emission Color"])
    n.bsdf.inputs["Emission Strength"].default_value = strength
    return n.mat
DEAD = glass("dead")

# ---------------------------------------------------------------- geometry
def obj(name, verts, faces, mat, smooth=False, parent=None):
    mesh = bpy.data.meshes.new(name); mesh.from_pydata(verts, [], faces); mesh.update()
    o = bpy.data.objects.new(name, mesh); scene.collection.objects.link(o)
    mesh.materials.append(mat)
    if smooth: mesh.shade_smooth()
    o.parent = parent
    return o

def bevel(o, size, segments=3):
    m = o.modifiers.new("bevel", "BEVEL"); m.width = size; m.segments = segments; m.limit_method = "ANGLE"
    return o

def box(center, size, mat, parent=None, round_=.0, rot=None):
    x, y, z = (s / 2 for s in size)
    v = [(a * x, b * y, c * z) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]
    o = obj("box", v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat, parent=parent)
    o.location = center
    if rot: o.rotation_euler = rot
    if round_: bevel(o, round_)
    return o

def ring(w, h, r, y, zc, n=9):
    points = []
    for cx, cz, start in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(n):
            a = math.radians(start + 90 * i / (n - 1))
            points.append((cx * (w / 2 - r) + r * math.cos(a), y, zc + cz * (h / 2 - r) + r * math.sin(a)))
    return points

def loft(rings, mat, parent, cap=True):
    n = len(rings[0]); verts = [p for r in rings for p in r]; faces = []
    for k in range(len(rings) - 1):
        for i in range(n):
            j = (i + 1) % n
            faces.append((k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i))
    if cap: faces.append(tuple(range(n)))
    o = obj("shell", verts, faces, mat, True, parent)
    m = o.modifiers.new("split", "EDGE_SPLIT"); m.split_angle = math.radians(38)
    return o

def cylinder(center, radius, depth, mat, parent=None, axis="Y", segments=40, round_=0):
    verts, faces = [], []
    for side in (-1, 1):
        for i in range(segments):
            a = math.tau * i / segments; c, s = radius * math.cos(a), radius * math.sin(a)
            verts.append({"Y": (c, side * depth / 2, s), "Z": (c, s, side * depth / 2), "X": (side * depth / 2, c, s)}[axis])
    for i in range(segments):
        j = (i + 1) % segments; faces.append((i, j, segments + j, segments + i))
    faces += [tuple(range(segments))[::-1], tuple(range(segments, 2 * segments))]
    o = obj("cyl", verts, faces, mat, True, parent); o.location = center
    m = o.modifiers.new("split", "EDGE_SPLIT"); m.split_angle = math.radians(40)
    if round_: bevel(o, round_, 2)
    return o

def text(value, location, size, mat, parent, rot=(math.pi / 2, 0, 0), font=None):
    curve = bpy.data.curves.new("text", "FONT"); curve.body = value; curve.size = size; curve.extrude = .0004
    curve.align_x = "CENTER"; curve.align_y = "CENTER"
    o = bpy.data.objects.new("text", curve); scene.collection.objects.link(o)
    o.location, o.rotation_euler, o.parent = location, rot, parent
    curve.materials.append(mat)
    return o

def cable(points, radius, mat, wobble=.0):
    curve = bpy.data.curves.new("cable", "CURVE"); curve.dimensions = "3D"
    curve.bevel_depth = radius; curve.bevel_resolution = 5; curve.resolution_u = 14; curve.use_fill_caps = True
    spline = curve.splines.new("BEZIER"); spline.bezier_points.add(len(points) - 1)
    for p, co in zip(spline.bezier_points, points):
        p.co = Vector(co) + Vector([rng.uniform(-wobble, wobble) for _ in range(3)])
        p.handle_left_type = p.handle_right_type = "AUTO"
    o = bpy.data.objects.new("cable", curve); scene.collection.objects.link(o); curve.materials.append(mat)
    return o

LIT = {}
def monitor(name, x, base, w, h, tone, style=0, yaw=0, y=0, depth=.40, lit=None, strength=3, note=None, roll=0, smashed=False):
    root = bpy.data.objects.new(name, None); scene.collection.objects.link(root)
    root.location = (x, y, base); root.rotation_euler = (0, math.radians(roll), math.radians(yaw))
    mat = BEIGE[tone]
    foot = .042; body = h - foot; zc = foot + body / 2
    chin = [.060, .075, .052][style]; side = [.034, .040, .046][style]; top = [.032, .036, .042][style]
    sw, sh = w - 2 * side, body - chin - top
    sz = foot + chin + sh / 2
    loft([ring(w * .50, body * .46, .02, depth, zc - .01), ring(w * .54, body * .50, .02, depth - .012, zc - .01),
          ring(w * .66, body * .66, .025, depth * .66, zc - .004), ring(w * .90, body * .90, .022, depth * .34, zc),
          ring(w * .945, body * .945, .018, .098, zc), ring(w * .945, body * .945, .018, .090, zc),
          ring(w * .965, body * .965, .014, .088, zc), ring(w * .965, body * .965, .014, .083, zc),   # moulding seam
          ring(w, body, .013, .080, zc), ring(w, body, .013, .009, zc), ring(w - .005, body - .005, .012, .0025, zc),
          ring(w - .014, body - .014, .011, 0, zc),
          ring(sw + .030, sh + .030, .023, 0, sz), ring(sw + .025, sh + .025, .022, .002, sz),
          ring(sw + .006, sh + .006, .019, .019, sz), ring(sw, sh, .018, .024, sz), ring(sw, sh, .018, .05, sz)], mat, root)
    # curved faceplate, bulging towards the viewer
    n = 220 if smashed else 28; verts, faces = [], []
    gw, gh = sw + .006, sh + .006
    for j in range(n + 1):
        for i in range(n + 1):
            u, v = 2 * i / n - 1, 2 * j / n - 1
            verts.append((u * gw / 2, .030 - .019 * (1 - .5 * u * u - .5 * v * v), sz + v * gh / 2))
    for j in range(n):
        for i in range(n):
            a = j * (n + 1) + i; faces.append((a, a + 1, a + n + 2, a + n + 1))
    if smashed:  # keep only jagged teeth of glass around the rim
        def kept(face):
            cx = sum(verts[i][0] for i in face) / 4 / gw * 2; cz_ = (sum(verts[i][2] for i in face) / 4 - sz) / gh * 2
            a = math.atan2(cz_ + .15, cx - .1); tooth = abs((a * 11 / math.tau + .3 * math.sin(a * 3)) % 1 - .5) * 2
            return math.hypot(cx - .1, cz_ + .15) > .42 + .62 * tooth
        faces = [f for f in faces if kept(f)]
        box((0, .09, sz), (sw * .98, .004, sh * .98), DARK, root)
        cylinder((.02, .07, sz - .01), .035, .05, METAL, root)
    tube = obj("tube", verts, faces, glass("lit-" + lit, lit, strength) if lit else DEAD, True, root)
    layer = tube.data.uv_layers.new(name="UVMap")
    for loop in tube.data.loops:
        cx, _, cz = verts[loop.vertex_index]
        layer.data[loop.index].uv = (cx / gw * 1.035 + .5, (cz - sz) / gh * 1.035 + .5)
    if lit: LIT[lit] = (root, sw, sh, sz); tube.pass_index = 1
    # swivel stand
    cylinder((0, .15, .009), .125 * w / .42, .018, mat, root, "Z", 64, .004)
    cylinder((0, .15, .030), .085 * w / .42, .030, mat, root, "Z", 48)
    # vents along the top of the rear housing
    for i in range(15):
        box(((i - 7) * w * .042, .150, foot + body * .955), (.0052, .075, .02), DARK, root, rot=(math.radians(-9), 0, 0))
    # controls
    cz = foot + (chin - .012) / 2 + .003
    led = Nodes("led-on" if lit else "led-off").set(Base_Color=(.05, .12, .05, 1), Roughness=.25)
    if lit: led.set(Emission_Color=(.25, 1, .3, 1), Emission_Strength=9)
    right = w / 2 - side * .9
    if style == 0:
        box((right - .014, -.001, cz), (.030, .009, .015), BUTTON, root, .0022)
        cylinder((right - .044, -.0005, cz), .0028, .004, led.mat, root)
        for i in range(4): box((-.03 + i * .019, -.0002, cz), (.012, .004, .006), BUTTON, root, .001)
    elif style == 1:
        box((0, .0005, foot + .036), (w - .05, .0022, .0014), DARK, root)
        for i in range(3): cylinder((right - .062 - i * .026, -.003, cz - .006), .0085, .012, BUTTON, root, "Y", 40, .0012)
        cylinder((right - .012, -.001, cz - .006), .0095, .008, BUTTON, root, "Y", 40, .001)
        cylinder((right - .034, -.0005, cz - .006), .0024, .004, led.mat, root)
    else:
        box((.0, -.0002, cz), (.092, .0025, .012), DARK, root, .001)
        for i in range(5): cylinder((-.034 + i * .017, -.002, cz), .0043, .006, BUTTON, root, "Y", 24, .0006)
        box((right - .010, -.001, cz), (.017, .010, .017), BUTTON, root, .002)
        cylinder((right - .030, -.0005, cz), .0026, .004, led.mat, root)
    badge = box((-w / 2 + side + .026, -.0002, cz), (.052, .0016, .011), METAL if style == 1 else BUTTON, root, .0006)
    text(["MaxView", "MAX-14", "MaxTron"][style], (-w / 2 + side + .026, -.0016, cz), .0088, DARK, root)
    for s in (-1, 1):  # sink marks / case screws
        cylinder((s * (w / 2 - .012), -.0001, foot + body - .013), .0026, .001, DARK, root, "Y", 16)
    if note:
        paper = Nodes("note").set(Base_Color=(.62, .50, .13, 1), Roughness=.8).mat
        N = 8; v = []; f = []
        for j in range(N + 1):
            for i in range(N + 1):
                s, t = i / N, j / N
                v.append(((s - .5) * .066, -.004 - .014 * (1 - t) ** 2, (t - .5) * .066))
        for j in range(N):
            for i in range(N): a = j * (N + 1) + i; f.append((a, a + 1, a + N + 2, a + N + 1))
        p = obj("note", v, f, paper, True, root); p.location = (sw * .33, -.001, sz + sh * .40); p.rotation_euler = (0, math.radians(5), 0)
        ink = text(note, (0, -.0085, -.002), .021, DARK, p, (math.radians(82), 0, 0))
    # leads leaving the back
    cable([(.05, depth - .01, zc), (.07, depth + .05, zc - .1), (.02 + rng.uniform(-.2, .2), depth + .07, -.02), (rng.uniform(-.3, .3), depth + .09, -.32), (rng.uniform(-.3, .3), depth + .1, -.6)], .0042, RUBBER["black"]).parent = root
    return root

def web(corner, a, b, spokes=8, rings=9):
    c, a, b = Vector(corner), Vector(a), Vector(b); ends = []
    for i in range(spokes):
        t = i / (spokes - 1); e = c + (a * (1 - t) + b * t) * (1.0 + .22 * math.sin(t * math.pi)) * rng.uniform(.86, 1.05); ends.append(e)
        cable([c, (c + e) / 2 + Vector((0, .006, -.004)), e], .00042, silk)
    for k in range(2, rings + 1):
        f = k / rings * .93
        for p, q in zip(ends, ends[1:]):
            if rng.random() < .14: continue
            p1, q1 = c + (p - c) * f, c + (q - c) * f
            cable([p1, c + ((p1 + q1) / 2 - c) * .93 + Vector((0, 0, -.003)), q1], .00034, silk)

ROWS = [0.0, .575, 1.15]
layout = [
    # x, row, w, h, tone, style, yaw
    ("a1", -1.19, 2, .43, .405, 1, 0, 15, {"lit": "visitors", "strength": 2.2}), ("a3", -.24, 2, .39, .37, 3, 1, -23, {}),
    ("a4", .235, 2, .43, .415, 0, 0, 9, {"note": "dead?"}),
    ("a5", .76, 2, .42, .40, 4, 1, -11, {"lit": "amber", "strength": 2.6}), ("a6", 1.22, 2, .42, .40, 1, 2, 157, {"y": .42}),
    ("b1", -1.17, 1, .44, .425, 0, 1, 12, {"lit": "green", "strength": 2.4}),
    ("main", 0, 1, .525, .475, 2, 0, 0, {"lit": "desktop", "strength": 1.15}),
    ("b3", .75, 1, .43, .41, 1, 2, -19, {}), ("b4", 1.21, 1, .39, .37, 4, 0, 27, {}),
    ("c1", -1.20, 0, .42, .40, 4, 2, 21, {"smashed": True}), ("c3", -.23, 0, .42, .395, 0, 2, -27, {}),
    ("c5", .55, 0, .41, .39, 2, 0, 7, {"roll": 90}), ("c6", 1.20, 0, .43, .41, 0, 1, -14, {"lit": "blue", "strength": 1.7}),
]
for name, x, row, w, h, tone, style, yaw, extra in layout:
    extra = {"y": rng.uniform(.01, .05) + abs(math.sin(math.radians(yaw))) * w * .32, **extra} if name != "main" else extra
    monitor(name, x, ROWS[row] + (w / 2 if extra.get("roll") else 0), w, h, tone, style, yaw, **extra)

# ---------------------------------------------------------------- other junk
def group(x, y, z, yaw=0, pitch=0, roll=0):
    g = bpy.data.objects.new("junk", None); scene.collection.objects.link(g)
    g.location = (x, y, z); g.rotation_euler = tuple(math.radians(a) for a in (pitch, roll, yaw)); return g
def drives(g, x, z, w, cd=2):
    for i in range(cd):
        box((x, -.001, z - i * .046), (w, .006, .041), BEIGE[2 - i], g, .0015)
        box((x, -.0045, z + .004 - i * .046), (w * .9, .001, .0015), DARK, g)
        box((x + w * .39, -.005, z - .012 - i * .046), (.014, .004, .006), BUTTON, g, .001)
    z -= cd * .046
    box((x, -.001, z + .006), (w * .72, .006, .027), BEIGE[1], g, .0015); box((x, -.0045, z + .010), (w * .62, .001, .004), DARK, g)
    box((x + w * .22, -.006, z - .001), (.013, .006, .006), BUTTON, g, .001)
def tower(x, z, yaw, tone, w=.19, h=.43, y=.02):
    g = group(x, y, z, yaw)
    bevel(box((0, .215, h / 2), (w - .006, .40, h - .004), BEIGE[tone], g), .003)
    bevel(box((0, .010, h / 2), (w, .024, h), BEIGE[tone], g), .006)
    drives(g, 0, h - .045, w * .80)
    box((0, -.0025, h * .42), (w * .8, .002, .0018), DARK, g)
    cylinder((w * .22, -.004, h * .33), .012, .010, BUTTON, g, "Y", 40, .0015); cylinder((w * .02, -.003, h * .33), .006, .008, BUTTON, g, "Y", 32, .001)
    for i in range(11): box((0, -.0022, .022 + i * .009), (w * .66, .002, .0042), DARK, g)
    return g
def desktop_case(x, z, yaw, tone, w=.42, h=.115, y=.02):
    g = group(x, y, z, yaw)
    bevel(box((0, .20, h / 2 + .006), (w - .006, .37, h - .004), BEIGE[tone], g), .003); bevel(box((0, .008, h / 2 + .006), (w, .022, h), BEIGE[tone], g), .005)
    drives(g, w * .27, h - .016, .150, 1)
    for i in range(16): box((-w * .40 + i * .0095, -.0035, h * .5), (.0045, .002, h * .62), DARK, g)
    box((w * .02, -.004, h * .34), (.020, .008, .020), BUTTON, g, .002)
    return g
def speaker(x, z, yaw, y=.03):
    g = group(x, y, z, yaw); bevel(box((0, .05, .095), (.095, .10, .19), BEIGE[3], g), .006)
    cylinder((0, -.001, .115), .036, .004, DARK, g, "Y", 48, .001); cylinder((0, -.003, .115), .012, .006, BUTTON, g, "Y", 32, .002)
    cylinder((0, -.001, .045), .016, .004, DARK, g, "Y", 32, .001); cylinder((.032, -.003, .018), .006, .008, BUTTON, g, "Y", 24)
def keyboard(x, y, z, yaw, pitch, roll=0, tone=1):
    g = group(x, y, z, yaw, pitch, roll); bevel(box((0, 0, 0), (.42, .155, .022), BEIGE[tone], g), .005)
    lost = {rng.randrange(105) for _ in range(9)}
    for row in range(5):
        for c in range(21):
            if row * 21 + c in lost: continue
            box((-.192 + c * .0192, .052 - row * .0205, .016), (.0164, .0174, .012), BEIGE[2] if 1 < c < 14 else BUTTON, g, .002)
PAPER = Nodes("paper").set(Roughness=.85); PAPER.color(PAPER.mix(PAPER.ramp(PAPER.noise(9), .4, .7), (.50, .46, .34, 1), (.27, .20, .10, 1))); PAPER = PAPER.mat
def sheet(x, y, z, yaw, curl, w=.21, h=.28, hang=False):
    N = 14; v = []; f = []
    for j in range(N + 1):
        for i in range(N + 1):
            a, b = i / N - .5, j / N
            v.append((a * w, -b * h, curl * math.sin(b * 2.6 + a * 2) + .003) if not hang else (a * w, -curl * b * b - .012 * math.sin(a * 5 + b * 4), -b * h))
    for j in range(N):
        for i in range(N): k = j * (N + 1) + i; f.append((k, k + 1, k + N + 2, k + N + 1))
    o = obj("sheet", v, f, PAPER, True); o.location = (x, y, z); o.rotation_euler = (0, 0, math.radians(yaw))
def printer(x, z, yaw, y=.04):
    g = group(x, y, z, yaw)
    bevel(box((0, .15, .055), (.41, .30, .11), BEIGE[3], g), .010); bevel(box((0, .19, .125), (.37, .20, .05), BEIGE[1], g), .014)
    box((-.02, .055, .112), (.30, .05, .012), DARK, g); cylinder((-.02, .075, .118), .014, .33, DARK, g, "X")
    cylinder((.200, .11, .118), .020, .026, BUTTON, g, "X", 32, .002)
    for i in range(3): box((.10 + i * .028, -.001, .078), (.020, .006, .009), BUTTON, g, .001)
    box((-.10, -.0005, .078), (.075, .002, .012), DARK, g, .001)
    for i in range(3):   # fan-fold paper spilling out of the front
        sheet(x - .03, y + .06, z + .132 - i * .002, yaw + i * 2 - 2, .012, .25, .13)
    sheet(x - .03, y - .066, z + .128, yaw - 1, .05, .25, .13, True)
def floppies(x, y, z, count):
    for i in range(count):
        tint = rng.choice([DARK, RUBBER["grey"], BEIGE[1], BEIGE[3]]); g = group(x + rng.uniform(-.006, .006), y, z + .0022 + i * .0037, rng.uniform(-14, 14))
        box((0, 0, 0), (.09, .094, .0033), tint, g, .0006)
card = Nodes("card").set(Roughness=.9); card.color(card.dust(card.mix(card.ramp(card.noise(6, 8, .7), .4, .66), (.27, .17, .085, 1), (.11, .065, .03, 1)), .6)[0]); CARD = card.mat
def junk_box(x, z, yaw, y=.03, w=.36, h=.21):
    g = group(x, y, z, yaw)
    for c, size in (((0, 0, h / 2), (w, .004, h)), ((0, .26, h / 2), (w, .004, h)), ((-w / 2, .13, h / 2), (.004, .26, h)), ((w / 2, .13, h / 2), (.004, .26, h))): box(c, size, CARD, g)
    box((.01, -.045, h - .035), (w * .98, .004, .10), CARD, g, 0, (math.radians(-48), math.radians(3), 0)); box((-w / 2 - .035, .13, h + .012), (.10, .25, .004), CARD, g, 0, (0, math.radians(-28), 0))
    text("CABLES", (-.03, -.003, h * .42), .042, DARK, g)
    for i in range(12):
        px, pz = x + rng.uniform(-.13, .13), z + h
        cable([(px, y + .1, pz - .09), (px + rng.uniform(-.07, .07), y + rng.uniform(.04, .1), pz + rng.uniform(.01, .07)), (px + rng.uniform(-.12, .12), y + rng.uniform(.02, .1), pz + rng.uniform(-.0, .05)), (px + rng.uniform(-.12, .12), y + .12, pz - .08)], .0045, rng.choice([RUBBER["black"], RUBBER["grey"], RUBBER["beige"]]), .01)

tower(-.80, ROWS[2], 13, 1); speaker(-.625, ROWS[2], -22); floppies(-.80, .13, ROWS[2] + .432, 8)
printer(-.735, ROWS[1], -9)
desktop_case(-.735, ROWS[0], 8, 3); desktop_case(-.72, ROWS[0] + .121, -5, 1); keyboard(-.74, .10, ROWS[0] + .262, -16, 5)
junk_box(.225, ROWS[0], -7); keyboard(.27, .15, ROWS[0] + .27, 20, 62, 24, 3)
tower(.83, ROWS[0], -15, 4, .18, .39); speaker(-.36, ROWS[1], 24); floppies(-.355, -.01, ROWS[1], 5)
sheet(.42, -.066, ROWS[1] - .004, 0, .05, .15, .2, True); sheet(-1.02, .0, ROWS[2] + .002, 24, .01, .2, .10); sheet(1.0, -.066, ROWS[2] - .003, 0, .035, .19, .15, True)

# cobwebs strung across shelf corners and between cases
silk = Nodes("silk").set(Base_Color=(.55, .55, .5, 1), Roughness=.7, Alpha=.5).mat
for x, z, sx in ((-.465, ROWS[1] + .528, 1), (.465, ROWS[1] + .528, -1), (-1.44, ROWS[1] + .528, 1), (-.515, ROWS[2] + .528, -1), (.515, ROWS[0] + .528, 1), (-.465, ROWS[0] + .528, 1), (1.44, ROWS[2] + .528, -1)):
    s_ = rng.uniform(.13, .21); web((x, -.05, z), (sx * s_, .02, -.004), (0, .01, -s_ * rng.uniform(.8, 1.2)))
for x1, z1, x2, z2 in ((-.98, 1.52, -.90, 1.60), (-.05, 1.50, .06, 1.54), (.93, .92, 1.05, .90), (-.27, .97, -.40, .77), (.27, .95, .42, 1.09)):
    for i in range(5): cable([(x1, .05 + i * .012, z1 - i * .012), ((x1 + x2) / 2, .05, (z1 + z2) / 2 - .02 - i * .006), (x2, .06, z2 - i * .015)], .00045, silk)

# shelving
for z in ROWS + [1.725]:
    bevel(box((0, .22, z - .004), (3.3, .56, .008), STEEL), .001)
    bevel(box((0, -.062, z - .022), (3.3, .004, .044), STEEL), .0012)
    box((0, -.050, z - .043), (3.3, .024, .003), STEEL)
for x in (-1.47, -.49, .49, 1.47):
    for y in (-.068, .50):
        box((x, y, .8), (.040, .004, 2.8), STEEL)
        box((x - .019, y + .018, .8), (.003, .036, 2.8), STEEL)
        if y < 0:
            for i in range(46):
                z = -.4 + i * .05
                if min(abs(z - (r - .022)) for r in ROWS) > .03: cylinder((x + .003, y - .0022, z), .0058, .001, DARK, None, "Y", 20)
            for r in ROWS:
                for s in (-.009, .011): cylinder((x + s, y - .005, r - .022 + s * .4), .0068, .006, METAL, None, "Y", 6)

keyboard(.355, .03, ROWS[1] + .213, 4, 97, 86)

# room
box((0, .98, .8), (9, .05, 5), CONCRETE)
box((0, -1.5, 2.55), (9, 6, .05), CONCRETE)
box((0, -1.5, -.75), (9, 6, .05), CONCRETE)
for z, r in ((1.98, .035), (2.08, .018)): cylinder((0, .82, z), r, 9, STEEL, None, "X", 40)

# ---------------------------------------------------------------- cables
def plug(at, mat, turn=0):
    root = bpy.data.objects.new("plug", None); scene.collection.objects.link(root); root.location = at; root.rotation_euler = (0, math.radians(turn), turn)
    bevel(box((0, 0, -.018), (.026, .017, .036), mat, root), .005)
    for s in (-1, 1): box((s * .0065, 0, -.046), (.0015, .006, .020), METAL, root)
def hang(x, y, end, radius, mat, drift=.05, tail=None):
    top = 1.85; pts = [(x, y, top)]
    steps = 5
    for i in range(1, steps + 1): pts.append((x + drift * math.sin(i * 1.7 + x * 9), y + rng.uniform(-.02, .02), top + (end - top) * i / steps))
    pts[-1] = (pts[-1][0], y, end)
    cable(pts, radius, mat); plug((pts[-1][0], y, end), mat, rng.uniform(-14, 14))
B, G, C = RUBBER["black"], RUBBER["grey"], RUBBER["beige"]
hang(-.98, -.14, .98, .0052, B); hang(-.52, -.17, .70, .0060, B, .03); hang(-.36, -.12, 1.10, .0040, C, .025)
hang(.475, -.15, 1.01, .0050, G, .03); hang(.98, -.16, .62, .0062, B, .04); hang(1.33, -.13, 1.22, .0045, C)
hang(-1.36, -.2, .36, .0055, G, .03); hang(.57, -.18, .33, .0048, B, .025)
hang(-.80, -.95, 1.12, .0060, B, .03); hang(1.02, -.9, 1.0, .0060, B, .03)     # close to the viewer, out of focus
def swag(x1, z1, x2, z2, sag, y, radius, mat):
    cable([(x1 + (x2 - x1) * t, y + .03 * math.sin(t * 7), z1 + (z2 - z1) * t - sag * 4 * t * (1 - t)) for t in [i / 8 for i in range(9)]], radius, mat, .008)
swag(-1.7, 1.75, -.5, 1.86, .24, -.13, .0068, B); swag(-1.65, 1.8, -.1, 1.84, .30, -.10, .0045, G)
swag(-.7, 1.84, .55, 1.84, .16, -.15, .0075, B); swag(.1, 1.84, 1.7, 1.78, .27, -.12, .0060, B); swag(.45, 1.85, 1.6, 1.86, .17, -.18, .0040, C)
for i in range(7):  # bundle sagging along the wall
    swag(-1.9, 1.62 - i * .012, 1.9, 1.52 + i * .02, .10 + i * .035, .80 + i * .012, .006, rng.choice([B, G, B, C]))
for x1, x2, row in ((-1.0, -.62, 1), (.62, 1.03, 1), (-.47, -.28, 2), (.5, .9, 2), (-1.1, -.5, 2)):  # loops over shelf lips
    z = ROWS[row]
    cable([(x1, .12, z + .006), (x1 + .02, -.05, z + .008), (x1 + .04, -.085, z - .05), ((x1 + x2) / 2, -.095, z - rng.uniform(.13, .2)), (x2 - .03, -.085, z - .04), (x2, -.05, z + .008), (x2 + .03, .12, z + .006)], .0045, rng.choice([B, G, C]))

# ---------------------------------------------------------------- light and camera
def area(location, target, size, energy, color):
    data = bpy.data.lights.new("area", "AREA"); data.shape = "RECTANGLE"; data.size, data.size_y = size; data.energy = energy; data.color = color
    o = bpy.data.objects.new("area", data); scene.collection.objects.link(o); o.location = location
    o.rotation_euler = (Vector(target) - Vector(location)).to_track_quat("-Z", "Y").to_euler()
area((-1.9, -2.6, 2.35), (0, .1, .8), (1.1, .7), 21, (.70, .83, 1.0))      # high window, evening
area((1.7, -3.6, 1.2), (0, 0, .8), (.5, 1.7), 5, (1.0, .72, .42))        # doorway behind the viewer
area((0, .35, 2.4), (0, .9, .8), (2.6, .2), 7, (.75, .85, .8))           # spill down the wall
area((.1, -1.5, 2.45), (0, .1, .7), (.5, .5), 2.6, (1.0, .80, .56))          # tired ceiling bulb
for name, color, energy in (("visitors", (.72, .3, 1), .9), ("desktop", (.35, 1, .95), 1.5), ("green", (.2, 1, .42), 1.0), ("amber", (1, .52, .12), 1.0), ("blue", (.25, .45, 1), 1.3)):
    # Coloured spill on the bezel, shelf and neighbours; never seen directly.
    root, sw, sh, sz = LIT[name]
    data = bpy.data.lights.new(name, "POINT"); data.energy = energy; data.color = color; data.shadow_soft_size = .14
    o = bpy.data.objects.new(name, data); scene.collection.objects.link(o); o.location = root.location + Vector((0, -.27, sz))
    o.visible_glossy = o.visible_camera = False
world = bpy.data.worlds.new("world"); scene.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (.022, .028, .030, 1)

camera = bpy.data.cameras.new("camera"); cam = bpy.data.objects.new("camera", camera); scene.collection.objects.link(cam); scene.camera = cam
cam.location = (0, -3.35, .87); cam.rotation_euler = (math.pi / 2, 0, 0)
camera.lens = 43; camera.dof.use_dof = True; camera.dof.focus_distance = 3.35; camera.dof.aperture_fstop = 2.2

r = scene.render; r.engine = "CYCLES"; r.resolution_x = width; r.resolution_y = round(width * .625); r.filepath = f"{out}/room.png"
c = scene.cycles; c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = .02; c.use_denoising = True
c.max_bounces = 6; c.diffuse_bounces = 3; c.glossy_bounces = 3; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 4
scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Medium High Contrast"; scene.view_settings.exposure = .45

bpy.context.view_layer.update()
places = {}
for name, (root, sw, sh, sz) in LIT.items():
    pts = [world_to_camera_view(scene, cam, root.matrix_world @ Vector((sx * sw / 2, .022, sz + s * sh / 2))) for sx, s in ((-1, 1), (1, 1), (1, -1), (-1, -1))]
    places[name] = [[round(p.x, 5), round(1 - p.y, 5)] for p in pts]
json.dump(places, open(f"{out}/room.json", "w"), indent=1)

def render_masks():
    mat = bpy.data.materials.new("masks"); mat.use_nodes = True; tree = mat.node_tree; tree.nodes.clear()
    info, view = tree.nodes.new("ShaderNodeObjectInfo"), tree.nodes.new("ShaderNodeCameraData")
    depth, rgb = tree.nodes.new("ShaderNodeMapRange"), tree.nodes.new("ShaderNodeCombineColor")
    glow, end = tree.nodes.new("ShaderNodeEmission"), tree.nodes.new("ShaderNodeOutputMaterial")
    depth.inputs["From Min"].default_value, depth.inputs["From Max"].default_value = 3.1, 4.35
    for a, b in ((info.outputs["Object Index"], rgb.inputs[0]), (view.outputs["View Z Depth"], depth.inputs["Value"]),
                 (depth.outputs["Result"], rgb.inputs[1]), (rgb.outputs[0], glow.inputs[0]), (glow.outputs[0], end.inputs[0])): tree.links.new(a, b)
    bpy.context.view_layer.material_override = mat
    r.resolution_x, r.resolution_y, r.filepath = 1600, 1000, f"{out}/masks.png"
    c.samples, c.use_denoising, c.max_bounces = 24, False, 0
    scene.view_settings.view_transform = "Raw"; scene.view_settings.look = "None"; scene.view_settings.exposure = 0
    bpy.ops.render.render(write_still=True)

if samples == 0:
    render_masks(); sys.exit()
bpy.ops.render.render(write_still=True)

# Light scattering in the lens: a soft halo around anything bright.
import numpy as np
image = bpy.data.images.load(f"{out}/room.png", check_existing=False)
iw, ih = image.size
px = np.empty(iw * ih * 4, np.float32); image.pixels.foreach_get(px); px = px.reshape(ih, iw, 4)
bright = np.clip(px[..., :3] - .42, 0, None)
def blur(a, sigma):
    k = np.exp(-.5 * (np.arange(-3 * sigma, 3 * sigma + 1) / sigma) ** 2); k /= k.sum()
    for axis in (0, 1):
        n = a.shape[axis]; f = np.fft.rfft(a, n + len(k), axis=axis)
        kf = np.fft.rfft(k, n + len(k)).reshape([-1 if i == axis else 1 for i in range(3)])
        a = np.take(np.fft.irfft(f * kf, n + len(k), axis=axis), np.arange(n) + len(k) // 2, axis=axis)
    return a
halo = sum(blur(bright, max(1, int(iw * s))) * w for s, w in ((.004, .16), (.016, .16), (.05, .22)))
grain = np.random.default_rng(3).normal(0, .007, (ih, iw, 1))
px[..., :3] = np.clip(1 - (1 - px[..., :3]) * (1 - np.clip(halo, 0, 1)) + grain, 0, 1)
image.pixels.foreach_set(px.astype(np.float32).ravel()); image.filepath_raw = f"{out}/room.png"; image.save()

render_masks()
