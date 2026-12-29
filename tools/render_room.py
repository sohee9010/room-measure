"""Blender(Cycles)로 가상의 원룸을 360도로 렌더링한다.

  python render_room.py 출력.exr [가구.json] [--size 4096] [--samples 64]

가구.json을 주면 같은 방에 가구까지 넣어서 '정답' 이미지를 만든다.
좌표는 웹과 똑같이 쓴다: 카메라가 원점, y가 위쪽, 단위는 미터.
"""
import argparse
import json
import math

import bpy

ap = argparse.ArgumentParser()
ap.add_argument("out")
ap.add_argument("furniture", nargs="?")
ap.add_argument("--size", type=int, default=4096)
ap.add_argument("--samples", type=int, default=64)
args = ap.parse_args()

X0, X1, Z0, Z1 = -1.6, 1.6, -2.2, 2.4
FLOOR, CEIL = -1.5, 0.9

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def b(x, y, z):
    """웹 좌표 -> Blender 좌표"""
    return (-z, -x, y)


def material(name, color, rough=0.9):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    s = m.node_tree.nodes["Principled BSDF"]
    s.inputs["Base Color"].default_value = (*color, 1)
    s.inputs["Roughness"].default_value = rough
    return m


def box(x0, x1, y0, y1, z0, z1, mat, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=b((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    o = bpy.context.object
    o.scale = (z1 - z0, x1 - x0, y1 - y0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    if bevel:
        mod = o.modifiers.new("bevel", "BEVEL")
        mod.width, mod.segments = bevel, 4
        for p in o.data.polygons:
            p.use_smooth = True
    return o


def wood_floor():
    m = material("floor", (0.45, 0.28, 0.15), 0.55)
    t = m.node_tree
    n, link = t.nodes, t.links.new
    geo = n.new("ShaderNodeNewGeometry")
    brick = n.new("ShaderNodeTexBrick")
    brick.offset = 0.37
    for k, v in {"Color1": (0.50, 0.335, 0.20, 1), "Color2": (0.39, 0.25, 0.14, 1),
                 "Mortar": (0.16, 0.095, 0.05, 1), "Scale": 1.0, "Mortar Size": 0.0016,
                 "Brick Width": 1.2, "Row Height": 0.12}.items():
        brick.inputs[k].default_value = v
    link(geo.outputs["Position"], brick.inputs["Vector"])
    stretch = n.new("ShaderNodeVectorMath")
    stretch.operation = "MULTIPLY"
    stretch.inputs[1].default_value = (3, 55, 1)
    link(geo.outputs["Position"], stretch.inputs[0])
    noise = n.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.0
    noise.inputs["Detail"].default_value = 6
    link(stretch.outputs[0], noise.inputs["Vector"])
    ramp = n.new("ShaderNodeMapRange")
    ramp.inputs["To Min"].default_value, ramp.inputs["To Max"].default_value = 0.7, 1.25
    link(noise.outputs[0], ramp.inputs["Value"])
    mul = n.new("ShaderNodeVectorMath")
    mul.operation = "MULTIPLY"
    link(brick.outputs["Color"], mul.inputs[0])
    link(ramp.outputs[0], mul.inputs[1])
    link(mul.outputs[0], n["Principled BSDF"].inputs["Base Color"])
    return m


wall = material("wall", (0.80, 0.775, 0.73))
white = material("white", (0.85, 0.85, 0.83), 0.5)
door_m = material("door", (0.52, 0.42, 0.32), 0.5)
closet_m = material("closet", (0.74, 0.70, 0.63), 0.5)
metal = material("metal", (0.35, 0.35, 0.35), 0.3)
T = 0.15

box(X0 - T, X1 + T, FLOOR - T, FLOOR, Z0 - T, Z1 + T, wood_floor())
box(X0 - T, X1 + T, CEIL, CEIL + T, Z0 - T, Z1 + T, material("ceiling", (0.86, 0.85, 0.83)))
box(X0 - T, X0, FLOOR, CEIL, Z0 - T, Z1 + T, wall)
box(X1, X1 + T, FLOOR, CEIL, Z0 - T, Z1 + T, wall)
box(X0, X1, FLOOR, CEIL, Z1, Z1 + T, wall)
# 창문 벽: 창 주변 네 조각
WX0, WX1, WY0, WY1 = -0.95, 0.95, -0.65, 0.65
box(X0, WX0, FLOOR, CEIL, Z0 - T, Z0, wall)
box(WX1, X1, FLOOR, CEIL, Z0 - T, Z0, wall)
box(WX0, WX1, FLOOR, WY0, Z0 - T, Z0, wall)
box(WX0, WX1, WY1, CEIL, Z0 - T, Z0, wall)
f = 0.05
for r in [(WX0, WX0 + f, WY0, WY1), (WX1 - f, WX1, WY0, WY1), (WX0 + f, WX1 - f, WY0, WY0 + f),
          (WX0 + f, WX1 - f, WY1 - f, WY1), (-f / 2, f / 2, WY0 + f, WY1 - f)]:
    box(*r, Z0 - 0.10, Z0 - 0.04, white)
box(WX0 - 0.05, WX1 + 0.05, WY0 - 0.03, WY0, Z0 - 0.04, Z0 + 0.04, white, 0.005)
# 걸레받이
s, h = 0.012, FLOOR + 0.07
box(X0, X0 + s, FLOOR, h, Z0, Z1, white)
box(X1 - s, X1, FLOOR, h, Z0, Z1, white)
box(X0, X1, FLOOR, h, Z0, Z0 + s, white)
# 문, 붙박이장
box(0.35, 1.35, FLOOR, 0.62, Z1 - 0.03, Z1, white, 0.004)
box(0.40, 1.30, FLOOR + 0.005, 0.57, Z1 - 0.045, Z1 - 0.02, door_m, 0.004)
box(0.46, 0.57, -0.52, -0.50, Z1 - 0.10, Z1 - 0.045, metal, 0.004)
for i in range(3):
    x = X0 + 0.02 + i * 0.52
    box(x, x + 0.515, FLOOR + 0.05, CEIL - 0.02, 1.82, 2.38, closet_m, 0.004)
    box(x + 0.45, x + 0.465, -0.65, -0.35, 1.80, 1.82, metal, 0.003)
box(X0, X0 + 1.58, FLOOR, FLOOR + 0.05, 1.86, 2.4, white)

# 흐린 하늘: 창문에 면광원 하나
bpy.ops.object.light_add(type="AREA", location=b(0, 0, Z0 - 0.13))
light = bpy.context.object
light.data.shape = "RECTANGLE"
light.data.size, light.data.size_y = WX1 - WX0, WY1 - WY0
light.data.energy, light.data.color = 95, (0.93, 0.97, 1.0)
light.rotation_euler = (math.pi / 2, 0, math.pi / 2)   # 방 안쪽(+z)을 향한다
light.visible_camera = True
# 천장등: 약한 따뜻한 빛
bpy.ops.object.light_add(type="AREA", location=b(0, CEIL - 0.06, 0.3))
lamp = bpy.context.object
lamp.data.shape, lamp.data.size = "DISK", 0.42
lamp.data.energy, lamp.data.color = 9, (1.0, 0.86, 0.68)
lamp.visible_camera = True

if args.furniture:
    def surface(rough):
        """색은 꼭짓점에서 읽는다. 거칠기 1은 완전 무광(천)이다"""
        m = bpy.data.materials.new(f"furniture{rough}")
        m.use_nodes = True
        t = m.node_tree
        t.nodes.clear()
        shade = t.nodes.new("ShaderNodeBsdfDiffuse" if rough == 1 else "ShaderNodeBsdfPrincipled")
        if rough != 1:
            shade.inputs["Roughness"].default_value = rough
        color = t.nodes.new("ShaderNodeVertexColor")
        color.layer_name = "color"
        t.links.new(color.outputs["Color"], shade.inputs[0])
        t.links.new(shade.outputs[0], t.nodes.new("ShaderNodeOutputMaterial").inputs[0])
        return m

    for i, q in enumerate(json.load(open(args.furniture))):
        p, n, col, rough, idx = (q[k] for k in ("position", "normal", "color", "roughness", "index"))
        me = bpy.data.meshes.new(f"furniture{i}")
        faces = [idx[k:k + 3] for k in range(0, len(idx), 3)]
        me.from_pydata([b(*p[k:k + 3]) for k in range(0, len(p), 3)], [], faces)
        layer = me.color_attributes.new("color", "FLOAT_COLOR", "POINT")
        for k, item in enumerate(layer.data):
            item.color = (*col[k * 3:k * 3 + 3], 1)
        kinds = sorted(set(rough))
        for kind in kinds:
            me.materials.append(surface(kind))
        for face in me.polygons:
            face.use_smooth = True
            face.material_index = kinds.index(rough[face.vertices[0]])
        me.normals_split_custom_set_from_vertices([b(*n[k:k + 3]) for k in range(0, len(n), 3)])
        scene.collection.objects.link(bpy.data.objects.new(f"furniture{i}", me))

cam = bpy.data.cameras.new("cam")
cam.type = "PANO"
cam.panorama_type = "EQUIRECTANGULAR"
cam_o = bpy.data.objects.new("cam", cam)
cam_o.rotation_euler = (math.pi / 2, 0, 0)
scene.collection.objects.link(cam_o)
scene.camera = cam_o

scene.render.engine = "CYCLES"
c = scene.cycles
c.samples, c.use_denoising, c.max_bounces, c.diffuse_bounces = args.samples, True, 10, 8
c.adaptive_threshold = 0.02
scene.render.resolution_x, scene.render.resolution_y = args.size, args.size // 2
scene.render.image_settings.file_format = "OPEN_EXR"
scene.render.image_settings.color_depth = "16"
scene.render.filepath = args.out
bpy.ops.render.render(write_still=True)
