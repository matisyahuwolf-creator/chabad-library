"""The library hall as geometry: a seven-sided domed room, one side for each Rebbe.

The seven sides are the same, so only one is modelled: a wedge from the middle of the
floor out through an arched bay, up past three galleries to the dome. The page draws it
seven times over. Lengths are metres, in the wedge's own frame:

    x  across, to the right of someone facing out toward the bay
    y  outward from the middle of the hall
    z  up

Everything is a patch: a grid of points with its own rectangle in the light map. This
file makes the patches, packs the rectangles, and writes

    hall.json   what the page loads: triangles by material, and the rows for books
    hall.npz    the same patches for bake.py, which works out the light

Run:  python3 scripts/hall/model.py <out dir>
"""

import base64
import json
import math
import sys
from pathlib import Path

import numpy as np

SIDES = 7
T = math.tan(math.pi / SIDES)
A = 8.6  # from the middle to the face of a side
HS = A * T  # half the width of a side

ARCH = 2.3  # half the width of the arch, which is also its radius
SPRING = 2.62  # where the arch leaves the upright
WALL = 0.45  # how thick the wall is at the arch
BAY = 2.5  # half the width of the bay behind it
BACK = A + WALL + 2.75  # the back wall of the bay
DEEP = 0.33  # how deep a bookcase is
SET = 0.035  # how far the books stand back from the front of a case

FLOORS = [6.25, 9.65, 13.05]  # the floors of the three galleries
SLAB = 0.3
WALK = 0.95  # how far a gallery reaches in
CASE = 2.62  # how tall the galleries' bookcases are
DRUM = 16.45  # top of the walls
SPRINGING = 16.9  # where the dome begins
CROWN = 23.7
FRIEZE = 5.28  # foot of the band that carries the name, under the first gallery
EYE = 1.5  # half the width of a side of the glass eye

MATERIALS = [
    "stone",
    "wood",
    "floor",
    "brass",
    "sky",  # glass that daylight comes through
    "lamp",  # what glows when the lamps are lit
    "rug",
    "coffer",
    "leather",
    "paper",
]

GLOWING = ("sky", "lamp")

# The Rebbe's own case is a door. What stands inside this box moves with it: half its width, its
# front and its back, and the line above the brass plate where it parts from the head of the case.
LEAF = (0.561, BACK - DEEP - 0.13, BACK + 0.01, 2.235)

MAP = 2048  # the light map's side, in texels
REPEAT = 1 / 0.31  # after how many metres the stone's pattern comes round (hallmaterials.js)


class Hall:
    def __init__(self):
        self.patches = []
        self.rows = []  # where books stand
        self.shades = []

    # ------------------------------------------------------------- patches

    def patch(self, material, points, facing, light=1.0, uv=1.0, crease=38, tint=(1, 1, 1), row=None,
              shade=1.0, bake=True, glow=1.0):
        """A grid of points, (across, along, 3), seen from the side `facing` points to.

        light  how finely it is lit, against the rest; 0 gives it one texel to each point,
               or takes its light from `row`
        row    (row number, points -> place in that row's rectangle), for the insides of cases
        """
        p = np.asarray(points, dtype=float)
        du = np.gradient(p, axis=0) if p.shape[0] > 2 else np.repeat(p[-1:] - p[:1], p.shape[0], 0)
        dv = np.gradient(p, axis=1) if p.shape[1] > 2 else np.repeat(p[:, -1:] - p[:, :1], p.shape[1], 1)
        middle = np.cross(du, dv).reshape(-1, 3).sum(0)
        if np.dot(middle, facing) < 0:
            p = p[::-1]
        self.patches.append(
            dict(material=MATERIALS.index(material), points=p, light=light, uv=uv, crease=crease,
                 tint=tint, row=row, shade=shade, bake=bake, glow=glow)
        )
        return self.patches[-1]

    def quad(self, material, a, b, c, d, facing, cuts=(1, 1), **rest):
        """a, b along one edge; d, c along the other."""
        a, b, c, d = (np.asarray(v, dtype=float) for v in (a, b, c, d))
        s = np.linspace(0, 1, cuts[0] + 1)[:, None, None]
        t = np.linspace(0, 1, cuts[1] + 1)[None, :, None]
        return self.patch(material, (a * (1 - s) + b * s) * (1 - t) + (d * (1 - s) + c * s) * t, facing, **rest)

    def box(self, material, x0, x1, y0, y1, z0, z1, faces="lrfbtu", **rest):
        """l r: sides, f: toward the middle of the hall, b: away from it, t: top, u: underside."""
        c = lambda x, y, z: (x, y, z)
        made = {
            "l": ((x0, y0, z0), (x0, y1, z0), (x0, y1, z1), (x0, y0, z1), (-1, 0, 0)),
            "r": ((x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1), (1, 0, 0)),
            "f": ((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), (0, -1, 0)),
            "b": ((x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1), (0, 1, 0)),
            "t": ((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), (0, 0, 1)),
            "u": ((x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (0, 0, -1)),
        }
        for face in faces:
            self.quad(material, *made[face], **rest)

    def mitre(self, material, profile, facing, **rest):
        """A moulding along a side, given as (y, z) points, cut to meet the next side's."""
        y = np.array([p[0] for p in profile])
        z = np.array([p[1] for p in profile])
        s = np.array([-1.0, 1.0])
        points = np.stack([s[:, None] * y[None] * T, np.repeat(y[None], 2, 0), np.repeat(z[None], 2, 0)], -1)
        return self.patch(material, points, facing, **rest)

    def lathe(self, material, centre, profile, start, stop, steps, facing=None, **rest):
        """(radius, z) points turned about an upright line, from one angle to another."""
        a = np.linspace(start, stop, steps + 1)
        r = np.array([p[0] for p in profile])
        z = np.array([p[1] for p in profile])
        points = np.stack(
            [centre[0] + np.cos(a)[:, None] * r[None], centre[1] + np.sin(a)[:, None] * r[None],
             np.repeat(z[None] + (centre[2] if len(centre) > 2 else 0), steps + 1, 0)], -1)
        middle = (start + stop) / 2
        out = facing or (math.cos(middle), math.sin(middle), 0.001)
        if abs(stop - start) > math.pi * 1.5 and facing is None:
            # A full turn has no one side that it faces: check it by its first quarter.
            quarter = points[: max(2, steps // 4 + 1)]
            du, dv = quarter[1:, :-1] - quarter[:-1, :-1], quarter[:-1, 1:] - quarter[:-1, :-1]
            away = quarter[:-1, :-1] - np.array([centre[0], centre[1], 0])
            away[..., 2] = 0
            total = (np.cross(du, dv) * away).sum()
            made = self.patch(material, points, np.cross(du, dv).reshape(-1, 3).sum(0) * 0 + np.array([0, 0, 0]), **rest)
            if total < 0:
                made["points"] = points[::-1]
            else:
                made["points"] = points
            return made
        return self.patch(material, points, out, **rest)

    def engaged(self, material, centre, side, profile, wall, steps, **rest):
        """Half of a column that stands into the corner of two sides.

        It is turned from the line toward the middle of the hall round to where it meets this
        side's wall, so that none of it is buried there. `wall` tells how far out the wall is
        at a height.
        """
        toward = -math.pi / 2 - math.pi / SIDES
        ring = []
        for r, z in profile:
            reach = -math.pi - math.asin(min(1.0, (wall(z) - centre[1]) / r))
            a = toward + (reach - toward) * np.linspace(0, 1, steps + 1)
            ring.append(np.stack([side * (centre[0] + np.cos(a) * r), centre[1] + np.sin(a) * r, np.full_like(a, z)], -1))
        return self.patch(material, np.stack(ring, 1), (-side, -0.2, 0.001), **rest)

    def rod(self, material, a, b, radius, steps=5, **rest):
        a, b = np.asarray(a, dtype=float), np.asarray(b, dtype=float)
        along = (b - a) / np.linalg.norm(b - a)
        side = np.cross(along, (0, 0, 1) if abs(along[2]) < 0.9 else (1, 0, 0))
        side /= np.linalg.norm(side)
        up = np.cross(along, side)
        angle = np.linspace(0, 2 * math.pi, steps + 1)
        ring = np.cos(angle)[:, None] * side + np.sin(angle)[:, None] * up
        lengths_ = max(1, int(np.linalg.norm(b - a) / 1.1))
        points = np.stack([a + (b - a) * k / lengths_ + ring * radius for k in range(lengths_ + 1)], 1)
        n = np.cross(points[1, 0] - points[0, 0], points[0, 1] - points[0, 0])
        if np.dot(n, ring[0] + ring[1]) < 0:
            points = points[::-1]
        self.patches.append(dict(material=MATERIALS.index(material), points=points, light=0, uv=1.0, crease=80,
                                 tint=rest.get("tint", (1, 1, 1)), row=rest.get("row"), shade=rest.get("shade", 1.0),
                                 bake=rest.get("bake", True), glow=rest.get("glow", 1.0)))

    # ----------------------------------------------------------- bookcases

    def case(self, origin, across, inward, width, base, heights, sections, real=False, thick=0.03, top=True,
             side=0.05, tint=(1, 1, 1), fine=0.9):
        """A bookcase. `origin` is the foot of its front, at the left as one faces it.

        across   along the front, to the right of someone facing the case
        inward   from the front of the case toward its back
        heights  where each board lies, from `base` up; the last is the underside of the top
        fine     how finely the books in it are lit
        """
        o, ax, inn = (np.asarray(v, dtype=float) for v in (origin, across, inward))
        up = np.array([0, 0, 1.0])
        at = lambda s, d, z: o + ax * s + inn * d + up * z
        out = -inn
        inner = (width - side * (sections + 1)) / sections
        for section in range(sections):
            s0 = side + section * (inner + side)
            s1 = s0 + inner
            for board in range(len(heights) - 1):
                z0 = heights[board] + thick
                z1 = heights[board + 1]
                # The face of the books, set back a little: it is what the light falls on.
                number = len(self.rows)
                front = np.stack([[at(s0, SET, z0), at(s0, SET, z1)], [at(s1, SET, z0), at(s1, SET, z1)]])
                self.patch("wood", front, out, light=fine, bake=True)
                self.patches[-1]["is_row"] = number
                self.rows.append(dict(origin=at(s0, SET, z0), across=ax, out=out, width=inner, height=z1 - z0,
                                      real=bool(real)))
                place = lambda q, s0=s0, s1=s1, z0=z0, z1=z1: (
                    np.clip(((q - o) @ ax - s0) / (s1 - s0), 0, 1), np.clip(((q - o) @ up - z0) / (z1 - z0), 0, 1))
                own = dict(light=0, row=(number, place), tint=tint)
                deep = DEEP - 0.02
                self.quad("wood", at(s0, deep, z0), at(s1, deep, z0), at(s1, deep, z1), at(s0, deep, z1), out,
                          shade=0.3, **own)
                self.quad("wood", at(s0, 0, z0), at(s1, 0, z0), at(s1, deep, z0), at(s0, deep, z0), up,
                          shade=0.75, **own)
                self.quad("wood", at(s0, 0, z1), at(s1, 0, z1), at(s1, deep, z1), at(s0, deep, z1), -up,
                          shade=0.42, **own)
                self.quad("wood", at(s0, 0, z0), at(s0, deep, z0), at(s0, deep, z1), at(s0, 0, z1), ax,
                          shade=0.6, **own)
                self.quad("wood", at(s1, 0, z0), at(s1, deep, z0), at(s1, deep, z1), at(s1, 0, z1), -ax,
                          shade=0.6, **own)
                # The front edge of the board the books stand on.
                self.quad("wood", at(s0, 0, z0 - thick), at(s1, 0, z0 - thick), at(s1, 0, z0), at(s0, 0, z0), out,
                          shade=1.25, **own)
                if board == len(heights) - 2:
                    # And of the one over their heads, where the case ends.
                    self.quad("wood", at(s0, 0, z1), at(s1, 0, z1), at(s1, 0, z1 + thick), at(s0, 0, z1 + thick), out,
                              shade=0.9, **own)
        # The uprights, from the first board to the top.
        z0, z1 = heights[0], heights[-1] + thick
        for post in range(sections + 1):
            s0 = post * (inner + side)
            self.quad("wood", at(s0, 0, z0), at(s0 + side, 0, z0), at(s0 + side, 0, z1), at(s0, 0, z1), out,
                      light=1.0, tint=tint)
        # What is under the first board: a plinth, or cupboards with a panel in each door.
        if heights[0] > base + 0.02:
            holes = []
            if heights[0] - base > 0.4:
                doors = sections * 2 if inner > 0.8 else sections
                wide = width / doors
                holes = [(door * wide + 0.07, (door + 1) * wide - 0.07, base + 0.15, heights[0] - 0.1) for door in range(doors)]
            self.front(at, out, 0, width, base, z0, holes, tint)
            for hole in holes:
                self.panel(at, out, *hole, tint)
        if top:
            self.quad("wood", at(0, 0, z1), at(width, 0, z1), at(width, DEEP, z1), at(0, DEEP, z1), up, tint=tint,
                      light=0.4)
        return at

    def front(self, at, out, x0, x1, z0, z1, holes, tint=(1, 1, 1), **rest):
        """A flat front laid as a joiner would, in stiles and rails, round what stands on it.

        `holes` are (left, right, foot, top) of the panels and plates: no wood is laid behind
        them, where no light would reach it and its darkness would show round their edges.
        """
        levels = sorted({z0, z1, *(h[2] for h in holes), *(h[3] for h in holes)})
        for lo, hi in zip(levels, levels[1:]):
            x = x0
            for a, b in [*sorted((h[0], h[1]) for h in holes if h[2] <= lo + 1e-6 and h[3] >= hi - 1e-6), (x1, x1)]:
                if a - x > 1e-4:
                    self.quad("wood", at(x, 0, lo), at(a, 0, lo), at(a, 0, hi), at(x, 0, hi), out, tint=tint, **rest)
                x = b

    def panel(self, at, out, a, b, lo, hi, tint, raised=0.014, edge=0.03):
        """A raised panel on a flat front."""
        rings = [(0, 0), (edge * 0.4, -raised), (edge, -raised * 0.2), (edge * 1.5, -raised)]
        for (i0, d0), (i1, d1) in zip(rings, rings[1:]):
            c0 = [at(a + i0, d0, lo + i0), at(b - i0, d0, lo + i0), at(b - i0, d0, hi - i0), at(a + i0, d0, hi - i0)]
            c1 = [at(a + i1, d1, lo + i1), at(b - i1, d1, lo + i1), at(b - i1, d1, hi - i1), at(a + i1, d1, hi - i1)]
            for k in range(4):
                self.quad("wood", c0[k], c0[(k + 1) % 4], c1[(k + 1) % 4], c1[k], out, tint=tint, light=0.5)
        i, d = rings[-1]
        self.quad("wood", at(a + i, d, lo + i), at(b - i, d, lo + i), at(b - i, d, hi - i), at(a + i, d, hi - i), out,
                  tint=tint)


def ramp(a, b, n):
    return np.linspace(a, b, n + 1)


def shelves(base, first, gap, count):
    """Heights of `count` + 1 boards, the last being the underside of the top."""
    return [base + first + gap * i for i in range(count + 1)]


def build():
    hall = Hall()
    inward, outward, up, down = (0, -1, 0), (0, 1, 0), (0, 0, 1), (0, 0, -1)
    gold = (1.0, 0.86, 0.56)

    # ------------------------------------------------------------------ floor

    r0 = 1.2
    s = ramp(-1, 1, 4)
    for y0, y1, light in ((0.02, r0, 0.5), (r0, A, 1.0)):
        y = ramp(y0, y1, 4)
        hall.patch("floor", np.stack([s[:, None] * y[None] * T, np.repeat(y[None], 5, 0), np.zeros((5, 5))], -1), up,
                   light=light, uv="flat")
    hall.quad("floor", (-ARCH, A, 0), (ARCH, A, 0), (ARCH, A + WALL, 0), (-ARCH, A + WALL, 0), up, uv="flat")
    inside, stop = BAY - DEEP, BACK - DEEP
    hall.quad("floor", (-inside, A + WALL, 0), (inside, A + WALL, 0), (inside, stop, 0), (-inside, stop, 0), up, uv="flat")
    # A rug in the bay, a finger thick.
    hall.box("rug", -1.15, 1.15, A - 0.35, BACK - 0.75, 0, 0.012, "t", uv="own")
    hall.box("rug", -1.15, 1.15, A - 0.35, BACK - 0.75, 0, 0.012, "lrf", light=0.3)

    # ------------------------------------------------------- the ground storey

    top = FLOORS[0] - SLAB
    frieze = FRIEZE
    phi = np.linspace(0, math.pi, 41)
    ax, az = ARCH * np.cos(phi), SPRING + ARCH * np.sin(phi)
    band = 0.3  # how wide the moulding round the arch is; the wall begins where it ends
    wx, wz = (ARCH + band) * np.cos(phi), SPRING + (ARCH + band) * np.sin(phi)
    hall.patch("stone", np.stack([np.stack([wx, np.full_like(wx, A), wz], -1),
                                  np.stack([wx, np.full_like(wx, A), np.full_like(wx, frieze)], -1)], 1), inward)
    pier = 0.86  # how far a corner pier reaches along the side
    py = A - 0.26  # its face
    px = py * T - pier
    for side in (-1, 1):
        hall.quad("stone", (side * (ARCH + band), A, 0), (side * px, A, 0), (side * px, A, frieze), (side * (ARCH + band), A, frieze),
                  inward)
        # The thickness of the arch: uprights, then the curve above.
        hall.quad("stone", (side * ARCH, A, 0), (side * ARCH, A + WALL, 0), (side * ARCH, A + WALL, SPRING),
                  (side * ARCH, A, SPRING), (-side, 0, 0))
    hall.patch("stone", np.stack([np.stack([ax, np.full_like(ax, A), az], -1),
                                  np.stack([ax, np.full_like(ax, A + WALL), az], -1)], 1), down)
    # The bay is a little wider than the arch.
    hall.patch("stone", np.stack([np.stack([ax, np.full_like(ax, A + WALL), az], -1),
                                  np.stack([BAY * np.cos(phi), np.full_like(ax, A + WALL), SPRING + BAY * np.sin(phi)], -1)], 1),
               outward, light=0.5)

    # The moulding round the arch, down to the floor on both sides.
    path = [(ARCH, 0.0, 1, 0)] + [(ARCH * math.cos(a), SPRING + ARCH * math.sin(a), math.cos(a), math.sin(a)) for a in phi] \
        + [(-ARCH, 0.0, -1, 0)]
    profile = [(0.0, 0.0), (0.0, 0.05), (0.05, 0.075), (0.07, 0.045), (0.2, 0.045), (0.215, 0.09), (0.25, 0.1),
               (0.285, 0.08), (0.3, 0.0)]
    hall.patch("stone", [[(x + nx * o, A - d, z + nz * o) for o, d in profile] for x, z, nx, nz in path], inward,
               light=0.9)
    # The keystone, wider as it rises.
    lo, hi, key = SPRING + ARCH - 0.07, frieze - 0.02, A - 0.17
    hall.quad("stone", (-0.15, key, lo), (0.15, key, lo), (0.21, key - 0.02, hi), (-0.21, key - 0.02, hi), inward, light=0.9)
    hall.quad("stone", (-0.15, key, lo), (0.15, key, lo), (0.15, A, lo), (-0.15, A, lo), down, light=0.7)
    for side in (-1, 1):
        hall.quad("stone", (side * 0.15, key, lo), (side * 0.15, A, lo), (side * 0.21, A, hi), (side * 0.21, key - 0.02, hi),
                  (side, 0, 0), light=0.7)

    # The frieze that carries the name, over a fine moulding.
    hall.quad("stone", (-px, A - 0.03, frieze + 0.05), (px, A - 0.03, frieze + 0.05), (px, A - 0.03, top), (-px, A - 0.03, top), inward)
    hall.patch("stone", [[(x, y, z) for y, z in ((A, frieze - 0.02), (A - 0.05, frieze - 0.02), (A - 0.1, frieze + 0.01),
                                                 (A - 0.1, frieze + 0.035), (A - 0.03, frieze + 0.05))] for x in (-px, px)],
               (0, -1, -0.1), light=0.8)

    # Piers at the corners, with a column standing before each.
    corner = np.array([py * T, py])
    out = corner / np.linalg.norm(corner)
    foot = corner - out * 0.2
    behind = foot[0] - 0.12  # the wall runs on a little way behind the column
    for side in (-1, 1):
        hall.quad("stone", (side * px, py, 0.37), (side * behind, py, 0.37), (side * behind, py, top), (side * px, py, top), inward)
        hall.quad("stone", (side * px, py, 0.37), (side * px, A, 0.37), (side * px, A, top), (side * px, py, top), (-side, 0, 0),
                  light=0.7)
        # A plinth round the foot of the pier.
        edge, step = px - 0.03, py - 0.03
        hall.quad("stone", (side * edge, step, 0), (side * behind, step, 0), (side * behind, step, 0.34), (side * edge, step, 0.34),
                  inward, light=0.8)
        hall.quad("stone", (side * edge, step, 0), (side * edge, A, 0), (side * edge, A, 0.34), (side * edge, step, 0.34),
                  (-side, 0, 0), light=0.6)
        hall.quad("stone", (side * edge, step, 0.34), (side * behind, step, 0.34), (side * behind, py, 0.37), (side * px, py, 0.37),
                  up, light=0.5)
        hall.quad("stone", (side * edge, step, 0.34), (side * edge, A, 0.34), (side * px, A, 0.37), (side * px, py, 0.37), up, light=0.5)
    column = [(0.36, 0.0), (0.36, 0.16), (0.345, 0.2), (0.335, 0.27), (0.31, 0.3), (0.325, 0.36), (0.3, 0.42), (0.272, 0.46),
              (0.268, 1.7), (0.256, 3.4), (0.236, 5.02), (0.262, 5.06), (0.262, 5.1), (0.24, 5.14), (0.25, 5.26),
              (0.3, 5.4), (0.375, 5.5), (0.375, 5.54), (0.395, 5.6), (0.395, top)]
    for side in (-1, 1):
        # Half of each column belongs to this side of the hall.
        hall.engaged("stone", foot, side, column, lambda z: py if z > 0.35 else py - 0.03, 14, light=1.0, tint=(1.06, 1.03, 0.98))

    # ---------------------------------------------------------------- the bay

    a = np.linspace(0, math.pi, 33)
    ribs = (A + WALL + 0.92, A + WALL + 1.86)
    for y0, y1 in ((A + WALL, ribs[0] - 0.07), (ribs[0] + 0.07, ribs[1] - 0.07), (ribs[1] + 0.07, BACK)):
        hall.patch("stone", np.stack([np.repeat((BAY * np.cos(a))[:, None], 2, 1), np.repeat(np.array([[y0, y1]]), 33, 0),
                                      np.repeat((SPRING + BAY * np.sin(a))[:, None], 2, 1)], -1), down)
    # Two ribs across the vault.
    for at_y in ribs:
        rib = [(-0.07, 0.0), (-0.07, 0.05), (-0.035, 0.075), (0.035, 0.075), (0.07, 0.05), (0.07, 0.0)]
        hall.patch("stone", [[((BAY - d) * math.cos(v), at_y + o, SPRING + (BAY - d) * math.sin(v)) for o, d in rib] for v in a],
                   down, light=0.6)

    # The back wall: a half-round window over the bookcases.
    sill = 2.98
    lift = sill - SPRING
    glass = 1.86
    ring = np.linspace(0, math.pi, 33)
    inner = np.stack([glass * np.cos(ring), np.full_like(ring, BACK), sill + 0.1 + glass * np.sin(ring)], -1)
    wall = np.stack([BAY * np.cos(ring), np.full_like(ring, BACK), np.maximum(SPRING + BAY * np.sin(ring), sill - 0.01)], -1)
    rim = 0.16  # the moulding round the window
    outer = np.stack([(glass + rim) * np.cos(ring), np.full_like(ring, BACK), sill + 0.1 + (glass + rim) * np.sin(ring)], -1)
    hall.patch("stone", np.stack([outer, wall], 1), inward)
    hall.quad("stone", (-BAY, BACK, 2.86), (BAY, BACK, 2.86), (BAY, BACK, sill + 0.1), (-BAY, BACK, sill + 0.1), inward, light=0.8)
    reveal = BACK + 0.22
    back = inner.copy()
    back[:, 1] = reveal
    hall.patch("stone", np.stack([inner, back], 1), down, light=0.7)
    hall.quad("stone", (-glass, BACK, sill + 0.1), (glass, BACK, sill + 0.1), (glass, reveal, sill + 0.1),
              (-glass, reveal, sill + 0.1), up, light=0.7)
    fan = np.stack([np.stack([glass * np.cos(ring) * f, np.full_like(ring, reveal), sill + 0.1 + glass * np.sin(ring) * f], -1)
                    for f in (0.001, 0.5, 1.0)], 1)
    hall.patch("sky", fan, inward, light=0, glow=1.0)
    for spoke in np.linspace(0, math.pi, 7)[1:-1]:
        x, z = math.cos(spoke), math.sin(spoke)
        hall.rod("wood", (x * 0.5, reveal - 0.04, sill + 0.1 + z * 0.5), (x * glass, reveal - 0.04, sill + 0.1 + z * glass), 0.022, 4,
                 shade=0.6)
    for radius in (0.5, 1.2, glass - 0.02):
        bar = [(radius * math.cos(v), reveal - 0.04, sill + 0.1 + radius * math.sin(v)) for v in np.linspace(0, math.pi, 25)]
        hall.patch("wood", [[(x * (1 + o / radius), y + d, sill + 0.1 + (z - sill - 0.1) * (1 + o / radius))
                             for o, d in ((-0.025, 0.0), (-0.025, -0.03), (0.025, -0.03), (0.025, 0.0))] for x, y, z in bar],
                   inward, light=0.4)
    moulding = [(0.0, 0.0), (0.0, 0.05), (0.05, 0.07), (0.1, 0.05), (0.14, 0.05), (rim, 0.0)]
    hall.patch("stone", [[(math.cos(v) * (glass + o), BACK - d, sill + 0.1 + math.sin(v) * (glass + o)) for o, d in moulding]
                         for v in ring], inward, light=0.7)
    for side in (-1, 1):  # the feet of the moulding, seen from below
        hall.patch("stone", [[(side * (glass + o), BACK - d, sill + 0.1), (side * (glass + o), BACK, sill + 0.1)] for o, d in [*moulding[1:-1], (rim, 0.002)]],
                   down, light=0.5)

    # The bookcases of the bay. The middle one is the Rebbe's own, and stands forward.
    front = BACK - DEEP
    half = 0.56  # half the width of the middle case, posts and all
    proud = 0.1
    heights = [0.8, 1.17, 1.54, 1.91]
    hall.case((-half, front - proud, 0), (1, 0, 0), outward, half * 2, 0, heights, 1, real=True, top=False, side=0.06)
    at = lambda s, d, z: np.array([-half + s, front - proud + d, z])
    header = (0.07, half * 2 - 0.07, 2.27, 2.55)
    hall.front(at, inward, 0, half * 2, 1.94, 2.61, [header, (half - 0.46, half + 0.46, 2.0, 2.2)])
    hall.panel(at, np.array([0, -1.0, 0]), *header, (1, 1, 1))
    hall.box("brass", -0.46, 0.46, front - proud - 0.012, front - proud, 2.0, 2.2, "lrftu", light=0.6)
    flank = BAY - half - 0.0
    low = [0.62, 0.97, 1.3, 1.63, 1.96, 2.27, 2.58]
    hall.case((-BAY + DEEP, front, 0), (1, 0, 0), outward, flank - DEEP, 0, low, 2)
    hall.case((half, front, 0), (1, 0, 0), outward, flank - DEEP, 0, low, 2)
    for side in (-1, 1):
        hall.quad("wood", (side * half, front - proud, 0), (side * half, front, 0), (side * half, front, 2.61),
                  (side * half, front - proud, 2.61), (side, 0, 0), light=0.8)
    long = front - (A + WALL)
    hall.case((BAY - DEEP, front, 0), (0, -1, 0), (1, 0, 0), long, 0, low, 3)
    hall.case((-BAY + DEEP, A + WALL, 0), (0, 1, 0), (-1, 0, 0), long, 0, low, 3)
    # The cornice over the cases, broken forward over the middle one.
    crown = [(0.0, 2.6), (0.03, 2.62), (0.03, 2.68), (0.07, 2.72), (0.1, 2.8), (0.13, 2.82), (0.13, 2.86), (-0.35, 2.86)]

    def cornice(a, b, out_dir, tint=(1, 1, 1)):
        a, b, o = np.asarray(a, dtype=float), np.asarray(b, dtype=float), np.asarray(out_dir, dtype=float)
        hall.patch("wood", [[(*(p + o * d), z) for d, z in crown] for p in (a, b)], (*out_dir, 0.2), light=0.8, tint=tint)

    cornice((-BAY + DEEP - 0.12, front), (-half + 0.0, front), (0, -1))
    cornice((half, front), (BAY - DEEP + 0.12, front), (0, -1))
    cornice((-half - 0.12, front - proud), (half + 0.12, front - proud), (0, -1))
    for side in (-1, 1):
        cornice((side * half, front), (side * half, front - proud - 0.13), (side, 0))
        cornice((side * (BAY - DEEP), A + WALL), (side * (BAY - DEEP), front), (-side, 0))
    # The ends of the side cases, which show past the arch.
    for side in (-1, 1):
        edge = BAY - DEEP
        hall.quad("wood", (side * edge, A + WALL - 0.004, 0), (side * (ARCH + 0.02), A + WALL - 0.004, 0),
                  (side * (ARCH + 0.02), A + WALL - 0.004, 2.62), (side * edge, A + WALL - 0.004, 2.62), inward, light=0.9)
        hall.patch("wood", [[(side * (edge - d), A + WALL - 0.004, z), (side * (ARCH + 0.02), A + WALL - 0.004, z)]
                            for d, z in crown[:-1]], inward, light=0.8)
    # A gabled head over the Rebbe's case, for the name.
    hall.box("wood", -half - 0.02, half + 0.02, front - proud - 0.02, front + 0.1, 2.86, 3.2, "lrt", light=0.8)
    hall.front(lambda s, d, z: np.array([s, front - proud - 0.02 + d, z]), inward, -half - 0.02, half + 0.02, 2.86, 3.2,
               [(-half + 0.05, half - 0.05, 2.93, 3.13)])
    hall.box("brass", -half + 0.05, half - 0.05, front - proud - 0.032, front - proud - 0.02, 2.93, 3.13, "f", light=0.6)
    # The light over it: a brass bar on two arms, shining down the books.
    bar_y, bar_z = front - proud - 0.6, 2.42
    hall.rod("brass", (-0.42, bar_y, bar_z), (0.42, bar_y, bar_z), 0.028, 8)
    for x in (-0.3, 0.3):
        hall.rod("brass", (x, bar_y, bar_z), (x, front - proud, bar_z + 0.08), 0.009, 5)
    hall.quad("lamp", (-0.4, bar_y - 0.012, bar_z - 0.029), (0.4, bar_y - 0.012, bar_z - 0.029), (0.4, bar_y + 0.022, bar_z - 0.03),
              (-0.4, bar_y + 0.022, bar_z - 0.03), (0, 0.35, -1), light=0, glow=70.0)
    # A globe hanging in the bay.
    gy, gz = A + WALL + 1.39, 3.72
    hall.rod("brass", (0, gy, gz + 0.13), (0, gy, SPRING + BAY - 0.06), 0.008, 4)
    hall.lathe("brass", (0, gy, gz), [(0.0, 0.17), (0.04, 0.16), (0.075, 0.12), (0.08, 0.1)], 0, 2 * math.pi, 10, light=0)
    globe = [(0.14 * math.sin(v), -0.14 * math.cos(v)) for v in np.linspace(0.02, math.pi * 0.78, 9)]
    hall.lathe("lamp", (0, gy, gz), globe, 0, 2 * math.pi, 14, light=0, glow=17.0)

    # A ladder against the right-hand cases.
    lx, ly = BAY - DEEP - 0.62, A + WALL + 1.3
    for off in (-0.2, 0.2):
        hall.rod("wood", (lx, ly + off, 0.0), (BAY - DEEP - 0.03, ly + off, 2.72), 0.021, 6, tint=(1.5, 1.35, 1.15), shade=1.1)
    for step in range(8):
        f = 0.1 + step * 0.115
        x = lx + (BAY - DEEP - 0.03 - lx) * f
        hall.box("wood", x - 0.045, x + 0.045, ly - 0.2, ly + 0.2, 2.72 * f - 0.011, 2.72 * f + 0.011, "lrtu", light=0.3,
                 tint=(1.5, 1.35, 1.15))
    hall.rod("brass", (BAY - DEEP - 0.045, A + WALL + 0.03, 2.55), (BAY - DEEP - 0.045, front - 0.03, 2.55), 0.012, 6)

    # -------------------------------------------------------------- galleries

    ends = 3.42  # the galleries' bookcases stop here, at the corner posts
    for level, z in enumerate(FLOORS):
        lip = A - WALK
        hall.mitre("stone", [(lip, z - SLAB), (A + 0.02, z - SLAB)], down, light=0.9)
        hall.mitre("wood", [(lip, z), (A + 0.02, z)], up, light=0.5)
        hall.mitre("stone", [(lip + 0.02, z - SLAB), (lip - 0.02, z - SLAB + 0.02), (lip - 0.02, z - SLAB + 0.07),
                             (lip + 0.0, z - SLAB + 0.09), (lip + 0.0, z - 0.1), (lip - 0.05, z - 0.06), (lip - 0.075, z - 0.05),
                             (lip - 0.075, z), (lip + 0.03, z + 0.004)], (0, -1, 0.05), light=0.9)
        # Brackets under the walk.
        for x in (-2.98, 2.98) if level == 0 else (-2.75, -0.9, 0.9, 2.75):
            curve = [(A - 0.03 - WALK * 0.82 * (1 - math.sin(v)) - 0.0, z - SLAB - 0.42 * (1 - math.cos(v))) for v in
                     np.linspace(0, math.pi / 2, 7)]
            for dx, face in ((-0.045, (-1, 0, 0)), (0.045, (1, 0, 0))):
                hall.patch("stone", [[(x + dx, y, zz), (x + dx, y, z - SLAB)] for y, zz in curve], face, light=0.35)
            hall.patch("stone", [[(x - 0.045, y, zz), (x + 0.045, y, zz)] for y, zz in curve], (0, -0.6, -1), light=0.35)
        # The rail.
        ry = lip + 0.03
        reach = ry * T
        hall.rod("wood", (-reach, ry, z + 1.02), (reach, ry, z + 1.02), 0.034, 6, tint=(1.3, 1.2, 1.1), shade=1.1)
        hall.rod("brass", (-reach, ry, z + 0.1), (reach, ry, z + 0.1), 0.014, 4)
        hall.rod("brass", (-reach, ry, z + 0.88), (reach, ry, z + 0.88), 0.012, 4)
        count = 56
        for i in range(count):
            x = (i + 0.5) / count * 2 * reach - reach
            hall.rod("brass", (x, ry, z + 0.1), (x, ry, z + 0.88), 0.0085, 3)
        for i in range(7):
            x = (i / 6) * 2 * reach - reach
            hall.rod("brass", (x, ry, z), (x, ry, z + 1.0), 0.021, 6)
        # The bookcases, and the wall over them.
        face = A + 0.06
        step = 0.355
        hall.case((-ends, face, z), (1, 0, 0), outward, ends * 2, 0, shelves(0, 0.1, step, 7), 5, fine=0.55)
        case_top = 0.1 + step * 7 + 0.03
        hall.patch("wood", [[(x, face - d, z + zz) for d, zz in ((0, case_top - 0.01), (0.03, case_top + 0.02), (0.03, case_top + 0.07),
                                                               (0.08, case_top + 0.13), (0.08, case_top + 0.17), (-0.05, case_top + 0.17))]
                             for x in (-ends, ends)], (0, -1, 0.1), light=0.7)
        ceiling = (FLOORS[level + 1] if level < 2 else DRUM + 0.0 + SLAB) - SLAB
        hall.quad("stone", (-ends, A, z + case_top + 0.1), (ends, A, z + case_top + 0.1), (ends, A, ceiling), (-ends, A, ceiling), inward,
                  light=0.7)
        # A corner post on each side, and the wall behind it.
        for side in (-1, 1):
            hall.quad("stone", (side * ends, A, z), (side * HS, A, z), (side * HS, A, ceiling), (side * ends, A, ceiling), inward, light=0.8)
            hall.quad("wood", (side * ends, A, z), (side * ends, face, z), (side * ends, face, z + case_top), (side * ends, A, z + case_top),
                      (-side, 0, 0), light=0.3)
        spot = np.array([A * T, A])
        spot = spot - spot / np.linalg.norm(spot) * 0.1
        high = ceiling - z
        shaft = [(0.2, 0.0), (0.2, 0.1), (0.175, 0.13), (0.165, 0.2), (0.142, 0.24), (0.138, high * 0.5), (0.126, high - 0.42),
                 (0.142, high - 0.4), (0.128, high - 0.36), (0.14, high - 0.26), (0.19, high - 0.14), (0.205, high - 0.1), (0.205, high)]
        for side in (-1, 1):
            hall.engaged("stone", spot, side, [(r, z + h) for r, h in shaft], lambda _: A, 9, light=0.8,
                         tint=(1.06, 1.03, 0.98))
        # A line of light hidden behind the lip of the walk above, shining on the books.
        hide = (A - WALK + 0.03) if level < 2 else A - 0.62
        hall.mitre("stone", [(hide - 0.05, ceiling + 0.02), (hide - 0.05, ceiling - 0.1), (hide, ceiling - 0.11)], (0, -1, -0.1), light=0.5)
        hall.mitre("lamp", [(hide, ceiling - 0.1), (hide + 0.012, ceiling - 0.02)], (0, 1, -0.2), light=0, glow=5.0)

    # Under the first gallery, two small lights beside each arch.
    for side in (-1, 1):
        x, y, z = side * (px + 0.36), py - 0.12, 2.75
        hall.rod("brass", (x, py, z - 0.16), (x, y, z - 0.16), 0.014, 5)
        hall.lathe("brass", (x, y, z), [(0.0, -0.2), (0.03, -0.19), (0.045, -0.15), (0.03, -0.12), (0.055, -0.09)], 0, 2 * math.pi, 8, light=0)
        ball = [(0.082 * math.sin(v), 0.02 - 0.1 * math.cos(v)) for v in np.linspace(0.25, math.pi, 7)]
        hall.lathe("lamp", (x, y, z), ball, 0, 2 * math.pi, 10, light=0, glow=3.6)
        hall.box("brass", x - 0.05, x + 0.05, py - 0.02, py, z - 0.3, z - 0.02, "lrftu", light=0)

    # ------------------------------------------------------------------- dome

    hall.mitre("stone", [(A, DRUM - 0.02), (A - 0.06, DRUM), (A - 0.06, DRUM + 0.09), (A - 0.14, DRUM + 0.15), (A - 0.3, DRUM + 0.24),
                         (A - 0.38, DRUM + 0.26), (A - 0.38, DRUM + 0.34), (A - 0.33, DRUM + 0.4), (A - 0.1, SPRINGING)], (0, -1, 0.0),
               light=0.8)
    hall.mitre("lamp", [(A - 0.31, DRUM + 0.415), (A - 0.2, DRUM + 0.47)], up, light=0, glow=1.5)
    low_y = A - 0.1

    def shell(t, lift=0.0):
        """The dome's curve, from its foot (0) to the edge of the glass eye (1)."""
        angle = t * math.pi / 2 * 0.985
        y = EYE + (low_y - EYE) * math.cos(angle)
        z = SPRINGING + (CROWN - SPRINGING) * math.sin(angle)
        ny, nz = math.cos(angle) / (low_y - EYE), math.sin(angle) / (CROWN - SPRINGING)
        length = math.hypot(ny, nz)
        return y + ny / length * lift, z + nz / length * lift

    rows_t = [0.0, 0.05, 0.235, 0.275, 0.445, 0.48, 0.635, 0.665, 0.8, 0.825, 0.935, 1.0]
    columns = 3
    rib = 0.1  # share of the width given to the ribs between the coffers
    edge = 0.085  # and to the big ribs at the corners
    place = lambda s, t, lift=0.0: (lambda q: (s * q[0] * T, q[0], q[1]))(shell(t, lift))
    fine = 4
    cells = []
    span = (2 - 2 * edge) / columns
    for c in range(columns):
        cells.append((-1 + edge + span * c + span * rib / 2, -1 + edge + span * (c + 1) - span * rib / 2))
    for i in range(len(rows_t) - 1):
        ts = np.linspace(rows_t[i], rows_t[i + 1], (fine if i % 2 else 2) + 1)
        if i % 2 == 0:  # a band right across
            hall.patch("stone", [[place(v, t) for t in ts] for v in ramp(-1, 1, 6)], (0, -0.7, -0.7), light=0.6)
            continue
        cuts = [-1] + [v for cell in cells for v in cell] + [1]
        for k in range(0, len(cuts), 2):
            hall.patch("stone", [[place(v, t) for t in ts] for v in (cuts[k], cuts[k + 1])], (0, -0.7, -0.7), light=0.6)
        for s0, s1 in cells:
            deep = 0.2
            t0, t1 = rows_t[i], rows_t[i + 1]
            inset_s, inset_t = (s1 - s0) * 0.09, (t1 - t0) * 0.08
            b0, b1, c0, c1 = s0 + inset_s, s1 - inset_s, t0 + inset_t, t1 - inset_t
            tt = np.linspace(0, 1, fine + 1)
            hall.patch("coffer", [[place(v, c0 + (c1 - c0) * t, deep) for t in tt] for v in (b0, b1)], (0, -0.7, -0.7), light=0.7, uv="own")
            edges = [
                ([(place(s0, t0 + (t1 - t0) * t), place(b0, c0 + (c1 - c0) * t, deep)) for t in tt], (1, -0.3, -0.3)),
                ([(place(s1, t0 + (t1 - t0) * t), place(b1, c0 + (c1 - c0) * t, deep)) for t in tt], (-1, -0.3, -0.3)),
                ([(place(s0 + (s1 - s0) * v, t0), place(b0 + (b1 - b0) * v, c0, deep)) for v in (0, 1)], (0, -1, 1)),
                ([(place(s0 + (s1 - s0) * v, t1), place(b0 + (b1 - b0) * v, c1, deep)) for v in (0, 1)], (0, 0.3, -1)),
            ]
            for points, facing in edges:
                hall.patch("stone", points, facing, light=0.45)
    # The big ribs, half to each side.
    for side in (-1, 1):
        ts = np.linspace(0, 1, 19)
        wide = 0.2
        points, returns = [], []
        for t in ts:
            y, z = shell(t, -0.13)
            w = wide * (0.55 + 0.45 * (1 - t))
            points.append([(side * (y * T - w), y, z), (side * y * T, y, z)])
            y2, z2 = shell(t, 0.02)
            returns.append([(side * (y * T - w), y, z), (side * (y2 * T - w), y2, z2)])
        hall.patch("stone", points, (0, -0.7, -0.7), light=0.7, tint=(1.06, 1.03, 0.98))
        hall.patch("stone", returns, (-side, 0, 0), light=0.4)
    # The glass eye: a ring, a short upright drum of glass, and a roof of glass.
    hall.mitre("stone", [shell(1.0), (EYE + 0.02, CROWN - 0.02)], down, light=0.7)
    hall.mitre("stone", [(EYE + 0.02, CROWN - 0.02), (EYE - 0.08, CROWN - 0.07), (EYE - 0.12, CROWN), (EYE - 0.12, CROWN + 0.16),
                         (EYE - 0.02, CROWN + 0.2)], (0, -1, -0.4), light=0.9)
    hall.mitre("sky", [(EYE - 0.02, CROWN + 0.2), (EYE - 0.02, CROWN + 1.1)], inward, light=0, glow=1.6)
    hall.patch("sky", [[(v * y * T, y, z) for y, z in ((EYE - 0.02, CROWN + 1.1), (0.01, CROWN + 1.75))] for v in (-1, 1)], (0, -0.4, -1),
               light=0, glow=2.4)
    eye = EYE - 0.05
    for side in (-1, 0, 1):
        x = side * eye * T
        hall.rod("wood", (x, eye, CROWN + 0.18), (x, eye, CROWN + 1.12), 0.024, 4, shade=0.5)
        hall.rod("wood", (x, eye, CROWN + 1.08), (0, 0.01, CROWN + 1.72), 0.024, 4, shade=0.5)
    hall.rod("wood", (-eye * T, eye, CROWN + 1.1), (eye * T, eye, CROWN + 1.1), 0.03, 4, shade=0.5)

    # ------------------------------------------------------------- chandelier

    cr, cz = 2.35, 10.85
    hall.mitre("brass", [(cr - 0.03, cz - 0.09), (cr + 0.03, cz - 0.09)], down, light=0)
    hall.mitre("brass", [(cr - 0.03, cz - 0.09), (cr - 0.045, cz), (cr - 0.03, cz + 0.09)], inward, light=0)
    hall.mitre("brass", [(cr + 0.03, cz - 0.09), (cr + 0.045, cz), (cr + 0.03, cz + 0.09)], outward, light=0)
    hall.mitre("brass", [(cr - 0.03, cz + 0.09), (cr + 0.03, cz + 0.09)], up, light=0)
    hub = 15.9
    hall.rod("brass", (0, cr, cz + 0.09), (0, 0.06, hub), 0.011, 4)
    hall.rod("brass", (0, cr, cz), (0, 0.1, cz - 0.35), 0.013, 4)
    hall.lathe("brass", (0, 0), [(0.0, cz - 0.62), (0.05, cz - 0.56), (0.11, cz - 0.44), (0.13, cz - 0.34), (0.05, cz - 0.24), (0.025, cz - 0.1),
                                 (0.025, hub), (0.07, hub + 0.03), (0.02, hub + 0.12), (0.016, CROWN + 1.7)],
               math.pi / 2 - math.pi / 7, math.pi / 2 + math.pi / 7, 2, light=0)
    for i in range(4):
        x = ((i + 0.5) / 4 * 2 - 1) * cr * T
        hall.lathe("brass", (x, cr), [(0.0, cz + 0.08), (0.05, cz + 0.12), (0.055, cz + 0.15), (0.02, cz + 0.155)], 0, 2 * math.pi, 7, light=0)
        hall.lathe("paper", (x, cr), [(0.02, cz + 0.15), (0.02, cz + 0.33)], 0, 2 * math.pi, 6, light=0)
        flame = [(0.001, cz + 0.33), (0.022, cz + 0.36), (0.028, cz + 0.39), (0.016, cz + 0.45), (0.001, cz + 0.5)]
        hall.lathe("lamp", (x, cr), flame, 0, 2 * math.pi, 7, light=0, glow=26.0)

    # ------------------------------------------------------ the reading table

    tr = 1.32
    hall.patch("leather", [[(v * y * T, y, 0.772) for y in (0.02, tr - 0.2)] for v in (-1, 1)], up, light=1.2, uv="flat")
    hall.mitre("wood", [(tr - 0.2, 0.772), (tr - 0.2, 0.776), (tr - 0.02, 0.776), (tr, 0.768), (tr, 0.735), (tr - 0.03, 0.72), (tr - 0.14, 0.715)],
               (0, 0.4, 1), light=1.1, tint=(1.25, 1.15, 1.05))
    hall.mitre("wood", [(tr - 0.14, 0.715), (tr - 0.14, 0.62)], outward, light=0.7)
    foot = [(0.52, 0.0), (0.52, 0.07), (0.47, 0.1), (0.3, 0.16), (0.22, 0.26), (0.2, 0.4), (0.24, 0.52), (0.36, 0.62), (0.42, 0.7)]
    hall.lathe("wood", (0, 0), foot, math.pi / 2 - math.pi / 7, math.pi / 2 + math.pi / 7, 3, light=0.7)
    # A lamp at each place, with a glass shade.
    ly = 0.62
    hall.lathe("brass", (0, ly), [(0.075, 0.776), (0.075, 0.79), (0.05, 0.805), (0.015, 0.82), (0.011, 1.1), (0.0, 1.12)], 0, 2 * math.pi, 9, light=0)
    hall.lathe("lamp", (0, ly), [(0.055, 1.17), (0.09, 1.12), (0.125, 1.04), (0.13, 1.03)], 0, 2 * math.pi, 14, light=0, glow=2.6)
    hall.lathe("lamp", (0, ly), [(0.0, 1.1), (0.02, 1.09), (0.026, 1.06), (0.0, 1.035)], 0, 2 * math.pi, 6, light=0, glow=16.0)
    hall.lathe("brass", (0, ly), [(0.055, 1.17), (0.03, 1.19), (0.0, 1.2)], 0, 2 * math.pi, 9, light=0)
    # A chair at each place, pushed in.
    chair = 1.6
    for x in (-0.21, 0.21):
        hall.rod("wood", (x * 0.9, chair - 0.16, 0), (x, chair - 0.18, 0.44), 0.019, 5, shade=0.8)
        hall.rod("wood", (x * 1.05, chair + 0.26, 0), (x * 0.95, chair + 0.2, 0.46), 0.02, 5, shade=0.8)
        hall.rod("wood", (x * 0.95, chair + 0.2, 0.44), (x * 0.9, chair + 0.3, 0.96), 0.019, 5, shade=0.9)
    hall.box("wood", -0.225, 0.225, chair - 0.2, chair + 0.22, 0.415, 0.45, "lrfbu", light=0.4)
    hall.box("leather", -0.21, 0.21, chair - 0.19, chair + 0.2, 0.45, 0.475, "lrfbt", light=0.5, uv="flat")
    for z0, z1 in ((0.62, 0.69), (0.84, 0.95)):
        hall.quad("wood", (-0.2, chair + 0.225 + (z0 - 0.62) * 0.2, z0), (0.2, chair + 0.225 + (z0 - 0.62) * 0.2, z0),
                  (0.19, chair + 0.24 + (z1 - 0.62) * 0.2, z1), (-0.19, chair + 0.24 + (z1 - 0.62) * 0.2, z1), outward, light=0.5)
        hall.quad("wood", (-0.2, chair + 0.205 + (z0 - 0.62) * 0.2, z0), (0.2, chair + 0.205 + (z0 - 0.62) * 0.2, z0),
                  (0.19, chair + 0.22 + (z1 - 0.62) * 0.2, z1), (-0.19, chair + 0.22 + (z1 - 0.62) * 0.2, z1), inward, light=0.5)

    hall.halos = [(side * (px + 0.36), py - 0.12, 2.77, 0.5, 0.5) for side in (-1, 1)]
    hall.halos += [(0, gy, gz, 0.95, 0.6), (0, ly, 1.1, 0.42, 0.55)]
    hall.halos += [(((i + 0.5) / 4 * 2 - 1) * cr * T, cr, cz + 0.42, 0.5, 0.75) for i in range(4)]
    return hall


# -------------------------------------------------------------------- light map


def lengths(points):
    """How far each step of a grid runs, averaged over the other way."""
    u = np.linalg.norm(np.diff(points, axis=0), axis=2).mean(1) if points.shape[0] > 1 else np.zeros(0)
    v = np.linalg.norm(np.diff(points, axis=1), axis=2).mean(0) if points.shape[1] > 1 else np.zeros(0)
    return np.concatenate([[0], np.cumsum(u)]), np.concatenate([[0], np.cumsum(v)])


def pack(hall, density):
    """Give each patch a rectangle of texels. Returns False if they do not fit."""
    pad = 2
    boxes = []
    for index, patch in enumerate(hall.patches):
        if patch["row"] or MATERIALS[patch["material"]] in GLOWING:
            continue
        if patch["light"]:
            u, v = lengths(patch["points"])
            w = max(3, int(round(u[-1] * density * patch["light"])) + 1)
            h = max(3, int(round(v[-1] * density * patch["light"])) + 1)
        else:
            w, h = patch["points"].shape[:2]
        turned = h > w
        boxes.append([max(w, h) + pad * 2, min(w, h) + pad * 2, index, turned])
    boxes.sort(key=lambda b: (-b[1], -b[0]))
    shelf_list = []
    top = 0
    for box in boxes:
        w, h, index, turned = box
        for shelf in shelf_list:
            if h <= shelf["h"] and shelf["x"] + w <= MAP:
                break
        else:
            if top + h > MAP or w > MAP:
                return False
            shelf = dict(y=top, h=h, x=0)
            shelf_list.append(shelf)
            top += h
        patch = hall.patches[index]
        patch["rect"] = (shelf["x"] + pad, shelf["y"] + pad, w - pad * 2, h - pad * 2, turned)
        shelf["x"] += w
    hall.fill = top / MAP
    return True


def place_light(patch, over=0.0):
    """The light-map coordinates of a patch's grid, at the middles of texels.

    over   how far, in texels, to reach beyond them, so that a baker counts the outer
           texels as inside the patch
    """
    x, y, w, h, turned = patch["rect"]
    if patch["light"]:
        u, v = lengths(patch["points"])
    else:
        u, v = (np.arange(n, dtype=float) for n in patch["points"].shape[:2])
    u, v = u / u[-1], v / v[-1]
    if turned:
        s, t = np.meshgrid(v, u)
    else:
        t, s = np.meshgrid(v, u)
    return np.stack([(x + 0.5 - over + s * (w - 1 + 2 * over)) / MAP, (y + 0.5 - over + t * (h - 1 + 2 * over)) / MAP], -1)


def normals(patch):
    """Corner normals for each cell of the grid, smooth except across a crease."""
    p = patch["points"]
    nu, nv = p.shape[0] - 1, p.shape[1] - 1
    d1 = p[1:, 1:] - p[:-1, :-1]
    d2 = p[:-1, 1:] - p[1:, :-1]
    face = np.cross(d1, d2)
    size = np.linalg.norm(face, axis=2, keepdims=True)
    face = np.where(size > 1e-12, face / np.maximum(size, 1e-12), 0)
    limit = math.cos(math.radians(patch["crease"]))
    out = np.zeros((nu, nv, 2, 2, 3))
    wrap_u = np.allclose(p[0], p[-1], atol=1e-6) and nu > 2
    for i in range(nu):
        for j in range(nv):
            for ci in (0, 1):
                for cj in (0, 1):
                    total = np.zeros(3)
                    for di in (0, -1 if ci == 0 else 1):
                        for dj in (0, -1 if cj == 0 else 1):
                            a, b = i + di, j + dj
                            if wrap_u:
                                a %= nu
                            if 0 <= a < nu and 0 <= b < nv and np.dot(face[a, b], face[i, j]) >= limit:
                                total += face[a, b]
                    n = np.linalg.norm(total)
                    out[i, j, ci, cj] = total / n if n > 0 else face[i, j]
    return out


def meet(p, u, v):
    """Lay the stone's pattern so that it runs on past the line where two sides meet."""

    def hand(line):
        """Which end of the side a line stands at: the left (-1), the right (1) or neither."""
        if np.linalg.norm(line[0] - line[-1]) < 0.02:
            return 0
        return next((h for h in (-1, 1) if np.abs(line[:, 0] * h - line[:, 1] * T).max() < 2e-3), 0)

    def across(a, first, last):
        if first and last:  # right across the side: a whole number of repeats
            whole = max(1, round(a[-1] / REPEAT)) * REPEAT
            return a / a[-1] * whole if first < 0 else whole - a / a[-1] * whole
        if first:
            return -first * a
        if last:
            return -last * (a[-1] - a)
        return None

    def rising(a, line):
        climb = line[-1] - line[0]
        return a[-1] - a if climb[2] < -1e-6 or (abs(climb[2]) < 1e-6 and climb[1] < 0) else a

    ends = hand(p[0]), hand(p[-1]), hand(p[:, 0]), hand(p[:, -1])
    s, t = across(u, *ends[:2]), across(v, *ends[2:])
    if s is not None and t is None:
        t = rising(v, p[0] if ends[0] else p[-1])
    elif t is not None and s is None:
        s = rising(u, p[:, 0] if ends[2] else p[:, -1])
    elif s is None:
        return None
    # Along the hall first, whichever way the patch was made.
    laid = np.meshgrid(s, t, indexing="ij")
    return np.stack(laid if ends[0] or ends[1] else laid[::-1], -1)


def surface(patch):
    """The coordinates a material is laid on by, in metres."""
    p = patch["points"]
    if patch["uv"] == "flat":
        return p[..., :2].copy()
    u, v = lengths(p)
    if patch["uv"] == "own":  # nought to one across the patch
        return np.stack(np.meshgrid(u / u[-1], v / v[-1], indexing="ij"), -1)
    if MATERIALS[patch["material"]] == "stone":
        laid = meet(p, u, v)
        if laid is not None:
            return laid
    laid = np.stack(np.meshgrid(u, v, indexing="ij"), -1) * patch["uv"]
    if MATERIALS[patch["material"]] == "wood" and v[-1] > u[-1]:
        laid = laid[..., ::-1]  # the grain runs the long way
    return laid + patch["start"]


def parted(cell):
    """Cut a cell where the door parts from its frame: pieces of it, and whether each is the door's.

    A piece is ((a0, a1), (b0, b1)), the stretch of the cell it covers along its two edges.
    """
    whole = ((0, 1), (0, 1))
    half, near, far, head = LEAF
    middle = np.mean(cell, axis=0)
    if not (abs(middle[0]) <= half and near < middle[1] < far and np.abs(cell[:, 0]).max() <= half + 1e-6):
        return [(whole, 0)]
    foot, top = cell[:, 2].min(), cell[:, 2].max()
    if top <= head + 1e-6 or foot >= head - 1e-6:
        return [(whole, int(top <= head + 1e-6))]
    p00, p10, p11, p01 = cell[:, 2]
    along = abs(p10 - p00) > abs(p01 - p00)  # which of its two edges climbs
    first, last = (p00, p10) if along else (p00, p01)
    t = (head - first) / (last - first)
    pieces = [((0, t), last > first), ((t, 1), last < first)]
    return [((stretch, (0, 1)) if along else ((0, 1), stretch), int(below)) for stretch, below in pieces]


def export(hall, out):
    rows = {}
    chance = np.random.default_rng(7)
    for patch in hall.patches:
        # No two boards are cut from the same place in the log.
        patch["start"] = np.round(chance.random(2) * 4, 2) if MATERIALS[patch["material"]] == "wood" else np.zeros(2)
        if "rect" in patch:
            patch["lm"] = place_light(patch)
            if "is_row" in patch:
                rows[patch["is_row"]] = patch
    groups = {}
    baked = []
    for patch in hall.patches:
        p = patch["points"]
        nu, nv = p.shape[0] - 1, p.shape[1] - 1
        if "rect" in patch:
            lm = patch["lm"]
        elif patch["row"]:
            number, place = patch["row"]
            s, t = place(p)
            corner = rows[number]["lm"]
            # A row's own grid runs from its foot at the left; its patch may have been turned over.
            q = rows[number]["points"]
            origin = hall.rows[number]["origin"]
            flip = np.linalg.norm(q[0, 0] - origin) > 1e-6
            c00, c10, c01, c11 = (corner[1, 0], corner[0, 0], corner[1, 1], corner[0, 1]) if flip else (
                corner[0, 0], corner[1, 0], corner[0, 1], corner[1, 1])
            s, t = s[..., None], t[..., None]
            lm = (c00 * (1 - s) + c10 * s) * (1 - t) + (c01 * (1 - s) + c11 * s) * t
        else:
            lm = None
        baked.append(dict(points=p, lm=place_light(patch, 0.04) if "rect" in patch else None, material=patch["material"], glow=patch["glow"],
                          row="is_row" in patch, normals=normals(patch)))
        if "is_row" in patch:
            continue
        uv = surface(patch)
        n = normals(patch)
        group = groups.setdefault(patch["material"], dict(p=[], n=[], uv=[], lm=[], c=[], leaf=[], i=[], count=0))
        tint = np.array(patch["tint"], dtype=float)
        for i in range(nu):
            for j in range(nv):
                corners = [(0, 0), (1, 0), (1, 1), (0, 1)]
                quad = [p[i + a, j + b] for a, b in corners]
                if np.linalg.norm(np.cross(quad[2] - quad[0], quad[3] - quad[1])) < 1e-10:
                    continue
                light = np.array([lm[i + a, j + b] if lm is not None else (-1, -1) for a, b in corners], dtype=float)
                laid = np.array([uv[i + a, j + b] for a, b in corners])
                facing = np.array([n[i, j, a, b] for a, b in corners])
                for ((a0, a1), (b0, b1)), leaf in parted(np.array(quad)):
                    base = group["count"]
                    for a, b in ((a0, b0), (a1, b0), (a1, b1), (a0, b1)):
                        share = np.array([(1 - a) * (1 - b), a * (1 - b), a * b, (1 - a) * b])
                        group["p"].append(share @ np.array(quad))
                        group["n"].append(share @ facing)
                        group["uv"].append(share @ laid)
                        group["lm"].append(share @ light)
                        group["leaf"].append(leaf)
                        group["c"].append([*np.clip(tint * 0.5, 0, 1), min(1, patch["shade"] * 0.5) if MATERIALS[patch["material"]] not in ("lamp", "sky") else min(1, patch["glow"] / 80)])
                    group["i"] += [base, base + 1, base + 2, base, base + 2, base + 3]
                    group["count"] += 4
    data = dict(sides=SIDES, map=MAP, materials=[], rows=[], apothem=A, back=BACK, bay=BAY, arch=ARCH, deep=DEEP, eye=[EYE, CROWN],
                floors=FLOORS, spring=SPRING, wall=WALL, drum=DRUM, frieze=[FRIEZE, FLOORS[0] - SLAB], halos=[[round(v, 3) for v in h] for h in hall.halos],
                leaf=[round(v, 4) for v in LEAF])
    packed = lambda array: base64.b64encode(array.tobytes()).decode()
    total = 0
    for number, group in sorted(groups.items()):
        p = np.array(group["p"])
        key = np.concatenate([np.round(p * 2000), np.round(np.array(group["n"]) * 127), np.round(np.array(group["uv"]) * 1000),
                              np.round(np.array(group["lm"]) * 32767), np.round(np.array(group["c"]) * 255),
                              np.array(group["leaf"])[:, None]], 1).astype(np.int32)
        unique, inverse = np.unique(key, axis=0, return_inverse=True)
        index = inverse.reshape(-1)[np.array(group["i"])]
        total += len(index) // 3
        assert np.abs(unique[:, :3]).max() < 65000 and np.abs(unique[:, 6:8]).max() < 65000
        data["materials"].append(dict(
            name=MATERIALS[number], vertices=len(unique), triangles=len(index) // 3,
            position=packed(unique[:, :3].astype(np.float32) / 2000), normal=packed(unique[:, 3:6].astype(np.int8)),
            uv=packed((unique[:, 6:8] / 1000).astype(np.float32)), light=packed(unique[:, 8:10].astype(np.int16)),
            tint=packed(unique[:, 10:14].astype(np.uint8)),
            **(dict(leaf=packed(unique[:, 14].astype(np.uint8))) if unique[:, 14].any() else {}),
            index=packed(index.astype(np.uint32 if len(unique) > 65535 else np.uint16)), wide=len(unique) > 65535))
    for number, row in enumerate(hall.rows):
        q, lm = rows[number]["points"], rows[number]["lm"]
        flip = np.linalg.norm(q[0, 0] - row["origin"]) > 1e-6
        at = lm[::-1] if flip else lm
        data["rows"].append(dict(
            o=[round(float(v), 4) for v in row["origin"]], a=[int(v) for v in row["across"]], n=[int(v) for v in row["out"]],
            w=round(row["width"], 4), h=round(float(row["height"]), 4), real=row["real"],
            lm=[round(float(v), 6) for v in (*at[0, 0], *(at[1, 0] - at[0, 0]), *(at[0, 1] - at[0, 0]))]))
    (out / "hall.json").write_text(json.dumps(data, separators=(",", ":")))
    np.savez_compressed(out / "hall.npz", patches=np.array(baked, dtype=object), allow_pickle=True)
    np.save(out / "texels.npy", np.array([patch["rect"][:4] for patch in hall.patches if "rect" in patch], dtype=np.int32))
    print(f"{len(hall.patches)} patches, {len(hall.rows)} rows ({sum(r['width'] for r in hall.rows):.0f} m), {total} triangles, "
          f"{(out / 'hall.json').stat().st_size / 1e6:.2f} MB")


def main():
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    hall = build()
    density = 160.0
    while not pack(hall, density):
        density *= 0.98
    print(f"light map {MAP}, {density:.0f} texels to the metre, {hall.fill:.0%} filled")
    export(hall, out)


if __name__ == "__main__":
    main()
