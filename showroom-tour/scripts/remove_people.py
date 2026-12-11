#!/usr/bin/env python3
"""Remove people (and the camera operator) from equirectangular 360 photos.

People are found with a YOLO segmentation model on perspective views cut from
the panorama, the masks are mapped back onto the panorama, and the holes are
filled by inpainting (coarse fill at low resolution, refined at full size).
The bottom of the sphere (tripod / hand) is filled too.

  python scripts/remove_people.py IN.jpg OUT.jpg --model yolo11m-seg.pt [--mask mask.png] [--extra yaw,pitch,radius ...]

Needs ultralytics, opencv-python-headless, numpy.
"""

import argparse
import math

import cv2
import numpy as np
from ultralytics import YOLO

from blur_faces import view_maps
import blur_faces

blur_faces.VIEW = 960
blur_faces.FOV = 90.0


def person_mask(img, model, conf=0.25):
    h, w = img.shape[:2]
    mask = np.zeros((h, w), np.uint8)
    for pitch in (-45, -10, 25):
        for yaw in range(-180, 180, 45):
            mx, my, _, _ = view_maps(w, h, yaw, pitch)
            view = cv2.remap(img, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
            res = model.predict(view, classes=[0], conf=conf, verbose=False, imgsz=960, retina_masks=True)[0]
            if res.masks is None:
                continue
            m = (res.masks.data.cpu().numpy().max(axis=0) > 0.5)
            if m.shape != view.shape[:2]:
                m = cv2.resize(m.astype(np.uint8), (view.shape[1], view.shape[0])) > 0
            xs = mx[m].astype(int) % w
            ys = np.clip(my[m].astype(int), 0, h - 1)
            mask[ys, xs] = 255
    return mask


def fill(img, mask):
    h, w = img.shape[:2]
    # coarse fill at low resolution so large holes take the surrounding colours
    s = 4
    small = cv2.resize(img, (w // s, h // s), interpolation=cv2.INTER_AREA)
    msmall = cv2.resize(mask, (w // s, h // s), interpolation=cv2.INTER_NEAREST)
    coarse = cv2.inpaint(small, msmall, 12, cv2.INPAINT_TELEA)
    coarse = cv2.resize(coarse, (w, h), interpolation=cv2.INTER_CUBIC)
    out = img.copy()
    out[mask > 0] = coarse[mask > 0]
    # fine pass on the seam so the edge blends, plus a little grain
    edge = cv2.morphologyEx(mask, cv2.MORPH_GRADIENT, np.ones((9, 9), np.uint8))
    out = cv2.inpaint(out, edge, 5, cv2.INPAINT_TELEA)
    noise = np.random.default_rng(1).normal(0, 3, img.shape).astype(np.int16)
    grain = np.clip(out.astype(np.int16) + noise, 0, 255).astype(np.uint8)
    soft = cv2.GaussianBlur(mask, (31, 31), 0)[..., None] / 255.0
    return (grain * soft + out * (1 - soft)).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('out')
    ap.add_argument('--model', required=True)
    ap.add_argument('--mask')
    ap.add_argument('--nadir', type=float, default=-74, help='fill everything below this pitch')
    ap.add_argument('--extra', nargs='*', default=[], help='yaw,pitch,radius circles to remove as well')
    a = ap.parse_args()
    img = cv2.imread(a.src)
    h, w = img.shape[:2]
    mask = person_mask(img, YOLO(a.model))
    mask[int((0.5 - a.nadir / 180) * h):, :] = 255
    for e in a.extra:
        yaw, pitch, r = map(float, e.split(','))
        cx, cy = int((yaw / 360 + 0.5) * w), int((0.5 - pitch / 180) * h)
        rx = int(r / 360 * w / max(0.2, math.cos(math.radians(pitch))))
        cv2.ellipse(mask, (cx, cy), (rx, int(r / 180 * h)), 0, 0, 360, 255, -1)
        if cx - rx < 0 or cx + rx >= w:
            cv2.ellipse(mask, (cx + (w if cx < w / 2 else -w), cy), (rx, int(r / 180 * h)), 0, 0, 360, 255, -1)
    mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25)))
    if a.mask:
        cv2.imwrite(a.mask, mask)
    cv2.imwrite(a.out, fill(img, mask), [cv2.IMWRITE_JPEG_QUALITY, 90])
    print(f'{a.out}: removed {100 * (mask > 0).mean():.1f}% of the image')


if __name__ == '__main__':
    main()
