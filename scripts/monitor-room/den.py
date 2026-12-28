"""Builds and path-traces the TV room behind the VIDEOS monitor (/videos).

    python den.py <workdir> <width> <samples> <assets folder>

Writes den.webp (the lamp only), den-tv.webp (the same view lit by the
television, laid over it while a tape plays) and den.json (where everything
the page adds lands, as fractions of the picture).
The shelves are empty in those. Every tape is rendered on its own in the place
where it will lie, with the shadow it casts, into den-tapes.webp and
den-tapes-tv.webp; the page shows as many as there are videos and writes the
names on them. A tape may only rest on tapes that come before it in PILE.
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
TX, TW, TH, TZ = .437, 1.00, .83, .723             # middle and size of the television's face, 4:3
SW, SH, SZ, FY = .80, .60, TZ + .045, -.46         # its glass, also 4:3; FY is the front
before = set(scene.objects)
box((0, -.24, .10), (1.02, .44, .20), VENEER, round_=.006)
for s in (-1, 1):
    bevel(box((s * .252, FY - .006, .098), (.485, .016, .165), VENEER), .004)
    cylinder((s * .05, FY - .022, .11), .011, .02, CHROME)
# recorder
box((0, -.25, .2585), (.86, .38, .097), CASE, round_=.006)
box((0, FY + .012, .2585), (.85, .012, .088), FACE, round_=.003)
bevel(box((-.20, FY + .003, .272), (.36, .010, .042), CASE), .003)                                   # tape door
box((-.20, FY - .003, .272), (.33, .004, .030), DARK)
CX, CZ, CW, CH = .115, .272, .15, .040
box((CX, FY + .003, CZ), (CW + .012, .008, CH + .010), DARK, round_=.002)                               # clock window
EX, EW, EH = .313, .17, .034
bevel(box((EX, FY + .003, CZ), (EW + .008, .010, EH + .008), DARK), .002)                                # the page puts the eject button here
for i in range(3): cylinder((.255 + i * .05, FY + .002, .243), .008, .014, CHROME)
text("MaxNet  HI-FI STEREO", (-.27, FY + .004, .2285), .013, CHROME, None)
text("VHS", (.39, FY + .004, .2285), .017, CHROME, None)
# television: a wooden 1970s set with the speaker and channel dials under the tube
RAIL, INW, INH = .028, TW - .056, TH - .06
bevel(box((0, FY / 2 + .02, TZ), (TW - .004, -FY - .12, TH - .004), VENEER), .008)
for s in (-1, 1):
    bevel(box((0, FY + .05, TZ + s * (TH / 2 - .015)), (TW, .13, .030), VENEER), .007)
    bevel(box((s * (TW / 2 - RAIL / 2), FY + .05, TZ), (RAIL, .128, TH - .06), VENEER_UP), .007)
STRIP = .09; APH, AZ = INH - STRIP, TZ + STRIP / 2      # height of the dials' strip, then of the wood around the tube and its middle
loft([ring(INW, APH, .003, FY + .022, AZ), ring(SW + .034, SH + .034, .062, FY + .020, SZ), ring(SW + .022, SH + .022, .058, FY + .010, SZ)], BROWN, None, cap=False)
loft([ring(SW + .022, SH + .022, .058, FY + .010, SZ), ring(SW + .010, SH + .010, .054, FY + .010, SZ), ring(SW, SH, .050, FY + .034, SZ)], BRASS, None, cap=False)
N = 28; v = []; f = []                              # bulging glass
for j in range(N + 1):
    for i in range(N + 1):
        a, b = i / N * 2 - 1, j / N * 2 - 1; v.append((a * (SW + .01) / 2, FY + .046 - .040 * (1 - (a * a + b * b) / 2), SZ + b * (SH + .01) / 2))
for j in range(N):
    for i in range(N): k = j * (N + 1) + i; f.append((k, k + 1, k + N + 2, k + N + 1))
obj("tube", v, f, TUBE, True)
PZ = TZ - INH / 2 + STRIP / 2                         # control strip
box((0, FY + .024, PZ), (INW, .012, STRIP), BROWN)
bevel(box((0, FY + .016, PZ + STRIP / 2 - .003), (INW - .03, .008, .004), BRASS), .001)
def dial(x, radius, marks):
    cylinder((x, FY + .008, PZ), radius, .010, BRASS, None, "Y", 64, .002)
    cylinder((x, FY + .000, PZ), radius * .93, .012, BLACK, None, "Y", 64, .002)
    for i, mark in enumerate(marks):
        a = math.tau * i / len(marks); text(mark, (x + radius * .77 * math.sin(a), FY - .0068, PZ + radius * .77 * math.cos(a)), radius * .28, CREAM, None)
    cylinder((x, FY - .016, PZ), radius * .50, .030, BRASS, None, "Y", 48, .004)
    box((x, FY - .036, PZ), (radius * .24, .022, radius * .98), BLACK, None, .003, (0, .52, 0))
dial(.405, .037, [str(n) for n in range(2, 14)])
dial(.318, .037, ["14", "20", "30", "40", "50", "60", "70", "83"])
for i in range(3): cylinder((.135 + i * .050, FY - .002, PZ), .014, .030, BRASS, None, "Y", 32, .003)
box((-.19, FY + .020, PZ), (.50, .008, STRIP - .022), BLACK)
for i in range(5): bevel(box((-.19, FY + .010, PZ + (i - 2) * .0135), (.498, .020, .0066), VENEER), .002)
# rabbit ears
top = TZ + TH / 2
cylinder((.02, -.26, top + .012), .055, .026, CASE, None, "Z", round_=.006)
for s, reach in ((-1, .46), (1, .38)): cable([(.02 + s * .012, -.26, top + .02), (.02 + s * reach * .5, -.25, top + .12), (.02 + s * reach, -.24, top + .24)], .0032, CHROME)
cable([(-.40, -.05, .30), (-.60, -.06, .12), (-.62, -.10, .012), (-.80, -.05, .010)], .005, RUBBER["black"])
for o in set(scene.objects) - before: o.location.x += TX

# ---------------------------------------------------------------- bookcase with three empty shelves
BX, BW, BD, T = -.543, .866, .26, .022              # middle, outside width, depth, board thickness
GAP, LOW = .335, .075
for s in (-1, 1): bevel(box((BX + s * (BW - T) / 2, -BD / 2, LOW + 1.5 * GAP), (T, BD, 3 * GAP + LOW * 2 - .02), SIDE), .003)
box((BX, -.008, LOW + 1.5 * GAP), (BW - T, .012, 3 * GAP), BACK)
for i in range(4): bevel(box((BX, -BD / 2, LOW + i * GAP), (BW - 2 * T, BD - .004, T), SHELF), .003)
bevel(box((BX, -BD + .012, LOW / 2 - .005), (BW - 2 * T, .02, LOW - .02), SHELF), .003)

# ---------------------------------------------------------------- video cassettes
K = 1.72 / 1000                                      # a little larger than life, so the labels can be read
CW_, CD, CT = 187 * K, 103 * K, 25 * K
def shell(name, rgb):
    n = Nodes(name).set(Roughness=.46, Specular_IOR_Level=.4)
    c = n.mix(n.ramp(n.noise(18, 8, .7), .45, .8), rgb + (1,), (.075, .072, .062, 1))
    n.color(n.dust(c, .9)[0]); n.bump(n.noise(500, 3), .25, .0005)
    return n.mat
SHELLS = [shell("tape-black", (.016, .016, .017)), shell("tape-grey", (.045, .046, .05)), shell("tape-brown", (.028, .019, .014))]
n = Nodes("paper").set(Roughness=.85); info = n.add("ShaderNodeObjectInfo")
tone = n.mix(info.outputs["Random"], (.60, .55, .42, 1), (.46, .40, .28, 1))
n.color(n.mix(n.ramp(n.noise(12, 9, .72), .5, .8), tone, (.24, .19, .115, 1))); LABEL = n.mat
STRIPES = [Nodes(f"stripe{i}").set(Base_Color=c + (1,), Roughness=.8).mat for i, c in enumerate([(.36, .05, .035), (.05, .15, .33), (.42, .21, .03), (.06, .20, .09), (.17, .07, .27)])]
WINDOW = Nodes("window").set(Base_Color=(.012, .011, .010, 1), Roughness=.12, Coat_Weight=1).mat
WOUND = Nodes("wound").set(Base_Color=(.045, .026, .017, 1), Roughness=.3).mat
HUB = Nodes("hub").set(Base_Color=(.55, .53, .47, 1), Roughness=.5).mat

def mm(*v): return tuple(a * K for a in v)
def cassette(index, wound):
    """One tape lying face up: x along the spine, the spine facing -y, the face +z. Returns its root and its two labels."""
    root = bpy.data.objects.new("tape", None); scene.collection.objects.link(root)
    body, stripe = SHELLS[(0, 0, 1, 0, 2)[index % 5]], STRIPES[index * 3 % 5]
    def part(at, size, mat, round_=0): return box(mm(*at), mm(*size), mat, root, round_ * K)
    for s in (-1, 1): part((0, 0, s * 6.35), (187, 103, 12.1), body, 1.6)                             # two halves with a seam
    part((0, 0, 0), (185.4, 101.4, 2), DARK)
    for s in (-1, 1):
        for i in range(6): part((s * (84 + i * 1.7), -51.5, 0), (.8, .9, 20), body, .2)               # grip ribs beside the spine label
        for i in range(9): part((s * 93.5, -20 + i * 4, 0), (.8, 1.6, 17), body, .2)
        part((s * 62, 3, 12.45), (46, 62, .5), DARK, 1)                                               # windows, with the reels behind
        part((s * 62, 3, 12.62), (43, 59, .5), WINDOW, .2)
        radius = 27 if (s < 0) == wound else 17
        cylinder(mm(s * 62, 3, 12.95), min(radius, 21) * K, .3 * K, WOUND, root, "Z", 48)
        cylinder(mm(s * 62, 3, 13.15), 11.5 * K, .5 * K, HUB, root, "Z", 40)
        cylinder(mm(s * 62, 3, 13.3), 8 * K, .5 * K, DARK, root, "Z", 40)
        for i in range(6):
            a = math.tau * i / 6 + index; box(mm(s * 62 + 7 * math.cos(a), 3 + 7 * math.sin(a), 13.5), mm(3.4, 1.8, .6), HUB, root, 0, (0, 0, a))
    part((0, 47.5, 12.5), (180, 5, .5), DARK); text("VHS", mm(78, -42, 12.7), 9 * K, HUB, root, (0, 0, 0))
    for i in range(12): part((-88 + i * 3, -42, 12.6), (1.3, 11, .7), body, .2)
    part((0, -51.75, 0), (160, .5, 21), LABEL); part((0, -51.95, 8.9), (160, .4, 1.6), stripe)          # spine label
    part((0, 2, 12.7), (76, 76, .6), LABEL); part((0, 34, 13.0), (76, 7, .4), stripe); part((0, 27.5, 13.0), (76, 2, .4), stripe)
    # corners of the writing: top left, top right, bottom left
    return root, [mm(-77, -52.1, 7.6), mm(77, -52.1, 7.6), mm(-77, -52.1, -9.8)], [mm(-35, 24, 13.2), mm(35, 24, 13.2), mm(-35, -34, 13.2)]

ON = [LOW + i * GAP + T / 2 for i in (2, 1, 0)]       # tops of the boards, upper shelf first
IN_L, IN_R = BX - BW / 2 + T, BX + BW / 2 - T
PILE = []                                            # (root, writing corners, name of the stack)
def flat(shelf, stack, x, level, yaw, dx=0, dy=0):
    i = len(PILE); root, spine, _ = cassette(i, i % 2 == 0)
    root.location = (x + dx, -BD + CD / 2 + .034 + dy, ON[shelf] + CT * (level + .5) + .0006); root.rotation_euler = (0, 0, math.radians(yaw)); PILE.append((root, spine, stack))
def faced(shelf, stack, x, level, roll, lean=15):
    """Propped up against the back with its face showing."""
    i = len(PILE); root, _, face = cassette(i, i % 2 == 0)
    a, b = math.radians(90 - lean), math.radians(roll)
    drop = (CD / 2 * math.sin(a) + CT / 2 * math.cos(a)) * math.cos(b) + CW_ / 2 * abs(math.sin(b))
    root.rotation_mode = "XYZ"; root.rotation_euler = (a, b, 0)
    root.location = (x, -.105, ON[shelf] + CT * level + drop + .001); PILE.append((root, face, stack))
def tilted(shelf, stack, x, roll, dy=0):
    """On its end, leaning over to the left with its spine showing."""
    i = len(PILE); root, spine, _ = cassette(i, i % 2 == 0); b = math.radians(roll)
    root.rotation_euler = (0, b, 0); root.location = (x, -BD + CD / 2 + .03 + dy, ON[shelf] + CW_ / 2 * math.sin(abs(b)) + CT / 2 * math.cos(b) + .001); PILE.append((root, spine, stack))

faced(0, "a", IN_R - .195, 0, -5)
A = IN_L + .195
for level, (yaw, dx) in enumerate([(4, .006), (-13, .016), (8, -.010), (-3, .034), (16, .008), (-9, -.008)]): flat(0, "b", A, level, yaw, dx)
C = IN_R - .200
flat(1, "c", C, 0, -5); flat(1, "c", C, 1, 12, -.022); flat(1, "d", A, 0, 7); flat(1, "d", A, 1, -14, .018)
faced(1, "d", A - .004, 2, 6)
for level, (yaw, dx) in enumerate([(-4, .010), (17, -.012), (-10, .006), (5, -.034)]): flat(1, "c", C, level + 2, yaw, dx)
for level, (yaw, dx) in enumerate([(-6, .004), (11, .016), (-3, -.012), (-15, .012), (8, .026)]): flat(2, "e", A, level, yaw, dx)
tilted(2, "f", A + .273, 61); tilted(2, "g", A + .335, 58, .012)
for root, *_ in PILE:
    for o in root.children: o.hide_render = True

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
tv = [lamp("AREA", (TX, FY - .05, SZ), 7, (.55, .70, 1), .6, (TX, -3, SZ - .5)),  # the picture lighting the room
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
places = {"screen": place(TX - SW / 2, TX + SW / 2, SZ - SH / 2, SZ + SH / 2, FY + .03),
           "clock": place(TX + CX - CW / 2, TX + CX + CW / 2, CZ - CH / 2, CZ + CH / 2, FY),
           "eject": place(TX + EX - EW / 2, TX + EX + EW / 2, CZ - EH / 2, CZ + EH / 2, FY),
           "tv": place(TX - TW / 2, TX + TW / 2, .20, TZ + TH / 2, FY),
           "case": place(BX - BW / 2, BX + BW / 2, .02, LOW + 3 * GAP + .03, -BD)}

from PIL import Image, ImageFilter
import numpy as np
for name, lit in (("den", False), ("den-tv", True)):
    for o in tv: o.hide_render = not lit
    r.filepath = f"{out}/{name}.png"; bpy.ops.render.render(write_still=True)
    Image.open(r.filepath).convert("RGB").save(f"{assets}/{name}.webp", method=6, quality=82)

# ---------------------------------------------------------------- one picture per tape
W, H = r.resolution_x, r.resolution_y
r.use_persistent_data = True; r.use_border = r.use_crop_to_border = True
def crop(x1, y1, x2, y2, path, mask=False):
    r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = (x1 + .01) / W, (x2 + .01) / W, 1 - (y2 - .01) / H, 1 - (y1 - .01) / H
    r.film_transparent = mask; c.use_denoising = not mask; c.samples = 24 if mask else samples; c.use_adaptive_sampling = not mask
    r.filepath = path; bpy.ops.render.render(write_still=True)
    image = Image.open(path).convert("RGBA"); assert image.size == (x2 - x1, y2 - y1), (image.size, x2 - x1, y2 - y1)
    return np.asarray(image, np.float32)
def spot(p):
    v = world_to_camera_view(scene, cam, Vector(p)); return v.x, 1 - v.y
def hull(points):
    points = sorted(set(points)); parts = []
    for run in (points, points[::-1]):
        side = []
        for p in run:
            while len(side) > 1 and (side[-1][0] - side[-2][0]) * (p[1] - side[-2][1]) - (side[-1][1] - side[-2][1]) * (p[0] - side[-2][0]) <= 0: side.pop()
            side.append(p)
        parts += side[:-1]
    return parts

room = {lit: np.asarray(Image.open(f"{out}/{name}.png").convert("RGB"), np.float32).copy() for name, lit in (("den", False), ("den-tv", True))}
everything = [o for o in scene.objects if o.type != "LIGHT"]
pieces, tapes = [], []
for index, (root, corners, stack) in enumerate(PILE):
    mine = set(root.children); m = root.matrix_world
    for o in mine: o.hide_render = False
    outline = hull([spot(m @ Vector((a * CW_ / 2, b * CD / 2, d * CT / 2))) for a in (-1, 1) for b in (-1, 1) for d in (-1, 1)])
    xs, ys = [p[0] * W for p in outline], [p[1] * H for p in outline]; margin = round(W * .014)
    area = (max(0, int(min(xs)) - margin), max(0, int(min(ys)) - margin), min(W, int(max(xs)) + margin), min(H, int(max(ys)) + margin))
    for o in everything: o.is_holdout = o not in mine
    alpha = crop(*area, f"{out}/piece.png", True)[..., 3:] / 255
    for o in everything: o.is_holdout = False
    pair = []
    for lit in (False, True):
        for o in tv: o.hide_render = not lit
        now = crop(*area, f"{out}/piece.png")[..., :3]
        view = room[lit][area[1]:area[3], area[0]:area[2]]
        # Outside the tape keep only how much darker it makes things: its shadow.
        shade = 1 - (now.mean(2) + 6) / (view.mean(2) + 6)
        shade = np.asarray(Image.fromarray((np.clip(shade * 1.1 - .05, 0, .9) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(W / 1200)), np.float32)[..., None] / 255
        across, down = (np.minimum(np.arange(n), np.arange(n)[::-1]) for n in (now.shape[1], now.shape[0]))
        edge = np.minimum(across[None, :], down[:, None])[..., None]
        shade = shade * np.clip(edge / (margin * .6), 0, 1)
        total = alpha + shade * (1 - alpha)
        pair.append(Image.fromarray(np.concatenate([now * alpha / np.maximum(total, 1e-3), total * 255], 2).clip(0, 255).astype(np.uint8), "RGBA"))
        view[:] = now
    pieces.append(pair)
    (ax, ay), (bx, by), (cx, cy) = (spot(m @ Vector(p)) for p in corners)
    l, t, w_, h_ = area[0] / W, area[1] / H, (area[2] - area[0]) / W, (area[3] - area[1]) / H
    tapes.append({"left": l, "top": t, "right": l + w_, "bottom": t + h_, "outline": [[(x - l) / w_, (y - t) / h_] for x, y in outline],
                  # where the writing starts, and its two sides in picture widths
                  "text": [ax, ay, bx - ax, (by - ay) * H / W, cx - ax, (cy - ay) * H / W],
                  "above": [k for k in range(index + 1, len(PILE)) if PILE[k][2] == stack]})

# Pack them all into one sheet.
x = y = tall = 0; spots = []
for dark, _ in pieces:
    if x + dark.width > W: x, y, tall = 0, y + tall, 0
    spots.append((x, y)); x += dark.width; tall = max(tall, dark.height)
sheet_h = y + tall
for which, name in enumerate(("den-tapes", "den-tapes-tv")):
    sheet = Image.new("RGBA", (W, sheet_h))
    for pair, where in zip(pieces, spots): sheet.paste(pair[which], where)
    sheet.save(f"{assets}/{name}.webp", method=6, quality=84, alpha_quality=85)
for tape, where in zip(tapes, spots): tape["sheet"] = [where[0] / W, where[1] / sheet_h]
def short(v): return round(v, 5) if isinstance(v, float) else [short(i) for i in v] if isinstance(v, list) else {k: short(i) for k, i in v.items()} if isinstance(v, dict) else v
json.dump(short({**places, "sheet": sheet_h / W, "drop": CT * (spot((1, -BD, 0))[0] - spot((0, -BD, 0))[0]), "tapes": tapes}), open(f"{assets}/den.json", "w"), indent=1)
