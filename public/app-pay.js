export function postForm({ action, fields }) {
  const f = document.createElement('form'); f.method = 'POST'; f.action = action;
  for (const [k, v] of fields) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.appendChild(i); }
  document.body.appendChild(f); f.submit();
}
