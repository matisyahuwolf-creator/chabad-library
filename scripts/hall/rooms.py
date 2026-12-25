"""Build the seven secret rooms that lie behind the Rebbes' own cases, and light them.

Lengths are metres, in the frame of a side of the hall (model.py): x to the right, y outward,
z up. A passage leads from the case, 11.47 m out, to a chamber whose middle is 17.6 m out. In
the middle of every chamber is a low stage over which letters gather into shapes. Round it
stand four desks, one for each idea, and at the far end a table with an empty chair.

Every room has a light of its own, by day or by night, and is lit a second time by the
letters over its stage alone. The page mixes the two, as it does the two lights of the hall.

    python rooms.py <build dir> build [room ...]          the geometry
    python rooms.py <build dir> look [room ...]           quick pictures of it (needs bpy)
    python rooms.py <build dir> bake <samples> [room ...] its light (needs bpy)
    python rooms.py <build dir> pack <out dir> [room ...] both, as the page loads them
"""

import base64
import json
import math
import sys
import time
from pathlib import Path

import numpy as np

import model
from model import Hall, lengths, normals, place_light

SIZE = 1024
CENTRE = np.array([0.0, 17.6, 0.0])
UP = np.array([0.0, 0.0, 1.0])
DOOR = 0.56  # half the width of the way in
HEAD = 2.235  # and its height
FRONT = 11.37  # where the case stood
BEHIND = 11.47  # and where the floor of the hall ends
POCKET = (11.822, 12.155)  # where the door goes, out of the way
HEART = 1.55  # how high over the floor the letters gather
DESK_AT = 2.1  # how far the desks stand from the middle
DESKS = [math.radians(v) for v in (-50, -115, 115, 50)]  # turned from the way in, to the right

model.MAP = SIZE
model.MATERIALS.extend(["mirror", "water", "glass", "green", "snow", "town", "cloth"])
model.GLOWING = ("sky", "lamp", "glass")
GLOWING = model.GLOWING

# How much light each material throws back, before its tint.
COLOUR = {
    "stone": (0.62, 0.53, 0.41),
    "wood": (0.17, 0.085, 0.043),
    "floor": (0.30, 0.24, 0.17),
    "brass": (0.62, 0.42, 0.17),
    "rug": (0.16, 0.05, 0.05),
    "coffer": (0.10, 0.15, 0.27),
    "leather": (0.05, 0.10, 0.075),
    "paper": (0.75, 0.70, 0.58),
    "mirror": (0.03, 0.03, 0.035),
    "water": (0.01, 0.02, 0.025),
    "green": (0.09, 0.17, 0.045),
    "snow": (0.80, 0.84, 0.92),
    "town": (0.62, 0.55, 0.44),
    "cloth": (0.75, 0.70, 0.60),
    "books": (0.13, 0.075, 0.05),
}


class Room(Hall):
    """A chamber of `sides` flat walls, each `apothem` from the middle. Wall 0 has the way in,
    and they go round to the right from there."""

    def __init__(self, sides, apothem):
        super().__init__()
        self.sides, self.a = sides, apothem
        self.halos = []
        self.leaf = []  # patches that move with the door
        self.sun = None  # (the way to it, colour, strength, how wide it looks in degrees)
        self.sky = None  # light from all over the sky: (colour, strength)

    # ----------------------------------------------------------------- walls

    def out(self, k):
        turn = 2 * math.pi * k / self.sides
        return np.array([math.sin(turn), -math.cos(turn), 0.0])

    def frame(self, k):
        """(along a wall to the right as one faces it, out of the room, up) -> a place."""
        out = self.out(k)
        along = np.array([out[1], -out[0], 0.0])
        return lambda s, d, z: CENTRE + out * (self.a + d) + along * s + UP * z

    def half(self, d=0.0):
        return (self.a + d) * math.tan(math.pi / self.sides)

    def strip(self, material, k, profile, s0=None, s1=None, facing=None, **rest):
        """A moulding along a wall, given as (out, up) points, and mitred into the next one's."""
        at = self.frame(k)
        rows = [[at(-self.half(d) if s0 is None else s0, d, z) for d, z in profile],
                [at(self.half(d) if s1 is None else s1, d, z) for d, z in profile]]
        return self.patch(material, rows, -self.out(k) if facing is None else facing, **rest)

    def ring(self, material, profile, walls=None, **rest):
        for k in range(self.sides) if walls is None else walls:
            self.strip(material, k, profile, **rest)

    def head(self, hole, steps=12):
        """The upper edge of an opening, from left to right."""
        s, half, spring = hole["s"], hole["half"], hole["spring"]
        rise = hole.get("rise", half)
        turn = np.linspace(math.pi, 0, steps + 1) if rise else np.array([math.pi, 0])
        return [(s + half * math.cos(v), spring + rise * math.sin(v)) for v in turn]

    def wall(self, material, k, z0, z1, s0=None, s1=None, d=0.0, holes=(), **rest):
        """A flat wall with openings: { s, half, foot, spring, rise }."""
        at, inward = self.frame(k), -self.out(k)
        s0 = -self.half(d) if s0 is None else s0
        s1 = self.half(d) if s1 is None else s1
        quad = lambda a, b, lo, hi: self.quad(material, at(a, d, lo), at(b, d, lo), at(b, d, hi), at(a, d, hi), inward, **rest)
        x = s0
        for hole in sorted(holes, key=lambda h: h["s"]):
            a, b = hole["s"] - hole["half"], hole["s"] + hole["half"]
            if a - x > 1e-4:
                quad(x, a, z0, z1)
            if hole["foot"] > z0 + 1e-4:
                quad(a, b, z0, hole["foot"])
            self.patch(material, [[at(s, d, z), at(s, d, z1)] for s, z in self.head(hole)], inward, **rest)
            x = b
        if s1 - x > 1e-4:
            quad(x, s1, z0, z1)

    def reveal(self, material, k, hole, d0, d1, sill=True, **rest):
        """The inside of an opening, from one depth to another."""
        at = self.frame(k)
        a, b, foot = hole["s"] - hole["half"], hole["s"] + hole["half"], hole["foot"]
        path = [(a, foot), *self.head(hole), (b, foot)]
        self.patch(material, [[at(s, d0, z), at(s, d1, z)] for s, z in path], (0, 0, -1), **rest)
        if sill:
            self.quad(material, at(a, d0, foot), at(b, d0, foot), at(b, d1, foot), at(a, d1, foot), (0, 0, 1), **rest)

    def pane(self, material, k, hole, d, **rest):
        """What fills an opening at some depth."""
        at, foot = self.frame(k), hole["foot"]
        self.patch(material, [[at(s, d, foot), at(s, d, z)] for s, z in self.head(hole)], -self.out(k), light=rest.pop("light", 0), **rest)

    def bars(self, material, k, hole, d, columns, rows, wide=0.02, deep=0.03, **rest):
        """Glazing bars across an opening."""
        at = self.frame(k)
        s, half, foot, spring = hole["s"], hole["half"], hole["foot"], hole["spring"]
        rise = hole.get("rise", half)
        out, along = self.out(k), at(1, 0, 0) - at(0, 0, 0)
        for i in range(1, columns):
            x = -half + 2 * half * i / columns
            top = spring + rise * math.sqrt(max(0.0, 1 - (x / half) ** 2)) if rise else spring
            self.beam(material, at(s + x, d, foot), at(s + x, d, top), along * wide / 2, out * deep / 2, **rest)
        for j in range(1, rows):
            z = foot + (spring + rise - foot) * j / rows
            reach = half if z <= spring else half * math.sqrt(max(0.0, 1 - ((z - spring) / rise) ** 2))
            self.beam(material, at(s - reach, d, z), at(s + reach, d, z), UP * wide / 2, out * deep / 2, **rest)

    # ----------------------------------------------------------------- pieces

    def beam(self, material, a, b, wide, deep, ends=False, **rest):
        """A square bar from one place to another; `wide` and `deep` are half its thickness."""
        a, b, w, d = (np.asarray(v, dtype=float) for v in (a, b, wide, deep))
        for side, other in ((w, d), (-w, d), (d, w), (-d, w)):
            self.quad(material, a + side - other, b + side - other, b + side + other, a + side + other, side, **rest)
        if ends:
            for p, way in ((a, a - b), (b, b - a)):
                self.quad(material, p - w - d, p + w - d, p + w + d, p - w + d, way, **rest)

    def block(self, material, at, x0, x1, y0, y1, z0, z1, faces="lrfbtu", **rest):
        """A box in the frame `at`. f: the face at y0, b: the one at y1."""
        c = lambda *v: at(*v)
        mid = c((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
        made = {
            "l": [(x0, y0, z0), (x0, y1, z0), (x0, y1, z1), (x0, y0, z1)],
            "r": [(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)],
            "f": [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)],
            "b": [(x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)],
            "t": [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)],
            "u": [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)],
        }
        for face in faces:
            corners = [c(*v) for v in made[face]]
            self.quad(material, *corners, np.mean(corners, axis=0) - mid, **rest)

    def around(self, material, x, y, profile, steps=16, start=0.0, stop=2 * math.pi, **rest):
        """(radius, up) points turned about an upright line; x, y from the middle of the room."""
        return self.lathe(material, (CENTRE[0] + x, CENTRE[1] + y), profile, start, stop, steps, **rest)

    def lamp(self, x, y, z, size, strength):
        """A glow in the air round a light."""
        self.halos.append((x, CENTRE[1] + y, z, size, strength))

    def book(self, at, wide=0.25, high=0.33, cover=(1, 1, 1), thick=0.022):
        """A book lying open. at(across, up the page, off what it lies on)."""
        self.block("leather", at, -wide - 0.012, wide + 0.012, -high / 2 - 0.01, high / 2 + 0.01, 0.0, 0.006, "lrfbt", light=0, tint=cover)
        steps = np.linspace(0, 1, 9)
        bulge = lambda t: 0.006 + thick * (0.35 + 0.65 * math.sin(math.pi * min(1.0, t * 1.15 + 0.12)) ** 0.7) * (1 if t > 0.02 else 0.55)
        for hand in (-1, 1):
            rows = [[at(hand * wide * t, -high / 2, bulge(t)), at(hand * wide * t, high / 2, bulge(t))] for t in steps]
            self.patch("paper", rows, at(0, 0, 1) - at(0, 0, 0), light=0.0, uv="own", crease=60, shade=1.5)
            for end in (-1, 1):
                self.patch("paper", [[at(hand * wide * t, end * high / 2, 0.006), at(hand * wide * t, end * high / 2, bulge(t))] for t in steps],
                           at(0, end, 0) - at(0, 0, 0), light=0.0, shade=0.5)
            self.quad("paper", at(hand * wide, -high / 2, 0.006), at(hand * wide, high / 2, 0.006), at(hand * wide, high / 2, bulge(1)),
                      at(hand * wide, -high / 2, bulge(1)), at(hand, 0, 0) - at(0, 0, 0), light=0.0, shade=0.5)

    # ------------------------------------------------- what all the rooms have

    def passage(self, stone="stone", tint=(1, 1, 1), floor=(1, 1, 1), end=None):
        """The way in, as thick as the walls, with the pocket the door goes into."""
        far = CENTRE[1] - self.a if end is None else end
        x, h = DOOR, HEAD
        self.quad("brass", (-x, FRONT - 0.01, 0.005), (x, FRONT - 0.01, 0.005), (x, BEHIND + 0.03, 0.005), (-x, BEHIND + 0.03, 0.005), (0, 0, 1), light=0.5)
        self.quad("floor", (-x, BEHIND, 0), (x, BEHIND, 0), (x, far, 0), (-x, far, 0), (0, 0, 1), uv="flat", tint=floor)
        self.quad(stone, (-x, FRONT, h), (x, FRONT, h), (x, far, h), (-x, far, h), (0, 0, -1), tint=tint)
        self.quad(stone, (x, FRONT, 0), (x, far, 0), (x, far, h), (x, FRONT, h), (-1, 0, 0), tint=tint)
        for a, b in ((FRONT, POCKET[0]), (POCKET[1], far)):
            self.quad(stone, (-x, a, 0), (-x, b, 0), (-x, b, h), (-x, a, h), (1, 0, 0), tint=tint)
        # The side of the door itself, which closes the gap in the wall when it stands open.
        self.quad("wood", (x, POCKET[0] - 0.46, 0), (x, POCKET[1] - 0.46, 0), (x, POCKET[1] - 0.46, h), (x, POCKET[0] - 0.46, h), (1, 0, 0))
        self.leaf.append(self.patches[-1])

    def ground(self, reach=None, tint=(1, 1, 1), material="floor", light=1.0, z=0.0):
        """The floor of the chamber, in one piece, so that no seam shows in its light."""
        r = self.a + 0.05 if reach is None else reach
        x = np.linspace(-r, r, 5)
        points = [[(a, CENTRE[1] + b, z) for b in x] for a in x]
        self.earth = self.patch(material, points, (0, 0, 1), uv="flat", tint=tint, light=light)

    def recess(self, k, hole, deep):
        """The floor of a niche, which is lit as the floor before it is."""
        at, a, b = self.frame(k), hole["s"] - hole["half"], hole["s"] + hole["half"]
        tint = tuple(0.62 * v for v in self.earth["tint"])
        before = lambda p: p - self.out(k) * (deep + 0.12)
        self.quad("floor", at(a, 0.04, 0), at(b, 0.04, 0), at(b, deep, 0), at(a, deep, 0), UP, uv="flat", tint=tint, row=("earth", before))

    def cover(self, material, z, d=0.0, **rest):
        """A flat ceiling, corner to corner."""
        r, turn = (self.a + d + 0.02) / math.cos(math.pi / self.sides), math.pi / self.sides + math.pi / 2
        self.around(material, 0, 0, [(r, z), (r / 2, z), (0.0, z)], self.sides, turn, turn + 2 * math.pi, facing=(0, 0, -1), **rest)

    def stage(self, tint=(1, 1, 1), top="mirror", curb="stone"):
        self.around(curb, 0, 0, [(1.62, 0.0), (1.62, 0.07), (1.6, 0.1), (1.565, 0.12), (1.41, 0.12), (1.38, 0.105), (1.37, 0.06)], 48, tint=tint)
        self.around(top, 0, 0, [(1.385, 0.08), (0.7, 0.08), (0.0, 0.08)], 48, facing=(0, 0, 1), uv="flat", light=0.6)

    def desk(self, turn, tint=(1, 1, 1), cover=(1, 1, 1), metal=(1, 1, 1)):
        """A reading desk facing the middle, with a book lying open on it."""
        out = np.array([math.sin(turn), -math.cos(turn), 0.0])  # toward whoever reads there
        along = np.array([-out[1], out[0], 0.0])  # to their right
        spot = CENTRE + out * DESK_AT
        at = lambda x, y, z: spot + along * x + out * y + UP * z
        self.block("wood", at, -0.2, 0.2, -0.17, 0.17, 0.0, 0.05, "lrfbt", light=0.5, tint=tint)
        self.block("wood", at, -0.17, 0.17, -0.14, 0.14, 0.05, 0.085, "lrfbt", light=0.5, tint=tint)
        shaft = [(0.075, 0.085), (0.085, 0.11), (0.05, 0.16), (0.045, 0.2), (0.058, 0.4), (0.05, 0.62), (0.04, 0.78), (0.055, 0.81), (0.055, 0.83), (0.035, 0.86), (0.07, 1.0)]
        x, y = spot[0] - CENTRE[0], spot[1] - CENTRE[1]
        self.around("wood", x, y, shaft, 10, tint=tint, light=0.8, crease=50)
        self.around("brass", x, y, [(0.052, 0.8), (0.06, 0.81), (0.06, 0.83), (0.052, 0.84)], 10, light=0, tint=metal)
        slope = math.radians(24)
        c, s = math.cos(slope), math.sin(slope)
        lie = lambda a, b, h: at(a, -b * c + h * s, 1.085 + b * s + h * c)
        self.block("wood", lie, -0.31, 0.31, -0.21, 0.21, -0.03, 0.0, "lrfbtu", light=0.7, tint=tint)
        self.block("wood", lie, -0.31, 0.31, -0.225, -0.2, -0.03, 0.022, "lrfbtu", light=0.5, tint=tint)
        self.block("brass", lie, -0.27, 0.27, -0.229, -0.225, -0.012, 0.004, "f", light=0, tint=metal)
        self.book(lambda a, b, h: lie(a, b - 0.008, h), cover=cover)

    def table(self, tint=(1, 1, 1), cover=(1, 1, 1), pad=(1, 1, 1), glow=(1.0, 0.70, 0.42), power=30.0, metal=(1, 1, 1), lamp=True):
        """The table at the far end with a book and a lamp, and the empty chair behind it."""
        at = lambda x, y, z: CENTRE + np.array([x, y, z])
        y0, y1 = 3.28, 3.94
        self.block("wood", at, -0.8, 0.8, y0, y1, 0.735, 0.775, "lrfbt", tint=tint)
        self.block("wood", at, -0.78, 0.78, y0 + 0.02, y1 - 0.02, 0.71, 0.735, "lrfbu", tint=tint, light=0.4)
        front = lambda s, d, z: at(s, y0 + 0.06 + d, z)
        holes = [(-0.7, -0.27, 0.14, 0.64), (-0.215, 0.215, 0.14, 0.64), (0.27, 0.7, 0.14, 0.64)]
        self.front(front, np.array([0, -1.0, 0]), -0.76, 0.76, 0.0, 0.71, holes, tint)
        for hole in holes:
            self.panel(front, np.array([0, -1.0, 0]), *hole, tint)
        for x, way in ((-0.76, -1), (0.76, 1)):
            self.quad("wood", at(x, y0 + 0.06, 0), at(x, y1 - 0.06, 0), at(x, y1 - 0.06, 0.71), at(x, y0 + 0.06, 0.71), (way, 0, 0), tint=tint, light=0.7)
        self.block("wood", at, -0.78, 0.78, y0 + 0.045, y0 + 0.062, 0.0, 0.09, "lrft", tint=tint, light=0.4)
        self.book(lambda a, b, h: at(a + 0.02, 3.6 + b, 0.775 + h), wide=0.22, high=0.3, cover=cover)
        for k, (wide, high, x) in enumerate(((0.17, 0.045, 0.54), (0.16, 0.035, 0.53), (0.15, 0.04, 0.55))):
            low = 0.775 + (0, 0.045, 0.08)[k]
            self.block("leather", at, x - wide / 2, x + wide / 2, 3.52, 3.76 - k * 0.012, low, low + high, "lrfbt", light=0,
                       tint=tuple(v * (0.8, 1.35, 1.0)[k] for v in cover))
        if lamp:
            x, y = -0.56, 3.68
            self.around("brass", x, y, [(0.0, 0.8), (0.075, 0.795), (0.08, 0.777)][::-1], 14, light=0, tint=metal)
            self.around("brass", x, y, [(0.016, 0.79), (0.012, 0.86), (0.024, 0.9), (0.011, 0.95), (0.011, 1.1)], 8, light=0, tint=metal)
            self.around("lamp", x, y, [(0.125, 1.03), (0.105, 1.12), (0.075, 1.19), (0.05, 1.21)], 16, light=0, glow=power, tint=glow)
            self.around("brass", x, y, [(0.127, 1.028), (0.129, 1.036)], 16, light=0, tint=metal)
            self.lamp(x, y, 1.12, 0.62, 0.8)
        # The chair, drawn back a little, as it is left by someone who has just risen.
        y = 4.18
        seat = 0.47
        for sx in (-1, 1):
            self.beam("wood", at(sx * 0.255, y, 0), at(sx * 0.255, y, 0.68), (0.021, 0, 0), (0, 0.021, 0), light=0.5, tint=tint)
            self.beam("wood", at(sx * 0.255, y + 0.46, 0), at(sx * 0.255, y + 0.53, 1.24), (0.021, 0, 0), (0, 0.023, 0), light=0.5, tint=tint)
            self.beam("wood", at(sx * 0.262, y - 0.03, 0.69), at(sx * 0.262, y + 0.49, 0.71), (0.03, 0, 0), (0, 0, 0.016), light=0.5, tint=tint, ends=True)
            self.beam("wood", at(sx * 0.255, y, seat - 0.05), at(sx * 0.255, y + 0.47, seat - 0.05), (0.016, 0, 0), (0, 0, 0.035), light=0.4, tint=tint)
        self.beam("wood", at(-0.255, y, seat - 0.05), at(0.255, y, seat - 0.05), (0, 0, 0.035), (0, 0.016, 0), light=0.4, tint=tint)
        self.block("leather", at, -0.235, 0.235, y - 0.01, y + 0.46, seat - 0.02, seat + 0.035, "lrft", light=0.6, tint=pad)
        lean = lambda a, d, z: at(a, y + 0.45 + (z - 0.5) * 0.085 + d, z)
        self.block("leather", lean, -0.21, 0.21, 0.0, 0.05, 0.62, 1.12, "lrfbtu", light=0.7, tint=pad)
        self.block("wood", lean, -0.255, 0.255, -0.004, 0.056, 1.12, 1.25, "lrfbtu", light=0.6, tint=tint)
        self.block("wood", lean, -0.255, 0.255, 0.004, 0.046, 0.55, 0.62, "lrfbtu", light=0.5, tint=tint)


# ----------------------------------------------------------------------- the rooms


def small_city():
    """Room 1: a study at night, and a walled town in little on the stage."""
    room = Room(8, 4.9)
    walnut, dark = (0.86, 0.8, 0.78), (0.62, 0.56, 0.54)
    h = room.half()
    room.passage("wood", walnut, (0.8, 0.75, 0.7))
    room.ground(tint=(0.8, 0.75, 0.7))
    room.stage((0.8, 0.78, 0.76))
    post = 0.11
    boards = [0.86, 1.2, 1.54, 1.88, 2.22, 2.56]
    for k in range(8):
        at, out = room.frame(k), room.out(k)
        along = at(1, 0, 0) - at(0, 0, 0)
        for hand in (-1, 1):
            a, b = hand * (h - post), hand * h
            room.quad("wood", at(a, -0.05, 0), at(b, -0.05, 0), at(b, -0.05, 2.7), at(a, -0.05, 2.7), -out, tint=walnut)
            room.quad("wood", at(a, -0.05, 0), at(a, 0.04, 0), at(a, 0.04, 2.7), at(a, -0.05, 2.7), -hand * along, tint=walnut, light=0.5)
        if k == 0:
            hole = dict(s=0, half=DOOR, foot=0.0, spring=HEAD, rise=0)
            room.wall("wood", k, 0, 2.7, -h + post, h - post, holes=[hole], tint=walnut)
            room.strip("wood", k, [(0.0, HEAD), (-0.035, HEAD), (-0.035, HEAD + 0.1), (0.0, HEAD + 0.12)], -DOOR - 0.12, DOOR + 0.12, tint=dark, light=0.6)
            for hand in (-1, 1):
                a, b = hand * DOOR, hand * (DOOR + 0.12)
                room.quad("wood", at(a, -0.035, 0), at(b, -0.035, 0), at(b, -0.035, HEAD), at(a, -0.035, HEAD), -out, tint=dark, light=0.7)
                room.quad("wood", at(b, -0.035, 0), at(b, 0, 0), at(b, 0, HEAD + 0.1), at(b, -0.035, HEAD + 0.1), hand * along, tint=dark, light=0.4)
                for lo, hi in ((0.2, 0.95), (1.1, 2.45)):
                    room.panel(at, -out, *sorted((hand * (DOOR + 0.24), hand * (h - post - 0.12))), lo, hi, walnut)
        elif k in (3, 5):
            # A window on the night, deep in the wall.
            hole = dict(s=0, half=0.62, foot=0.95, spring=1.95)
            room.wall("wood", k, 0, 2.7, -h + post, h - post, holes=[hole], tint=walnut)
            room.reveal("wood", k, hole, 0, 0.42, tint=walnut)
            room.pane("sky", k, hole, 0.42, glow=1.1, tint=(0.35, 0.52, 1.0))
            room.bars("wood", k, hole, 0.39, 4, 6, 0.022, 0.04, light=0.3, tint=dark)
            for hand in (-1, 1):
                room.panel(at, -out, *sorted((hand * 0.76, hand * (h - post - 0.1))), 0.2, 2.45, walnut)
            room.panel(at, -out, -0.6, 0.6, 0.2, 0.82, walnut)
        elif k == 4:
            hole = dict(s=0, half=0.8, foot=0.0, spring=1.75)
            room.wall("wood", k, 0, 2.7, -h + post, h - post, holes=[hole], tint=walnut)
            room.reveal("wood", k, hole, 0, 0.3, sill=False, tint=walnut)
            room.recess(k, hole, 0.3)
            room.pane("cloth", k, hole, 0.3, light=1.0, tint=(0.16, 0.22, 0.42))
            for hand in (-1, 1):
                room.panel(at, -out, *sorted((hand * 0.95, hand * (h - post - 0.1))), 0.2, 1.3, walnut)
                room.panel(at, -out, *sorted((hand * 0.95, hand * (h - post - 0.1))), 1.42, 2.45, walnut)
        else:
            room.case(at(-h + post, 0, 0), along, out, 2 * (h - post), 0, boards, 3, top=False, tint=walnut, fine=0.7)
    frieze = [(0.0, 2.56), (-0.05, 2.6), (-0.05, 2.74), (-0.09, 2.78), (-0.09, 2.82), (-0.16, 2.9), (-0.16, 2.95), (0.0, 2.95)]
    room.ring("wood", frieze, tint=walnut, light=0.8)
    # A painted sky: blue coffers with gold stars, closing on a wooden boss.
    curve = [(-0.02 - 4.9 * (1 - math.cos(v)) * 0.93, 2.95 + 1.95 * math.sin(v)) for v in np.linspace(0, math.pi / 2 * 0.97, 7)]
    for k in range(8):
        at, inward = room.frame(k), -room.out(k)
        for j, ((d0, z0), (d1, z1)) in enumerate(zip(curve, curve[1:])):
            cells = max(1, round(room.half(d0) * 2 / 0.62))
            w0, w1 = room.half(d0), room.half(d1)
            for i in range(cells):
                f = lambda w, t: -w + 2 * w * t / cells
                room.quad("coffer", at(f(w0, i), d0, z0), at(f(w0, i + 1), d0, z0), at(f(w1, i + 1), d1, z1), at(f(w1, i), d1, z1),
                          inward - UP * (0.2 + j * 0.3), uv="own", light=0.7)
        ridge = [at(room.half(d), d - 0.012, z - 0.012) for d, z in curve]
        for a, b in zip(ridge, ridge[1:]):
            room.beam("wood", a, b, (at(1, 0, 0) - at(0, 0, 0)) * 0.03, UP * 0.02, light=0.4, tint=walnut)
    room.around("wood", 0, 0, [(0.5, 4.86), (0.42, 4.83), (0.3, 4.84), (0.2, 4.78), (0.0, 4.74)], 24, tint=walnut)
    # A ring of candles over the stage, and a branch on every corner post.
    room.rod("brass", CENTRE + (0, 0, 3.32), CENTRE + (0, 0, 4.76), 0.01, 6)
    ring = [(0.92, 3.02), (0.945, 3.0), (0.97, 3.02), (0.97, 3.07), (0.945, 3.09), (0.92, 3.07), (0.92, 3.02)]
    room.around("brass", 0, 0, ring, 48, light=0)
    for i in range(12):
        turn = 2 * math.pi * (i + 0.5) / 12
        x, y = 0.945 * math.cos(turn), 0.945 * math.sin(turn)
        if i % 3 == 0:
            room.rod("brass", CENTRE + (x, y, 3.08), CENTRE + (0, 0, 3.9), 0.006, 4)
        candle(room, x, y, 3.09)
    for k in range(8):
        corner = CENTRE + room.frame(k)(room.half(-0.14), -0.14, 1.72) * (1, 1, 1) - CENTRE
        inner = room.frame(k)(room.half(-0.05), -0.05, 1.62)
        room.rod("brass", inner, corner - UP * 0.02, 0.011, 6)
        candle(room, corner[0], corner[1] - CENTRE[1], 1.72, halo=0.5)
    # A round carpet's worth of colour is in the floor itself (roommaterials.js).
    for turn in DESKS:
        room.desk(turn, walnut, (1.6, 0.5, 0.55))
    room.table(walnut, (1.6, 0.5, 0.55), (1.0, 1.0, 1.0))
    town(room)
    return room


def candle(room, x, y, z, halo=0.42, tall=0.13):
    room.around("brass", x, y, [(0.012, z - 0.03), (0.034, z), (0.034, z + 0.008), (0.012, z + 0.012)], 8, light=0)
    room.around("cloth", x, y, [(0.012, z + 0.01), (0.012, z + tall)], 7, light=0, tint=(1.15, 1.08, 0.9))
    room.around("lamp", x, y, [(0.004, z + tall + 0.004), (0.011, z + tall + 0.018), (0.008, z + tall + 0.036), (0.001, z + tall + 0.062)], 7,
                light=0, glow=190.0, tint=(1.0, 0.66, 0.34))
    room.lamp(x, y, z + tall + 0.03, halo, 1.0)


def town(room):
    """A walled town, as large as a table: about sixty houses on a low hill, with lanes between."""
    chance = np.random.default_rng(1812)
    ground = lambda r: 0.09 + 0.17 * (1 + math.cos(math.pi * min(1.0, r / 1.06))) / 2
    pale = (1.12, 1.06, 0.98)
    profile = [(r, ground(r)) for r in np.linspace(1.06, 0.0, 9)]
    room.around("town", 0, 0, profile, 28, tint=(0.62, 0.56, 0.5), shade=0.0, light=0.8, crease=60)
    # The wall with its towers, and a gate toward the way in.
    count, r = 14, 1.08
    turns = [2 * math.pi * (i + 0.5) / count - math.pi / 2 for i in range(count)]
    spots = [np.array([r * math.cos(v), r * math.sin(v), 0]) for v in turns]
    base, top = 0.085, 0.265
    for i in range(count):
        a, b = spots[i], spots[(i + 1) % count]
        gate = i == count - 1
        way = (a + b) / 2 / np.linalg.norm((a + b) / 2)
        for side, off in ((1, 0.016), (-1, -0.016)):
            p, q = CENTRE + a + way * off, CENTRE + b + way * off
            if gate:
                m0, m1 = p + (q - p) * 0.36, p + (q - p) * 0.64
                room.quad("town", p + UP * base, m0 + UP * base, m0 + UP * top, p + UP * top, way * side, tint=pale, shade=0.0, light=1.5)
                room.quad("town", m1 + UP * base, q + UP * base, q + UP * top, m1 + UP * top, way * side, tint=pale, shade=0.0, light=1.5)
                room.quad("town", m0 + UP * (top - 0.06), m1 + UP * (top - 0.06), m1 + UP * top, m0 + UP * top, way * side, tint=pale, shade=0.0, light=1.5)
            else:
                room.quad("town", p + UP * base, q + UP * base, q + UP * top, p + UP * top, way * side, tint=pale, shade=0.0, light=1.5)
        room.quad("town", CENTRE + a - way * 0.016 + UP * top, CENTRE + b - way * 0.016 + UP * top, CENTRE + b + way * 0.016 + UP * top,
                  CENTRE + a + way * 0.016 + UP * top, UP, tint=pale, shade=0.0, light=0.8)
        # Battlements.
        for t in np.arange(0.08, 0.95, 0.105):
            m = CENTRE + a + (b - a) * t + way * 0.006
            u = (b - a) / np.linalg.norm(b - a)
            at = lambda x, y, z, m=m, u=u, way=way: m + u * x + way * y + UP * z
            room.block("town", at, -0.011, 0.011, -0.01, 0.01, top, top + 0.018, "lrfbt", tint=pale, shade=0.0, light=0)
        x, y = a[0], a[1]
        great = i in (0, count - 1)
        w, tall = (0.062, 0.41) if great else (0.05, 0.33)
        room.around("town", x, y, [(w, base), (w * 0.94, tall), (w * 1.12, tall + 0.012), (w * 1.12, tall + 0.03)], 10, tint=pale, shade=1.0 if great else 0.55, light=1.5)
        room.around("town", x, y, [(w * 1.2, tall + 0.03), (0.0, tall + 0.03 + w * 1.9)], 10, tint=(0.62, 0.24, 0.17), shade=0.0, light=1.0)
    # Houses in rings, a lane from the gate to the square in the middle.
    for ring, (r, many) in enumerate(((0.9, 24), (0.71, 18), (0.52, 13), (0.34, 8))):
        for i in range(many):
            v = 2 * math.pi * (i + (ring % 2) * 0.5) / many - math.pi / 2 + chance.uniform(-0.04, 0.04)
            x, y = r * math.cos(v), r * math.sin(v)
            if abs(x) < 0.075 and y < 0:
                continue  # the lane
            wide, deep = chance.uniform(0.07, 0.115), chance.uniform(0.065, 0.09)
            tall, roof = chance.uniform(0.07, 0.14) + (0.02 if ring > 1 else 0), chance.uniform(0.04, 0.065)
            turn = v + math.pi / 2 + chance.uniform(-0.12, 0.12) + (math.pi / 2 if chance.random() < 0.3 else 0)
            tint = tuple(np.array(pale) * chance.uniform(0.82, 1.08) * (1, chance.uniform(0.95, 1.02), chance.uniform(0.86, 1.02)))
            tile = tuple(np.array((0.66, 0.27, 0.18)) * chance.uniform(0.7, 1.15)) if chance.random() < 0.75 else (0.3, 0.33, 0.38)
            house(room, x, y, ground(r) - 0.02, turn, wide, deep, tall + 0.02, roof, tint, tile, chance)
    # In the middle, one round hall that all the lanes lead to.
    z = ground(0)
    room.around("town", 0, 0, [(0.17, z - 0.01), (0.165, z + 0.02), (0.13, z + 0.024), (0.125, z + 0.2), (0.14, z + 0.21), (0.14, z + 0.225)], 16,
                tint=(1.2, 1.12, 1.0), shade=1.0, light=1.5)
    room.around("town", 0, 0, [(0.142, z + 0.225), (0.125, z + 0.285), (0.085, z + 0.33), (0.03, z + 0.35), (0.0, z + 0.353)], 16,
                tint=(0.42, 0.5, 0.62), shade=0.0, light=1.0, crease=60)


def house(room, x, y, z, turn, wide, deep, tall, roof, tint, tile, chance):
    u = np.array([math.cos(turn), math.sin(turn), 0.0])
    v = np.array([-u[1], u[0], 0.0])
    at = lambda a, b, h: CENTRE + np.array([x, y, z]) + u * a + v * b + UP * h
    w, d = wide / 2, deep / 2
    lit = float(chance.uniform(0.3, 1.0))
    for b, way in ((-d, -v), (d, v)):
        room.quad("town", at(-w, b, 0), at(w, b, 0), at(w, b, tall), at(-w, b, tall), way, tint=tint, shade=lit, light=0)
    for a, way in ((-w, -u), (w, u)):
        room.quad("town", at(a, -d, 0), at(a, d, 0), at(a, d, tall), at(a, -d, tall), way, tint=tint, shade=lit * 0.9, light=0)
        room.patch("town", [[at(a, -d, tall), at(a, -d, tall)], [at(a, 0, tall), at(a, 0, tall + roof)], [at(a, d, tall), at(a, d, tall)]], way,
                   tint=tint, shade=0.0, light=0)
    e = 0.008
    for b in (-1, 1):
        room.quad("town", at(-w - e, b * (d + e), tall - roof * e / d), at(w + e, b * (d + e), tall - roof * e / d), at(w + e, 0, tall + roof), at(-w - e, 0, tall + roof),
                  v * b + UP * 0.8, tint=tile, shade=0.0, light=0)


def openings(room, k, material, z1, holes, deep, tint, post=0.0, **rest):
    """A wall with openings, and the inside of each."""
    h = room.half()
    room.wall(material, k, 0, z1, -h + post, h - post, holes=holes, tint=tint, **rest)
    for hole in holes:
        if deep:
            room.reveal(material, k, hole, 0, deep, sill=hole["foot"] > 0.01, tint=tint)
        if deep and hole["foot"] <= 0.01:
            room.recess(k, hole, deep)


def way_in(room, material, z1, tint, post=0.0, frame=None, wide=0.16, proud=0.05):
    """The first wall, with the opening one comes through."""
    openings(room, 0, material, z1, [dict(s=0, half=DOOR, foot=0.0, spring=HEAD, rise=0)], 0, tint, post)
    at = room.frame(0)
    name, look = frame or (material, tint)
    x, h = DOOR, HEAD
    for hand in (-1, 1):
        a, b = sorted((hand * x, hand * (x + wide)))
        room.block(name, at, a, b, -proud, 0, 0, h + wide, "lrf", tint=look, light=0.6)
    room.block(name, at, -x, x, -proud, 0, h, h + wide, "ftu", tint=look, light=0.6)


def pilasters(room, material, z1, tint, wide=0.15, proud=0.07, foot=0.22):
    """A flat pillar in every corner."""
    for k in range(room.sides):
        at, out = room.frame(k), room.out(k)
        along = at(1, 0, 0) - at(0, 0, 0)
        for d, z0, z2, w in ((-proud, foot, z1, wide), (-proud - 0.03, 0.0, foot, wide + 0.03)):
            h = room.half(d)
            for hand in (-1, 1):
                a, b = hand * (h - w), hand * h
                room.quad(material, at(a, d, z0), at(b, d, z0), at(b, d, z2), at(a, d, z2), -out, tint=tint)
                room.quad(material, at(a, d, z0), at(a, 0.0, z0), at(a, 0.0, z2), at(a, d, z2), -hand * along, tint=tint, light=0.6)
            if z0 == 0.0:
                room.strip(material, k, [(d, z2), (-proud, z2 + 0.02)], tint=tint, light=0.5)


def bowl(room, x, y, z, glow, tint, hang=None):
    """A glass bowl with a flame in it, hanging or on a bracket."""
    room.around("lamp", x, y, [(0.0, z - 0.085), (0.05, z - 0.075), (0.085, z - 0.03), (0.095, z + 0.02)], 12, light=0, glow=glow, tint=tint)
    room.around("brass", x, y, [(0.097, z + 0.018), (0.101, z + 0.03), (0.095, z + 0.036)], 12, light=0)
    for i in range(3):
        turn = 2 * math.pi * i / 3 + 0.3
        top = (x, y, z + 0.42) if hang else (x, y, z + 0.2)
        room.rod("brass", CENTRE + (x + 0.096 * math.cos(turn), y + 0.096 * math.sin(turn), z + 0.03), CENTRE + top, 0.0035, 4)
    if hang:
        room.rod("brass", CENTRE + (x, y, z + 0.42), CENTRE + (x, y, hang), 0.005, 4)
    room.lamp(x, y, z, 0.6, 0.85)


def lid(room, z0, z1, d=0.42):
    """The sky over a room without a roof. What is seen there depends only on where one looks."""
    room.strip("sky", 0, [(d, max(z0, HEAD + 0.06)), (d, z1)])  # above the way in
    room.ring("sky", [(d, z0), (d, z1)], range(1, room.sides))
    room.cover("sky", z1, d)


def deep_water():
    """Room 2: a drum of green stone at dusk, with a still pool and water coming down the walls."""
    room = Room(12, 4.85)
    stone, dark = (0.42, 0.56, 0.62), (0.28, 0.39, 0.45)
    room.passage(tint=stone, floor=(0.34, 0.44, 0.5))
    room.ground(tint=(0.30, 0.40, 0.47), light=1.1)
    room.stage(stone, "water")
    top = 3.05
    way_in(room, "stone", top, stone, frame=("stone", dark))
    for k in range(1, 12):
        at, out = room.frame(k), room.out(k)
        if k == 6:
            hole = dict(s=0, half=0.92, foot=0.0, spring=1.72)
            openings(room, k, "stone", top, [hole], 0.34, stone)
            room.pane("stone", k, hole, 0.34, light=1.0, tint=dark)
        elif k % 2 == 0:
            # Water runs down the back of a niche into a trough.
            hole = dict(s=0, half=0.62, foot=0.46, spring=2.0)
            openings(room, k, "stone", top, [hole], 0.26, stone)
            room.pane("water", k, hole, 0.26, light=1.0, shade=0.0)
            room.block("stone", at, -0.8, 0.8, -0.3, 0.0, 0.0, 0.4, "lrf", tint=dark, light=0.8)
            for d0, d1 in ((-0.34, -0.25), ):
                room.block("stone", at, -0.84, 0.84, d0, d1, 0.4, 0.5, "lrfbtu", tint=dark, light=0.6)
            for hand in (-1, 1):
                a, b = sorted((hand * 0.75, hand * 0.84))
                room.block("stone", at, a, b, -0.25, 0.0, 0.4, 0.5, "lrftu", tint=dark, light=0.6)
            room.quad("water", at(-0.75, -0.25, 0.46), at(0.75, -0.25, 0.46), at(0.75, 0.0, 0.46), at(-0.75, 0.0, 0.46), UP, uv="flat", light=0.6)
        else:
            openings(room, k, "stone", top, [], 0, stone)
            spot = at(0, -0.34, 1.98) - CENTRE
            bowl(room, spot[0], spot[1], 1.98, 26.0, (1.0, 0.68, 0.36))
            room.rod("brass", at(0, 0, 2.18), at(0, -0.34, 2.18), 0.009, 6)
            room.around("brass", *(at(0, -0.012, 0) - CENTRE)[:2], [(0.0, 2.13), (0.045, 2.15), (0.045, 2.21), (0.0, 2.23)], 8, light=0)
    pilasters(room, "stone", top, stone)
    room.ring("stone", [(0.0, top), (-0.08, top), (-0.08, top + 0.1), (-0.13, top + 0.14), (-0.2, top + 0.3), (-0.2, top + 0.38), (0.25, top + 0.38)], tint=dark)
    eye, reach = 1.18, room.a / math.cos(math.pi / 12) - 0.1
    height = 3.05
    curve = []
    for v in np.linspace(0, 1, 13):
        turn = v * math.acos(eye / reach)
        curve.append((reach * math.cos(turn), top + 0.34 + height * math.sin(turn)))
    room.around("stone", 0, 0, curve, 48, facing=(0, 0, -1), tint=stone, light=0.9)
    z = curve[-1][1]
    room.around("stone", 0, 0, [(eye, z), (eye - 0.05, z - 0.05), (eye - 0.08, z), (eye - 0.08, z + 0.42)], 48, facing=(0, 0, -1), tint=dark, light=0.7)
    room.around("sky", 0, 0, [(eye, z + 0.42), (0.0, z + 0.42)], 48, facing=(0, 0, -1), glow=15.0, tint=(0.52, 0.72, 1.0))
    for turn in DESKS:
        room.desk(turn, (0.62, 0.6, 0.62), (0.5, 1.0, 1.2))
    room.table((0.62, 0.6, 0.62), (0.5, 1.0, 1.2), (0.6, 1.0, 1.2))
    return room


GLASS = {"ruby": (0.86, 0.10, 0.10), "cobalt": (0.10, 0.24, 0.90), "green": (0.12, 0.66, 0.30), "gold": (1.0, 0.62, 0.12),
         "azure": (0.30, 0.70, 0.98), "rose": (0.98, 0.45, 0.48), "violet": (0.52, 0.24, 0.80), "amber": (0.95, 0.40, 0.08)}
# The outline of each kind of vessel, for a height of one: (radius, up).
VESSELS = [
    [(0.0, 0.0), (0.27, 0.02), (0.33, 0.2), (0.27, 0.42), (0.09, 0.6), (0.075, 0.9), (0.11, 1.0)],
    [(0.0, 0.0), (0.2, 0.01), (0.21, 0.5), (0.2, 0.72), (0.085, 0.8), (0.08, 0.97), (0.1, 1.0)],
    [(0.0, 0.0), (0.21, 0.02), (0.25, 0.35), (0.17, 0.6), (0.16, 0.75), (0.21, 0.98), (0.215, 1.0)],
    [(0.0, 0.0), (0.12, 0.02), (0.19, 0.12), (0.12, 0.34), (0.065, 0.5), (0.065, 0.95), (0.085, 1.0)],
]


def one_body():
    """Room 3: a white room in the morning, with vessels of coloured glass standing in the sun."""
    room = Room(8, 4.9)
    chance = np.random.default_rng(1789)
    white, shade, oak = (1.32, 1.5, 1.86), (1.18, 1.34, 1.64), (1.55, 1.45, 1.35)
    h = room.half()
    room.passage(tint=white, floor=(1.5, 1.6, 1.75))
    room.ground(tint=(1.5, 1.62, 1.8), light=1.5)
    room.stage(shade)
    top = 3.5
    way_in(room, "stone", top, white, frame=("wood", oak), wide=0.13, proud=0.035)
    names = [*GLASS]
    for k in range(1, 8):
        at, out = room.frame(k), room.out(k)
        along = at(1, 0, 0) - at(0, 0, 0)
        if k == 4:
            hole = dict(s=0, half=1.0, foot=0.0, spring=2.3, rise=0)
            openings(room, k, "stone", top, [hole], 0.32, white)
            room.pane("wood", k, hole, 0.32, light=1.0, tint=oak)
            continue
        half = 1.16 if k in (2, 3, 5, 6) else 0.8
        hole = dict(s=0, half=half, foot=0.5, spring=2.95, rise=0)
        openings(room, k, "stone", top, [hole], 0.36, white)
        room.pane("glass", k, hole, 0.36, glow=2.4, tint=(0.96, 0.97, 1.0))
        room.bars("wood", k, hole, 0.33, 3 if half > 1 else 2, 4, 0.03, 0.045, light=0.3, tint=oak)
        room.block("wood", at, -half - 0.08, half + 0.08, -0.07, 0.34, 0.47, 0.51, "lrftu", tint=oak, light=0.7)
        shelves_ = (0.51, 1.12, 1.73, 2.34) if half > 1 else (0.51,)
        for number, z in enumerate(shelves_):
            if number:
                room.block("wood", at, -half, half, 0.06, 0.24, z - 0.022, z, "fbtu", tint=oak, light=0.6)
            s = -half + 0.2
            while s < half - 0.14:
                kind = VESSELS[chance.integers(len(VESSELS))]
                tall = chance.uniform(0.26, 0.46)
                spot = at(s, 0.15 + chance.uniform(-0.015, 0.015), 0) - CENTRE
                room.around("glass", spot[0], spot[1], [(r * tall, z + u * tall) for r, u in kind], 9, light=0, glow=0.5,
                            tint=GLASS[names[chance.integers(len(names))]])
                s += chance.uniform(0.27, 0.42)
    # Beams of oak under a white ceiling.
    room.ring("stone", [(0.0, top - 0.1), (-0.05, top - 0.07), (-0.05, top), (0.0, top)], tint=shade, light=0.7)
    room.cover("stone", top, tint=white, light=0.8)
    for k in range(16):
        turn = 2 * math.pi * (k + 0.5) / 16
        way = np.array([math.sin(turn), -math.cos(turn), 0.0])
        side = np.array([way[1], -way[0], 0.0])
        room.beam("wood", CENTRE + way * 0.5 + UP * (top - 0.075), CENTRE + way * 5.0 + UP * (top - 0.075), side * 0.055, UP * 0.075, tint=oak, light=0.7)
    room.around("wood", 0, 0, [(0.56, top), (0.56, top - 0.17), (0.5, top - 0.19), (0.0, top - 0.19)], 24, tint=oak, facing=(0, 0, -1))
    for turn in DESKS:
        room.desk(turn, oak, (2.0, 0.6, 0.5))
    room.table(oak, (2.0, 0.6, 0.5), (0.8, 0.9, 1.7), power=14.0)
    room.sun = ((0.80, 0.16, 0.60), (1.0, 0.87, 0.70), 26.0, 0.8)
    return room


def over_the_wall():
    """Room 4: a court of high sandstone walls at noon, open to the sky."""
    room = Room(8, 4.9)
    sand, deep, pale = (1.12, 0.98, 0.80), (0.92, 0.76, 0.60), (1.2, 1.08, 0.92)
    room.passage(tint=sand, floor=(1.05, 0.98, 0.86))
    room.ground(tint=(1.12, 1.04, 0.92), light=1.3)
    room.stage(pale)
    top = 4.9
    slit = lambda s, foot=1.25, spring=2.75: dict(s=s, half=0.1, foot=foot, spring=spring)
    way_in(room, "stone", top, sand, frame=("stone", deep), wide=0.24, proud=0.07)
    for k in range(1, 8):
        if k == 4:
            hole = dict(s=0, half=1.02, foot=0.0, spring=1.72)
            openings(room, k, "stone", top, [hole], 0.36, sand)
            room.pane("stone", k, hole, 0.36, light=1.0, tint=deep)
        else:
            holes = [slit(-0.95), slit(0.95)] if k in (1, 3, 5, 7) else [slit(-1.05), slit(0, 1.05, 3.0), slit(1.05)]
            openings(room, k, "stone", top, holes, 0.34, sand)
            for hole in holes:
                room.pane("lamp", k, hole, 0.34, glow=10.0, tint=(0.88, 0.94, 1.0))
    # The foot of the wall leans in; a course stands out half way up; the top is notched.
    room.ring("stone", [(-0.2, 0.0), (-0.16, 0.5), (0.0, 0.62)], range(1, 8), tint=deep)
    h = room.half(-0.2)
    for a, b in ((-h, -DOOR - 0.24), (DOOR + 0.24, h)):
        room.strip("stone", 0, [(-0.2, 0.0), (-0.16, 0.5), (0.0, 0.62)], a, b, tint=deep)
    room.ring("stone", [(0.0, 3.5), (-0.06, 3.54), (-0.06, 3.64), (0.0, 3.7)], tint=pale)
    for k in range(8):
        at = room.frame(k)
        h = room.half()
        many = 5
        for i in range(many):
            a = -h + 2 * h * (i + 0.18) / many
            b = -h + 2 * h * (i + 0.82) / many
            room.block("stone", at, a, b, 0.0, 0.34, top, top + 0.42, "lrft", tint=sand)
            room.block("stone", at, a - 0.03, b + 0.03, -0.03, 0.37, top + 0.42, top + 0.5, "lrftu", tint=pale, light=0.6)
        room.quad("stone", at(-h, 0, top), at(h, 0, top), at(h + 0.14, 0.34, top), at(-h - 0.14, 0.34, top), UP, tint=pale, light=0.6)
    # What grows on the other side has come over.
    chance = np.random.default_rng(1834)
    for k, s, wide, long in ((2, 0.2, 2.6, 2.4), (3, -0.9, 1.5, 1.6), (5, 0.9, 1.4, 1.9), (6, -0.3, 2.4, 2.2), (7, 1.0, 1.4, 1.3), (1, -1.0, 1.3, 1.4)):
        at, strands = room.frame(k), 11
        rows = []
        for i in range(strands):
            t = i / (strands - 1)
            drop = long * (math.sin(math.pi * (0.08 + 0.84 * t)) ** 0.6) * chance.uniform(0.6, 1.0)
            x = s + wide * (t - 0.5)
            rows.append([at(x, 0.2, top + 0.56), at(x, -0.1, top + 0.58), at(x, -0.16, top + 0.2), at(x, -0.13, top - drop * 0.5), at(x, -0.09, top - drop)])
        room.patch("green", rows, -room.out(k), light=0.8, tint=(1.0, 1.0, 1.0), shade=1.0)
    # A sail of cloth over the table.
    sail = [[CENTRE + (x, 3.0 + 1.86 * t, 2.62 + 0.55 * t - 0.16 * math.sin(math.pi * t) * (1 - (x / 1.5) ** 2)) for t in np.linspace(0, 1, 7)] for x in np.linspace(-1.45, 1.45, 9)]
    room.patch("cloth", sail, (0, 0, -1), tint=(1.1, 1.0, 0.84))
    room.patch("cloth", [[p + UP * 0.004 for p in row] for row in sail], (0, 0, 1), tint=(1.1, 1.0, 0.84), light=0.5)
    for hand in (-1, 1):
        room.rod("wood", CENTRE + (hand * 1.47, 2.98, 0), CENTRE + (hand * 1.47, 2.98, 2.72), 0.028, 8, tint=(1.2, 1.1, 1.0))
    for turn in DESKS:
        room.desk(turn, (1.15, 1.05, 0.95), (1.7, 0.7, 0.4))
    room.table((1.15, 1.05, 0.95), (1.7, 0.7, 0.4), (1.6, 0.8, 0.5), power=6.0)
    lid(room, top - 0.2, 9.5)
    room.sun = ((-0.42, 0.34, 0.90), (1.0, 0.92, 0.78), 15.0, 1.0)
    room.sky = ((0.42, 0.62, 1.0), 1.15)
    return room


def street_of_lamps():
    """Room 5: a small round square in a town on a winter night, under street lamps."""
    room = Room(8, 4.95)
    chance = np.random.default_rng(1882)
    walls = [(0.98, 0.86, 0.72), (0.84, 0.70, 0.62), (1.02, 0.92, 0.72), (0.72, 0.78, 0.80), (0.98, 0.84, 0.66), (0.80, 0.82, 0.74), (1.0, 0.88, 0.80), (0.82, 0.68, 0.58)]
    trim, timber, snow = (1.15, 1.08, 1.0), (0.75, 0.68, 0.64), (1.0, 1.0, 1.0)
    room.passage(tint=walls[0], floor=(0.7, 0.72, 0.78))
    room.ground(tint=(0.7, 0.72, 0.78), light=1.2)
    room.stage((0.9, 0.95, 1.05))
    room.around("snow", 0, 0, [(1.635, 0.0), (1.63, 0.085), (1.59, 0.118), (1.5, 0.133), (1.44, 0.128)], 48, light=0.8)
    for k in range(8):
        at, out = room.frame(k), room.out(k)
        h, tint = room.half(), walls[k]
        top = [3.5, 3.9, 3.35, 4.1, 3.6, 4.0, 3.3, 3.85][k]
        low = dict(half=0.3, foot=0.85, spring=1.72, rise=0.1)
        high = dict(half=0.27, foot=2.35, spring=2.98, rise=0.0)
        if k == 0:
            holes = [dict(s=0, half=DOOR, foot=0.0, spring=HEAD, rise=0), {**low, "s": -1.35}, {**low, "s": 1.35}]
        elif k == 4:
            holes = [dict(s=0, half=0.98, foot=0.0, spring=2.3, rise=0.18)]
        elif k in (2, 6):
            holes = [{**low, "s": -1.2}, {**low, "s": 1.2}, dict(s=0, half=0.46, foot=0.0, spring=1.95, rise=0.3)]
        else:
            holes = [{**low, "s": -1.05}, {**low, "s": 0.0}, {**low, "s": 1.05}]
        # The lower floor, a band of stone, the upper floor.
        room.wall("cloth", k, 0, 2.16 if k not in (0, 4) else 2.62, holes=[v for v in holes], tint=tint)
        split = 2.16 if k not in (0, 4) else 2.62
        ups = [dict(high, s=s, foot=max(2.35, split + 0.18)) for s in ((-1.05, 0.0, 1.05) if k % 2 else (-0.8, 0.8))]
        ups = [dict(u, spring=min(top - 0.24, u["foot"] + 0.72)) for u in ups]
        room.wall("cloth", k, split, top, holes=ups, tint=tint)
        room.strip("stone", k, [(0.0, split - 0.03), (-0.05, split - 0.02), (-0.05, split + 0.05), (0.0, split + 0.07)], tint=trim, light=0.6)
        room.strip("snow", k, [(-0.055, split + 0.05), (-0.045, split + 0.085), (0.0, split + 0.095)], light=0.6)
        for hole in [*holes, *ups]:
            wide = hole["half"]
            if wide == DOOR:
                continue
            deep = 0.3 if k == 4 and hole["foot"] == 0 else 0.13
            room.reveal("cloth", k, hole, 0, deep, sill=hole["foot"] > 0, tint=tint)
            if hole["foot"] == 0:
                room.recess(k, hole, deep)
            if hole["foot"] == 0 and k == 4:
                room.pane("wood", k, hole, deep, light=1.0, tint=timber)
                continue
            if hole["foot"] == 0:  # a door, shut for the night
                room.pane("wood", k, hole, deep, light=1.0, tint=(0.55, 0.75, 0.9) if k == 2 else (0.95, 0.5, 0.45))
                for a, b in ((0.25, 0.9), (1.02, 1.85)):
                    for hand in (-1, 1):
                        room.panel(lambda s, d, z, at=at: at(s, 0.13 + d, z), -out, *sorted((hand * 0.05, hand * 0.4)), a, b, (0.55, 0.75, 0.9) if k == 2 else (0.95, 0.5, 0.45))
                room.block("stone", at, -0.56, 0.56, -0.24, 0.0, 0.0, 0.11, "lrft", tint=trim, light=0.8)
                continue
            awake = chance.random() < 0.72
            room.pane("lamp", k, hole, deep, glow=float(chance.uniform(2.2, 4.4)) if awake else 0.12, tint=(1.0, 0.62, 0.30) if awake else (0.35, 0.5, 0.9))
            room.bars("wood", k, hole, deep - 0.02, 2, 3, 0.028, 0.03, light=0.0, tint=timber)
            s, foot = hole["s"], hole["foot"]
            room.block("stone", at, s - wide - 0.06, s + wide + 0.06, -0.07, 0.0, foot - 0.06, foot, "lrftu", tint=trim, light=0.5)
            room.block("snow", at, s - wide - 0.055, s + wide + 0.055, -0.066, 0.05, foot, foot + 0.04, "lrft", light=0.5)
            if foot < 1:  # shutters
                for hand in (-1, 1):
                    a, b = sorted((s + hand * (wide + 0.02), s + hand * (wide + 0.24)))
                    if abs(b) < h - 0.05 and abs(a) < h - 0.05 and not (k in (2, 6) and min(abs(a), abs(b)) < 0.62) and not (k == 0 and min(abs(a), abs(b)) < 0.8):
                        room.block("wood", at, a, b, -0.03, 0.0, foot + 0.02, hole["spring"] + 0.06, "lrftu", tint=(0.5, 0.8, 0.78) if k % 2 else (0.6, 0.62, 0.7), light=0.4)
        # A deep eave, and a steep roof under snow.
        room.strip("wood", k, [(0.0, top - 0.12), (-0.05, top - 0.1), (-0.05, top - 0.02), (-0.2, top), (-0.2, top + 0.06)], tint=timber, light=0.8)
        room.strip("snow", k, [(-0.21, top + 0.05), (-0.215, top + 0.1), (-0.18, top + 0.14), (0.05, top + 0.48), (0.36, top + 1.0)], light=0.8)
        if k in (1, 3, 5, 6):
            x = -0.7 if k % 2 else 0.6
            room.block("stone", at, x - 0.2, x + 0.2, 0.05, 0.38, top + 0.3, top + 1.2, "lrft", tint=(0.8, 0.55, 0.45), light=0.6)
            room.block("snow", at, x - 0.22, x + 0.22, 0.03, 0.4, top + 1.2, top + 1.26, "lrft", light=0.5)
        # Snow has drifted against the walls.
        if k not in (0, 4):
            room.strip("snow", k, [(-0.42, 0.004), (-0.3, 0.035), (-0.12, 0.09), (0.0, 0.13)], light=0.8)
    for k in range(8):
        # A lamp in every corner of the square.
        spot = room.frame(k)(room.half(-0.36), -0.36, 0) - CENTRE
        x, y = spot[0], spot[1]
        iron = dict(light=0, tint=(0.16, 0.2, 0.26))
        room.around("brass", x, y, [(0.1, 0.0), (0.1, 0.05), (0.075, 0.09), (0.075, 0.3), (0.05, 0.36), (0.032, 0.5), (0.026, 1.5), (0.024, 2.42), (0.05, 2.45), (0.02, 2.5), (0.07, 2.56)], 8, **iron)
        room.around("lamp", x, y, [(0.075, 2.57), (0.125, 2.88)], 6, light=0, glow=17.0, tint=(1.0, 0.72, 0.42))
        for i in range(6):
            v = 2 * math.pi * i / 6
            room.rod("brass", CENTRE + (x + 0.078 * math.cos(v), y + 0.078 * math.sin(v), 2.57), CENTRE + (x + 0.129 * math.cos(v), y + 0.129 * math.sin(v), 2.88), 0.005, 4, tint=iron["tint"])
        room.around("brass", x, y, [(0.15, 2.88), (0.15, 2.9), (0.07, 2.99), (0.03, 3.02), (0.02, 3.08), (0.0, 3.1)], 6, **iron)
        room.around("snow", x, y, [(0.152, 2.9), (0.12, 2.955), (0.05, 3.02), (0.0, 3.035)], 8, light=0)
        room.lamp(x, y, 2.74, 1.0, 1.0)
    # A porch over the table.
    for x in (-1.32, 1.32):
        room.beam("wood", CENTRE + (x, 3.0, 0), CENTRE + (x, 3.0, 2.5), (0.05, 0, 0), (0, 0.05, 0), light=0.8, tint=timber)
        room.beam("wood", CENTRE + (x, 2.9, 2.5), CENTRE + (x, 4.95, 2.5), (0.045, 0, 0), (0, 0, 0.055), light=0.6, tint=timber, ends=True)
    room.beam("wood", CENTRE + (-1.45, 3.0, 2.56), CENTRE + (1.45, 3.0, 2.56), (0, 0.045, 0), (0, 0, 0.055), light=0.6, tint=timber, ends=True)
    for hand in (-1, 1):
        a, b = (0, 2.82, 3.22), (hand * 1.55, 2.82, 2.56)
        slope = [CENTRE + v for v in (a, b)] + [CENTRE + (b[0], 4.95, b[2]), CENTRE + (a[0], 4.95, a[2])]
        room.quad("wood", *slope, (-hand * 0.5, 0, -1), tint=timber, light=0.8)
        room.quad("snow", *[v + UP * 0.1 for v in slope], (hand * 0.4, 0, 1), light=0.8)
        room.quad("snow", slope[0], slope[1], slope[1] + UP * 0.1, slope[0] + UP * 0.1, (0, -1, 0), light=0.5)
        room.beam("wood", slope[0] - UP * 0.03 + (0, 0.02, 0), slope[1] - UP * 0.03 + (0, 0.02, 0), (0, 0.025, 0), (hand * 0.02, 0, 0.045), light=0.5, tint=timber)
    for turn in DESKS:
        room.desk(turn, (0.8, 0.74, 0.7), (1.3, 0.75, 0.5))
    room.table((0.95, 0.85, 0.78), (1.3, 0.75, 0.5), (1.5, 0.6, 0.5), power=34.0)
    lid(room, 3.0, 9.5)
    room.sun = ((0.35, 0.55, 0.76), (0.55, 0.70, 1.0), 0.34, 3.0)
    room.sky = ((0.16, 0.26, 0.60), 0.10)
    return room


def garden():
    """Room 6: a garden, inside a ring of boards that stand upright."""
    room = Room(12, 4.72)
    board, silver, stone = (1.75, 1.5, 1.2), (0.95, 1.1, 1.4), (1.1, 1.14, 1.12)
    room.passage("wood", board, (1.0, 1.02, 1.0))
    room.ground(tint=(1.0, 1.02, 1.0), light=1.3)
    room.stage(stone)
    high, count = 3.0, 8
    for k in range(12):
        at, out = room.frame(k), room.out(k)
        along = at(1, 0, 0) - at(0, 0, 0)
        h = room.half()
        pitch = 2 * h / count
        for i in range(count):
            a, b = -h + pitch * i + 0.032, -h + pitch * (i + 1) - 0.032
            if k == 0 and b > -DOOR - 0.02 and a < DOOR + 0.02:
                if a < -DOOR - 0.06:
                    b = -DOOR
                elif b > DOOR + 0.06:
                    a = DOOR
                else:
                    room.block("wood", at, a, b, -0.03, 0.05, HEAD + 0.02, high, "lrfbu", tint=board, light=0.6)
                    continue
            room.block("wood", at, a, b, -0.03, 0.05, 0.17, high, "lrfb", tint=board, light=0.7)
            middle = (a + b) / 2
            for x in (-1, 1):  # every board stands in two sockets
                c = middle + x * (b - a) * 0.25
                room.block("stone", at, c - 0.05, c + 0.05, -0.055, 0.075, 0.0, 0.17, "lrfbt", tint=(1.25, 1.42, 1.85), light=0.4)
        # Bars run through rings, from board to board.
        for z in (0.75, 1.62, 2.5):
            if k == 0:
                for hand in (-1, 1):
                    room.rod("brass", at(hand * (DOOR + 0.06), -0.07, z), at(hand * room.half(-0.07), -0.07, z), 0.021, 8)
            else:
                room.rod("brass", at(-room.half(-0.07), -0.07, z), at(room.half(-0.07), -0.07, z), 0.021, 8)
        room.strip("wood", k, [(-0.09, high), (-0.09, high + 0.13), (0.11, high + 0.13), (0.11, high), (-0.09, high)], tint=(1.5, 1.3, 1.05), light=0.7)
        # The hedge behind, which leaves the way in open.
        hedge = [(0.5, 0.0), (0.47, 0.9), (0.52, 1.9), (0.6, 2.55)]
        ends = [(None, None)] if k else [(None, -DOOR - 0.01), (DOOR + 0.01, None)]
        for s0, s1 in ends:
            room.strip("green", k, hedge, s0, s1, light=0.7, shade=0.6)
    room.strip("green", 0, [(0.62, 2.3), (0.62, 2.6)], light=0.5, shade=0.6)
    # A frame overhead, with leaves on it.
    chance = np.random.default_rng(1880)
    hub = 1.45
    rise = lambda r: high + 0.16 + 0.62 * math.cos(math.pi / 2 * min(1.0, max(0.0, (r - hub) / (4.75 - hub))))
    for i in range(24):
        turn = 2 * math.pi * (i + 0.5) / 24
        way = np.array([math.cos(turn), math.sin(turn), 0])
        side = np.array([-way[1], way[0], 0])
        steps = [4.78, 4.0, 3.2, 2.4, hub]
        for r0, r1 in zip(steps, steps[1:]):
            room.beam("wood", CENTRE + way * r0 + UP * rise(r0), CENTRE + way * r1 + UP * rise(r1), side * 0.022, UP * 0.045, light=0.4, tint=board)
    for r in (hub, 2.3, 3.15, 3.95):
        z, w = rise(r) + 0.05, 0.03 if r > hub else 0.05
        room.around("wood", 0, 0, [(r - w, z - 0.03), (r + w, z - 0.03), (r + w, z + 0.04), (r - w, z + 0.04), (r - w, z - 0.03)], 48, tint=board, light=0.4)
    clumps = [(1.9 + 2.6 * math.sqrt(chance.random()), chance.uniform(0, 2 * math.pi)) for _ in range(26)]
    for i in range(170):
        r, turn = clumps[i % len(clumps)]
        x, y = r * math.cos(turn) + chance.normal(0, 0.34), r * math.sin(turn) + chance.normal(0, 0.34)
        r = math.hypot(x, y)
        if not 1.6 < r < 4.6:
            continue
        wide = chance.uniform(0.15, 0.32)
        spin = chance.uniform(0, math.pi)
        u = np.array([math.cos(spin), math.sin(spin), chance.uniform(-0.1, 0.1)]) * wide
        v = np.array([-math.sin(spin), math.cos(spin), chance.uniform(-0.12, 0.12)]) * wide * chance.uniform(0.5, 0.9)
        c = CENTRE + (x, y, rise(r) + chance.uniform(0.08, 0.2))
        leaf = [[c + u * a + v * b - UP * 0.12 * (a * a + b * b) for b in (-1, 0, 1)] for a in (-1, 0, 1)]
        room.patch("green", leaf, (0, 0, -1), light=0.6, shade=1.0, uv=1.0)
    for i in range(26):  # and some hang down
        turn = chance.uniform(0, 2 * math.pi)
        r = chance.uniform(3.7, 4.5)
        if abs(math.atan2(math.cos(turn), -math.sin(turn))) < 0.2:
            continue
        c = np.array([r * math.cos(turn), r * math.sin(turn), rise(r) + 0.06])
        side = np.array([-math.sin(turn), math.cos(turn), 0]) * chance.uniform(0.08, 0.16)
        long = chance.uniform(0.35, 1.0)
        hang = [[CENTRE + c + side * a - UP * long * t + np.array([math.cos(turn), math.sin(turn), 0]) * 0.03 * math.sin(3 * t) for t in np.linspace(0, 1, 4)] for a in (-1, 1)]
        room.patch("green", hang, (-math.cos(turn), -math.sin(turn), 0), light=0.5, shade=1.0)
    for turn in DESKS:
        room.desk(turn, (1.5, 1.35, 1.15), (0.6, 1.3, 0.9))
    room.table((1.5, 1.35, 1.15), (0.6, 1.3, 0.9), (0.7, 1.2, 0.9), power=5.0)
    lid(room, 1.9, 9.5, 0.66)
    room.sun = ((-0.50, -0.22, 0.84), (1.0, 0.90, 0.72), 15.0, 1.0)
    room.sky = ((0.50, 0.68, 1.0), 1.0)
    return room


def home_below():
    """Room 7: a room to live and learn in, at daybreak, under a glass dome."""
    room = Room(8, 4.9)
    oak, plaster, linen = (1.85, 1.62, 1.35), (1.18, 1.2, 1.22), (1.2, 1.22, 1.24)
    h = room.half()
    room.passage("wood", oak, (1.5, 1.35, 1.15))
    room.ground(tint=(1.5, 1.35, 1.15), light=1.2)
    room.stage((1.3, 1.42, 1.65))
    top, post = 3.02, 0.1
    boards = [0.62, 0.99, 1.36, 1.73, 2.10, 2.47, 2.84]
    way_in(room, "cloth", top, plaster, post, ("wood", oak), 0.14)
    for k in range(8):
        at, out = room.frame(k), room.out(k)
        along = at(1, 0, 0) - at(0, 0, 0)
        for hand in (-1, 1):
            a, b = hand * (h - post), hand * h
            room.quad("wood", at(a, -0.05, 0), at(b, -0.05, 0), at(b, -0.05, top), at(a, -0.05, top), -out, tint=oak)
            room.quad("wood", at(a, -0.05, 0), at(a, 0.04, 0), at(a, 0.04, top), at(a, -0.05, top), -hand * along, tint=oak, light=0.5)
        if k in (1, 2, 6, 7):
            room.case(at(-h + post, 0, 0), along, out, 2 * (h - post), 0, boards, 3, top=False, tint=oak, fine=0.7)
            room.quad("wood", at(-h + post, 0, 2.87), at(h - post, 0, 2.87), at(h - post, 0, top), at(-h + post, 0, top), -out, tint=oak)
        elif k in (3, 5):
            hole = dict(s=0, half=0.86, foot=0.62, spring=2.72, rise=0)
            openings(room, k, "cloth", top, [hole], 0.3, plaster, post)
            room.pane("sky", k, hole, 0.3, glow=3.4, tint=(1.0, 0.80, 0.62))
            room.bars("wood", k, hole, 0.27, 3, 4, 0.036, 0.05, light=0.4, tint=oak)
            room.block("wood", at, -0.98, 0.98, -0.12, 0.02, 0.57, 0.62, "lrftu", tint=oak, light=0.6)
            room.strip("wood", k, [(0.0, 0.0), (-0.025, 0.0), (-0.025, 0.14), (0.0, 0.16)], -h + post, h - post, tint=oak, light=0.6)
        elif k == 4:
            hole = dict(s=0, half=0.98, foot=0.0, spring=2.2, rise=0.25)
            openings(room, k, "cloth", top, [hole], 0.32, plaster, post)
            room.pane("wood", k, hole, 0.32, light=1.0, tint=oak)
    room.ring("wood", [(0.0, top - 0.1), (-0.06, top - 0.06), (-0.06, top + 0.05), (-0.12, top + 0.1), (-0.12, top + 0.18), (0.02, top + 0.18)], tint=oak, light=0.8)
    # The dome is glass, in a frame of oak.
    rise, z0 = 2.25, top + 0.16
    curve = [(-4.9 * (1 - math.cos(v)), z0 + rise * math.sin(v)) for v in np.linspace(0, math.pi / 2 * 0.93, 8)]
    for j, ((d0, a), (d1, b)) in enumerate(zip(curve, curve[1:])):
        t = (j + 0.5) / 7
        tint = tuple((1 - t) * np.array((1.0, 0.72, 0.52)) + t * np.array((0.62, 0.78, 1.0)))
        for k in range(8):
            room.strip("sky", k, [(d0, a), (d1, b)], glow=2.6, tint=tint)
    for k in range(8):
        at = room.frame(k)
        for s in (-1, 0, 1):
            line = [at(s * room.half(d), d + 0.01, z - 0.02) for d, z in curve]
            side = at(1, 0, 0) - at(0, 0, 0)
            for a, b in zip(line, line[1:]):
                w = 0.032 if s else 0.016
                room.beam("wood", a, b, side * w, UP * w * 1.2 + room.out(k) * w * 0.4, light=0.4, tint=oak)
        for d, z in curve[1:-1]:
            room.beam("wood", at(-room.half(d), d + 0.01, z - 0.02), at(room.half(d), d + 0.01, z - 0.02), UP * 0.016, room.out(k) * 0.016, light=0.3, tint=oak)
    d, z = curve[-1]
    room.around("wood", 0, 0, [(4.9 + d + 0.12, z + 0.02), (4.9 + d + 0.1, z - 0.05), (0.2, z - 0.07), (0.0, z - 0.05)], 24, facing=(0, 0, -1), tint=oak)
    for k in (1, 7, 3, 5):
        # A lamp on every other post.
        spot = room.frame(k)(room.half(-0.2) * (1 if k in (1, 3) else -1), -0.2, 2.05) - CENTRE
        x, y = spot[0], spot[1]
        room.rod("brass", room.frame(k)(room.half(-0.05) * (1 if k in (1, 3) else -1), -0.05, 1.93), CENTRE + (x, y, 1.93), 0.01, 6)
        room.around("brass", x, y, [(0.012, 1.9), (0.03, 1.93), (0.03, 1.95), (0.014, 1.97)], 8, light=0)
        room.around("lamp", x, y, [(0.028, 1.965), (0.062, 2.0), (0.072, 2.05), (0.06, 2.1), (0.03, 2.13), (0.0, 2.135)], 12, light=0, glow=22.0, tint=(1.0, 0.76, 0.5))
        room.lamp(x, y, 2.05, 0.5, 0.7)
    for turn in DESKS:
        room.desk(turn, oak, (0.55, 0.75, 1.9))
    room.table(oak, (0.55, 0.75, 1.9), (0.7, 0.85, 1.7), power=26.0)
    return room


ROOMS = {1: small_city, 2: deep_water, 3: one_body, 4: over_the_wall, 5: street_of_lamps, 6: garden, 7: home_below}
EXPOSURE = {1: 2.0, 2: 2.4, 3: 0.2, 4: -0.9, 5: 2.2, 6: -0.6, 7: 0.4}


# -------------------------------------------------------------------- light and export


def pack(room, density):
    while not model.pack(room, density):
        density *= 0.98
    return density


def build(folder, number):
    folder.mkdir(parents=True, exist_ok=True)
    room = ROOMS[number]()
    density = pack(room, 150.0)
    chance = np.random.default_rng(number)
    data = dict(room=number, sides=room.sides, apothem=room.a, centre=CENTRE.tolist(), halos=[[round(float(v), 3) for v in h] for h in room.halos])
    rows, baked, groups = {}, [], {}
    for patch in room.patches:
        wood = model.MATERIALS[patch["material"]] == "wood"
        patch["start"] = np.round(chance.random(2) * 4, 2) if wood else np.zeros(2)
        if "rect" in patch:
            patch["lm"] = place_light(patch)
            if "is_row" in patch:
                rows[patch["is_row"]] = patch
    for patch in room.patches:
        p = patch["points"]
        name = model.MATERIALS[patch["material"]]
        if "rect" in patch:
            lm = patch["lm"]
        elif patch["row"] and patch["row"][0] == "earth":
            lm = on(room.earth, patch["row"][1](p))
        elif patch["row"]:
            index, place = patch["row"]
            s, t = (v[..., None] for v in place(p))
            corner, q = rows[index]["lm"], rows[index]["points"]
            flip = np.linalg.norm(q[0, 0] - room.rows[index]["origin"]) > 1e-6
            c00, c10, c01, c11 = (corner[1, 0], corner[0, 0], corner[1, 1], corner[0, 1]) if flip else (corner[0, 0], corner[1, 0], corner[0, 1], corner[1, 1])
            lm = (c00 * (1 - s) + c10 * s) * (1 - t) + (c01 * (1 - s) + c11 * s) * t
        else:
            lm = None
        n = normals(patch)
        baked.append(dict(points=p, lm=place_light(patch, 0.04) if "rect" in patch else None, material=patch["material"], glow=patch["glow"],
                          tint=tuple(float(v) for v in patch["tint"]), row="is_row" in patch, normals=n, leaf=any(patch is v for v in room.leaf)))
        if "is_row" in patch:
            continue
        uv = laid(patch, name)
        nu, nv = p.shape[0] - 1, p.shape[1] - 1
        group = groups.setdefault(name, dict(p=[], n=[], uv=[], lm=[], c=[], leaf=[], i=[], count=0))
        glowing = name in GLOWING
        look = [*np.clip(np.array(patch["tint"], dtype=float) * 0.5, 0, 1), min(1, patch["glow"] / 200 if glowing else patch["shade"] * 0.5)]
        for i in range(nu):
            for j in range(nv):
                corners = [(0, 0), (1, 0), (1, 1), (0, 1)]
                quad = [p[i + a, j + b] for a, b in corners]
                if np.linalg.norm(np.cross(quad[2] - quad[0], quad[3] - quad[1])) < 1e-12:
                    continue
                base = group["count"]
                for a, b in corners:
                    group["p"].append(p[i + a, j + b] - CENTRE)
                    group["n"].append(n[i, j, a, b])
                    group["uv"].append(uv[i + a, j + b])
                    group["lm"].append(lm[i + a, j + b] if lm is not None else (-1, -1))
                    group["c"].append(look)
                    group["leaf"].append(int(baked[-1]["leaf"]))
                group["i"] += [base, base + 1, base + 2, base, base + 2, base + 3]
                group["count"] += 4
    packed = lambda array: base64.b64encode(array.tobytes()).decode()
    total = 0
    data["materials"] = []
    for name, group in groups.items():
        key = np.concatenate([np.round(np.array(group["p"]) * 4000), np.round(np.array(group["n"]) * 127), np.round(np.array(group["uv"]) * 1000),
                              np.round(np.array(group["lm"]) * 32767), np.round(np.array(group["c"]) * 255), np.array(group["leaf"])[:, None]], 1).astype(np.int32)
        unique, inverse = np.unique(key, axis=0, return_inverse=True)
        index = inverse.reshape(-1)[np.array(group["i"])]
        total += len(index) // 3
        assert np.abs(unique[:, :3]).max() < 2 ** 31 and len(unique) < 65536
        near = np.abs(unique[:, :3]).max() < 32767
        data["materials"].append(dict(
            name=name, vertices=len(unique), triangles=len(index) // 3, near=bool(near),
            position=packed(unique[:, :3].astype(np.int16) if near else (unique[:, :3] / 4000).astype(np.float32)),
            normal=packed(unique[:, 3:6].astype(np.int8)), uv=packed((unique[:, 6:8] / 1000).astype(np.float32)),
            light=packed(unique[:, 8:10].astype(np.int16)), tint=packed(unique[:, 10:14].astype(np.uint8)),
            **(dict(leaf=packed(unique[:, 14].astype(np.uint8))) if unique[:, 14].any() else {}), index=packed(index.astype(np.uint16))))
    data["rows"] = []
    for index, row in enumerate(room.rows):
        q, lm = rows[index]["points"], rows[index]["lm"]
        at = lm[::-1] if np.linalg.norm(q[0, 0] - row["origin"]) > 1e-6 else lm
        data["rows"].append(dict(
            o=[round(float(v), 4) for v in row["origin"] - CENTRE], a=[round(float(v), 5) for v in row["across"]], w=round(float(row["width"]), 4),
            h=round(float(row["height"]), 4), real=False, lm=[round(float(v), 6) for v in (*at[0, 0], *(at[1, 0] - at[0, 0]), *(at[0, 1] - at[0, 0]))]))
    (folder / "room.json").write_text(json.dumps(data, separators=(",", ":")))
    np.savez_compressed(folder / "room.npz", patches=np.array(baked, dtype=object), sun=np.array(room.sun, dtype=object), sky=np.array(room.sky, dtype=object), allow_pickle=True)
    np.save(folder / "texels.npy", np.array([patch["rect"][:4] for patch in room.patches if "rect" in patch], dtype=np.int32))
    print(f"room {number}: {len(room.patches)} patches, {len(room.rows)} rows, {total} triangles, {density:.0f} texels to the metre, "
          f"{(folder / 'room.json').stat().st_size / 1e3:.0f} KB", flush=True)


def on(ground, places):
    """The light-map coordinates of places on the floor."""
    q, lm = ground["points"], ground["lm"]
    s = ((places - q[0, 0]) @ (q[-1, 0] - q[0, 0]) / np.sum((q[-1, 0] - q[0, 0]) ** 2))[..., None]
    t = ((places - q[0, 0]) @ (q[0, -1] - q[0, 0]) / np.sum((q[0, -1] - q[0, 0]) ** 2))[..., None]
    return lm[0, 0] + (lm[-1, 0] - lm[0, 0]) * s + (lm[0, -1] - lm[0, 0]) * t


def laid(patch, name):
    """The coordinates a material is laid on by, in metres; flat ones from the middle of the room."""
    p = patch["points"]
    if patch["uv"] == "flat":
        return p[..., :2] - CENTRE[:2]
    u, v = lengths(p)
    if patch["uv"] == "own":
        return np.stack(np.meshgrid(u / max(u[-1], 1e-9), v / max(v[-1], 1e-9), indexing="ij"), -1)
    out = np.stack(np.meshgrid(u, v, indexing="ij"), -1)
    if name == "wood" and v[-1] > u[-1]:
        out = out[..., ::-1]
    elif name in ("stone", "town", "green", "cloth", "snow") and abs(p[0, -1, 2] - p[0, 0, 2]) < abs(p[-1, 0, 2] - p[0, 0, 2]):
        out = out[..., ::-1]  # the second one is always the way up
    if name in ("stone", "town") and abs(p[0, 0, 2] - p[-1, -1, 2]) > 0.02:
        # Courses of stone run round the room at one height.
        out = np.stack([out[..., 0], p[..., 2]], -1)
    return out + patch["start"]


def scene_of(folder, light, size=SIZE):
    """The room in Blender, lit by its own light or by what floats in its middle, or by both."""
    import bpy
    from mathutils import Vector

    import bake as lights

    saved = np.load(folder / "room.npz", allow_pickle=True)
    patches, sun, sky = saved["patches"].tolist(), saved["sun"].tolist(), saved["sky"].tolist()
    own = light in ("own", "both")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.max_bounces = scene.cycles.diffuse_bounces = 6
    scene.cycles.transparent_max_bounces = 8
    scene.cycles.sample_clamp_indirect = 6
    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    shine, strength = sky if sky and own else ((0, 0, 0), 0)
    world.node_tree.nodes["Background"].inputs[0].default_value = (*shine, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = strength
    scene.world = world
    image = bpy.data.images.new("light", size, size, float_buffer=True, is_data=True)
    kinds = sorted({key(p) for p in patches if model.MATERIALS[p["material"]] not in GLOWING})
    colour = lambda k: tuple(min(0.92, c * t) for c, t in zip(COLOUR[k[0]], k[1]))
    lit = [lights.material(f"{k}", colour(k), image) for k in kinds]
    slot = lambda p: kinds.index(key(p))
    cared = lights.groups(folder, patches)
    things = [lights.mesh(f"lit{k}", part, lit, slot, True) if part else None for k, (_, part, _) in enumerate(cared)]
    plain = [p for p in patches if p["lm"] is None and model.MATERIALS[p["material"]] not in GLOWING]
    if plain:
        lights.mesh("rest", plain, [lights.material(f"{k}-plain", colour(k)) for k in kinds], slot, False)
    for kind in GLOWING:
        shining = [p for p in patches if model.MATERIALS[p["material"]] == kind]
        if not shining or (kind == "sky" and sky):
            continue
        looks = sorted({(p["tint"], p["glow"]) for p in shining})
        made = [(pane if kind == "glass" else lights.glowing)(f"{kind}{n}", tint, glow if own else 0.0) for n, (tint, glow) in enumerate(looks)]
        lights.mesh(kind, shining, made, lambda p, looks=looks: looks.index((p["tint"], p["glow"])), False)
    if sun and own:
        way, shine, strength, wide = sun
        lamp = bpy.data.lights.new("sun", "SUN")
        lamp.color, lamp.energy, lamp.angle = shine, strength, math.radians(wide)
        thing = bpy.data.objects.new("sun", lamp)
        thing.rotation_euler = Vector(way).to_track_quat("Z", "Y").to_euler()
        bpy.context.collection.objects.link(thing)
    if light in ("heart", "both"):
        lamp = bpy.data.lights.new("heart", "POINT")
        lamp.color, lamp.energy, lamp.shadow_soft_size = (1, 1, 1), 100.0 if light == "heart" else 25.0, 0.42
        thing = bpy.data.objects.new("heart", lamp)
        thing.location = CENTRE + UP * HEART
        bpy.context.collection.objects.link(thing)
    return scene, [(times, thing, places) for (times, _, places), thing in zip(cared, things) if thing], image


def bake(folder, number, samples):
    for light in ("own", "heart"):
        began = time.time()
        scene, things, image = scene_of(folder, light)
        cast(scene, image, folder, light, samples, things)
        print(f"room {number}, {light} light: {time.time() - began:.0f} s", flush=True)


def preview(folder, number, samples):
    """Four quick pictures of a room, to see how it stands before its light is worked out."""
    import bpy
    from mathutils import Vector

    views = {"in": ((0, -4.6, 1.6), (0, 0.6, 1.5), 62), "back": ((-1.6, 3.3, 1.6), (0.4, -1.2, 1.35), 66),
             "desk": ((-2.4, -2.0, 1.6), (0.1, 0.1, 1.25), 56), "up": ((0, -3.6, 1.6), (0, 1.0, 4.4), 74)}
    scene, _, _ = scene_of(folder, "both", 16)
    camera = bpy.data.objects.new("eye", bpy.data.cameras.new("eye"))
    bpy.context.collection.objects.link(camera)
    scene.camera = camera
    camera.data.sensor_fit = "VERTICAL"
    camera.data.clip_start = 0.02
    scene.render.resolution_x, scene.render.resolution_y = 480, 320
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = EXPOSURE.get(number, 0.0)
    for name, (where, at, fov) in views.items():
        camera.location = Vector(where) + Vector(CENTRE)
        camera.rotation_euler = (Vector(at) - Vector(where)).to_track_quat("-Z", "Y").to_euler()
        camera.data.angle = math.radians(fov)
        scene.render.filepath = str(folder / f"preview-{name}.png")
        bpy.ops.render.render(write_still=True)


def key(patch):
    name = "books" if patch["row"] else model.MATERIALS[patch["material"]]
    return name, tuple(round(float(v), 2) for v in patch["tint"])


def pane(name, colour, strength):
    """Tinted glass: the sun goes through it and takes its colour, and it glows with the sky."""
    import bpy

    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    nodes.clear()
    out, both = nodes.new("ShaderNodeOutputMaterial"), nodes.new("ShaderNodeAddShader")
    clear, glow = nodes.new("ShaderNodeBsdfTransparent"), nodes.new("ShaderNodeEmission")
    clear.inputs["Color"].default_value = (*(min(1.0, c) for c in colour), 1)
    glow.inputs["Color"].default_value = (*colour, 1)
    glow.inputs["Strength"].default_value = strength
    links.new(clear.outputs[0], both.inputs[0])
    links.new(glow.outputs[0], both.inputs[1])
    links.new(both.outputs[0], out.inputs[0])
    return m


def cast(scene, image, folder, light, samples, things):
    import bpy

    scene.render.bake.margin = 2
    scene.render.bake.margin_type = "EXTEND"
    scene.render.bake.use_clear = True
    whole = np.zeros((SIZE, SIZE, 3), dtype=np.float32)
    pixels = np.empty(SIZE * SIZE * 4, dtype=np.float32)
    for times, thing, places in things:
        if not len(places):
            continue
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = thing
        thing.select_set(True)
        scene.cycles.samples = samples * times
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})
        image.pixels.foreach_get(pixels)
        made = pixels.reshape(SIZE, SIZE, 4)[:, :, :3]
        for x, y, wide, high in places:
            here = np.s_[y : y + max(1, high), x : x + max(1, wide)]
            whole[here] = made[here]
    np.save(folder / f"light-{light}.npy", whole)


def outside(folder, data, texels):
    """The texels of the floor that lie under the walls and beyond them. The sun may fall there,
    and would show as a bright line along the foot of the wall."""
    found = np.zeros((SIZE, SIZE), bool)
    turns = [2 * math.pi * k / data["sides"] for k in range(data["sides"])]
    ways = np.array([(math.sin(turn), -math.cos(turn)) for turn in turns])
    patches = [p for p in np.load(folder / "room.npz", allow_pickle=True)["patches"].tolist() if p["lm"] is not None]
    for patch, (x, y, wide, high) in zip(patches, texels):
        q, lm = patch["points"], patch["lm"] * SIZE
        if patch["material"] != model.MATERIALS.index("floor") or np.ptp(q[..., 0]) < 2 * data["apothem"]:
            continue
        i, j = np.meshgrid(np.arange(wide) + x + 0.5, np.arange(high) + y + 0.5)
        across, along = lm[-1, 0] - lm[0, 0], lm[0, -1] - lm[0, 0]
        from_ = np.stack([i, j], -1) - lm[0, 0]
        s = (from_ @ across / (across @ across))[..., None]
        t = (from_ @ along / (along @ along))[..., None]
        place = q[0, 0] + (q[-1, 0] - q[0, 0]) * s + (q[0, -1] - q[0, 0]) * t - CENTRE
        far = (place[..., :2] @ ways.T).max(-1)
        found[y : y + high, x : x + wide] |= far > data["apothem"] - 0.035
    return found


def store(folder, number, out):
    import pack as pictures

    out.mkdir(parents=True, exist_ok=True)
    data = json.loads((folder / "room.json").read_text())
    texels = np.load(folder / "texels.npy")
    inside = np.zeros((SIZE, SIZE), bool)
    for x, y, wide, high in texels:
        inside[y : y + max(1, high), x : x + max(1, wide)] = True
    data["light"] = {}
    beyond = outside(folder, data, texels)
    for light in ("own", "heart"):
        raw = np.load(folder / f"light-{light}.npy")
        known = pictures.seen(raw, inside) & ~beyond
        whole, filled = pictures.mend(pictures.tame(raw, texels), known, texels)
        clean = np.ascontiguousarray(pictures.denoise(pictures.spread(whole, filled, 24)))
        pictures.settle(clean, filled, texels)
        data["light"][light] = pictures.store(pictures.spread(clean, inside), known, f"{number}-{light}", out)
    (out / f"{number}.json").write_text(json.dumps(data, separators=(",", ":")))


def main():
    folder, what, *rest = Path(sys.argv[1]), *sys.argv[2:]
    samples, out = 64, None
    if what == "bake" and rest:
        samples = int(rest.pop(0))
    if what == "pack":
        out = Path(rest.pop(0))
    for number in [int(v) for v in rest] or sorted(ROOMS):
        here = folder / str(number)
        if what == "build":
            build(here, number)
        elif what == "bake":
            bake(here, number, samples)
        elif what == "look":
            preview(here, number, 24)
        else:
            store(here, number, out)


if __name__ == "__main__":
    main()
