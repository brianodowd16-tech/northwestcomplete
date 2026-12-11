// "Fix layout" for a published tour: whoever can edit the page aims each walk
// arrow by looking at the doorway and tapping "Aim here". The fixed layout is
// saved to the page's shared database, so every visitor gets it at once.
// Enabled by "layoutFix": true in tour.json; needs the db (+ user) capability.

const DOC = (tourId) => `layout/${tourId}`;
const deg = (rad) => Math.round(((((rad * 180) / Math.PI + 180) % 360) + 360) % 360 - 180);

function apply(app, saved) {
  if (!saved?.nodes) return;
  for (const node of app.tour.nodes) {
    const links = saved.nodes[node.id];
    if (Array.isArray(links)) {
      node.links = links
        .filter((l) => app.nodesById.has(String(l?.nodeId)) && l.nodeId !== node.id)
        .map((l) => ({ nodeId: String(l.nodeId), ...(Number.isFinite(l.yaw) ? { yaw: Number(l.yaw) } : {}) }));
    }
  }
  if (saved.startNodeId && app.nodesById.has(saved.startNodeId)) app.tour.startNodeId = saved.startNodeId;
  if (Number.isFinite(saved.startView?.yaw)) app.tour.startView = { yaw: Number(saved.startView.yaw), pitch: Number(saved.startView.pitch) || 0 };
  app.refreshNodes();
}

export async function initLayoutFix(app, ui) {
  if (!app.tour.layoutFix || typeof window.claude?.use !== 'function') return;
  const db = await window.claude.use('db').catch(() => null);
  if (!db) return;
  const ref = db.doc(DOC(app.tourId));
  let saved = null;
  try {
    const snap = await ref.get();
    if (snap.exists) {
      saved = snap.data();
      apply(app, saved);
      // Open on the saved start view if the visitor is still on the first stop.
      if (app.vt.getCurrentNode()?.id === app.tour.startNodeId && app.tour.startView) {
        app.viewer.rotate({ yaw: `${app.tour.startView.yaw}deg`, pitch: `${app.tour.startView.pitch}deg` });
      }
    }
  } catch {
    // keep the built-in layout
  }

  const user = await window.claude.use('user').catch(() => null);
  const canEdit = (await user?.canEdit?.().catch(() => false)) ?? false;
  if (!canEdit) return;

  const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'fix-open glass', textContent: 'Fix layout' });
  const panel = Object.assign(document.createElement('aside'), { className: 'fix-panel', hidden: true });
  panel.setAttribute('aria-label', 'Fix the tour layout');
  document.body.append(btn, panel);
  btn.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    render();
  });

  const name = (id) => app.nodesById.get(id)?.name ?? id;
  const viewYaw = () => deg(app.viewer.getPosition().yaw);
  const viewPitch = () => deg(app.viewer.getPosition().pitch);
  let dirty = false;
  let note = '';

  function render() {
    if (panel.hidden) return;
    const node = app.currentNode();
    if (!node) return;
    const others = app.tour.nodes.filter((n) => n.id !== node.id && !(node.links ?? []).some((l) => l.nodeId === n.id));
    panel.innerHTML = `
      <div class="fix-head"><strong>Fix layout</strong><button type="button" data-act="close" aria-label="Close">✕</button></div>
      <p class="fix-help">Turn the view to face the doorway, then tap <b>Aim here</b>. Tap an arrow in the photo to walk to the next stop and repeat.</p>
      <p class="fix-stop">You are at <b>${app.esc(node.name)}</b></p>
      <ul class="fix-links">${(node.links ?? [])
        .map(
          (l, i) => `<li><span>→ ${app.esc(name(l.nodeId))}${Number.isFinite(l.yaw) ? '' : ' <em>(not aimed)</em>'}</span>
          <button type="button" data-act="aim" data-i="${i}">Aim here</button>
          <button type="button" data-act="go" data-i="${i}" aria-label="Go to ${app.esc(name(l.nodeId))}">Go</button>
          <button type="button" data-act="del" data-i="${i}" aria-label="Remove arrow">✕</button></li>`,
        )
        .join('')}</ul>
      ${others.length ? `<div class="fix-add"><select aria-label="Add an arrow to">${others.map((n) => `<option value="${app.esc(n.id)}">${app.esc(n.name)}</option>`).join('')}</select><button type="button" data-act="add">Add arrow here</button></div>` : ''}
      <button type="button" data-act="start" class="fix-wide">Start the tour here, facing this way</button>
      <button type="button" data-act="save" class="fix-wide fix-save"${dirty ? '' : ' disabled'}>${dirty ? 'Save for everyone' : 'Saved'}</button>
      <p class="fix-note" role="status">${app.esc(note)}</p>`;
  }

  function changed(msg) {
    dirty = true;
    note = msg;
    app.refreshNodes();
    render();
  }

  panel.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const node = app.currentNode();
    const links = (node.links ??= []);
    const link = links[Number(b.dataset.i)];
    switch (b.dataset.act) {
      case 'close':
        panel.hidden = true;
        break;
      case 'aim':
        link.yaw = viewYaw();
        changed(`Arrow to ${name(link.nodeId)} now points this way.`);
        break;
      case 'go':
        app.vt.setCurrentNode(link.nodeId);
        break;
      case 'del': {
        links.splice(Number(b.dataset.i), 1);
        const other = app.nodesById.get(link.nodeId);
        if (other) other.links = (other.links ?? []).filter((l) => l.nodeId !== node.id);
        changed(`Removed the link to ${name(link.nodeId)}.`);
        break;
      }
      case 'add': {
        const id = panel.querySelector('select').value;
        links.push({ nodeId: id, yaw: viewYaw() });
        const other = app.nodesById.get(id);
        if (other && !(other.links ?? []).some((l) => l.nodeId === node.id)) (other.links ??= []).push({ nodeId: node.id });
        changed(`Added an arrow to ${name(id)}. Go there and aim its way back.`);
        break;
      }
      case 'start':
        app.tour.startNodeId = node.id;
        app.tour.startView = { yaw: viewYaw(), pitch: viewPitch() };
        changed('The tour will now open here.');
        break;
      case 'save': {
        b.disabled = true;
        const data = {
          nodes: Object.fromEntries(app.tour.nodes.map((n) => [n.id, (n.links ?? []).map((l) => ({ nodeId: l.nodeId, ...(Number.isFinite(l.yaw) ? { yaw: l.yaw } : {}) }))])),
          startNodeId: app.tour.startNodeId,
          startView: app.tour.startView ?? null,
          savedAt: new Date().toISOString(),
        };
        try {
          await ref.set(data);
          dirty = false;
          note = 'Saved. Everyone opening the tour now sees this layout.';
        } catch (err) {
          note = `Could not save (${err?.code ?? 'error'}). Try again.`;
        }
        render();
        break;
      }
    }
  });

  app.onLayoutNode = render;
  ui?.toast?.('You can fix arrows with “Fix layout” (only editors see this).');
}
