"""Blender'in KENDI Python'unda calisir (VM'de): bir render ciktisi icin sahneyi ayarlar.

  blender -b sahne.blend --python blender_setup.py [render bayraklari] -- '<json ayar>'

Ayar alanlari: engine (cycles|scene), samples, width, height, fps, pass (beauty|graybox|depth),
type (still|animation), start, end. Render'i komut satiri bayraklari (-f / -a) baslatir; bu betik
yalniz hazirlik yapar ve kare araligini "STUDIO_RANGE <ilk> <son>" olarak yazar.

Sablon sahne alanlari (ayni .blend bircok urun / varyant / kamera icin):
  camera  aktif yapilacak kamera nesnesinin adi
  images  {Blender gorsel adi (ya da malzeme adi): dosya yolu}: gorselin dosyasi degistirilir
  show / hide  render'da gorunecek / gizlenecek koleksiyon ya da nesne adlari
Bulunamayan ad hatadir: yanlis urunle sessizce render almaktansa durmak dogrudur.
"""
import json
import math
import sys

import bpy


def spec_from_argv():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    return json.loads(argv[0]) if argv else {}


def use_cycles_gpu(scene, samples, denoise=True, adaptive=True, zero_bounces=False):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.use_denoising = denoise
    if samples:
        scene.cycles.samples = int(samples)
    if zero_bounces:
        # depth / mask yayici (Emission) gecislerinde isik sekmesi sifirdir -> 0 bounce %100 bit-birebir + cok daha hizli
        scene.cycles.max_bounces = 0
        scene.cycles.diffuse_bounces = 0
        scene.cycles.glossy_bounces = 0
        scene.cycles.transmission_bounces = 0
        scene.cycles.volume_bounces = 0
        scene.cycles.transparent_max_bounces = 0
        scene.cycles.use_adaptive_sampling = False
    elif adaptive:
        # Muhafazakar yuksek kaliteli uyarlamali ornekleme (0.012: gozle ayirt edilemez, duz arka planlarda %25-45 hiz)
        try:
            scene.cycles.use_adaptive_sampling = True
            scene.cycles.adaptive_threshold = 0.012
        except Exception:  # noqa: BLE001
            pass
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("METAL", "OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == kind]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type == kind
                # Gurultu giderme de kartta calissin. Islemcide kalirsa Colab'in 2 cekirdeginde kare basina ~110 sn
                # surer (2912 px; kart o sirada bos bekler). Ayni model (OIDN), ayni sonuc: olculen fark 1/255.
                try:
                    scene.cycles.denoiser = "OPENIMAGEDENOISE"
                    scene.cycles.denoising_use_gpu = True
                except Exception as e:  # noqa: BLE001 - eski surumde alan yok: islemcide devam eder
                    print("STUDIO_DENOISE_SKIP", e)
                print("STUDIO_CYCLES_DEVICE", kind, gpus[0].name)
                return
        except Exception as e:  # noqa: BLE001
            print("STUDIO_CYCLES_SKIP", kind, e)
    scene.cycles.device = "CPU"
    print("STUDIO_CYCLES_DEVICE CPU")


def gray_material():
    mat = bpy.data.materials.new("studio_graybox")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        # 0.214 lineer = algisal %50 notr gri (#808080 sRGB): parlak isikta beyaza patlamaz, 3D hacim/golge jilet gibi kalir
        bsdf.inputs["Base Color"].default_value = (0.214, 0.214, 0.214, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.82
    return mat


def depth_range(scene, nx=24, ny=40):
    """Kadrajda GORUNEN en yakin/en uzak yuzey (ilk, orta, son karede isin izgarasi)."""
    near, far = float("inf"), 0.0
    cam = scene.camera
    for frame in sorted({scene.frame_start, (scene.frame_start + scene.frame_end) // 2, scene.frame_end}):
        scene.frame_set(frame)
        deps = bpy.context.evaluated_depsgraph_get()
        mw = cam.matrix_world.copy()
        inv, rot, origin = mw.inverted(), mw.to_3x3(), mw.translation
        tr, br, bl, tl = cam.data.view_frame(scene=scene)
        for i in range(nx + 1):
            for j in range(ny + 1):
                p = bl + (br - bl) * (i / nx) + (tl - bl) * (j / ny)
                hit, loc, *_ = scene.ray_cast(deps, origin, (rot @ p).normalized())
                if hit:
                    z = -(inv @ loc).z
                    if z > 0.01:
                        near, far = min(near, z), max(far, z)
    if not far or near == float("inf"):
        raise RuntimeError("kameranin onunde nesne bulunamadi")
    return near * 0.9, far * 1.05


def depth_material(near, far):
    """Yayici malzeme: normalize ters derinlik (yakin = 1, uzak = 0)."""
    mat = bpy.data.materials.new("studio_depth")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    cam = nt.nodes.new("ShaderNodeCameraData")
    inv = nt.nodes.new("ShaderNodeMath")
    inv.operation = "DIVIDE"
    inv.inputs[0].default_value = 1.0
    rng = nt.nodes.new("ShaderNodeMapRange")
    rng.clamp = True
    rng.inputs["From Min"].default_value = 1.0 / far
    rng.inputs["From Max"].default_value = 1.0 / near
    rng.inputs["To Min"].default_value = 0.0
    rng.inputs["To Max"].default_value = 1.0
    emit = nt.nodes.new("ShaderNodeEmission")
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(cam.outputs["View Z Depth"], inv.inputs[1])
    nt.links.new(inv.outputs[0], rng.inputs["Value"])
    nt.links.new(rng.outputs[0], emit.inputs["Color"])
    nt.links.new(emit.outputs[0], out.inputs["Surface"])
    return mat


def flat_material(name, value):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    emit = nt.nodes.new("ShaderNodeEmission")
    emit.inputs["Color"].default_value = (value, value, value, 1.0)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(emit.outputs[0], out.inputs["Surface"])
    return mat


def _resolve_targets(scene, names, label):
    scene_names = {o.name for o in scene.objects}
    target_names = set()
    for n in names:
        col = bpy.data.collections.get(n)
        if col is not None:
            found = [ob.name for ob in col.all_objects if ob.name in scene_names]
            if not found:
                raise RuntimeError("%s: '%s' koleksiyonunda sahneye bagli nesne yok" % (label, n))
            target_names.update(found)
            continue
        ob = bpy.data.objects.get(n)
        if ob is None:
            raise RuntimeError("%s: '%s' adli nesne ya da koleksiyon yok (olanlar: %s)"
                               % (label, n, ", ".join(sorted(scene_names))[:400]))
        target_names.add(ob.name)
    if not target_names:
        raise RuntimeError("%s: korunacak nesne verilmedi" % label)
    return target_names


def mask_pass(scene, names):
    """Korunacak nesne ya da koleksiyonlar beyaz, digerleri siyah yayici malzeme alir (golge / isik etkisi olmaz)."""
    target_names = _resolve_targets(scene, names, "maske")
    # Makro/yasam sahnelerindeki sig alan derinligi (DOF) maskeyi bulaniklastirmasin: maske her zaman jilet keskinliginde.
    cam = getattr(scene, "camera", None)
    cam_data = getattr(cam, "data", None)
    if cam_data is not None and hasattr(cam_data, "dof"):
        cam_data.dof.use_dof = False
    white, black = flat_material("studio_mask_white", 1.0), flat_material("studio_mask_black", 0.0)
    for ob in scene.objects:
        mats = getattr(ob.data, "materials", None)
        if mats is None:
            continue
        m = white if ob.name in target_names else black
        if len(mats) == 0:
            mats.append(m)
        for i in range(len(mats)):
            mats[i] = m
    return len(target_names)


def shadow_pass(scene, names):
    """Cycles Shadow Catcher temas golgesi: urun kameraya gorunmez ama yuzeye golge duser; cevre yalniz golgeyi yakalar."""
    target_names = _resolve_targets(scene, names, "golge")
    for ob in scene.objects:
        if ob.type != "MESH":
            continue
        if ob.name in target_names:
            ob.is_shadow_catcher = False
            ob.visible_camera = False
            ob.visible_shadow = True
        else:
            ob.is_shadow_catcher = True
            ob.visible_camera = True
    return len(target_names)


def black_world(scene):
    world = bpy.data.worlds.new("studio_black")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0, 0, 0, 1)
        bg.inputs["Strength"].default_value = 0.0
    scene.world = world


def swap_image(slot, path):
    """slot adli gorselin dosyasini degistirir; gorsel yoksa ayni adli malzemenin ilk gorsel dugumune yukler."""
    img = bpy.data.images.get(slot)
    if img is not None:
        if img.packed_file:
            img.unpack(method="REMOVE")
        img.filepath = path
        img.source = "FILE"
        img.reload()
        return "image"
    mat = bpy.data.materials.get(slot)
    nodes = [n for n in (mat.node_tree.nodes if mat and mat.use_nodes else []) if n.type == "TEX_IMAGE"]
    if not nodes:
        raise RuntimeError("gorsel degisimi: '%s' adli gorsel ya da gorsel dugumlu malzeme yok (olanlar: %s)"
                           % (slot, ", ".join(sorted(i.name for i in bpy.data.images)) or "-"))
    new = bpy.data.images.load(path, check_existing=False)
    for n in nodes:
        n.image = new
    return "material"


def set_visible(name, visible):
    """Koleksiyon (once) ya da nesne: render'da gorunurluk."""
    target = bpy.data.collections.get(name) or bpy.data.objects.get(name)
    if target is None:
        raise RuntimeError("goster/gizle: '%s' adli koleksiyon ya da nesne yok (koleksiyonlar: %s)"
                           % (name, ", ".join(sorted(c.name for c in bpy.data.collections)) or "-"))
    target.hide_render = not visible
    if hasattr(target, "hide_viewport"):
        target.hide_viewport = not visible


def apply_template(scene, spec):
    if spec.get("camera"):
        cam = bpy.data.objects.get(spec["camera"])
        if cam is None or cam.type != "CAMERA":
            raise RuntimeError("kamera yok: '%s' (olanlar: %s)" % (
                spec["camera"], ", ".join(sorted(o.name for o in bpy.data.objects if o.type == "CAMERA")) or "-"))
        scene.camera = cam
    for name in spec.get("hide") or []:
        set_visible(name, False)
    for name in spec.get("show") or []:
        set_visible(name, True)
    for slot, path in sorted((spec.get("images") or {}).items()):
        print("STUDIO_IMAGE", slot, swap_image(slot, path))


def _camera_pivot(scene, cam):
    """Aktif kameranin baktigi 3D hedef noktayi deterministik hesaplar (tum gecislerde birebir ayni)."""
    from mathutils import Vector
    for c in cam.constraints:
        if c.type == "TRACK_TO" and getattr(c, "target", None) is not None:
            return c.target.matrix_world.translation.copy()
    mw = cam.matrix_world.copy()
    origin = mw.translation.copy()
    forward = (mw.to_3x3() @ Vector((0.0, 0.0, -1.0))).normalized()
    deps = bpy.context.evaluated_depsgraph_get()
    hit, loc, *_ = scene.ray_cast(deps, origin, forward)
    if hit and (loc - origin).length > 0.05:
        return loc.copy()
    dof = getattr(cam.data, "dof", None)
    if dof is not None and getattr(dof, "focus_distance", 0.0) > 0.05:
        return origin + forward * float(dof.focus_distance)
    return origin + forward * 1.5


def apply_camera_preset(scene, preset):
    """Sabit bir .blend sahnesine sinematik 3D kamera hareketi uygular (16 rig, 4 geciste birebir senkron)."""
    from mathutils import Matrix, Vector
    if not preset or preset == "scene":
        return
    cam = scene.camera
    if cam is None:
        return
    f0, f1 = int(scene.frame_start), int(scene.frame_end)
    if f1 <= f0:
        return

    scene.frame_set(f0)
    pivot = _camera_pivot(scene, cam)
    mw = cam.matrix_world.copy()
    start_loc = mw.translation.copy()
    right = (mw.to_3x3() @ Vector((1.0, 0.0, 0.0))).normalized()
    up_cam = (mw.to_3x3() @ Vector((0.0, 1.0, 0.0))).normalized()
    v0 = start_loc - pivot
    dist = max(0.15, v0.length)
    base_focal = float(getattr(cam.data, "lens", 50.0) or 50.0)

    # Mevcut kamera animasyonunu ve kisitlarini temizleyip saf dunya koordinatlarina al
    cam.animation_data_clear()
    for c in list(cam.constraints):
        cam.constraints.remove(c)
    cam.parent = None
    cam.rotation_mode = "XYZ"

    span = float(f1 - f0)
    prev_euler = None
    for frame in range(f0, f1 + 1):
        t = (frame - f0) / span
        u = 0.5 - 0.5 * math.cos(math.pi * t)  # yumusak ease-in-out
        focal = None
        target = pivot
        if preset == "dolly_in":
            # Hedefe %20 yaklasma + hafif alcak kahraman acisi
            loc = pivot + v0 * (1.0 - 0.20 * u) + Vector((0.0, 0.0, -0.05 * dist * u))
        elif preset == "dolly_out":
            # Yakindan baslayip %24 geriye acilis (ortami gosterir)
            loc = pivot + v0 * (0.80 + 0.24 * u) + Vector((0.0, 0.0, 0.05 * dist * u))
        elif preset == "table_orbit":
            # Hedef etrafinda 18 derecelik yumusak yatay yorunge
            angle = math.radians(-9.0 + 18.0 * u)
            loc = pivot + (Matrix.Rotation(angle, 3, "Z") @ v0)
        elif preset == "orbit_360":
            # Hedef etrafinda tam 360 derece vitrin turu (kesintisiz dongu)
            angle = math.radians(360.0 * t)
            loc = pivot + (Matrix.Rotation(angle, 3, "Z") @ v0)
        elif preset == "hero_reveal":
            # Yakin plandan baslayip tam kadraja geriye acilis
            loc = pivot + v0 * (0.78 + 0.22 * u) + Vector((0.0, 0.0, -0.04 * dist * (1.0 - u)))
        elif preset == "macro_sweep":
            # Hafif yakin (%14) + yatay soldan saga yumusak suzulme
            lateral = right * (dist * 0.14 * (2.0 * u - 1.0))
            loc = pivot + v0 * 0.86 + lateral
        elif preset == "crane_up":
            # Alcaktan baslayip yukari ve hafif geriye vinc yukselisi
            loc = pivot + v0 * (0.94 + 0.12 * u) + Vector((0.0, 0.0, 0.28 * dist * u))
        elif preset == "crane_down":
            # Yuksekten suzulup urun hizasina inis
            loc = pivot + v0 * (1.06 - 0.12 * u) + Vector((0.0, 0.0, 0.28 * dist * (1.0 - u)))
        elif preset == "topdown_spiral":
            # Kus bakisinda 45 derece donerken %18 yaklasan hipnotik spiral
            angle = math.radians(45.0 * u)
            loc = pivot + (Matrix.Rotation(angle, 3, "Z") @ (v0 * (1.04 - 0.18 * u))) + Vector((0.0, 0.0, 0.08 * dist * (1.0 - u)))
        elif preset == "whip_pan":
            # Hizli sigmoid kayma ile soldan merkeze kesin sinematik kilitlenme
            s_curve = 1.0 / (1.0 + math.exp(-12.0 * (t - 0.28)))
            lateral = right * (dist * 0.34 * (1.0 - s_curve))
            loc = pivot + v0 * (0.96 + 0.04 * s_curve) + lateral
            target = pivot + right * (dist * 0.24 * (1.0 - s_curve))
        elif preset == "crash_zoom":
            # Ilk %35 karede sert yakinlasma (Reels/TikTok hook) + fokal uzama + sabitleme
            cz = min(1.0, t / 0.35)
            ez = 1.0 - (1.0 - cz) ** 3
            loc = pivot + v0 * (1.10 - 0.34 * ez)
            focal = base_focal * (0.90 + 0.28 * ez)
        elif preset == "arc_low_angle":
            # Masa hizasina inip 32 derecelik kahraman yayi cizer
            angle = math.radians(-16.0 + 32.0 * u)
            loc = pivot + (Matrix.Rotation(angle, 3, "Z") @ (v0 * 0.92)) + Vector((0.0, 0.0, -0.14 * dist))
        elif preset == "pedestal_rise":
            # Sabit yatay mesafede dikey yukselis
            loc = pivot + v0 + Vector((0.0, 0.0, 0.22 * dist * (u - 0.5)))
        elif preset == "slider_lateral":
            # Genis studyo rayi uzerinde paralakslı yatay kaydirma
            lateral = right * (dist * 0.24 * (2.0 * u - 1.0))
            loc = pivot + v0 + lateral
        elif preset == "handheld_breathe":
            # %100 deterministik harmonik insan eli salinimi (4 geciste piksel-senkron)
            dx = math.sin(2.0 * math.pi * t * 1.0) * 0.014 * dist
            dy = math.sin(2.0 * math.pi * t * 2.0 + 0.7) * 0.009 * dist
            dz = math.cos(2.0 * math.pi * t * 1.5) * 0.008 * dist
            loc = pivot + v0 * (1.0 - 0.04 * u) + right * dx + up_cam * dy + Vector((0.0, 0.0, dz))
        elif preset == "bullet_freeze":
            # Hizlanan ve yavaslayan 65 derecelik dramatik bullet-time kavisi
            angle = math.radians(-32.5 + 65.0 * u)
            loc = pivot + (Matrix.Rotation(angle, 3, "Z") @ (v0 * (0.95 - 0.08 * math.sin(math.pi * t))))
        else:
            raise RuntimeError("bilinmeyen kamera on-ayari: %r" % (preset,))

        direction = (target - loc).normalized()
        # Tam tepeden bakista (Z eksenine cok yakin) quaternion kararsizligini onle
        if abs(direction.z) > 0.995:
            quat = direction.to_track_quat("-Z", "X")
        else:
            quat = direction.to_track_quat("-Z", "Y")
        euler = quat.to_euler("XYZ", prev_euler) if prev_euler is not None else quat.to_euler("XYZ")
        prev_euler = euler
        cam.location = loc
        cam.rotation_euler = euler
        cam.keyframe_insert(data_path="location", frame=frame)
        cam.keyframe_insert(data_path="rotation_euler", frame=frame)
        if focal is not None and hasattr(cam.data, "lens"):
            cam.data.lens = focal
            cam.data.keyframe_insert(data_path="lens", frame=frame)
        dof = getattr(cam.data, "dof", None)
        if dof is not None and getattr(dof, "use_dof", False):
            dof.focus_distance = (target - loc).length
            dof.keyframe_insert(data_path="focus_distance", frame=frame)

    scene.frame_set(f0)
    print("STUDIO_CAMERA_PRESET", preset, f0, f1)


def _configure_scene(spec):
    scene = bpy.context.scene
    apply_template(scene, spec)
    if scene.camera is None:
        raise RuntimeError("sahnede aktif kamera yok")
    rpass = spec.get("pass", "beauty")

    if spec.get("width") and spec.get("height"):
        scene.render.resolution_x, scene.render.resolution_y = int(spec["width"]), int(spec["height"])
        scene.render.resolution_percentage = 100
    if spec.get("fps"):
        scene.render.fps = int(spec["fps"])
    if spec.get("type") == "animation":
        if spec.get("start") is not None:
            scene.frame_start = int(spec["start"])
        if spec.get("end") is not None:
            scene.frame_end = int(spec["end"])
        if spec.get("camera_preset") and spec.get("camera_preset") != "scene":
            apply_camera_preset(scene, spec["camera_preset"])
        print("STUDIO_RANGE", scene.frame_start, scene.frame_end, scene.render.fps)
    # Kareler ve ayni .blend icindeki cikislar arasinda BVH/geometriyi bellekte tut (%0 kalite kaybi)
    scene.render.use_persistent_data = True

    if spec.get("engine", "cycles") == "cycles" or rpass != "beauty":
        default = {"beauty": None, "graybox": 32, "depth": 4, "mask": 8, "shadow": 32}[rpass]
        adaptive = bool(spec.get("adaptive_sampling", True))
        zero_bounces = rpass in ("depth", "mask")
        use_cycles_gpu(
            scene,
            spec.get("samples") or default,
            denoise=rpass != "depth",
            adaptive=adaptive,
            zero_bounces=zero_bounces,
        )

    if rpass == "graybox":
        bpy.context.view_layer.material_override = gray_material()
    elif rpass == "depth":
        near, far = depth_range(scene)
        bpy.context.view_layer.material_override = depth_material(near, far)
        black_world(scene)
        scene.view_settings.view_transform = "Raw"       # ton egrisi derinlik degerlerini bozmasin
        scene.render.film_transparent = False
        print("STUDIO_DEPTH_RANGE %.4f %.4f" % (near, far))
    elif rpass == "mask":
        n = mask_pass(scene, spec.get("protect") or [])
        black_world(scene)
        scene.view_settings.view_transform = "Standard"
        scene.render.film_transparent = False
        print("STUDIO_MASK", n)
    elif rpass == "shadow":
        n = shadow_pass(scene, spec.get("protect") or [])
        scene.render.film_transparent = True
        scene.render.image_settings.color_mode = "RGBA"
        print("STUDIO_SHADOW", n)
    scene.render.image_settings.file_format = "PNG"
    print("STUDIO_SETUP_OK", rpass, scene.render.resolution_x, scene.render.resolution_y)
    return scene


def _run_batch(items):
    """Tek kalici Blender surecinde ayni .blend sahnesinin tum gecis/varyantlarini sirayla render eder."""
    dirty_materials = False
    for idx, item in enumerate(items):
        oid = item["id"]
        spec = item["spec"]
        prefix = item["prefix"]
        print("STUDIO_BATCH_START", oid, flush=True)
        if idx > 0:
            # Gecisler arasi sifir capraz bulasma: OS sayfa onbelleginden aninda geri yukle (surec acma maliyeti 0)
            bpy.ops.wm.revert_mainfile()
            dirty_materials = False
        scene = _configure_scene(spec)
        if spec.get("pass") in ("mask", "shadow"):
            dirty_materials = True
        scene.render.filepath = prefix + "####"
        if spec.get("type") == "animation":
            bpy.ops.render.render(animation=True)
        else:
            scene.frame_set(int(item.get("frame") or 1))
            bpy.ops.render.render(write_still=True)
        print("STUDIO_BATCH_DONE", oid, flush=True)
        _ = dirty_materials


def main():
    spec = spec_from_argv()
    if isinstance(spec, dict) and isinstance(spec.get("batch"), list):
        _run_batch(spec["batch"])
        return
    _configure_scene(spec)


main()
