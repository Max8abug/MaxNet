# Monitor room picture

The `/room` page shows a rendered picture. These scripts make it; the site does
not run them.

```bash
python3.13 -m venv venv && venv/bin/pip install bpy==5.2.6 pillow
mkdir out && node screens.cjs out          # pictures on the lit screens (needs Playwright)
venv/bin/python render.py out 2400 56      # room.png + room.json, a few minutes on 4 cores
```

Use a small width such as `900` and `30` samples for previews. Then convert
`out/room.png` to `artifacts/photo-desktop/src/assets/monitor-room.webp` and copy
`out/room.json` to `monitor-room.json` beside it. The two must come from the same
render: the JSON tells the page where each lit screen is.
