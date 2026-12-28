"""Builds and path-traces the TV room behind the VIDEOS monitor (/videos).

    python den.py <workdir> <width> <samples> <assets folder>

Writes den.webp (the lamp only), den-tv.webp (the same view lit by the
television, laid over it while a tape plays) and den.json (where the screen,
the recorder's clock and the three shelves land, as fractions).
The shelves are empty: the page puts the tapes on them.
Shares the materials and shapes defined at the top of render.py.
"""
import os, sys
assets = sys.argv.pop()
here = os.path.dirname(os.path.abspath(__file__))
exec(open(f"{here}/render.py").read().split("\nROWS = ")[0])

# ---------------------------------------------------------------- materials
def grimy(n, c, film=.55):
    """Years of neglect: old water runs, dark handling grime and a grey film of dust in patches."""
    c = n.mix(n.ramp(n.noise(4.5, 7, .72, (1, 1, .12)), .50, .74), c, (.020, .018, .013, 1))
    c = n.mix(n.ramp(n.noise(3.2, 10, .74), .50, .78), c, (.026, .021, .015, 1))
    return n.mix(n.mix(1, n.ramp(n.noise(7, 10, .78), .34, .74), (film,) * 3 + (1,), "MULTIPLY"), c, (.125, .118, .098, 1))
def wood(name, a, b, stretch, gloss=.62, dust=1):
    n = Nodes(name).set(Roughness=gloss)
    c = n.mix(n.ramp(n.noise(6, 9, .68, stretch), .3, .72), a, b)
    c = grimy(n, c)
    n.color(n.dust(c, dust)[0]); n.bump(n.noise(16, 9, .7, stretch), .35, .002)
    return n.mat
ALONG, UP = (1, 14, 14), (14, 14, 1)
PANEL = [wood(f"panel{i}", a, b, (12, 12, .8), .6) for i, (a, b) in enumerate([((.13, .062, .026, 1), (.062, .028, .012, 1)), ((.105, .05, .022, 1), (.05, .023, .011, 1)), ((.15, .075, .032, 1), (.075, .035, .015, 1))])]
SHELF, SIDE = wood("shelf", (.19, .10, .045, 1), (.09, .045, .02, 1), ALONG), wood("side", (.19, .10, .045, 1), (.09, .045, .02, 1), UP)
BACK = wood("back", (.075, .038, .018, 1), (.035, .018, .009, 1), UP, .8)
VENEER, VENEER_UP = wood("veneer", (.10, .045, .018, 1), (.035, .016, .008, 1), ALONG), wood("veneer-up", (.10, .045, .018, 1), (.035, .016, .008, 1), UP)
CASE = plastic("case", (.036, .035, .033), 1)
FACE = plastic("face", (.055, .054, .051), 1)
CHROME = Nodes("chrome").set(Base_Color=(.5, .48, .44, 1), Metallic=1, Roughness=.28).mat
n = Nodes("carpet").set(Roughness=1)
n.color(n.mix(n.ramp(n.noise(8, 8, .7), .35, .75), n.mix(n.ramp(n.noise(90, 5), .35, .65), (.10, .045, .022, 1), (.055, .025, .014, 1)), (.03, .018, .012, 1))); n.bump(n.noise(170, 4, .8), 1, .01)
CARPET = n.mat
BROWN = plastic("brown", (.062, .040, .025), 1)
BLACK = Nodes("black").set(Base_Color=(.014, .013, .012, 1), Roughness=.38).mat
CREAM = Nodes("cream").set(Base_Color=(.62, .54, .38, 1), Roughness=.6, Emission_Color=(.62, .5, .3, 1), Emission_Strength=.12).mat
n = Nodes("brass").set(Metallic=1, Roughness=.34)
n.color(n.mix(n.ramp(n.noise(26, 8, .7), .4, .7), (.52, .38, .19, 1), (.20, .13, .065, 1))); BRASS = n.mat
n = Nodes("tube").set(Base_Color=(.012, .014, .014, 1), Roughness=.16, Coat_Weight=1, Coat_Roughness=.05); TUBE = n.mat

# ---------------------------------------------------------------- room: panelled wall, skirting, carpet
x = -1.5
while x < 1.5:
    w = rng.choice((.09, .13, .17)); box((x + w / 2, .012, .8), (w - .007, .024, 1.9), PANEL[rng.randrange(3)], round_=.003); x += w
box((0, .035, .8), (4, .02, 2.2), DARK)
bevel(box((0, -.012, .045), (4, .03, .10), VENEER), .006)
box((0, -1.4, -.01), (5, 3, .02), CARPET)

# ---------------------------------------------------------------- television on a low cabinet, with a recorder between
TX, TW, TH, TZ = .37, 1.13, .72, .675              # middle and size of the television's face
SW, SH, SZ, FY, SX = .80, .60, TZ, -.46, -.102     # its glass, SX left of the middle; FY is the front
before = set(scene.objects)
box((0, -.24, .10), (1.10, .44, .20), VENEER, round_=.006)
for s in (-1, 1):
    bevel(box((s * .272, FY - .006, .098), (.525, .016, .165), VENEER), .004)
    cylinder((s * .05, FY - .022, .11), .011, .02, CHROME)
# recorder
box((0, -.25, .2585), (.86, .38, .097), CASE, round_=.006)
box((0, FY + .012, .2585), (.85, .012, .088), FACE, round_=.003)
bevel(box((-.20, FY + .003, .272), (.36, .010, .042), CASE), .003)                                   # tape door
box((-.20, FY - .003, .272), (.33, .004, .030), DARK)
CX, CZ, CW, CH = .115, .272, .15, .040
box((CX, FY + .003, CZ), (CW + .012, .008, CH + .010), DARK, round_=.002)                               # clock window
for i in range(5): bevel(box((.245 + i * .036, FY + .002, .277), (.028, .014, .015), BUTTON if i == 1 else CHROME), .002)
for i in range(3): cylinder((.255 + i * .05, FY + .002, .243), .008, .014, CHROME)
text("MaxNet  HI-FI STEREO", (-.27, FY + .004, .2285), .013, CHROME, None)
text("VHS", (.39, FY + .004, .2285), .017, CHROME, None)
# television: a wooden 1970s set, tube on the left and channel dials over a speaker on the right
RAIL, INW, INH = .028, TW - .056, TH - .07
bevel(box((0, FY / 2 + .02, TZ), (TW - .004, -FY - .12, TH - .004), VENEER), .008)
for s in (-1, 1):
    bevel(box((0, FY + .05, TZ + s * (TH / 2 - .0175)), (TW, .13, .035), VENEER), .007)
    bevel(box((s * (TW / 2 - RAIL / 2), FY + .05, TZ), (RAIL, .128, TH - .07), VENEER_UP), .007)
inside = set(scene.objects)
AWD = SW + .07
loft([ring(AWD, INH, .003, FY + .022, SZ), ring(SW + .034, SH + .026, .105, FY + .020, SZ), ring(SW + .022, SH + .016, .10, FY + .010, SZ)], BROWN, None, cap=False)
loft([ring(SW + .022, SH + .016, .10, FY + .010, SZ), ring(SW + .010, SH + .008, .095, FY + .010, SZ), ring(SW, SH, .09, FY + .034, SZ)], BRASS, None, cap=False)
N = 28; v = []; f = []                              # bulging glass
for j in range(N + 1):
    for i in range(N + 1):
        a, b = i / N * 2 - 1, j / N * 2 - 1; v.append((a * (SW + .01) / 2, FY + .046 - .040 * (1 - (a * a + b * b) / 2), SZ + b * (SH + .01) / 2))
for j in range(N):
    for i in range(N): k = j * (N + 1) + i; f.append((k, k + 1, k + N + 2, k + N + 1))
obj("tube", v, f, TUBE, True)
for o in set(scene.objects) - inside: o.location.x += SX
PWD = INW - AWD; PX = TW / 2 - RAIL - PWD / 2         # control panel
box((PX, FY + .024, TZ), (PWD, .012, INH), BROWN)
bevel(box((PX, FY + .018, TZ + .145), (PWD - .022, .008, .335), BRASS), .003)
bevel(box((PX, FY + .015, TZ + .145), (PWD - .034, .008, .323), BROWN), .003)
def dial(z, radius, marks):
    cylinder((PX, FY + .008, z), radius, .010, BRASS, None, "Y", 64, .002)
    cylinder((PX, FY + .000, z), radius * .93, .012, BLACK, None, "Y", 64, .002)
    for i, mark in enumerate(marks):
        a = math.tau * i / len(marks); text(mark, (PX + radius * .77 * math.sin(a), FY - .0068, z + radius * .77 * math.cos(a)), radius * .27, CREAM, None)
    cylinder((PX, FY - .016, z), radius * .50, .030, BRASS, None, "Y", 48, .004)
    box((PX, FY - .036, z), (radius * .24, .022, radius * .98), BLACK, None, .004, (0, .52, 0))
dial(TZ + .225, .070, [str(n) for n in range(2, 14)])
dial(TZ + .070, .058, ["14", "20", "30", "40", "50", "60", "70", "83"])
for i in range(3): cylinder((PX - .052 + i * .052, FY - .002, TZ - .052), .015, .030, BRASS, None, "Y", 32, .003)
box((PX, FY + .020, TZ - .196), (PWD - .022, .008, .222), BLACK)
for i in range(15): bevel(box((PX, FY + .010, TZ - .094 - i * .0146), (PWD - .024, .020, .0072), VENEER), .002)
# rabbit ears
top = TZ + TH / 2
cylinder((.02, -.26, top + .012), .055, .026, CASE, None, "Z", round_=.006)
for s, reach in ((-1, .46), (1, .38)): cable([(.02 + s * .012, -.26, top + .02), (.02 + s * reach * .5, -.25, top + .12), (.02 + s * reach, -.24, top + .24)], .0032, CHROME)
cable([(-.40, -.05, .30), (-.60, -.06, .12), (-.62, -.10, .012), (-.80, -.05, .010)], .005, RUBBER["black"])
for o in set(scene.objects) - before: o.location.x += TX

# ---------------------------------------------------------------- bookcase with three empty shelves
BX, BW, BD, T = -.632, .70, .20, .022              # middle, outside width, depth, board thickness
GAP, LOW = .335, .075
for s in (-1, 1): bevel(box((BX + s * (BW - T) / 2, -BD / 2, LOW + 1.5 * GAP), (T, BD, 3 * GAP + LOW * 2 - .02), SIDE), .003)
box((BX, -.008, LOW + 1.5 * GAP), (BW - T, .012, 3 * GAP), BACK)
for i in range(4): bevel(box((BX, -BD / 2, LOW + i * GAP), (BW - 2 * T, BD - .004, T), SHELF), .003)
bevel(box((BX, -BD + .012, LOW / 2 - .005), (BW - 2 * T, .02, LOW - .02), SHELF), .003)

# ---------------------------------------------------------------- cobwebs
silk = Nodes("silk").set(Base_Color=(.55, .55, .5, 1), Roughness=.7, Alpha=.5).mat
R, L, TOP = BX + BW / 2 - T, BX - BW / 2 + T, LOW + 3 * GAP - T / 2
for x, y, z, sx, size in ((R, -BD + .02, TOP, -1, .15), (L, -BD + .02, TOP - GAP, 1, .13), (R, -BD + .02, TOP - 2 * GAP, -1, .17), (L, -BD + .02, TOP - 2 * GAP, 1, .10)):
    web((x, y, z), (sx * size, .02, -.004), (0, .01, -size * .95))
web((TX - TW / 2, FY + .02, TZ + TH / 2), (-.17, .20, .005), (-.02, .06, -.24)); web((TX + .30, FY + .03, .31), (.13, .02, 0), (0, .02, -.09), 6, 6)

# ---------------------------------------------------------------- light and camera
def lamp(kind, location, energy, color, size, target=None):
    data = bpy.data.lights.new("lamp", kind); data.energy = energy; data.color = color
    if kind == "AREA": data.shape = "DISK"; data.size = size
    else: data.shadow_soft_size = size
    o = bpy.data.objects.new("lamp", data); scene.collection.objects.link(o); o.location = location
    if target: o.rotation_euler = (Vector(target) - Vector(location)).to_track_quat("-Z", "Y").to_euler()
    o.visible_camera = o.visible_glossy = False
    return o
lamp("AREA", (-1.2, -1.6, 1.75), 15, (1, .72, .44), .35, (-.4, 0, .55))         # a lamp out of view on the left
lamp("AREA", (1.3, -2.6, 1.5), 9, (.80, .92, .86), 1.0, (.3, 0, .6))            # another across the room
tv = [lamp("AREA", (TX + SX, FY - .05, SZ), 7, (.55, .70, 1), .6, (TX + SX, -3, SZ - .5)),  # the picture lighting the room
      lamp("AREA", (TX - .1, -1.5, 1.0), 13, (.50, .66, 1), .9, (-.35, 0, .55))]
world = bpy.data.worlds.new("world"); scene.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (.008, .008, .011, 1)

camera = bpy.data.cameras.new("camera"); cam = bpy.data.objects.new("camera", camera); scene.collection.objects.link(cam); scene.camera = cam
cam.location = (0, -5.6, .90); cam.rotation_euler = (math.pi / 2, 0, 0); camera.lens = 97; camera.shift_y = -.145
r = scene.render; r.engine = "CYCLES"; r.resolution_x = width; r.resolution_y = round(width * .625)
c = scene.cycles; c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = .02; c.use_denoising = True
c.max_bounces = 6; c.diffuse_bounces = 3; c.glossy_bounces = 3; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 3
scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Medium High Contrast"; scene.view_settings.exposure = .6

bpy.context.view_layer.update()
def place(x1, x2, z1, z2, y):
    a, b = (world_to_camera_view(scene, cam, Vector(p)) for p in ((x1, y, z2), (x2, y, z1)))
    return dict(zip(("left", "top", "right", "bottom"), (round(v, 5) for v in (a.x, 1 - a.y, b.x, 1 - b.y))))
inner = BW / 2 - T
json.dump({"screen": place(TX + SX - SW / 2, TX + SX + SW / 2, SZ - SH / 2, SZ + SH / 2, FY + .03),
           "clock": place(TX + CX - CW / 2, TX + CX + CW / 2, CZ - CH / 2, CZ + CH / 2, FY),
           "shelves": [place(BX - inner, BX + inner, LOW + i * GAP + T / 2, LOW + (i + 1) * GAP - T / 2, -BD) for i in (2, 1, 0)],
           "tv": place(TX - TW / 2, TX + TW / 2, .20, TZ + TH / 2, FY),
           "case": place(BX - BW / 2, BX + BW / 2, .02, LOW + 3 * GAP + .03, -BD)}, open(f"{assets}/den.json", "w"), indent=1)

from PIL import Image
for name, lit in (("den", False), ("den-tv", True)):
    for o in tv: o.hide_render = not lit
    r.filepath = f"{out}/{name}.png"; bpy.ops.render.render(write_still=True)
    Image.open(r.filepath).convert("RGB").save(f"{assets}/{name}.webp", method=6, quality=82)
