/**
 * app.js: a small site with every kind of control the recorder supports. The
 * server accepts "Finish" only when every control was used correctly, so a
 * script that skips or misuses a step cannot pass.
 */
import http from 'node:http';

const page = (title, body, script = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:16px sans-serif;margin:24px;max-width:900px}section{margin:14px 0}.menu ul{display:none}.menu:hover ul{display:block}
.box{display:inline-block;border:1px solid #555;padding:16px;margin-right:24px}td{padding:4px 12px}.sr{position:absolute;opacity:0;width:1px;height:1px}</style></head>
<body><h1>${title}</h1>${body}<script>${script}</script></body></html>`;

const login = (broken) => page('Sign in', `
<form id="f"><p><label>Email <input name="email" type="email"></label></p>
<p><label>Password <input name="password" type="password"></label></p>
<p><label><input type="checkbox" name="remember"> Remember me</label></p>
<button${broken === 'login' ? ' disabled' : ''}>Sign in</button> <button type="button">Cancel</button></form><p id="error"></p>`, `
f.onsubmit = async (e) => { e.preventDefault();
  const r = await fetch('/api/login', { method: 'POST', body: JSON.stringify({ email: f.email.value, password: f.password.value, remember: f.remember.checked }) });
  if (r.ok) location.href = '/dashboard?session=' + Math.random().toString(36).slice(2); else error.textContent = 'Wrong email or password'; };`);

const dashboard = (broken) => page('Dashboard', `
<section><label>Plan <select name="plan"><option value="">Choose</option><option value="free">Free</option><option value="pro">Pro</option></select></label>
<label>Teams <select name="teams" multiple size="3"><option value="qa">QA</option><option value="dev">Dev</option><option value="ops">Ops</option></select></label></section>
<section><label><input type="radio" name="size" value="s"> Small</label> <label><input type="radio" name="size" value="l"> Large</label>
<label><input type="checkbox" class="sr" name="styled"><span>Styled option</span></label>
<input type="checkbox" name="clear" aria-label="Transparent option" style="opacity:0;width:32px;height:32px"></section>
<section><label>Notes <textarea name="notes" rows="3"></textarea></label> <label>Date <input type="date" name="date"></label>
<label>Volume <input type="range" name="volume" min="0" max="10" value="5"></label></section>
<section><label>Search <input name="search" placeholder="Search items"></label> <span id="found"></span></section>
<section id="colour"><div class="pick"><div>Choose colour</div></div></section>
<section><label>Attachment <input type="file" name="file"></label></section>
<section><button aria-label="Favourite" id="fav-${Date.now()}"><svg width="24" height="24"><path d="M2 2h20v20H2z"/></svg></button></section>
<table>${['Alpha', 'Beta', 'Gamma'].map(name => `<tr><td>${name}</td><td><button onclick="set('edit','${name}')">Edit</button></td></tr>`).join('')}</table>
<section class="menu"><span>Account</span><ul><li><a href="#" onclick="set('menu',true);return false">Profile</a></li></ul></section>
<section><div class="box" draggable="true" id="card">Card</div><div class="box" id="zone">Drop here</div></section>
<section><iframe src="/frame" title="Widget" width="300" height="80"></iframe> <fancy-box></fancy-box></section>
<section><button id="dbl">Double</button> <button id="ctx">Context</button> <button id="ask">Delete item</button> <button id="rename">Rename</button></section>
<section><a href="/details/48213" target="_blank">Open details</a></section>
<section><button id="finish"${broken === 'finish' ? ' style="display:none"' : ''}>Finish</button> <button data-testid="archive" disabled>Archive</button> <p id="result"></p></section>`, `
const state = {}; const $ = (s) => document.querySelector(s);
function set(key, value) { state[key] = value; }
document.querySelectorAll('select,input,textarea').forEach(el => el.addEventListener(el.name === 'notes' || el.name === 'search' ? 'input' : 'change', () => set(el.name,
  el.multiple && el.tagName === 'SELECT' ? [...el.selectedOptions].map(o => o.value).join() : el.type === 'checkbox' ? el.checked : el.type === 'file' ? el.files[0]?.name : el.value)));
$('[name=search]').addEventListener('keydown', e => { if (e.key === 'Enter') { set('searched', e.target.value); found.textContent = 'Results for ' + e.target.value; } });
$('[aria-label=Favourite]').onclick = () => set('favourite', true);
card.ondragstart = e => e.dataTransfer.setData('text/plain', 'card'); zone.ondragover = e => e.preventDefault();
zone.ondrop = e => { e.preventDefault(); set('drop', e.dataTransfer.getData('text/plain')); zone.textContent = 'Dropped'; };
const pick = $('.pick'); // like many menu libraries: redraws and reacts when pressed, not when clicked
pick.onmousedown = () => { pick.classList.add('pick--focus'); pick.innerHTML = '<div>Choose colour</div>';
  if ($('[role=listbox]')) return;
  colour.insertAdjacentHTML('beforeend', '<div role="listbox"><div role="option"><span>Red</span></div><div role="option"><span>Green</span></div></div>');
  $('[role=listbox]').onmousedown = e => { set('colour', e.target.textContent); $('[role=listbox]').remove(); }; };
addEventListener('message', e => { if (e.data?.widget) set('widget', true); if (e.data?.details) set('details', true); });
customElements.define('fancy-box', class extends HTMLElement { connectedCallback() { const r = this.attachShadow({ mode: 'open' }); r.innerHTML = '<button>Shadow action</button>'; r.querySelector('button').onclick = () => set('shadow', true); } });
$('#dbl').ondblclick = () => set('dbl', true); $('#ctx').oncontextmenu = e => { e.preventDefault(); set('ctx', true); };
$('#ask').onclick = () => set('confirmed', confirm('Delete this item?')); $('#rename').onclick = () => set('renamed', prompt('New name?', 'old'));
finish.onclick = async () => { const r = await fetch('/api/finish', { method: 'POST', body: JSON.stringify(state) }); result.textContent = r.ok ? 'Everything saved' : await r.text(); };`);

export const NOTES = 'It\'s "quoted" \\ back\\slash ${x} `tick` {enter} <b>é 你好</b>';

/** What the server must receive; anything else is refused. */
const EXPECTED = {
  plan: 'pro', teams: 'qa,ops', size: 'l', styled: true, clear: true, notes: NOTES, date: '2026-03-09', search: 'red shoes', searched: 'red shoes', file: 'report.txt',
  favourite: true, colour: 'Green', edit: 'Beta', menu: true, drop: 'card', widget: true, shadow: true, dbl: true, ctx: true, confirmed: true, renamed: 'New "name"', volume: '7'
};

const readBody = async (request) => { let text = ''; for await (const chunk of request) text += chunk; return JSON.parse(text || '{}'); };

/** @param {() => string} getBroken name of the part that is broken right now, or '' */
export function startApp(getBroken = () => '', port = 0) {
  const server = http.createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    const send = (status, body, type = 'text/html') => { response.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` }); response.end(body); };
    if (pathname === '/api/login') {
      const { email, password, remember } = await readBody(request);
      return send(email === 'ana@example.com' && password === 's3cret!"\'' && remember ? 200 : 401, '{}', 'application/json');
    }
    if (pathname === '/api/finish') {
      const state = await readBody(request);
      const wrong = Object.keys(EXPECTED).filter(key => state[key] !== EXPECTED[key]);
      return send(wrong.length ? 422 : 200, wrong.map(key => `${key}: ${JSON.stringify(state[key])}`).join('; ') || 'ok', 'text/plain');
    }
    if (pathname === '/') return send(200, login(getBroken()));
    if (pathname === '/dashboard') return send(200, dashboard(getBroken()));
    if (pathname === '/frame') return send(200, page('Widget', '<button onclick="parent.postMessage({widget:true},\'*\')">Confirm widget</button>'));
    if (pathname.startsWith('/details/')) return send(200, page('Details', '<button onclick="this.textContent=\'Noted\'">Acknowledge</button>'));
    return send(404, 'not found');
  });
  return new Promise(resolve => { server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` })); });
}
