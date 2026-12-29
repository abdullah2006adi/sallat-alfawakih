"""مشترك بين سكربتات السلة: تحويل npz إلى مجسم في Blender، وكاميرا اللعبة، وإضاءة المشهد."""
import math

import bpy
import numpy as np
from mathutils import Matrix, Vector

TILT = 8.6
DROP = 0.4456  # هبوط مركز الفوهة عن العين عند الراحة
REST_Z = 1.12


def to_blender(p):
    """glTF (x, y أعلى, z نحو اللاعب) إلى Blender (x, -z, y)."""
    p = np.asarray(p, float)
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)


def mesh_from(name, P, F, UV=None, N=None, C=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([], [], [])
    me.vertices.add(len(P)); me.vertices.foreach_set("co", to_blender(P).astype(np.float32).ravel())
    me.loops.add(len(F) * 3); me.loops.foreach_set("vertex_index", F.astype(np.int32).ravel())
    me.polygons.add(len(F)); me.polygons.foreach_set("loop_start", np.arange(0, len(F) * 3, 3, dtype=np.int32))
    me.polygons.foreach_set("use_smooth", np.ones(len(F), bool))
    me.update(calc_edges=True)
    me.validate()
    if UV is not None:
        uv = np.asarray(UV, float)
        if len(uv) == len(P):
            uv = uv[F.ravel()]
        lay = me.uv_layers.new(name="UVMap")
        lay.data.foreach_set("uv", np.stack([uv[:, 0], 1 - uv[:, 1]], 1).astype(np.float32).ravel())
    if C is not None:
        ca = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        c = np.asarray(C, float)
        if c.ndim == 1:
            c = np.stack([c, c, c], 1)
        ca.data.foreach_set("color", np.hstack([c, np.ones((len(c), 1))]).astype(np.float32).ravel())
    if N is not None:
        me.normals_split_custom_set_from_vertices([tuple(v) for v in to_blender(N)])
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return o


def pbr(o, name, albedo, normal, rough, vcol=False):
    m = bpy.data.materials.new(name); m.use_nodes = True
    o.data.materials.clear(); o.data.materials.append(m)
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = 0
    t = nt.nodes.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(albedo)
    if vcol:
        v = nt.nodes.new("ShaderNodeVertexColor"); v.layer_name = "Color"
        x = nt.nodes.new("ShaderNodeMix"); x.data_type = "RGBA"; x.blend_type = "MULTIPLY"; x.inputs["Factor"].default_value = 1
        nt.links.new(t.outputs[0], x.inputs["A"]); nt.links.new(v.outputs[0], x.inputs["B"]); nt.links.new(x.outputs["Result"], b.inputs["Base Color"])
    else:
        nt.links.new(t.outputs[0], b.inputs["Base Color"])
    if normal:
        n = nt.nodes.new("ShaderNodeTexImage"); n.image = bpy.data.images.load(normal); n.image.colorspace_settings.name = "Non-Color"
        k = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(n.outputs[0], k.inputs["Color"]); nt.links.new(k.outputs[0], b.inputs["Normal"])
    return m


def rest_matrix(tilt=TILT):
    return Matrix.Translation((0, REST_Z, 1.12 - DROP)) @ Matrix.Rotation(math.radians(tilt), 4, "X")


def game_light(sun=4.4, sky=0.9):
    s = bpy.context.scene
    w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True
    nt = w.node_tree; bg = nt.nodes["Background"]; bg.inputs[1].default_value = sky
    # سماء زرقاء في الأعلى، وأفق دافئ، وعشب أخضر بني من الأسفل
    tc = nt.nodes.new("ShaderNodeTexCoord"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); r = nt.nodes.new("ShaderNodeValToRGB"); mp = nt.nodes.new("ShaderNodeMapRange")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0]); nt.links.new(sep.outputs["Z"], mp.inputs["Value"])
    mp.inputs["From Min"].default_value = -1; mp.inputs["From Max"].default_value = 1
    nt.links.new(mp.outputs[0], r.inputs[0]); nt.links.new(r.outputs[0], bg.inputs[0])
    e = r.color_ramp.elements; e[0].position = 0.0; e[0].color = (0.10, 0.11, 0.045, 1); e[1].position = 1.0; e[1].color = (0.30, 0.46, 0.80, 1)
    for p, c in ((0.47, (0.17, 0.18, 0.07, 1)), (0.52, (0.95, 0.80, 0.55, 1)), (0.68, (0.62, 0.72, 0.86, 1))):
        x = e.new(p); x.color = c
    d = bpy.data.lights.new("sun", "SUN"); d.energy = sun; d.angle = 0.012; d.color = (1, 0.80, 0.54)
    l = bpy.data.objects.new("sun", d); bpy.context.collection.objects.link(l)
    l.rotation_euler = Vector((0.72, -0.60, -0.62)).to_track_quat("-Z", "Y").to_euler()
    return l


def game_camera(width=2576, crop=(0.24, 0.76, 0.0, 0.31), samples=48):
    s = bpy.context.scene
    cam = bpy.data.objects.new("gc", bpy.data.cameras.new("gc")); bpy.context.collection.objects.link(cam)
    cam.location = (0, 0, 1.12); cam.rotation_euler = (math.radians(90 - 5.86), 0, 0)
    cam.data.sensor_fit = "VERTICAL"; cam.data.angle = math.radians(50); cam.data.clip_start = 0.01
    s.camera = cam; s.cycles.samples = samples
    s.render.resolution_x, s.render.resolution_y = width, round(width * 1449 / 2576)
    s.render.use_border = True; s.render.use_crop_to_border = True
    s.render.border_min_x, s.render.border_max_x, s.render.border_min_y, s.render.border_max_y = crop
    s.render.image_settings.file_format = "PNG"
    return cam


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
