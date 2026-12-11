# -*- coding: utf-8 -*-
"""VillaLush 3D karton-puzzle ureticisi (Blender 5.3, headless, surum-kararli).

NEDEN KENDI URETICIMIZ: IRCSS/GN-tabanli generator Blender 5.3'te kirilyor
(GN modifier input API'si -> m["Socket_2"] artik IDProperty desteklemiyor).
Burada SAF MESH ile uretiyoruz: komsu parcalar ORTAK sinir egrisini paylasir
-> kenetlenme otomatik dogru. Her SKU icin parametrik: count, finished_cm,
thickness_mm. Realizm degerleri arastirma raporundan (bkz. keyword/gorsel notu).

Kullanim (ornek):
  blender --background --python puzzle3d.py -- \
     --art <top.jpg> --count 30 --w 35.6 --h 28 --kalinlik 2.0 \
     --out <preview.png> --shot flatlay

Bu dosya hem KUTUPHANE (import) hem CLI. build_puzzle(...) parcalari dondurur.
"""
import bpy, bmesh, math, os, sys, random
from mathutils import Vector

# ----------------------------- yardimci -----------------------------------
def arg(ad, d=None, tip=str):
    a = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
    return tip(a[a.index(ad)+1]) if ad in a else d

def temizle():
    bpy.ops.object.select_all(action="SELECT"); bpy.ops.object.delete(use_global=False)
    for blok in (bpy.data.meshes,bpy.data.materials,bpy.data.cameras,bpy.data.lights,bpy.data.images,bpy.data.objects):
        for x in list(blok):
            try: blok.remove(x)
            except Exception: pass

# ----------------------- jigsaw kenar profili -----------------------------
def _tab(arc=20, amp=0.22):
    """Yuvarlak-omuzlu jigsaw tab'i (along MONOTON -> undercut YOK -> solidify temiz).
    Duz kenar + yarim-daire omuz (yukari) + duz. (along, perp). perp amp ile olceklenir."""
    cx, w = 0.5, 0.13        # tab yarim-genislik (merkez +-w = along 0.33..0.67)
    pts=[(0.0,0.0),(cx-w,0.0)]
    for k in range(1,arc):   # yarim daire: along cx-w..cx+w, perp 0..amp..0
        th=math.pi*(k/arc)   # 0..pi
        pts.append((cx - w*math.cos(th), amp*math.sin(th)))
    pts+=[(cx+w,0.0),(1.0,0.0)]
    return pts

_KNOB=_tab()

def knob_profile():
    return _KNOB

def seg_points(p0, p1, tabbed, sign, amp=0.60):
    """p0->p1 arasi segmentin noktalari. tabbed=False duz (2 nokta)."""
    p0=Vector(p0); p1=Vector(p1)
    if not tabbed:
        return [p0.copy(), p1.copy()]
    d=p1-p0; L=d.length; u=d/L; nrm=Vector((-u.y,u.x))  # sol-dik normal
    out=[]
    for a,perp in knob_profile():
        out.append(p0 + u*(a*L) + nrm*(sign*perp*amp*L))
    return out

# ----------------------- puzzle insasi -------------------------------------
def _inset(loop, k):
    """CCW poligonu kenar-normali boyunca tekduze k kadar ICERI cek (tekduze kerf)."""
    n=len(loop); out=[]
    def Lp(e):
        e=e.normalized(); return Vector((-e.y, e.x))   # CCW icin sol-perp = ic yon
    for i in range(n):
        a=loop[(i-1)%n]; b=loop[i]; c=loop[(i+1)%n]
        nr=Lp(b-a)+Lp(c-b)
        if nr.length>1e-9: nr.normalize()
        out.append(b + nr*k)
    return out

def build_puzzle(count, W, H, thickness_cm=0.20, kerf_cm=0.014, seed=7):
    """TEMIZ PRIZMA parcalar: ust yuz + alt yuz + her kenar icin dik duvar quad'i.
    Solidify YOK (kivrilma yok). Tekduze kerf ile z-fighting yok. Komsu paylasim -> kenetlenme."""
    random.seed(seed)
    cols=max(1,round(math.sqrt(count*W/H))); rows=max(1,round(count/cols))
    cw=W/cols; ch=H/rows
    node=lambda j,i: (j*cw - W/2.0, i*ch - H/2.0)
    vseg={}
    for j in range(1,cols):
        for i in range(rows):
            vseg[(j,i)] = seg_points(node(j,i), node(j,i+1), True, random.choice((-1,1)), 0.60)
    hseg={}
    for i in range(1,rows):
        for j in range(cols):
            hseg[(j,i)] = seg_points(node(j,i), node(j+1,i), True, random.choice((-1,1)), 0.60)
    def vedge(j,i):
        if j==0 or j==cols: return [Vector(node(j,i)),Vector(node(j,i+1))]
        return [p.copy() for p in vseg[(j,i)]]
    def hedge(j,i):
        if i==0 or i==rows: return [Vector(node(j,i)),Vector(node(j+1,i))]
        return [p.copy() for p in hseg[(j,i)]]
    pieces=[]
    for i in range(rows):
        for j in range(cols):
            loop=[]
            loop+=hedge(j,i)[:-1]
            loop+=vedge(j+1,i)[:-1]
            loop+=list(reversed(hedge(j,i+1)))[:-1]
            loop+=list(reversed(vedge(j,i)))[:-1]
            loop=_inset(loop, kerf_cm)                 # tekduze ince kesim boslugu
            me=bpy.data.meshes.new("P_%d_%d"%(i,j)); ob=bpy.data.objects.new(me.name,me)
            bpy.context.collection.objects.link(ob)
            bm=bmesh.new()
            n=len(loop)
            top=[bm.verts.new((p.x,p.y,0.0)) for p in loop]
            bot=[bm.verts.new((p.x,p.y,-thickness_cm)) for p in loop]
            ftop=bm.faces.new(top)                       # CCW -> +Z (ust lamine)
            fbot=bm.faces.new(list(reversed(bot)))       # -> -Z (alt karton)
            for k in range(n):                           # dik duvar: (top[k],bot[k],bot[k+1],top[k+1]) -> DISA normal (sag-perp)
                bm.faces.new((top[k], bot[k], bot[(k+1)%n], top[(k+1)%n]))
            # ust/alt ngon'u ELLE, DOGRU triangulate et (EAR_CLIP konkav notch'ta ters ucgen uretiyordu)
            import mathutils.geometry as _mg
            tris=_mg.tessellate_polygon([[ (p.x,p.y) for p in loop ]])
            bm.faces.remove(ftop); bm.faces.remove(fbot)
            for a,b,cc in tris:
                bm.faces.new((top[a], top[b], top[cc]))        # ust: CCW -> +Z
                bm.faces.new((bot[cc], bot[b], bot[a]))         # alt: ters -> -Z
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
            bm.to_mesh(me); bm.free()
            pieces.append((ob,i,j))
    return pieces, cols, rows, cw, ch

# ----------------------- malzeme + kalinlik --------------------------------
def principled(mat):
    mat.use_nodes=True
    for n in mat.node_tree.nodes:
        if n.type=='BSDF_PRINCIPLED': return n
    return None

def set_in(bsdf, ad, val):
    if ad in bsdf.inputs: bsdf.inputs[ad].default_value=val

def mat_laminat(art_path):
    m=bpy.data.materials.new("UstLaminat"); b=principled(m)
    nt=m.node_tree
    tex=nt.nodes.new("ShaderNodeTexImage")
    img=bpy.data.images.load(art_path); img.colorspace_settings.name="sRGB"
    tex.image=img; tex.extension="EXTEND"
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    set_in(b,"Roughness",0.52); set_in(b,"Metallic",0.0)
    set_in(b,"Coat Weight",0.18); set_in(b,"Coat Roughness",0.35)
    # kagit mikro-doku -> bump
    noise=nt.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value=420.0
    bump=nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value=0.03
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m, tex

def mat_karton():
    m=bpy.data.materials.new("KartonCekirdek"); b=principled(m)
    set_in(b,"Base Color",(0.55,0.50,0.44,1.0)); set_in(b,"Roughness",0.96); set_in(b,"Metallic",0.0)   # gercek puzzle karton kenari: gri-kraft chipboard (krem-beyaz DEGIL)
    set_in(b,"Coat Weight",0.0)
    nt=m.node_tree
    noise=nt.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value=90.0
    bump=nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value=0.15
    nt.links.new(noise.outputs["Fac"],bump.inputs["Height"]); nt.links.new(bump.outputs["Normal"],b.inputs["Normal"])
    return m

def giydir(pieces, W, H, art_path):
    """Prizma parcalara malzeme+UV: ust yuz=lamine(sanat), yan/alt=karton cekirdek."""
    mlam,_=mat_laminat(art_path); mkart=mat_karton()
    for ob,i,j in pieces:
        me=ob.data
        me.materials.append(mlam)   # slot0 ust lamine
        me.materials.append(mkart)  # slot1 karton kenar/arka
        me.uv_layers.new(name="UVMap"); uv=me.uv_layers.active.data
        for poly in me.polygons:
            ust = poly.normal.z > 0.5
            poly.material_index = 0 if ust else 1
            if ust:
                for li in poly.loop_indices:
                    co=me.vertices[me.loops[li].vertex_index].co
                    uv[li].uv=((co.x+W/2.0)/W, (co.y+H/2.0)/H)
        # hafif ust-kenar yuvarlamasi (sadece ust rim; mat chipboard serit yapmasin)
        bev=ob.modifiers.new("Kenar",type='BEVEL')
        bev.width=0.004; bev.segments=2; bev.limit_method='ANGLE'; bev.angle_limit=math.radians(60); bev.material=0

def build_board(W, H, thickness_cm, art_path, cutmap_path):
    """KURULMUS board = tek duzlem + kesim-haritasi emboss (bosluksuz, temiz).
    Ust: sanat + kesim cizgileri (bump oluk + hafif koyu). Kenar/arka: karton."""
    me=bpy.data.meshes.new("board"); ob=bpy.data.objects.new("board",me)
    bpy.context.collection.objects.link(ob)
    bm=bmesh.new()
    import math as _m
    r=min(W,H)*0.045   # yuvarlak dis kose (cocuk puzzle'i)
    def _rr(W,H,r,seg=10):
        cs=[(W/2-r,H/2-r),( -W/2+r,H/2-r),(-W/2+r,-H/2+r),(W/2-r,-H/2+r)]  # 4 kose merkezi (UR,UL,LL,LR)
        a0=[0, _m.pi/2, _m.pi, 3*_m.pi/2]
        pts=[]
        for (cx,cy),a in zip(cs,a0):
            for k in range(seg+1):
                th=a+(_m.pi/2)*(k/seg); pts.append((cx+r*_m.cos(th), cy+r*_m.sin(th)))
        return pts
    vs=[bm.verts.new((x,y,0.0)) for x,y in _rr(W,H,r)]
    bm.faces.new(vs); bm.to_mesh(me); bm.free()
    me.uv_layers.new(name="UVMap"); uv=me.uv_layers.active.data
    for poly in me.polygons:
        for li in poly.loop_indices:
            co=me.vertices[me.loops[li].vertex_index].co
            uv[li].uv=((co.x+W/2.0)/W,(co.y+H/2.0)/H)
    # --- ust malzeme: sanat + kesim embossu ---
    m=bpy.data.materials.new("BoardUst"); b=principled(m); nt=m.node_tree
    art=nt.nodes.new("ShaderNodeTexImage"); ai=bpy.data.images.load(art_path); ai.colorspace_settings.name="sRGB"; art.image=ai; art.extension="EXTEND"
    cut=nt.nodes.new("ShaderNodeTexImage"); ci=bpy.data.images.load(cutmap_path); ci.colorspace_settings.name="Non-Color"; cut.image=ci; cut.extension="EXTEND"
    inv=nt.nodes.new("ShaderNodeInvert"); nt.links.new(cut.outputs["Color"], inv.inputs["Color"])  # cizgiler=1
    dark=nt.nodes.new("ShaderNodeMixRGB"); dark.blend_type='MULTIPLY'; dark.inputs["Fac"].default_value=1.0
    dark.inputs["Color2"].default_value=(0.26,0.24,0.21,1.0); nt.links.new(art.outputs["Color"],dark.inputs["Color1"])
    mix=nt.nodes.new("ShaderNodeMixRGB"); mix.blend_type='MIX'
    nt.links.new(inv.outputs["Color"],mix.inputs["Fac"]); nt.links.new(art.outputs["Color"],mix.inputs["Color1"]); nt.links.new(dark.outputs["Color"],mix.inputs["Color2"])
    nt.links.new(mix.outputs["Color"], b.inputs["Base Color"])
    set_in(b,"Roughness",0.52); set_in(b,"Coat Weight",0.18); set_in(b,"Coat Roughness",0.35)
    bump=nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value=1.0; bump.inputs["Distance"].default_value=0.17
    nt.links.new(cut.outputs["Color"], bump.inputs["Height"])  # cizgi(koyu)=dusuk=oluk (BELIRGIN dikis)
    # kagit mikro-doku ikinci bump
    nz=nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value=420.0
    bump2=nt.nodes.new("ShaderNodeBump"); bump2.inputs["Strength"].default_value=0.03
    nt.links.new(nz.outputs["Fac"],bump2.inputs["Height"]); nt.links.new(bump.outputs["Normal"],bump2.inputs["Normal"])
    nt.links.new(bump2.outputs["Normal"], b.inputs["Normal"])
    me.materials.append(m); me.materials.append(mat_karton())
    sol=ob.modifiers.new("Kalinlik",type='SOLIDIFY'); sol.thickness=thickness_cm; sol.offset=-1.0
    sol.material_offset=1; sol.material_offset_rim=1   # HEM arka HEM yan duvar = krem karton (yoksa yan duvar art'i cizik cizik gosterir)
    # pah: ust-dis kenarda KREM karton sivi -> acida karton kenar isik alip belli olsun
    bev=ob.modifiers.new("Pah",type='BEVEL'); bev.width=min(thickness_cm*0.35,0.028); bev.segments=2
    bev.limit_method='ANGLE'; bev.angle_limit=math.radians(30); bev.material=1
    return ob

# ----------------------- sahne/isik/kamera (basit onizleme) ----------------
def zemin(z=-0.5, renk=(0.90,0.86,0.78,1.0)):
    bpy.ops.mesh.primitive_plane_add(size=400, location=(0,0,z)); p=bpy.context.active_object
    m=bpy.data.materials.new("Zemin"); b=principled(m); set_in(b,"Base Color",renk); set_in(b,"Roughness",0.85)
    p.data.materials.append(m); return p

def isik_kur():
    bpy.ops.object.light_add(type='AREA',location=(-18,-10,34)); k=bpy.context.active_object
    k.data.energy=6800; k.data.size=46; k.rotation_euler=(math.radians(28),math.radians(-18),0)
    bpy.ops.object.light_add(type='AREA',location=(22,-6,20)); f=bpy.context.active_object
    f.data.energy=4200; f.data.size=42
    w=bpy.context.scene.world; w.use_nodes=True
    try: w.node_tree.nodes["Background"].inputs[1].default_value=0.85
    except Exception: pass

def kamera(shot, W, H):
    cam_d=bpy.data.cameras.new("Cam"); cam=bpy.data.objects.new("Cam",cam_d)
    bpy.context.collection.objects.link(cam); bpy.context.scene.camera=cam
    if shot=="flatlay":
        # TAM tepeden ORTOGRAFIK: dik yan duvarlar kenardan gorunur -> gri serit OLMAZ
        cam_d.type='ORTHO'; cam_d.ortho_scale=max(W,H)*1.06
        cam.location=(0,0,max(W,H)*2.0); cam.rotation_euler=(0,0,0)
    elif shot=="macro":
        cam_d.lens=110; cam.location=(W*0.18,-H*0.42,H*0.5); cam.rotation_euler=(math.radians(52),0,math.radians(6)); cam_d.dof.use_dof=True; cam_d.dof.focus_distance=H*0.55; cam_d.dof.aperture_fstop=3.5
    else:  # hero 3/4
        cam_d.lens=90; cam.location=(W*0.05,-H*0.95,H*0.85); cam.rotation_euler=(math.radians(42),0,math.radians(2))
    return cam

def render(out, px=1400, samples=96):
    sc=bpy.context.scene; sc.render.engine='CYCLES'
    try: sc.cycles.device='GPU'
    except Exception: pass
    sc.cycles.samples=samples; sc.cycles.use_denoising=True
    sc.render.resolution_x=px; sc.render.resolution_y=px
    sc.render.film_transparent=False; sc.render.image_settings.file_format='PNG'
    sc.render.filepath=out; bpy.ops.render.render(write_still=True)

# ----------------------------- CLI ----------------------------------------
def main():
    art=arg("--art"); count=arg("--count",30,int); W=arg("--w",35.6,float); H=arg("--h",28.0,float)
    kal=arg("--kalinlik",2.0,float)/10.0  # mm -> cm
    out=arg("--out","3_STUDYO/blender3d/preview.png"); shot=arg("--shot","flatlay")
    temizle()
    cutmap=arg("--cutmap")
    if cutmap:   # KURULMUS board (tek duzlem + emboss) -> temiz, bosluksuz
        build_board(W,H,kal,art,cutmap)
    else:        # ayrik 3D parcalar (gevsek/sacilmis/makro)
        pieces,cols,rows,cw,ch=build_puzzle(count,W,H,thickness_cm=kal,kerf_cm=arg("--kerf",0.014,float),seed=arg("--seed",7,int))
        giydir(pieces,W,H,art)
    zemin(z=-(kal)-0.002); isik_kur(); kamera(shot,W,H)
    render(out,px=arg("--px",1400,int),samples=arg("--samples",96,int))
    print("RENDER_DONE",out)

if __name__=="__main__":
    main()
