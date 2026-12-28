"""أدوات مشتركة لسكربتات Blender: استيراد، وتصوير للفحص، وخَبز خامات، وتصدير.

تُشغَّل السكربتات هكذا:
  blender --background --factory-startup --disable-autoexec --python tools/blender/<اسم>.py -- <وسائط>
"""
import math
import os
import sys

import bpy
from mathutils import Vector

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples = 24
    s.cycles.use_denoising = True
    s.view_settings.view_transform = "Standard"
    try:
        p = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("OPTIX", "CUDA"):
            try:
                p.compute_device_type = kind
                p.get_devices()
                gpus = [d for d in p.devices if d.type == kind]
                if gpus:
                    for d in p.devices:
                        d.use = d.type == kind
                    s.cycles.device = "GPU"
                    break
            except TypeError:
                continue
    except KeyError:
        pass
    return s


def load_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    for o in meshes:
        bpy.context.view_layer.objects.active = o
        select(o)
        if o.parent:
            bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o.type != "MESH":
            bpy.data.objects.remove(o)
    return meshes


def select(*objs, active=None):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[-1]


def join(objs, name):
    select(*objs, active=objs[0])
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    return o


def bounds(o):
    pts = [o.matrix_world @ v.co for v in o.data.vertices]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def tris(o):
    o.data.calc_loop_triangles()
    return len(o.data.loop_triangles)


def decimate(o, target, group=None, factor=1.0):
    n = tris(o)
    if n <= target:
        return
    select(o)
    m = o.modifiers.new("dec", "DECIMATE")
    m.ratio = target / n
    m.use_collapse_triangulate = True
    if group:
        m.vertex_group = group
        m.vertex_group_factor = factor
    bpy.ops.object.modifier_apply(modifier=m.name)


def studio(light=2.6, sky=0.75):
    """إضاءة محايدة للفحص."""
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.62, 0.66, 0.72, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = sky
    d = bpy.data.lights.new("sun", "SUN")
    d.energy = light
    d.angle = 0.05
    o = bpy.data.objects.new("sun", d)
    o.rotation_euler = (math.radians(50), 0, math.radians(35))
    bpy.context.collection.objects.link(o)
    return o


def shoot(path, target, dist, yaw=0.0, pitch=0.0, size=(600, 900), ortho=None, lens=50):
    """يصوّر نقطة من جهة محددة. yaw=0 من الأمام (الجسم ينظر نحو -Y في Blender)."""
    s = bpy.context.scene
    cam = bpy.data.objects.get("cam")
    if not cam:
        cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
        bpy.context.collection.objects.link(cam)
    t = Vector(target)
    d = Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
    cam.location = t + d * dist
    cam.rotation_euler = (t - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    cam.data.clip_start = 0.001
    if ortho:
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = ortho
    else:
        cam.data.type = "PERSP"
    s.camera = cam
    s.render.resolution_x, s.render.resolution_y = size
    s.render.resolution_percentage = 100
    s.render.image_settings.file_format = "PNG"
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)


def base_image(o, which="Base Color"):
    """صورة الخامة الموصولة بمدخل معيّن في مادة الجسم."""
    m = o.data.materials[0]
    for n in m.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            sock = n.inputs[which]
            seen = 0
            while sock.is_linked and seen < 6:
                node = sock.links[0].from_node
                if node.type == "TEX_IMAGE":
                    return node.image
                sock = next((i for i in node.inputs if i.is_linked), None)
                if sock is None:
                    return None
                seen += 1
    return None


def new_image(name, size, color=(0.5, 0.5, 0.5, 1), data=False):
    im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False, is_data=data)
    im.generated_color = color
    return im


def low_material(o, name="low"):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    o.data.materials.clear()
    o.data.materials.append(m)
    return m


def bake(high, low, kind, image, extrusion=0.012, distance=0.0, margin=8, samples=8):
    """يخبز من المجسم الدقيق إلى الخفيف. kind: albedo أو normal أو rough أو ao."""
    s = bpy.context.scene
    s.cycles.samples = samples
    tree = low.data.materials[0].node_tree
    node = tree.nodes.new("ShaderNodeTexImage")
    node.image = image
    tree.nodes.active = node
    s.render.bake.use_selected_to_active = high is not None
    s.render.bake.cage_extrusion = extrusion
    s.render.bake.max_ray_distance = distance
    s.render.bake.margin = margin
    s.render.bake.use_clear = True
    if high is not None:
        select(high, low, active=low)
    else:
        select(low)
    if kind == "normal":
        bpy.ops.object.bake(type="NORMAL")
    elif kind == "ao":
        s.cycles.samples = 64
        bpy.ops.object.bake(type="AO")
    else:
        # اللون والخشونة يُخبزان انبعاثاً حتى لا تدخل فيهما إضاءة
        src = high or low
        undo = []
        for m in src.data.materials:
            nt = m.node_tree
            out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
            bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
            sock = bsdf.inputs["Base Color" if kind == "albedo" else "Roughness"]
            em = nt.nodes.new("ShaderNodeEmission")
            if sock.is_linked:
                nt.links.new(sock.links[0].from_socket, em.inputs[0])
            else:
                v = sock.default_value
                em.inputs[0].default_value = tuple(v) if kind == "albedo" else (v, v, v, 1)
            old = out.inputs[0].links[0].from_socket
            nt.links.new(em.outputs[0], out.inputs[0])
            undo.append((nt, old, out, em))
        bpy.ops.object.bake(type="EMIT")
        for nt, old, out, em in undo:
            nt.links.new(old, out.inputs[0])
            nt.nodes.remove(em)
    tree.nodes.remove(node)


def save_image(im, path):
    im.filepath_raw = path
    im.file_format = "PNG"
    im.save()


def wire_material(o, albedo=None, normal=None, rough=None, rough_value=0.8):
    """يبني مادة PBR بسيطة تصلح للتصدير إلى glTF."""
    m = o.data.materials[0]
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs[0], out.inputs[0])
    b.inputs["Metallic"].default_value = 0
    b.inputs["Roughness"].default_value = rough_value
    if albedo:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = albedo
        nt.links.new(t.outputs[0], b.inputs["Base Color"])
    if normal:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = normal
        normal.colorspace_settings.name = "Non-Color"
        n = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(t.outputs[0], n.inputs["Color"])
        nt.links.new(n.outputs[0], b.inputs["Normal"])
    if rough:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = rough
        rough.colorspace_settings.name = "Non-Color"
        s = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs[0], s.inputs[0])
        nt.links.new(s.outputs[1], b.inputs["Roughness"])
    return m


def export(objs, path, skins=False):
    select(*objs)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=not skins, export_animations=False, export_skins=skins,
                              export_yup=True, export_tangents=False, export_image_format="AUTO", export_materials="EXPORT", export_all_influences=False)
    print("EXPORTED", path, os.path.getsize(path) // 1024, "KB")
