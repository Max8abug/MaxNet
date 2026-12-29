"""Builds and path-traces the empty room behind the little door in the cellar.

    python vault.py <workdir> <width> <samples> <assets folder>

Writes vault.webp. Nothing is in the room yet: bare concrete, lit through the
open door behind the viewer. Shares the materials at the top of render.py.
"""
import os, sys
assets = sys.argv.pop()
here = os.path.dirname(os.path.abspath(__file__))
exec(open(f"{here}/render.py").read().split("\nROWS = ")[0])

W, H, NEAR, FAR = 3.4, 2.15, -4.1, 1.5
T = .1
box((0, FAR + T / 2, H / 2), (W + .4, T, H + .4), CONCRETE)
for s in (-1, 1): box((s * (W + T) / 2, (NEAR + FAR) / 2, H / 2), (T, FAR - NEAR + .4, H + .4), CONCRETE)
box((0, (NEAR + FAR) / 2, -T / 2), (W + .4, FAR - NEAR + .4, T), CONCRETE)
box((0, (NEAR + FAR) / 2, H + T / 2), (W + .4, FAR - NEAR + .4, T), CONCRETE)
# The wall behind the viewer, with the doorway the light comes through.
DW, DH, DX = .62, .98, .15
for s in (-1, 1):
    a = DX + s * DW / 2; b = s * (W / 2 + .1); box(((a + b) / 2, NEAR, H / 2), (abs(b - a), T, H + .4), CONCRETE)
box((DX, NEAR, (DH + H) / 2 + .1), (DW, T, H - DH + .2), CONCRETE)

def lamp(kind, location, energy, color, size, target=None):
    data = bpy.data.lights.new("lamp", kind); data.energy = energy; data.color = color
    if kind == "AREA": data.shape = "DISK"; data.size = size
    else: data.shadow_soft_size = size
    o = bpy.data.objects.new("lamp", data); scene.collection.objects.link(o); o.location = location
    if target: o.rotation_euler = (Vector(target) - Vector(location)).to_track_quat("-Z", "Y").to_euler()
    o.visible_camera = o.visible_glossy = False
lamp("POINT", (DX + .35, NEAR - 6, .62), 3600, (1, .45, .16), .10)               # the fire in the next room
lamp("AREA", (0, -1.0, H - .05), 42, (.45, .55, 1), 2.2, (0, -1.0, 0))            # just enough to see the corners
world = bpy.data.worlds.new("world"); scene.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)

camera = bpy.data.cameras.new("camera"); cam = bpy.data.objects.new("camera", camera); scene.collection.objects.link(cam); scene.camera = cam
cam.location = (0, -3.35, 1.02); cam.rotation_euler = (math.pi / 2, 0, 0); camera.lens = 30
r = scene.render; r.engine = "CYCLES"; r.resolution_x = width; r.resolution_y = round(width * .625); r.filepath = f"{out}/vault.png"
c = scene.cycles; c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = .02; c.use_denoising = True
c.max_bounces = 8; c.diffuse_bounces = 5; c.sample_clamp_indirect = 3
scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Medium High Contrast"; scene.view_settings.exposure = .5
bpy.ops.render.render(write_still=True)

from PIL import Image
Image.open(r.filepath).convert("RGB").save(f"{assets}/vault.webp", method=6, quality=82)
