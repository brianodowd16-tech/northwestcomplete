import { Viewer } from '@photo-sphere-viewer/core';
import { MarkersPlugin } from '@photo-sphere-viewer/markers-plugin';
import { VirtualTourPlugin } from '@photo-sphere-viewer/virtual-tour-plugin';
import { initLayoutFix } from './layout-fix.js';
import '@photo-sphere-viewer/core/index.css';
import '@photo-sphere-viewer/markers-plugin/index.css';
import '@photo-sphere-viewer/virtual-tour-plugin/index.css';
import './style.css';

import { createCart } from './cart.js';
import { checkout } from './checkout.js';
import { handleReturn, openDetails } from './pay-mypos.js';
import { initConsultant } from './consultant.js';
import { productLocations } from './consultant-brain.js';
import { indexNodes, indexProducts, linkYaw } from './tour-model.js';
import { initTrippy } from './trippy.js';

const params = new URLSearchParams(location.search);
// ?tour= picks a tour; a single-file preview names its own tour in window.__TOUR_ID__.
const requestedTour = params.get('tour') ?? window.__TOUR_ID__ ?? '';
const tourId = /^[\w-]+$/.test(requestedTour) ? requestedTour : 'odowds';
const editMode = params.has('edit');
const base = `${import.meta.env.BASE_URL}tours/${tourId}/`;

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const asset = (p) => (!p ? '' : /^((https?:)?\/\/|data:|blob:)/.test(p) ? p : base + p);

async function loadJson(file) {
  const res = await fetch(base + file, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${file} (${res.status})`);
  return res.json();
}

const [savedTour, catalog] = await Promise.all([loadJson('tour.json'), loadJson('products.json')]);

const app = {
  tour: savedTour,
  catalog,
  products: indexProducts(catalog),
  nodesById: indexNodes(savedTour),
  editMode,
  base,
  asset,
  esc,
};

if (editMode) {
  const { loadDraft } = await import('./editor.js');
  app.tour = loadDraft(tourId) ?? savedTour;
  app.nodesById = indexNodes(app.tour);
}

app.tourId = tourId;
const money = new Intl.NumberFormat(catalog.locale ?? 'en-IE', { style: 'currency', currency: catalog.currency ?? 'EUR' });
app.money = (n) => money.format(n);

// ---------- tour -> Photo Sphere Viewer nodes ----------

function floorName(id) {
  return app.tour.floors?.find((f) => f.id === id)?.name ?? '';
}

function hotspotMarker(node, h, i) {
  const p = app.products.get(h.sku);
  if (!p) return null;
  return {
    id: `hs:${node.id}:${i}`,
    position: { yaw: `${h.yaw}deg`, pitch: `${h.pitch}deg` },
    html: `<div class="hotspot${p.inStock === false ? ' is-out' : ''}"><span class="hs-dot"></span><span class="hs-tag">${esc(app.money(p.price))}</span></div>`,
    anchor: 'center center',
    tooltip: { content: `<strong>${esc(p.name)}</strong><br>${esc(app.money(p.price))}`, position: 'top center' },
    data: { sku: h.sku, nodeId: node.id, index: i },
  };
}

function nodeLinksAndMarkers(node) {
  return {
    links: (node.links ?? [])
      .map((l) => ({ l, yaw: linkYaw(node, l, app.nodesById) }))
      .filter(({ yaw }) => yaw !== null)
      .map(({ l, yaw }) => ({ nodeId: l.nodeId, position: { yaw: `${yaw}deg`, pitch: `${l.pitch ?? app.tour.arrowPitch ?? 0}deg` } })),
    markers: [
      ...(node.hotspots ?? []).map((h, i) => hotspotMarker(node, h, i)).filter(Boolean),
      // Posters / artwork hung in the scene; tap to see them full size.
      ...(node.posters ?? []).map((p, i) => ({
        id: `poster:${node.id}:${i}`,
        position: { yaw: `${p.yaw}deg`, pitch: `${p.pitch}deg` },
        html: `<div class="poster" style="width:${Number(p.width) || 120}px"><img src="${esc(asset(p.image))}" alt="${esc(p.title ?? '')}"></div>`,
        anchor: 'center center',
        tooltip: p.title ? { content: esc(p.title), position: 'top center' } : undefined,
        data: { poster: asset(p.image), title: p.title ?? '' },
      })),
    ],
  };
}

function toPsvNode(node) {
  return {
    id: node.id,
    name: node.name,
    caption: [floorName(node.floor), node.name].filter(Boolean).join(' · '),
    panorama: asset(node.panorama),
    thumbnail: asset(node.thumbnail) || undefined,
    sphereCorrection: node.sphereCorrection
      ? Object.fromEntries(Object.entries(node.sphereCorrection).map(([k, v]) => [k, `${v}deg`]))
      : undefined,
    ...nodeLinksAndMarkers(node),
    data: { floor: node.floor },
  };
}

// Re-applies links and hotspots after the editor changes the tour.
app.refreshNodes = () => {
  app.nodesById = indexNodes(app.tour);
  for (const node of app.tour.nodes) app.vt.updateNode({ id: node.id, ...nodeLinksAndMarkers(node) });
  renderPlan();
  renderRoomBar();
};

// ---------- viewer ----------

const requested = params.get('node');
const startNodeId = app.nodesById.has(requested) ? requested : app.tour.startNodeId;

try {
app.viewer = new Viewer({
  container: $('#viewer'),
  // A tour can open wide ("view": {"zoom": 0, "maxFov": 120}) to feel like standing in the room.
  defaultZoomLvl: app.tour.view?.zoom ?? 30,
  maxFov: app.tour.view?.maxFov ?? 90,
  // A tour can choose where the first photo opens (e.g. tilted up to the shop sign).
  defaultYaw: `${app.tour.startView?.yaw ?? 0}deg`,
  defaultPitch: `${app.tour.startView?.pitch ?? 0}deg`,
  touchmoveTwoFingers: false,
  mousewheelCtrlKey: false,
  navbar: false,
  loadingTxt: 'Loading showroom…',
  plugins: [
    MarkersPlugin,
    [
      VirtualTourPlugin,
      {
        positionMode: 'manual',
        renderMode: app.tour.arrows === 'logo' ? '2d' : '3d',
        // "arrows": "logo" walks with the tour's emblem and an arrow instead of plain chevrons.
        ...(app.tour.arrows === 'logo' && app.tour.branding?.emblem
          ? {
              arrowStyle: {
                element: (link) => {
                  const el = document.createElement('div');
                  el.className = 'logo-arrow';
                  el.innerHTML = `<img src="${esc(asset(app.tour.branding.emblem))}" alt=""><span class="logo-arrow-chev" aria-hidden="true"></span><span class="logo-arrow-name">${esc(app.nodesById.get(link.nodeId)?.name ?? '')}</span>`;
                  return el;
                },
                size: { width: 96, height: 132 },
              },
            }
          : {}),
        nodes: app.tour.nodes.map(toPsvNode),
        startNodeId,
        preload: true,
        transitionOptions: { showLoader: false, effect: 'fade', speed: app.tour.theme?.transition === 'glitch' ? 650 : 1200, rotation: true },
      },
    ],
  ],
});
} catch {
  // No WebGL (very old device or graphics disabled): say so instead of a blank screen.
  $('#viewer').innerHTML = `<div class="no-3d"><p>This 3D tour needs a browser with graphics acceleration turned on.</p><p>Try the latest Chrome, Safari or Edge.</p></div>`;
  throw new Error('3D viewer unavailable');
}
app.vt = app.viewer.getPlugin(VirtualTourPlugin);
app.markers = app.viewer.getPlugin(MarkersPlugin);
app.currentNode = () => app.nodesById.get(app.vt.getCurrentNode()?.id);

// Walking: an optional glitch effect during the move, and arrival facing the
// direction of travel (the way back is behind you) instead of the camera's own front.
const glitch = app.tour.theme?.transition === 'glitch' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
const moveTo = app.vt.setCurrentNode.bind(app.vt);
app.vt.setCurrentNode = async (id, ...rest) => {
  const from = app.vt.getCurrentNode()?.id;
  if (glitch) document.body.classList.add('glitching');
  try {
    const done = await moveTo(id, ...rest);
    const back = app.nodesById.get(id)?.links?.find((l) => l.nodeId === from);
    const face = app.nodesById.get(id)?.face;
    if (face) app.viewer.rotate({ yaw: `${face.yaw}deg`, pitch: `${face.pitch ?? 0}deg` });
    else if (from && from !== id && Number.isFinite(back?.yaw)) app.viewer.rotate({ yaw: `${back.yaw + 180}deg`, pitch: '0deg' });
    return done;
  } finally {
    setTimeout(() => document.body.classList.remove('glitching'), glitch ? 180 : 0);
  }
};

app.vt.addEventListener('node-changed', ({ node }) => {
  try {
    const url = new URL(location.href);
    url.searchParams.set('node', node.id);
    url.searchParams.delete('sku');
    history.replaceState(null, '', url);
  } catch {
    // sandboxed frames may refuse history updates
  }
  renderPlan();
  renderRoomBar();
  app.onNodeChanged?.(node.id);
  app.onLayoutNode?.();
  renderSteps();
});

// A stop can limit where you can look ("view": {"yaw", "span", "minPitch"}),
// e.g. to keep whoever held the camera out of sight.
let clamping = false;
function clampView() {
  const v = app.currentNode()?.view;
  if (!v || clamping) return;
  const pos = app.viewer.getPosition();
  const D = 180 / Math.PI;
  const hf = app.viewer.state.hFov ?? 90;
  const vf = app.viewer.state.vFov ?? 60;
  let yaw = pos.yaw * D;
  let pitch = pos.pitch * D;
  pitch = pitch > 180 ? pitch - 360 : pitch;
  const half = Math.max(0, v.span / 2 - hf / 2);
  const off = ((((yaw - v.yaw) % 360) + 540) % 360) - 180;
  let ny = yaw;
  if (Math.abs(off) > half) ny = v.yaw + Math.sign(off) * half;
  const minP = Number.isFinite(v.minPitch) ? Math.min(v.minPitch + vf / 2, 0) : -90;
  // "pitch" fixes the tilt too, for a stop that should not pan at all.
  const np = Number.isFinite(v.pitch) ? v.pitch : Math.max(pitch, minP);
  // "maxHFov" keeps the view narrow enough on any screen shape.
  if (Number.isFinite(v.maxHFov) && hf > v.maxHFov + 0.5) {
    const aspect = app.viewer.state.aspect || innerWidth / innerHeight;
    const vWant = (2 * Math.atan(Math.tan((v.maxHFov * Math.PI) / 360) / aspect) * 180) / Math.PI;
    const maxFov = app.tour.view?.maxFov ?? 90;
    const level = Math.max(0, Math.min(100, ((maxFov - vWant) / (maxFov - 30)) * 100));
    clamping = true;
    app.viewer.zoom(level);
    clamping = false;
  }
  if (ny !== yaw || np !== pitch) {
    clamping = true;
    app.viewer.rotate({ yaw: `${ny}deg`, pitch: `${np}deg` });
    clamping = false;
  }
}
app.viewer.addEventListener('position-updated', clampView);
app.viewer.addEventListener('zoom-updated', clampView);
// A stop with "span": 0 is a fixed shot: no dragging at all.
function applyPanLock() {
  const v = app.currentNode()?.view;
  try {
    app.viewer.setOption('mousemove', !(v && v.span === 0));
    app.viewer.setOption('mousewheel', !(v && v.span === 0));
  } catch {
    // older viewer: clampView still holds the shot
  }
}
app.vt.addEventListener('node-changed', () => {
  applyPanLock();
  setTimeout(clampView, 0);
});
app.viewer.addEventListener('ready', () => {
  const face = app.currentNode()?.face;
  if (face) app.viewer.rotate({ yaw: `${face.yaw}deg`, pitch: `${face.pitch ?? 0}deg` });
  applyPanLock();
  clampView();
}, { once: true });

app.markers.addEventListener('select-marker', ({ marker }) => {
  if (marker.data?.poster) openPoster(marker.data.poster, marker.data.title);
  if (marker.data?.sku) openProduct(marker.data.sku);
});

// ---------- brand effects ----------
// "fx": {"wave": img, "flash": img, "lineup": img} adds a drifting light overlay,
// an image flash in the glitch transition, and a Line-up button.
const fx = app.tour.fx ?? {};
if (fx.wave) {
  document.body.classList.add('has-fx');
  document.documentElement.style.setProperty('--fx-wave', `url("${new URL(asset(fx.wave), location.href).href}")`);
}
if (fx.flash) document.documentElement.style.setProperty('--fx-flash', `url("${new URL(asset(fx.flash), location.href).href}")`);
function openPoster(src, title) {
  const box = $('#lightbox');
  $('#lightboxImg').src = src;
  $('#lightboxImg').alt = title ?? '';
  box.hidden = false;
  $('#lightboxClose').focus();
}
$('#lightbox').addEventListener('click', (e) => {
  if (e.target.id === 'lightbox' || e.target.closest('#lightboxClose')) $('#lightbox').hidden = true;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $('#lightbox').hidden = true;
});
// Ticket sales: "branding": {"tickets": {"url": "https://…", "label": "Get tickets"}}.
const tickets = app.tour.branding?.tickets;
if (tickets?.url?.startsWith('https://')) {
  $('#ticketsBtn').href = tickets.url;
  $('#ticketsBtn').textContent = tickets.label ?? 'Get tickets';
  $('#ticketsBtn').hidden = false;
}
if (fx.lineup) {
  $('#lineupBtn').hidden = false;
  $('#lineupBtn').addEventListener('click', () => openPoster(asset(fx.lineup), 'Line-up'));
}
if (app.tour.branding?.emblem) {
  $('#stepNext').innerHTML = `<img src="${esc(asset(app.tour.branding.emblem))}" alt=""><span>Next</span><b aria-hidden="true">›</b>`;
  $('#stepNext').classList.add('step-logo');
}

// ---------- step-by-step navigation ----------
// "nav": "steps" in tour.json adds a simple Back / Next bar that walks the stops
// in tour order, with the stop name opening a list to jump anywhere.
const steps = $('#steps');
function renderSteps() {
  if (app.tour.nav !== 'steps' || !app.vt) return;
  const nodes = app.tour.nodes;
  const i = nodes.findIndex((n) => n.id === app.vt.getCurrentNode()?.id);
  steps.hidden = false;
  $('#stepPrev').disabled = i <= 0;
  // Last stop: Next becomes the ticket call-to-action when the tour sells tickets.
  const tix = app.tour.branding?.tickets?.url?.startsWith('https://') ? app.tour.branding.tickets.url : '';
  const atEnd = i >= nodes.length - 1;
  $('#stepNext').disabled = atEnd && !tix;
  $('#stepNext').classList.toggle('step-tickets', atEnd && !!tix);
  $('#stepNext').setAttribute('aria-label', atEnd && tix ? 'Get tickets' : 'Next stop');
  const label = $('#stepNext span');
  if (label) label.textContent = atEnd && tix ? 'Tickets' : 'Next';
  $('#stepName').textContent = nodes[i]?.name ?? '';
  $('#stepCount').textContent = `${i + 1} / ${nodes.length}`;
  $('#stepList').innerHTML = nodes
    .map((n, k) => `<li><button type="button" data-node="${esc(n.id)}"${k === i ? ' aria-current="true"' : ''}><span>${k + 1}</span>${esc(n.name)}</button></li>`)
    .join('');
}
const stepBy = (d) => {
  const nodes = app.tour.nodes;
  const i = nodes.findIndex((n) => n.id === app.vt.getCurrentNode()?.id);
  const next = nodes[i + d];
  if (next) app.vt.setCurrentNode(next.id);
  else if (d > 0 && app.tour.branding?.tickets?.url?.startsWith('https://')) open(app.tour.branding.tickets.url, '_blank', 'noopener');
};
$('#stepPrev').addEventListener('click', () => stepBy(-1));
$('#stepNext').addEventListener('click', () => stepBy(1));
$('#stepWhere').addEventListener('click', () => {
  const list = $('#stepList');
  list.hidden = !list.hidden;
  $('#stepWhere').setAttribute('aria-expanded', String(!list.hidden));
});
$('#stepList').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-node]');
  if (!b) return;
  $('#stepList').hidden = true;
  $('#stepWhere').setAttribute('aria-expanded', 'false');
  app.vt.setCurrentNode(b.dataset.node);
});

// ---------- floor plan ----------

let shownFloor = null;

function renderPlan() {
  const current = app.currentNode();
  const floors = app.tour.floors ?? [];
  if (!floors.length) return;
  if (current?.floor && current.floor !== app.lastFloor) {
    shownFloor = current.floor;
    app.lastFloor = current.floor;
  }
  shownFloor ??= floors[0].id;
  const floor = floors.find((f) => f.id === shownFloor) ?? floors[0];
  const [w, h] = floor.size ?? [1000, 600];

  // Floor tabs only when there is more than one floor.
  $('#planTabs').innerHTML = floors.length < 2 ? '' : floors
    .map((f) => `<button type="button" data-floor="${esc(f.id)}" aria-pressed="${f.id === floor.id}">${esc(f.name)}</button>`)
    .join('');

  const dots = app.tour.nodes
    .filter((n) => n.floor === floor.id && n.plan)
    .map((n) => {
      const here = n.id === current?.id;
      const facing = here ? (n.heading ?? 0) + app.viewer.getPosition().yaw * (180 / Math.PI) : 0;
      return `<button type="button" class="plan-dot${here ? ' is-here' : ''}" data-node="${esc(n.id)}"
        style="left:${(n.plan[0] / w) * 100}%;top:${(n.plan[1] / h) * 100}%" title="${esc(n.name)}">
        ${here ? `<span class="plan-cone" style="transform:rotate(${facing}deg)"></span>` : ''}</button>`;
    })
    .join('');

  $('#planMap').style.aspectRatio = `${w} / ${h}`;
  $('#planMap').innerHTML = `<img src="${esc(asset(floor.plan))}" alt="${esc(floor.name)} plan" draggable="false">${dots}`;
}

$('#planTabs').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-floor]');
  if (!btn) return;
  shownFloor = btn.dataset.floor;
  renderPlan();
});

$('#planMap').addEventListener('click', (e) => {
  const dot = e.target.closest('[data-node]');
  if (dot) {
    app.vt.setCurrentNode(dot.dataset.node);
    return;
  }
  if (app.editMode && app.onPlanClick) {
    const floor = app.tour.floors.find((f) => f.id === shownFloor);
    const rect = $('#planMap').getBoundingClientRect();
    const [w, h] = floor.size ?? [1000, 600];
    app.onPlanClick(floor.id, [Math.round(((e.clientX - rect.left) / rect.width) * w), Math.round(((e.clientY - rect.top) / rect.height) * h)]);
  }
});

$('#planToggle').addEventListener('click', () => {
  const plan = $('#plan');
  plan.classList.toggle('is-collapsed');
  $('#planToggle').setAttribute('aria-expanded', String(!plan.classList.contains('is-collapsed')));
});

let coneFrame = 0;
app.viewer.addEventListener('position-updated', () => {
  cancelAnimationFrame(coneFrame);
  coneFrame = requestAnimationFrame(() => {
    const cone = $('.plan-cone');
    const node = app.currentNode();
    if (cone && node) cone.style.transform = `rotate(${(node.heading ?? 0) + app.viewer.getPosition().yaw * (180 / Math.PI)}deg)`;
  });
});

// ---------- products in this room ----------

function roomProducts() {
  const node = app.currentNode();
  return (node?.hotspots ?? []).map((h) => ({ h, p: app.products.get(h.sku) })).filter(({ p }) => p);
}

function renderRoomBar() {
  const node = app.currentNode();
  const items = roomProducts();
  $('#roomName').textContent = node?.name ?? '';
  $('#roomProducts').textContent = `${items.length} product${items.length === 1 ? '' : 's'}`;
  $('#roomProducts').hidden = !items.length;
  $('#roomProducts').disabled = !items.length;
}

$('#roomProducts').addEventListener('click', () => {
  const items = roomProducts();
  openDrawer(
    'In this room',
    `<ul class="room-list">${items
      .map(
        ({ h, p }) => `<li><button type="button" class="room-item" data-sku="${esc(p.sku)}" data-yaw="${h.yaw}" data-pitch="${h.pitch}">
          <img src="${esc(asset(p.image))}" alt="" loading="lazy"><span><strong>${esc(p.name)}</strong><small>${esc(p.category ?? '')}</small></span>
          <span class="price">${esc(app.money(p.price))}</span></button></li>`,
      )
      .join('')}</ul>`,
  );
});

$('#drawerBody').addEventListener('click', (e) => {
  const item = e.target.closest('.room-item');
  if (!item) return;
  app.viewer.animate({ yaw: `${item.dataset.yaw}deg`, pitch: `${item.dataset.pitch}deg`, speed: '6rpm' });
  openProduct(item.dataset.sku);
});

// ---------- drawer: product card + cart ----------

function openDrawer(title, html) {
  $('#drawerTitle').textContent = title;
  $('#drawerBody').innerHTML = html;
  $('#toast').hidden = true;
  $('#drawer').hidden = false;
  $('#drawer').dataset.view = title;
  updateCheckoutBar();
  $('#drawerClose').focus({ preventScroll: true });
}

function closeDrawer() {
  $('#drawer').hidden = true;
  updateCheckoutBar();
}
$('#drawerClose').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeDrawer());

function openProduct(sku) {
  const p = app.products.get(sku);
  if (!p) return;
  const out = p.inStock === false;
  openDrawer(
    p.category ?? '',
    `<article class="product" data-sku="${esc(p.sku)}">
      ${p.image ? `<img class="product-img" src="${esc(asset(p.image))}" alt="${esc(p.name)}" onerror="this.remove()">` : ''}
      <h2>${esc(p.name)}</h2>
      <p class="product-price">${p.compareAtPrice ? `<s>${esc(app.money(p.compareAtPrice))}</s> ` : ''}${esc(app.money(p.price))}</p>
      ${p.description ? `<p class="product-desc">${esc(p.description)}</p>` : ''}
      <button type="button" class="btn-primary wide add-btn" data-add ${out ? 'disabled' : ''}>${out ? 'Out of stock' : 'Add to cart'}</button>
      ${p.url ? `<a class="product-link" href="${esc(p.url)}" target="_blank" rel="noopener">More details ↗</a>` : ''}
    </article>`,
  );
}
app.openProduct = openProduct;

// Walk to where a product is in the tour, turn to it, and open its card.
const locations = productLocations(app.tour);
app.goToProduct = async (sku) => {
  const loc = locations.get(sku);
  try {
    if (loc && app.vt.getCurrentNode()?.id !== loc.nodeId) await app.vt.setCurrentNode(loc.nodeId);
    if (loc) app.viewer.animate({ yaw: `${loc.yaw}deg`, pitch: `${loc.pitch}deg`, zoom: 40, speed: '10rpm' });
  } catch {
    // still show the product
  }
  openProduct(sku);
};

$('#drawerBody').addEventListener('click', (e) => {
  const product = e.target.closest('.product');
  if (!product || !e.target.closest('[data-add]')) return;
  const p = app.products.get(product.dataset.sku);
  const added = app.cart.add(p.sku, 1);
  closeDrawer();
  if (added) toast(`${p.name} added`, { action: 'Checkout', onAction: openCart });
  else toast(`Only ${p.maxQty} available, and it's already in your cart`, { action: 'View cart', onAction: openCart });
});

function openCart() {
  const lines = app.cart.lines();
  openDrawer(
    'Your cart',
    lines.length
      ? `<ul class="cart-lines">${lines
          .map(
            (l) => `<li data-sku="${esc(l.sku)}">
            <img src="${esc(asset(l.product.image))}" alt="" loading="lazy">
            <div><strong>${esc(l.product.name)}</strong><small>${esc(app.money(l.product.price))} each</small>
              <div class="qty small"><button type="button" data-cart-step="-1" aria-label="Decrease">−</button><span>${l.qty}</span><button type="button" data-cart-step="1" aria-label="Increase">+</button></div></div>
            <span class="price">${esc(app.money(l.product.price * l.qty))}</span></li>`,
          )
          .join('')}</ul>
        <div class="cart-total"><span>Total</span><strong>${esc(app.money(app.cart.total()))}</strong></div>
        <button type="button" class="btn-primary wide" data-checkout>${['shopify', 'woocommerce'].includes(app.catalog.checkout?.mode) ? 'Continue to cart' : 'Checkout'}</button>`
      : '<p class="empty">Your cart is empty. Tap any price in the shop to add it.</p>',
  );
}

$('#drawerBody').addEventListener('click', (e) => {
  const step = e.target.closest('[data-cart-step]');
  if (step) {
    const sku = step.closest('[data-sku]').dataset.sku;
    const line = app.cart.lines().find((l) => l.sku === sku);
    app.cart.setQty(sku, (line?.qty ?? 0) + Number(step.dataset.cartStep));
    openCart();
  }
  if (e.target.closest('[data-checkout]')) {
    if (app.catalog.checkout?.mode === 'mypos') openDetails(app, ui);
    else checkout(app.cart, app.catalog, { showMessage: (m) => toast(m) });
  }
  if (e.target.closest('[data-continue]')) closeDrawer();
});

$('#cartBtn').addEventListener('click', openCart);

// ---------- toast ----------

let toastTimer;
function toast(message, { action, onAction } = {}) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  el.hidden = false;
  el.querySelector('button')?.addEventListener('click', () => {
    el.hidden = true;
    onAction?.();
  });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 5000);
}
app.toast = toast;

// ---------- boot ----------

$('#brandName').textContent = app.tour.name;
// A big event wordmark: "branding": {"title": "EUPHORIA", "subtitle": "…"}.
if (app.tour.branding?.title) {
  const t = Object.assign(document.createElement('strong'), { className: 'brand-title', textContent: app.tour.branding.title });
  const sub = Object.assign(document.createElement('small'), { className: 'brand-sub', textContent: app.tour.branding.subtitle ?? '' });
  const emblem = app.tour.branding.emblem
    ? Object.assign(document.createElement('img'), { className: 'brand-emblem', src: asset(app.tour.branding.emblem), alt: '' })
    : null;
  $('#brandName').replaceChildren(t, sub);
  if (emblem) $('#brand').prepend(emblem);
  document.body.classList.add('big-brand');
  // Optional display font (Google Fonts stylesheet), e.g. the event's serif.
  if (app.tour.branding.fontCss?.startsWith('https://fonts.googleapis.com/')) {
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: app.tour.branding.fontCss }));
    document.documentElement.style.setProperty('--brand-font', app.tour.branding.font ?? 'serif');
  }
}
const branding = app.tour.branding ?? {};
if (branding.logo) {
  $('#logo').src = asset(branding.logo);
  $('#logo').alt = branding.logoAlt ?? app.tour.name;
  $('#logo').hidden = false;
  $('#brand').hidden = true;
}
// Optional social tag, e.g. { "label": "@euphoria.mlt", "url": "https://www.instagram.com/euphoria.mlt/" }
if (branding.social?.url?.startsWith('https://')) {
  $('#social').href = branding.social.url;
  $('#socialName').textContent = branding.social.label ?? '';
  $('#social').setAttribute('aria-label', `${branding.social.label ?? ''} on Instagram`);
  $('#social').hidden = false;
}
if (branding.credit) {
  $('#credit').href = branding.credit.url ?? '#';
  $('#creditLogo').src = asset(branding.credit.logo);
  $('#creditName').textContent = branding.credit.name ?? '';
  $('#credit').setAttribute('aria-label', `Built by ${branding.credit.name ?? ''}`);
  $('#credit').hidden = false;
}
if (app.tour.theme?.accent) document.documentElement.style.setProperty('--accent', app.tour.theme.accent);
document.title = app.tour.name;

app.cart = createCart(tourId, app.products);
// Tours with nothing for sale (e.g. an event venue) drop the shop controls,
// and tours without a floor plan drop the map button.
if (!app.products.size) {
  $('#cartBtn').hidden = true;
  $('#hint').textContent = app.tour.arrows === 'logo' ? 'Tap the Euphoria emblem or Next to walk through' : 'Drag to look around · Tap the arrows to walk through';
}
if (!(app.tour.floors ?? []).length) $('#plan').hidden = true;
if (!branding.logo) document.body.classList.add('no-logo');
const ui = { openDrawer, closeDrawer, toast, openCart, refreshBars: () => updateCheckoutBar() };

// A persistent checkout bar once something is in the cart.
function updateCheckoutBar() {
  const n = app.cart?.count() ?? 0;
  const bar = $('#checkoutBar');
  // The assistant offers its own Checkout button while it is open.
  bar.hidden = !n || !$('#drawer').hidden || document.body.classList.contains('consulting');
  if (n) $('#checkoutBarLabel').textContent = `Checkout · ${app.money(app.cart.total())}`;
  $('#checkoutBarCount').textContent = n;
}
$('#checkoutBar').addEventListener('click', openCart);

const updateCount = () => {
  $('#cartCount').textContent = app.cart.count();
  $('#cartCount').hidden = !app.cart.count();
  $('#cartBtn').setAttribute('aria-label', `Cart, ${app.cart.count()} items`);
  updateCheckoutBar();
};
app.cart.subscribe(updateCount);
updateCount();

// One quiet hint for first-time visitors; gone at the first touch.
const hint = $('#hint');
let hinted = false;
try {
  hinted = localStorage.getItem('showroom-hint') === '1';
} catch {
  // show it
}
// The assistant replaces the first-visit hint where a tour has one.
if (app.catalog.consultant) hinted = true;
if (!hinted) {
  hint.hidden = false;
  const dismiss = () => {
    hint.classList.add('is-gone');
    setTimeout(() => (hint.hidden = true), 400);
    try {
      localStorage.setItem('showroom-hint', '1');
    } catch {
      // fine
    }
  };
  setTimeout(dismiss, 6000);
  $('#viewer').addEventListener('pointerdown', dismiss, { once: true });
}

// The floor plan starts folded into a small map button.
if (!editMode) {
  $('#plan').classList.add('is-collapsed');
  $('#planToggle').setAttribute('aria-expanded', 'false');
}

renderPlan();
renderRoomBar();
if (app.products.has(params.get('sku'))) openProduct(params.get('sku'));
if (app.catalog.consultant && !editMode && !params.get('payment')) initConsultant(app, ui);
handleReturn(app, ui);
renderSteps();
initLayoutFix(app, ui);
initTrippy(app);

if (editMode) {
  const { initEditor } = await import('./editor.js');
  initEditor(app, tourId);
}
