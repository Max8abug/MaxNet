# Monitor room picture

The `/room` page shows a rendered picture. These scripts make it; the site does
not run them.

```bash
python3.13 -m venv venv && venv/bin/pip install bpy==5.2.6 pillow
mkdir out && node screens.cjs out          # pictures on the lit screens (needs Playwright)
venv/bin/python render.py out 2400 56      # several minutes on 4 cores
venv/bin/python pack.py out ../../artifacts/photo-desktop/src/assets
```

For previews use a small width such as `900` and `30` samples. With `0` samples
only the masks (fog depth, screen glass) are rendered, which takes seconds. All
the `monitor-room*` files must come from the same scene: the page uses them to
line up the clickable screens, the static and the fog.

## Hidden room picture

`cellar.py` makes the room behind the smashed monitor (`/hearth`), using the
same setup and the materials from `render.py`. It writes straight to the assets
folder: the room by embers, the same view in firelight, and where the corkboard,
the little door and the fire are.

```bash
venv/bin/python cellar.py out 2000 32 ../../artifacts/photo-desktop/src/assets
```

`vault.py` makes the empty room behind the little door (`/hearth/below`).

```bash
venv/bin/python vault.py out 2000 48 ../../artifacts/photo-desktop/src/assets
```

## TV room picture

`den.py` makes the room behind the VIDEOS monitor (`/videos`) in the same way:
the room by lamplight, the same view lit by the television, and where the
screen, the recorder's clock and the shelves are. The shelves are empty in the
picture. Every cassette is rendered separately in its place in the pile, with its
shadow, into `den-tapes.webp` and `den-tapes-tv.webp`; the page shows one for
each video and writes the name on its label. To rearrange the pile, edit the
`flat`, `faced` and `tilted` lines: a tape may only rest on tapes listed before
it. The number of tapes per page follows from the pile. The final render takes
a while (about 70 pictures).

```bash
venv/bin/python den.py out 2000 40 ../../artifacts/photo-desktop/src/assets
```
