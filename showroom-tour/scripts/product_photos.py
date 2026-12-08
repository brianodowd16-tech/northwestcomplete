#!/usr/bin/env python3
"""Cut a product photo for every pin on a captured (real) stop.

For each pin in layouts/<tour>.json on a stop with "captured": true, renders
an undistorted square view of the panorama centred on the pin and saves it as
public/tours/<tour>/products/<sku>.jpg. Uses the published (face-blurred)
panoramas. Field of view comes from the pin's "photoFov", else its kind; "photoYaw" and
"photoPitch" re-centre the photo without moving the pin.

  python scripts/product_photos.py --tour stonemarket

Needs opencv-python-headless and numpy.
"""

import argparse
import json
import os
import sys

import cv2

sys.path.insert(0, os.path.dirname(__file__))
import blur_faces as bf  # noqa: E402  (reuses the perspective view maths)

FOV_BY_KIND = {"rack": 40, "hanging": 30, "bags": 30, "shelf": 24, "cabinet": 22, "bins": 26}
SIZE = 720


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tour", default="stonemarket")
    a = ap.parse_args()
    root = os.path.join("public", "tours", a.tour)
    layout = json.load(open(os.path.join("layouts", f"{a.tour}.json")))
    tour = json.load(open(os.path.join(root, "tour.json")))
    panos = {n["id"]: n["panorama"] for n in tour["nodes"]}
    os.makedirs(os.path.join(root, "products"), exist_ok=True)

    made = 0
    for stop in layout["stops"]:
        if not stop.get("captured"):
            continue
        img = cv2.imread(os.path.join(root, panos[stop["id"]]), cv2.IMREAD_COLOR)
        h, w = img.shape[:2]
        for pin in stop.get("pins", []):
            bf.FOV = pin.get("photoFov", FOV_BY_KIND.get(pin.get("kind"), 28))
            bf.VIEW = SIZE
            mx, my, _, _ = bf.view_maps(w, h, pin.get("photoYaw", pin["yaw"]), pin.get("photoPitch", pin["pitch"]))
            view = cv2.remap(img, mx, my, cv2.INTER_CUBIC, borderMode=cv2.BORDER_WRAP)
            cv2.imwrite(os.path.join(root, "products", f"{pin['sku']}.jpg"), view, [cv2.IMWRITE_JPEG_QUALITY, 84])
            made += 1
    print(f"{made} product photo(s) -> {root}/products/")


if __name__ == "__main__":
    main()
