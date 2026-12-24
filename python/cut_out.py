# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pomelo helper: which part of a picture is its subject, for the image editor to take the background away. BiRefNet_lite finds the subject on a small copy, and
the outline is then fitted to the picture itself, so that hair and thin edges follow what is there.

usage: python cut_out.py model.onnx out.bin < picture      (a JPG or a PNG on standard input)
Writes the mask to out.bin, one byte for each pixel and no header: 255 is subject, 0 is background.
Prints one line of JSON and OK: {"width", "height"}, or {} when there is no clear subject.
Exit 1 failed, 2 a component is not installed.
"""
import json
import sys
import time

import helper

helper.require("The background removal component", "cv2", "onnxruntime")
import cv2  # noqa: E402
import numpy as np  # noqa: E402
import onnxruntime  # noqa: E402

SIDE = 1024                                                                  # pixels; the model takes a square of this size
MEAN, SPREAD = (0.485, 0.456, 0.406), (0.229, 0.224, 0.225)                  # of the pictures it was trained on, red first
SMALLEST, LARGEST = 0.005, 0.995                                             # share of the picture; less or more than this is no subject
REACH = 2.5                                                                  # pixels of the model's copy; how far its outline can be from the real one
SMOOTH = 1e-4                                                                # how much two colours, from 0 to 1, must differ to make an edge (squared)
SURE = 0.06                                                                  # a mask this close to 0 or 1 is taken for 0 or 1


def subject(image, model):
    """The model's mask of a picture, SIDE by SIDE, from 0 to 1."""
    options = onnxruntime.SessionOptions()
    options.log_severity_level = 3
    options.enable_cpu_mem_arena = options.enable_mem_pattern = False       # with them it takes three times the memory
    started = time.monotonic()
    session = onnxruntime.InferenceSession(model, options, providers=["CPUExecutionProvider"])
    loaded = time.monotonic()
    small = cv2.cvtColor(cv2.resize(image, (SIDE, SIDE), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB)
    given = ((small / 255 - MEAN) / SPREAD).astype(np.float32).transpose(2, 0, 1)[None]
    found = session.run(None, {session.get_inputs()[0].name: given})[0].squeeze()
    helper.log("model loaded in %d ms, run in %d ms" % ((loaded - started) * 1000, (time.monotonic() - loaded) * 1000))
    return 1 / (1 + np.exp(-found))


def clear(mask):
    """Whether a mask has a subject: more than a speck, less than everything, and mostly certain."""
    sure, unsure = np.mean(mask > 0.9), np.mean((mask > 0.1) & (mask <= 0.9))
    return SMALLEST < sure < LARGEST and unsure < sure


def fitted(image, mask, reach):
    """The mask with its edges moved onto those of the picture: a guided filter (He, Sun and Tang), which makes the mask a linear function of the colours round each
    pixel. The function is worked out at half the size, where it is as smooth and takes a quarter of the time."""
    height, width = mask.shape
    half = (max(1, width // 2), max(1, height // 2))
    window = (max(3, round(reach) | 1),) * 2
    guide, small = cv2.resize(image, half, interpolation=cv2.INTER_AREA).astype(np.float32) / 255, cv2.resize(mask, half, interpolation=cv2.INTER_AREA)

    def mean(values):
        return cv2.blur(values, window, borderType=cv2.BORDER_REFLECT)

    colours, share = mean(guide), mean(small)
    b, g, r = cv2.split(guide)
    mb, mg, mr = cv2.split(colours)
    bb, bg, br, gg, gr, rr = mean(b * b) - mb * mb + SMOOTH, mean(b * g) - mb * mg, mean(b * r) - mb * mr, mean(g * g) - mg * mg + SMOOTH, mean(g * r) - mg * mr, mean(r * r) - mr * mr + SMOOTH
    pb, pg, pr = (mean(c * small) - m * share for c, m in ((b, mb), (g, mg), (r, mr)))
    ibb, ibg, ibr = gg * rr - gr * gr, br * gr - bg * rr, bg * gr - br * gg
    whole = bb * ibb + bg * ibg + br * ibr
    slope = cv2.merge([
        (ibb * pb + ibg * pg + ibr * pr) / whole,
        (ibg * pb + (bb * rr - br * br) * pg + (bg * br - bb * gr) * pr) / whole,
        (ibr * pb + (bg * br - bb * gr) * pg + (bb * gg - bg * bg) * pr) / whole,
    ])
    offset = share - (slope * colours).sum(axis=2)
    slope, offset = (cv2.resize(mean(part), (width, height), interpolation=cv2.INTER_LINEAR) for part in (slope, offset))
    return cv2.transform(cv2.multiply(slope, image, scale=1 / 255, dtype=cv2.CV_32F), np.ones((1, 3), np.float32)) + offset


def cut_out(image, model, out):
    found = subject(image, model)
    if not clear(found):
        return {}
    started = time.monotonic()
    height, width = image.shape[:2]
    scale = max(height, width) / SIDE
    mask = cv2.resize(found, (width, height), interpolation=cv2.INTER_CUBIC if scale > 1 else cv2.INTER_AREA)
    edge = cv2.blur(((mask > SURE) & (mask < 1 - SURE)).astype(np.float32), (max(3, round(REACH * 2 * scale) | 1),) * 2) > 0
    x, y, w, h = cv2.boundingRect(edge.astype(np.uint8))
    part = np.s_[y:y + h, x:x + w]
    mask[part] = np.where(edge[part], fitted(image[part], mask[part], REACH * scale), mask[part])
    mask = np.clip((mask - SURE) / (1 - 2 * SURE), 0, 1)
    with open(out, "wb") as file:
        file.write(np.round(mask * 255).astype(np.uint8).tobytes())
    helper.log("outline fitted in %d ms" % ((time.monotonic() - started) * 1000))
    return {"width": width, "height": height}


def main():
    try:
        made = cut_out(cv2.imdecode(np.frombuffer(sys.stdin.buffer.read(), np.uint8), cv2.IMREAD_COLOR), sys.argv[1], sys.argv[2])
    except Exception as e:
        helper.log("failed (%s)" % type(e).__name__)
        helper.refuse("The background could not be removed")
    print(json.dumps(made))
    print("OK")


if __name__ == "__main__":
    main()
