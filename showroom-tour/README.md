# Showroom Tour

A Street View–style 360° walkthrough of a shop, built from 360° camera photos.
Visitors walk between panoramas, switch floors on a floor plan, and tap price
tags on products to see the name, price and description and add them to a cart.
The cart hands off to the shop's own checkout.

The pilot is **O'Dowds Carrick** (two floors: stoves, fireplaces, accessories),
in `public/tours/odowds/`. Its products come from the live WooCommerce shop (`npm run sync-catalog`),
but they are pinned in **placeholder panoramas** until the real 360 photos are added.

Built with [Photo Sphere Viewer](https://photo-sphere-viewer.js.org) (virtual
tour + markers plugins) and Vite. No backend.

## Run it

```bash
cd showroom-tour
npm install
npm run placeholders   # stand-in panoramas, plans, product images (skips existing files)
npm run dev            # http://localhost:5173
```

Useful URLs:

| URL | What it does |
| --- | --- |
| `/` | Tour from the start node |
| `/?node=g-stoves` | Open at a specific panorama (the URL updates as you walk, so links are shareable) |
| `/?node=g-fireplaces&sku=FP-MRB` | Open a product card directly, e.g. from a social post |
| `/?edit` | Editor: link panoramas, pin products, place nodes on the floor plan |
| `/?tour=other-shop` | Load another tour from `public/tours/other-shop/` |

## Pilot workflow

### 1. Capture (360 camera)

- Use a tripod or monopod at about 1.5 m. Hide behind a display or step out of the room for each shot.
- **Photos** give the best quality. Take one in each spot a customer would stand: entrance, each aisle or display,
  stair bottom, stair top, upstairs landing, each upstairs room. Around 15–25 spots covers a two-floor showroom.
- **Video** gives smooth Street View walking. Walk slowly (about 0.5 m/s) holding the camera above your head, with FlowState/direction lock on.
- In the camera's app, export photos as **equirectangular JPG** and videos as **360 MP4** (the raw `.insp`/`.insv` files are not stitched).
- Turn up the lights and avoid mixing daylight with spotlights, or the stoves look orange.

### 2. Import

```bash
npm run ingest -- --in captures/ground --floor ground --prefix g-
npm run ingest -- --in captures/first  --floor first  --prefix f-
npm run ingest -- --in captures/walk.mp4 --floor ground --every 2   # needs ffmpeg
```

Each capture is resized to 6144 px wide (`--width`), given a thumbnail, and added to `tour.json`.
Video frames come in already chained forward and back. Re-importing a file with `--force`
replaces the image but keeps its links and pins.

### 3. Floor plans

Replace `plans/ground.svg` and `plans/first.svg` with real plans. A phone photo of a sketch works.
Set each floor's `size` in `tour.json` to the image's pixel size.

#### Placeholder room layout (before capture)

Until the showroom is photographed, the pilot runs on a placeholder model of the real building, defined in feet in
`layouts/odowds.json`:

- **Floors:** each is 80 × 30 ft (80 ft along the front wall), with the entrance in the middle of the front wall,
  the reception desk on the left wall and the stairs on the right wall.
- **Stops:** where each 360° photo will be taken, as `at: [x, y]` in feet from the back-left corner.
- **Displays:** every product spot along the walls, as `wall` + `at` (feet along that wall) + `kind` (sets size and look).
  Displays with a `name` and `price` become placeholder products; the others point to real shop SKUs.

```bash
npm run layout-room                 # stops, links, placeholder products, and every pin's direction from each stop
npm run placeholders -- --force     # redraw panoramas and plans in true perspective to match
npm run preview-file                # rebuild the shareable preview
```

Placeholder products are labelled on their product card, can't be checked out on the live shop, and survive
`sync-catalog`. `npm run validate` reminds you while any are still pinned. Once real captures are in, pin real products
in the editor and stop running `layout-room`, because it rewrites the stops and pins.

### 4. Edit at `/?edit`

1. **Place on floor plan**: choose the floor tab, then click where the photo was taken.
2. **Heading**: nudge ±5° until the walk arrows line up with the doorways. Links without a fixed `yaw`
   are worked out from the floor plan positions, so after this step they point the right way.
3. **Links**: pick a panorama and press **Auto** (direction from the plan), or click in the view and press
   **Link here** (fixed direction, best for stairs). Add the return link from the other panorama.
4. **Products**: click on a product in the view, pick it from the list, and press **Pin product**.
   **⤳** moves an existing pin to where you last clicked.
5. **Download tour.json** and replace `public/tours/odowds/tour.json`. Drafts are kept in the browser until then.

Then run `npm run validate`. It reports broken links, unknown SKUs, one-way links and missing files.

### 5. Connect the shop (WooCommerce)

The pilot is set to hand the cart to the O'Dowds WooCommerce shop (`checkout.mode: "woocommerce"` in
`public/tours/odowds/products.json`). **Continue to cart** puts every item in the WooCommerce cart in one go
and opens the shop's cart page. Customers check out there as normal, with the shop's own delivery,
payment and VAT settings.

**a. Install the cart-link plugin on the WordPress site** (one time):

1. Zip `wordpress/showroom-tour-cart.php`, then upload it at *WordPress admin → Plugins → Add New → Upload Plugin*,
   or copy the file into `wp-content/plugins/`.
2. Activate **Showroom Tour Cart Link**.
3. Check it: open `https://odowdscarrick.com/?showroom_cart=PRODUCT_ID:1` with a real product ID
   (shown when you hover a product in *Products*). You should land on the cart with that product in it.

WooCommerce's built-in `?add-to-cart=` link only takes one product, which is why the plugin is needed. With it, the
link works whether the tour is on the shop's domain, on another host, or embedded in an iframe.

**b. Pull in the real catalogue:**

```bash
npm run sync-catalog -- --woocommerce https://odowdscarrick.com
```

This reads the public WooCommerce Store API (no keys needed) and writes real names, prices, sale prices, descriptions,
images, links, stock and WooCommerce product IDs into `products.json`. A variable product (e.g. a stove in black or grey)
becomes one entry per variation, so you can pin and sell each one. Pins point to products by SKU. The script lists
any pinned SKUs it didn't find, so you can re-pin them in the editor. Run it again whenever prices change, then rebuild.

Other `checkout.mode` options, for other shops:

| `checkout.mode` | What the cart button does |
| --- | --- |
| `woocommerce` | `store/?showroom_cart=id:qty,…` → WooCommerce cart page (needs the plugin) |
| `shopify` | `store/cart/variant:qty,…` → Shopify cart, already filled |
| `link` | Opens each product's page on the website |
| `enquiry` | Emails `checkout.email` the item list |
| `demo` | Shows a message only |

The tour's own cart empties once it is handed to WooCommerce or Shopify, so going back to the tour doesn't add the items twice.

### 6. Publish

```bash
npm run build      # outputs dist/
```

`dist/` is static. Upload it to any folder, e.g. `odowdscarrick.com/tour/`, or to Netlify, Cloudflare Pages or S3.
To show it inside an existing page:

```html
<iframe src="https://odowdscarrick.com/tour/" style="width:100%;height:80vh;border:0" allow="fullscreen; gyroscope; accelerometer"></iframe>
```

## Tours

Each tour is a folder under `public/tours/<id>/`, opened with `?tour=<id>` (default `odowds`). Every script takes
`--tour <id>`, e.g. `node scripts/build-preview.mjs --tour stonemarket`. A tour can set its accent colour in `tour.json`
as `"theme": { "accent": "#1f6b58" }`.

| Tour | Status |
| --- | --- |
| `odowds` | O'Dowds Carrick: 2 floors, 80 × 30 ft, live WooCommerce catalogue + placeholders |
| `stonemarket` | Stone Market Valletta: two side-by-side 3 × 5 m rooms, each with its own street door, joined by an archway (`layouts/stonemarket.json`). Starts at a real 360° shopfront photo (`s-outside`, a captured stop with 7 hand-placed pins); the two rooms are placeholders until photographed. Boho clothing and gift placeholder products. Logo top right, Northwest Complete credit bottom right. Checkout and `sync-catalog` point at the O'Dowds WooCommerce site until Stone Market has its own. |

Branding per tour (`tour.json`): `"branding": { "logo": "brand/logo.png", "logoAlt": "…", "credit": { "logo": "…", "name": "…", "url": "…" } }`
puts the logo in the top-right corner (in place of the name pill) and a credit badge bottom right.

Layouts can describe two side-by-side rooms with `"partition": { "x", "doorFrom", "doorTo", "doorHeightFt" }` (displays on it use
`wall: "partition-left"` / `"partition-right"`), and `"labels": false` leaves all painted labels out of panoramas and plans.
A stop with `"captured": true` is a real 360 photo: `make-placeholders` never overwrites it, displays are not auto-pinned on it,
and its pins come from the stop's own `pins` list (each can define a placeholder product with `name`, `price` and `kind`).
`heading` sets which plan direction the photo's centre faces. Floors can have several front `doors` and an `apronFt`
strip of street on the plan. Boho shop displays: `rack`, `bags`, `hanging`. Crystal shop displays: `shelf`, `cabinet`, `geode`, `bins`, `wallart`.

Stone displays available in layouts: `slab`, `tile`, `mosaic`, `worktop`, `vanity`, `limestone`, `paving`, `carving`
(each display can set its own `colour`). Floors can set `wallColour` and `floorColour`.

## Data format

`tour.json`:

```jsonc
{
  "startNodeId": "g-entrance",
  "floors": [{ "id": "ground", "name": "Ground floor", "plan": "plans/ground.svg", "size": [1000, 600] }],
  "nodes": [{
    "id": "g-stoves", "name": "Stove gallery", "floor": "ground",
    "plan": [480, 450],          // position on the floor plan image (px)
    "heading": 0,                // plan bearing the panorama centre faces (0 = up, clockwise)
    "panorama": "panos/g-stoves.jpg", "thumbnail": "thumbs/g-stoves.jpg",
    "links": [{ "nodeId": "g-entrance" }, { "nodeId": "f-landing", "yaw": 0 }],  // yaw optional
    "hotspots": [{ "sku": "STV-MF8", "yaw": 180, "pitch": -12 }]                 // degrees
  }]
}
```

`products.json` products: `sku`, `name`, `price`, `description`, `image`, `url`, `category`,
and optionally `compareAtPrice`, `inStock`, `shopifyVariantId`, `wooProductId`.

## Files

- `src/main.js`: viewer, floor plan, product card, cart drawer
- `src/editor.js`: `?edit` tools
- `src/cart.js`, `src/checkout.js`: cart state and shop handoff
- `src/tour-model.js`: link direction maths and validation (shared with the scripts)
- `scripts/`: `ingest`, `sync-catalog`, `validate-tour`, `make-placeholders`, `layout-room` (+ `room-geometry`, `room-render`), `build-preview`
- `layouts/odowds.json`: placeholder room layout in feet
- `wordpress/showroom-tour-cart.php`: WordPress plugin that takes the whole tour cart into WooCommerce

## Payments with myPOS (Stone Market)

Stone Market's checkout (`checkout.mode: "mypos"` in `public/tours/stonemarket/products.json`) is a short details step
in the tour (collect in store or delivery in Malta, name, email). The shopper then pays by card on myPOS's own secure
page; card details never touch this site. `server/app.mjs` prices the cart from `products.json` (prices sent by the
browser are ignored), signs the myPOS request, and records the order. It only marks the order paid when myPOS's signed
server-to-server notification arrives and the amount matches.

Going live:

1. In the myPOS account, create an online store and download its **configuration pack**: Store ID (SID), client
   number, key index, the store's private key, and myPOS's public certificate.
2. Host the built site with the server on any Node 20+ host with HTTPS (myPOS needs an https notification address
   with no port):
   ```bash
   npm ci && npm run build
   PUBLIC_URL=https://tour.stonemarket.mt MYPOS_SID=… MYPOS_WALLET=… MYPOS_KEY_INDEX=… \
   MYPOS_PRIVATE_KEY_FILE=/secrets/store.pem MYPOS_PUBLIC_CERT_FILE=/secrets/mypos.crt npm start
   ```
   Add `MYPOS_TEST=1` to use myPOS's test checkout first. Set `ORDER_WEBHOOK_URL` to get each paid order as JSON
   (e.g. into email or Slack via Zapier/Make). Orders are also saved in `data/orders/`.
3. Replace the placeholder names and prices in `layouts/stonemarket.json` (pins), run `npm run layout-room -- --tour
   stonemarket`, and remove `"placeholder"` products before going live. Placeholders are refused at checkout unless
   `ALLOW_PLACEHOLDERS=1`.

`npm test` runs the whole payment flow with throwaway keys.

## Photo pipeline

```bash
python scripts/blur_faces.py detect captures/<tour>/<stop>.jpg --model yunet.onnx --out faces/<tour>/<stop>.json --sheet sheet.jpg
#   review the sheet, set "keep": true for staff / not-a-face, add missed faces by hand
python scripts/blur_faces.py blur captures/<tour>/<stop>.jpg faces/<tour>/<stop>.json --out public/tours/<tour>/panos/<stop>.jpg
python scripts/product_photos.py --tour <tour>      # a product photo for every pin, cut from the (blurred) 360 photo
npm run layout-room -- --tour <tour> && npm run validate -- --tour <tour> && npm run preview-file -- --tour <tour>
```
Unblurred originals go in the git-ignored `captures/` folder and are never published. The face model is
`face_detection_yunet_2023mar.onnx` from OpenCV (https://huggingface.co/opencv/face_detection_yunet).

## Shopping assistant

Tours whose `products.json` has a `consultant` block open with a shopping
assistant. It greets the visitor and asks what they need (who it's for,
roughly what to spend), then recommends one to three products. Each
recommendation has **See it**, which walks the tour to the product and opens
it, and **Add**. Once something is in the bag, a **Checkout** chip appears.
Visitors can minimise it to look around and reopen it with the button at the
bottom left.

```json
"consultant": {
  "shopName": "Stone Market",
  "about": "an independent boho clothing, gift and home decor shop in Valletta, Malta",
  "endpoint": "/api/consult",
  "greeting": "Hi, welcome to Stone Market! …"
}
```

How it answers, in order:

1. **Live site with `ANTHROPIC_API_KEY` set:** `POST /api/consult` asks Claude.
   Claude sees only the catalogue and the conversation. It may only recommend
   real SKUs, and the server checks every reply before it is shown.
   Requests are limited to 20 a minute per visitor.
2. **Claude artifact preview:** it asks Claude through the viewer's own
   account, after the viewer agrees.
3. **Otherwise:** a built-in guided assistant (need, who it's for, budget,
   then ranked picks). It needs no key and has no running cost.

The assistant is never a dead end: if Claude is unavailable, the guided
assistant answers instead.
