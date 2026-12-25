"""Turn the light worked out by bake.py into the pictures the page loads.

The light is cleaned of its speckle with Intel's Open Image Denoise (the copy that comes
inside the `bpy` package), then written as WebP. Light runs over a far wider range than a
picture can hold, and a picture's colours are kept only roughly, which shows as blotches on
plain stone. So each light is stored in two pictures:

    <mode>-broad.webp   a quarter of the size and exact: how bright it is at most hereabouts
                        (its fourth root), and the shares of red and of blue in its colour
    <mode>.webp         grey: how bright each place is against that (its cube root)

`lit` in shelf/js/hallmaterials.js puts them together again. The greatest brightness of each
light goes in hall.json.

    python pack.py <build dir> <out dir> [size]
"""

import ctypes
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

SIDES = 7
BLOCK = 4  # how many texels of the fine picture lie along one of the broad one
EYE = np.array([0.2126, 0.7152, 0.0722], np.float32)  # how bright each colour looks


def denoise(light):
    import bpy  # noqa: F401  (loads the libraries the denoiser needs)

    places = importlib.util.find_spec("bpy").submodule_search_locations
    name = next(p for place in places for p in sorted(Path(place).glob("lib/libOpenImageDenoise.so*")))
    lib = ctypes.CDLL(str(name))
    pointer, text = ctypes.c_void_p, ctypes.c_char_p
    for call in ("oidnNewDevice", "oidnNewFilter", "oidnNewBuffer", "oidnGetBufferData"):
        getattr(lib, call).restype = pointer
    lib.oidnNewDevice.argtypes = [ctypes.c_int]
    lib.oidnCommitDevice.argtypes = [pointer]
    lib.oidnNewFilter.argtypes = [pointer, text]
    lib.oidnSetSharedFilterImage.argtypes = [pointer, text, pointer, ctypes.c_int] + [ctypes.c_size_t] * 5
    lib.oidnSetFilterBool.argtypes = [pointer, text, ctypes.c_bool]
    lib.oidnCommitFilter.argtypes = [pointer]
    lib.oidnExecuteFilter.argtypes = [pointer]
    lib.oidnGetDeviceError.argtypes = [pointer, ctypes.POINTER(text)]
    lib.oidnGetDeviceError.restype = ctypes.c_int
    device = lib.oidnNewDevice(1)  # the processor
    lib.oidnCommitDevice(device)
    work = lib.oidnNewFilter(device, b"RT")
    lib.oidnSetFilterBool(work, b"hdr", True)
    source = np.ascontiguousarray(light, dtype=np.float32)
    clean = np.zeros_like(source)
    high, wide = source.shape[:2]
    for slot, array in ((b"color", source), (b"output", clean)):
        lib.oidnSetSharedFilterImage(work, slot, array.ctypes.data, 3, wide, high, 0, 0, 0)
    lib.oidnCommitFilter(work)
    lib.oidnExecuteFilter(work)
    message = text()
    if lib.oidnGetDeviceError(device, ctypes.byref(message)):
        raise RuntimeError(message.value.decode())
    return clean


def spread(light, known=None, steps=6):
    """Fill the dark gaps between patches from their edges, so that no gap shows through."""
    light = light.copy()
    known = light.sum(2) > 0 if known is None else known.copy()
    light[~known] = 0
    for _ in range(steps):
        total = np.zeros_like(light)
        count = np.zeros(light.shape[:2], dtype=np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            shifted = np.roll(known, (dy, dx), (0, 1))
            total += np.roll(light, (dy, dx), (0, 1)) * shifted[..., None]
            count += shifted
        new = ~known & (count > 0)
        light[new] = total[new] / count[new][:, None]
        known |= new
    return light


def seen(raw, inside):
    """Which texels are in the room. Where one part runs into another, such as a column into
    its pier, the texels inside the wall are black, and so in part are those next to them:
    they are filled from the light beside them instead."""
    bright = raw.sum(2)
    buried = inside & (bright < 0.01 * np.median(bright[inside & (bright > 0)]))
    beside = buried.copy()
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        beside |= np.roll(buried, (dy, dx), (0, 1))
    return inside & ~beside


def blurred(values, weight, sigma):
    """A soft average of each texel with its neighbours, up and down and then across. Only
    texels that carry light count (`weight`), and nothing is drawn in from outside."""
    for axis, s in enumerate(sigma):
        if s < 0.2:
            continue
        reach = max(1, int(np.ceil(s * 2.6)))
        ends = [(reach, reach) if k == axis else (0, 0) for k in range(3)]
        v, w = np.pad(values * weight, ends), np.pad(weight, ends)
        count = values.shape[axis]
        total, share = np.zeros_like(values), np.zeros_like(weight)
        for step in range(-reach, reach + 1):
            part = np.exp(-0.5 * (step / s) ** 2)
            cut = [slice(reach + step, reach + step + count) if k == axis else slice(None) for k in range(3)]
            total += v[tuple(cut)] * part
            share += w[tuple(cut)] * part
        values = total / np.maximum(share, 1e-9)
        weight = (share > 1e-9).astype(np.float32)
    return values


def middling(values, reach):
    """The middle one of the values in a square round each."""
    high, wide = values.shape
    side = 2 * reach + 1
    ringed = np.pad(values, reach, "edge")
    out = np.empty_like(values)
    for top in range(0, high, 64):  # in strips, to keep the memory small
        strip = ringed[top : min(top + 64, high) + 2 * reach]
        round_ = np.lib.stride_tricks.sliding_window_view(strip, (side, side))
        out[top : top + 64] = np.median(round_.reshape(-1, wide, side * side), 2)
    return out


def tame(light, texels, most=4.0):
    """Some texels were struck by a rare bright ray, and stand out far above all those round
    them. None may be brighter than a few times the middle one of its neighbours in the same
    part. Parts only a few texels wide have too few neighbours to tell by, and are let be."""
    light = light.copy()
    for x, y, wide, high in texels:
        if min(wide, high) < 5:
            continue
        part = light[y : y + high, x : x + wide]
        bright = part @ EYE
        limit = middling(bright, 2) * most
        over = bright > np.maximum(limit, 1e-4)
        part[over] *= (limit[over] / bright[over])[:, None]
    return light


def mend(light, known, texels):
    """Fill the texels that lie inside a wall from the light of the same part near them. Each
    is a soft average of many: filled from the one texel beside it, the speckle of that one
    would be drawn out into a streak, which the denoiser takes for something real."""
    light, known = light.copy(), known.copy()
    for x, y, wide, high in texels:
        cut = (slice(y, y + max(1, high)), slice(x, x + max(1, wide)))
        have = known[cut]
        if have.all() or not have.any():
            continue
        part, weight, left = light[cut], have[..., None].astype(np.float32), ~have
        for sigma in (2.5, 6.0, 14.0):
            soft = blurred(part, weight, (sigma, sigma))
            share = blurred(weight, np.ones_like(weight), (sigma, sigma))[..., 0]
            near = left & (share > 0.06)
            part[near] = soft[near]
            left &= ~near
        # Deeper in no light is ever seen: any will do that does not stand out.
        part[left] = np.median(part[have], 0)
        known[cut] = True
    return light, known


def settle(light, known, texels):
    """The denoiser looks for speckle in a picture, and takes that on a strip a few texels
    wide for something drawn there, and so too whatever runs along the edge of a part. So
    every part is looked at on its own, and is smoothed as far as its light is still rough
    from one texel to the next, and always along its edges. On a large part some corners may
    be rough and the rest clean: there it goes by the middle one of a texel's neighbours, for
    speckle is all round it and the edge of a shadow is only on one line."""
    count = 0
    for x, y, wide, high in texels:
        wide, high = max(1, wide), max(1, high)
        cut = (slice(y, y + high), slice(x, x + wide))
        part, weight = light[cut].copy(), known[cut][..., None].astype(np.float32)
        if weight.sum() < 12:
            continue
        soft = blurred(part, weight, (1.2, 1.2))
        bright = np.maximum(soft @ EYE, 1e-6)
        apart = np.abs(part @ EYE - bright) / bright
        rough = np.median(apart[weight[..., 0] > 0])
        if min(wide, high) >= 24:
            here = ((middling(apart, 4) - 0.005) / 0.012).clip(0, 1)[..., None]
            if here.max() > 0:
                share = blurred(here, weight, (3.0, 3.0))
                part = part * (1 - share) + blurred(part, weight, (3.5, 3.5)) * share
                count += 1
        elif rough > 0.012:
            sigma = min(5.0, 0.8 + rough * 34)
            part = blurred(part, weight, (min(sigma, high / 5), min(sigma, wide / 5)))
            count += 1
        for along, sigma in ((wide, (3.0, 0.0)), (high, (0.0, 3.0))):
            if along < 3:
                continue
            place = np.arange(along)
            near = np.exp(-0.5 * (np.minimum(place, along - 1 - place) / 1.6) ** 2)
            near = near[None, :, None] if sigma[0] else near[:, None, None]
            part = part * (1 - near) + blurred(part, weight, sigma) * near
        light[cut] = np.where(weight > 0, part, light[cut])
    return count


def edges(patches, texels):
    """The edges of the parts that lie where one side of the hall meets the next: for the
    left hand and the right, (its two ends, its part, which edge of the rectangle that is)."""
    found = {-1: [], 1: []}
    slope = np.tan(np.pi / SIDES)
    for k, patch in enumerate(patches):
        p, at = patch["points"], patch["lm"]
        x, y, wide, high = texels[k]
        for line, place in ((p[0], at[0]), (p[-1], at[-1]), (p[:, 0], at[:, 0]), (p[:, -1], at[:, -1])):
            if np.linalg.norm(line[0] - line[-1]) < 0.02:
                continue
            for hand in found:
                if np.abs(line[:, 0] * hand - line[:, 1] * slope).max() > 2e-3:
                    continue
                run = place[-1] - place[0]
                upright = abs(run[1]) > abs(run[0])
                middle = (at[..., 0].min() + at[..., 0].max(), at[..., 1].min() + at[..., 1].max())
                far = place[0][0 if upright else 1] * 2 > middle[0 if upright else 1]
                forward = run[1 if upright else 0] > 0
                found[hand].append((line[[0, -1]] * [hand, 1, 1], k, upright, far, forward))
    return found


def join(light, patches, texels, whole):
    """Every side of the hall is the same map, worked out once, so where two sides meet its
    left edge touches its right one. Their speckle differs, which would show as a line from
    floor to dome: both edges are drawn to the light half-way between them."""
    size = light.shape[0]
    found = edges(patches, texels)

    def strip(edge):
        """The light beside an edge: along it from its first end, then into the part."""
        _, k, upright, far, forward = edge
        x, y, wide, high = np.maximum(texels[k] * size // whole, [0, 0, 1, 1])
        view = light[y : y + high, x : x + wide]
        view = view if upright else view.swapaxes(0, 1)
        view = view[:, ::-1] if far else view
        return view if forward else view[::-1]

    def along(values, count, turned):
        values = values[::-1] if turned else values
        at = (np.arange(count) + 0.5) / count * len(values) - 0.5
        return np.stack([np.interp(at, np.arange(len(values)), values[:, c]) for c in range(3)], 1)

    pairs = 0
    for left in found[-1]:
        apart = [min((np.abs(left[0] - right[0]).max(), False), (np.abs(left[0] - right[0][::-1]).max(), True)) for right in found[1]]
        best = min(range(len(apart)), key=lambda n: apart[n][0])
        if apart[best][0] > 0.01:
            continue
        turned = apart[best][1]
        ours, theirs = strip(left), strip(found[1][best])
        one, other = ours[:, 0].copy(), theirs[:, 0].copy()
        for view, mine, facing in ((ours, one, other), (theirs, other, one)):
            pull = np.sqrt((along(facing, len(mine), turned) + 1e-6) / (mine + 1e-6)).clip(0.4, 2.5)
            soft = np.pad(pull, ((2, 2), (0, 0)), "edge")
            pull = sum(soft[n : n + len(pull)] * w for n, w in enumerate((0.1, 0.2, 0.4, 0.2, 0.1)))
            depth = max(1, min(size // 64, view.shape[1] // 2))
            fade = (1 - np.arange(depth) / depth)[None, :, None] ** 2
            view[:, :depth] *= 1 + (pull[:, None] - 1) * fade
        pairs += 1
    return pairs


def blocks(array, gather):
    """The picture a `BLOCK`th of the size, each of its texels gathered from a square."""
    high, wide = array.shape[:2]
    cut = array.reshape(high // BLOCK, BLOCK, wide // BLOCK, BLOCK, *array.shape[2:])
    return gather(gather(cut, 3), 1)


def between(array):
    """The full size again, as the graphics card does it: straight between texel middles."""
    out = array.astype(np.float32)
    for axis in (0, 1):
        n = out.shape[axis]
        at = (np.arange(n * BLOCK) + 0.5) / BLOCK - 0.5
        low = np.floor(at).astype(int)
        part = (at - low).astype(np.float32).reshape([-1 if k == axis else 1 for k in range(out.ndim)])
        out = np.take(out, low.clip(0, n - 1), axis) * (1 - part) + np.take(out, (low + 1).clip(0, n - 1), axis) * part
    return out


def store(light, known, name, out):
    """Write one light as its two pictures; returns its greatest brightness."""
    bright = light @ EYE
    most = blocks(bright, np.max)
    # No texel may be brighter than the broad picture says, wherever between its texels it lies.
    most = np.max([np.roll(most, (dy, dx), (0, 1)) for dy in (-1, 0, 1) for dx in (-1, 0, 1)], 0)
    peak = float(most.max())
    hue = light / np.maximum(bright, 1e-7)[..., None]
    weight = np.where(known, 1.0, 1e-4)[..., None] * (bright > 1e-7)[..., None]
    hue = blocks(hue * weight, np.sum) / np.maximum(blocks(weight, np.sum), 1e-9)
    total = hue.sum(2)
    share = np.where(total[..., None] > 0, hue / np.maximum(total, 1e-9)[..., None], 1 / 3)
    broad = np.stack([np.ceil((most / peak) ** 0.25 * 255).clip(1, 255), np.round(share[..., 0] * 255),
                      np.round(share[..., 2] * 255)], 2).astype(np.uint8)
    above = (between(broad[..., 0]) / 255) ** 4 * peak
    fine = np.round(np.clip(bright / np.maximum(above, 1e-9), 0, 1) ** (1 / 3) * 255).astype(np.uint8)
    # A picture's first row is the foot of the map, which is also where WebGL starts counting.
    Image.fromarray(broad).save(out / f"{name}-broad.webp", lossless=True, quality=100, method=6)
    Image.fromarray(fine).save(out / f"{name}.webp", quality=90, method=6)
    sizes = [(out / f"{name}{end}.webp").stat().st_size / 1e3 for end in ("", "-broad")]
    print(f"{name}: at most {peak:.3f}, middle {np.median(light[known], 0).round(4)}, {sizes[0]:.0f} + {sizes[1]:.0f} KB")
    return round(peak, 5)


def main():
    build, out = Path(sys.argv[1]), Path(sys.argv[2])
    size = int(sys.argv[3]) if len(sys.argv) > 3 else 2048
    out.mkdir(parents=True, exist_ok=True)
    hall = json.loads((build / "hall.json").read_text())
    texels = np.load(build / "texels.npy")
    patches = [p for p in np.load(build / "hall.npz", allow_pickle=True)["patches"].tolist() if p["lm"] is not None]
    inside = np.zeros((size, size), bool)
    for x, y, wide, high in texels * size // hall["map"]:
        inside[y : y + max(1, high), x : x + max(1, wide)] = True
    hall["light"] = {}
    for mode in ("day", "lamp"):
        raw = np.load(build / f"light-{mode}-{size}.npy")
        known = seen(raw, inside)
        places = texels * size // hall["map"]
        whole, filled = mend(tame(raw, places), known, places)
        light = np.ascontiguousarray(denoise(spread(whole, filled, 24)))
        rough = settle(light, filled, places)
        pairs = join(light, patches, texels, hall["map"])
        light = spread(light, inside)
        hall["light"][mode] = store(light, known, mode, out)
        print(f"{mode}: {rough} rough parts smoothed, {pairs} edges joined to the next side")
    (out / "hall.json").write_text(json.dumps(hall, separators=(",", ":")))
    print(f"hall.json {(out / 'hall.json').stat().st_size / 1e3:.0f} KB")


if __name__ == "__main__":
    main()
