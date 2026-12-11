import bpy, json, math, os, sys
from pathlib import Path

# Kullanim: blender --background --python inspect_blends.py -- <klasor_veya_blend_dosyalari...>
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
files = []
for item in argv:
    p = Path(item)
    if p.is_dir():
        files.extend(str(x) for x in sorted(p.glob("*.blend")))
    elif p.is_file():
        files.append(str(p))

if not files:
    print("Kullanim: blender --background --python inspect_blends.py -- <sahne.blend | sahneler_klasoru>")
    sys.exit(0)

report = []
for f in files:
    if not os.path.exists(f): continue
    bpy.ops.wm.open_mainfile(filepath=f)
    sc = bpy.context.scene
    cam = sc.camera
    cam_info = None
    if cam:
        cam_info = {
            "name": cam.name,
            "lens": round(cam.data.lens, 1),
            "dof": cam.data.dof.use_dof,
            "loc": [round(x, 3) for x in cam.location],
            "rot_deg": [round(math.degrees(x), 1) for x in cam.rotation_euler],
        }
    objs = []
    for o in sc.objects:
        if o.type == "MESH":
            dims = [round(x, 3) for x in o.dimensions]
            mats = [m.name for m in o.data.materials if m]
            objs.append({"name": o.name, "verts": len(o.data.vertices), "dims": dims, "mats": mats})
    lights = []
    for o in sc.objects:
        if o.type == "LIGHT":
            lights.append({"name": o.name, "type": o.data.type, "energy": round(o.data.energy, 1), "color": [round(c, 2) for c in o.data.color], "loc": [round(x, 2) for x in o.location]})
    mats_info = {}
    for m in bpy.data.materials:
        if not m.use_nodes: continue
        b = m.node_tree.nodes.get("Principled BSDF")
        if b:
            bc = b.inputs["Base Color"].default_value
            r = b.inputs["Roughness"].default_value
            has_tex = any(n.type == "TEX_IMAGE" for n in m.node_tree.nodes)
            has_bump = any(n.type in ("BUMP", "NORMAL_MAP", "DISPLACEMENT") for n in m.node_tree.nodes)
            mats_info[m.name] = {"rgb": [round(bc[0], 2), round(bc[1], 2), round(bc[2], 2)], "rough": round(r, 2), "tex": has_tex, "bump": has_bump}
    cols = {c.name: [o.name for o in c.objects] for c in bpy.data.collections}
    report.append({"file": Path(f).name, "engine": sc.render.engine, "samples": sc.cycles.samples, "cam": cam_info, "lights": lights, "cols": cols, "objs": objs, "mats": mats_info})

print("REPORT_JSON_START")
print(json.dumps(report, indent=1, ensure_ascii=False))
print("REPORT_JSON_END")
