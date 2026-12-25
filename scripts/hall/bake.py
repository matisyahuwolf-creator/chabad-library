"""Work out the light in the library hall with Blender's path tracer.

Two light maps are made from the same geometry: the hall by day, with light from the
glass eye and the seven windows alone, and the hall by lamplight alone. The page mixes
them. Needs the `bpy` package (Blender as a Python module).

A narrow part, such as a moulding, has too few texels for its speckle to be cleaned away
afterwards, so the narrower a part is, the more samples each of its texels is given.

    python bake.py <build dir> preview [day|lamp|both] [name] [samples]
    python bake.py <build dir> bake <day|lamp> <samples> [size]
"""

import json
import math
import sys
import time
from pathlib import Path

import bpy
import numpy as np

SIDES = 7
MATERIALS = ["stone", "wood", "floor", "brass", "sky", "lamp", "rug", "coffer", "leather", "paper"]
# How much light each material throws back, for the light that bounces.
COLOUR = {
    "stone": (0.62, 0.53, 0.41),
    "wood": (0.17, 0.085, 0.043),
    "floor": (0.30, 0.17, 0.085),
    "brass": (0.62, 0.42, 0.17),
    "rug": (0.16, 0.05, 0.05),
    "coffer": (0.13, 0.19, 0.30),
    "leather": (0.05, 0.10, 0.075),
    "paper": (0.75, 0.70, 0.58),
    "books": (0.155, 0.088, 0.055),
}
# (narrowest side in texels from this on, how many times the samples)
CARE = [(32, 1), (8, 4), (0, 16)]
SKY = (0.80, 0.90, 1.0)
LAMP = (1.0, 0.70, 0.42)


def material(name, colour, image=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    shade = nodes.new("ShaderNodeBsdfDiffuse")
    shade.inputs["Color"].default_value = (*colour, 1)
    m.node_tree.links.new(shade.outputs[0], out.inputs[0])
    if image:
        node = nodes.new("ShaderNodeTexImage")
        node.image = image
        nodes.active = node
    return m


def glowing(name, colour, strength):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    glow = nodes.new("ShaderNodeEmission")
    glow.inputs["Color"].default_value = (*colour, 1)
    glow.inputs["Strength"].default_value = strength
    m.node_tree.links.new(glow.outputs[0], out.inputs[0])
    return m


def mesh(name, patches, materials, slot, with_light):
    points, faces, uvs, normals, slots = [], [], [], [], []
    count = 0
    for patch in patches:
        p = patch["points"]
        nu, nv = p.shape[0] - 1, p.shape[1] - 1
        points.append(p.reshape(-1, 3))
        for i in range(nu):
            for j in range(nv):
                at = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                corners = [count + a * (nv + 1) + b for a, b in at]
                keep = [0, 1, 2, 3]
                quad = [p[a, b] for a, b in at]
                # A corner that sits on its neighbour makes a triangle.
                for k in range(4):
                    if np.linalg.norm(quad[k] - quad[(k + 1) % 4]) < 1e-6:
                        keep = [q for q in keep if q != k]
                        break
                if len(keep) < 3:
                    continue
                faces.append([corners[k] for k in keep])
                slots.append(slot(patch))
                for k in keep:
                    normals.append(patch["normals"][i, j, at[k][0] - i, at[k][1] - j])
                    if with_light:
                        uvs.append(patch["lm"][at[k][0], at[k][1]])
        count += p.shape[0] * p.shape[1]
    data = bpy.data.meshes.new(name)
    data.from_pydata(np.concatenate(points).tolist(), [], faces)
    for m in materials:
        data.materials.append(m)
    data.polygons.foreach_set("material_index", slots)
    data.polygons.foreach_set("use_smooth", [True] * len(faces))
    if with_light:
        layer = data.uv_layers.new(name="light")
        layer.data.foreach_set("uv", np.array(uvs, dtype=np.float32).reshape(-1))
    data.update()
    data.normals_split_custom_set(np.array(normals, dtype=np.float32).reshape(-1, 3).tolist())
    thing = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(thing)
    return thing


def groups(folder, patches):
    """The parts that carry light, sorted by how much care they need, with their places."""
    texels = np.load(folder / "texels.npy")
    lit = [p for p in patches if p["lm"] is not None]
    narrow = texels[:, 2:].min(1)
    found, above = [], np.inf
    for least, times in CARE:
        chosen = [k for k in range(len(lit)) if least <= narrow[k] < above]
        found.append((times, [lit[k] for k in chosen], texels[chosen]))
        above = least
    return found


def build(folder, mode, size):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    world = bpy.data.worlds.new("dark")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
    scene.world = world
    patches = np.load(folder / "hall.npz", allow_pickle=True)["patches"].tolist()
    image = bpy.data.images.new("light", size, size, float_buffer=True, is_data=True)
    names = [*COLOUR]
    lit = [material(n, COLOUR[n], image) for n in names]
    plain = [material(n + "-plain", COLOUR[n]) for n in names]
    slot = lambda p: names.index("books" if p["row"] else MATERIALS[p["material"]])
    solid = [p for p in patches if MATERIALS[p["material"]] not in ("sky", "lamp")]
    cared = groups(folder, patches)
    things = [mesh(f"lit{k}", part, lit, slot, True) for k, (_, part, _) in enumerate(cared)]
    things.append(mesh("rest", [p for p in solid if p["lm"] is None], plain, slot, False))
    for kind, colour in (("sky", SKY), ("lamp", LAMP)):
        on = mode in (kind, "both") or (kind == "sky" and mode == "day")
        glows = sorted({p["glow"] for p in patches if MATERIALS[p["material"]] == kind})
        made = [glowing(f"{kind}{g}", colour, g if on else 0.0) for g in glows]
        things.append(mesh(kind, [p for p in patches if MATERIALS[p["material"]] == kind], made, lambda p: glows.index(p["glow"]), False))
    for k in range(1, SIDES):
        for thing in things:
            twin = bpy.data.objects.new(f"{thing.name}-{k}", thing.data)
            twin.rotation_euler = (0, 0, -k * 2 * math.pi / SIDES)
            bpy.context.collection.objects.link(twin)
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 6
    scene.cycles.sample_clamp_indirect = 6
    return scene, [(times, thing, places) for (times, _, places), thing in zip(cared, things)], image


def preview(folder, mode, name, samples):
    scene, _, _ = build(folder, mode, 16)
    views = {
        "enter": ((0, -6.7, 1.65), (0, 6, 3.4), 64, (510, 340)),
        "tall": ((0, -7.2, 1.65), (0, 4, 5.2), 80, (280, 546)),
        "bay": ((0.4, 7.6, 1.6), (0, 11.4, 1.7), 64, (420, 320)),
        "up": ((0, -3.0, 1.65), (0, 1.5, 14), 80, (380, 380)),
        "gallery": ((-3.0, -5.0, 1.65), (4.5, 7.5, 7.5), 60, (510, 340)),
    }
    where, at, fov, size = views[name]
    camera = bpy.data.objects.new("eye", bpy.data.cameras.new("eye"))
    bpy.context.collection.objects.link(camera)
    camera.location = where
    from mathutils import Vector

    camera.rotation_euler = (Vector(at) - Vector(where)).to_track_quat("-Z", "Y").to_euler()
    camera.data.sensor_fit = "VERTICAL"
    camera.data.angle = math.radians(fov)
    camera.data.clip_start = 0.02
    scene.camera = camera
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = {"day": 3.4, "lamp": 1.6, "both": 1.6}[mode]
    scene.render.filepath = str(folder / f"preview-{name}-{mode}.png")
    bpy.ops.render.render(write_still=True)


def bake(folder, mode, samples, size=2048):
    scene, things, image = build(folder, mode, size)
    scene.render.bake.margin = 2
    scene.render.bake.margin_type = "EXTEND"
    scene.render.bake.use_clear = True
    began = time.time()
    light = np.zeros((size, size, 3), dtype=np.float32)
    pixels = np.empty(size * size * 4, dtype=np.float32)
    whole = json.loads((folder / "hall.json").read_text())["map"]
    for times, thing, places in things:
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = thing
        thing.select_set(True)
        scene.cycles.samples = samples * times
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})
        image.pixels.foreach_get(pixels)
        made = pixels.reshape(size, size, 4)[:, :, :3]
        for x, y, wide, high in places * size // whole:
            here = np.s_[y : y + max(1, high), x : x + max(1, wide)]
            light[here] = made[here]
        print(f"{mode}: {len(places)} parts at {samples * times} samples, {time.time() - began:.0f} s", flush=True)
    np.save(folder / f"light-{mode}-{size}.npy", light)
    lit = light[light.sum(2) > 0]
    print(f"{mode}: {time.time() - began:.0f} s; middle {np.median(lit, 0).round(3)}, bright {np.percentile(lit, 99, 0).round(3)}")


def main():
    folder = Path(sys.argv[1])
    if sys.argv[2] == "preview":
        mode = sys.argv[3] if len(sys.argv) > 3 else "both"
        preview(folder, mode, sys.argv[4] if len(sys.argv) > 4 else "enter", int(sys.argv[5]) if len(sys.argv) > 5 else 48)
    else:
        bake(folder, sys.argv[3], int(sys.argv[4]), int(sys.argv[5]) if len(sys.argv) > 5 else 2048)


if __name__ == "__main__":
    main()
