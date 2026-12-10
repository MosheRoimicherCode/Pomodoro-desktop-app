import { fresh, advance, localDay, statistics } from './timer.js';
import { draw, newArtworkSeed } from './drawing.js';
import { setAmbient, playChime } from './audio.js';

const app = document.querySelector('#app');
const bridge = window.__TAURI__;
const native = bridge?.core || window.meandroNative;
const invoke = (command, args = {}) => native.invoke(command, args);
const listen = (event, handler) => (bridge?.event || window.meandroNative)?.listen(event, handler);
const defaults = { focus: 25, short: 5, long: 20, cycles: 4, dark: true, chime: false, returnChime: true, transparentMini: true, guide: 'box', sound: 'brown', volume: 20, onlyFocus: true, shortcut: 'Ctrl+Space', ladder: true, playlist: '' };
const empty = () => ({ settings: defaults, blocks: [], notes: [], folders: [], sessions: [], changes: [] });
let data;
let timer = fresh();
let seed = newArtworkSeed();
let current = null;
let completedArtwork = false;
let tab = '';
let mini = false;
let sound = false;
let guideVisible = true;
let shortBreaks = 0;
let suggestion = null;
let successes = 0;
let failures = 0;
let last = performance.now();
let lastWall = Date.now();
let session = { id: crypto.randomUUID(), started: Date.now() };
let writes = Promise.resolve();
let checkoutOpen = false;
let savingError = false;
let readingError = false;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mins = value => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(value / 60000);
const btn = (label, action, cls = 'secondary') => `<button class="${cls}" data-action="${action}">${label}</button>`;
const phases = { idle: 'Pronto para começar', focus: 'Tempo de foco', short: 'Pausa curta', long: 'Pausa longa' };

function save() {
  if (readingError) { savingError = true; return Promise.resolve(); }
  const serialized = JSON.stringify({ ...data, active: current && { ...current, elapsed: timer.elapsed }, session, checkpoint: Date.now() });
  writes = writes.catch(() => {}).then(async () => {
    if (native) await invoke('save_state', { data: serialized });
    else localStorage.setItem('meandro-v1', serialized);
    savingError = false;
  }).catch(() => {
    if (!savingError) {
      savingError = true;
      if (timer.running) { timer.running = false; if (current) current.interruptions++; }
      status('Não foi possível salvar. Tente novamente nas configurações.');
      update();
    }
  });
  return writes;
}

function status(message) { const node = document.querySelector('#status'); if (node) node.textContent = message; }

function finishBlock(completed, elapsed, reason) {
  if (!current) return;
  const block = { ...current, elapsed, completed, reason };
  data.blocks.push(block);
  current = null;
  if (data.settings.ladder && block.planned === data.settings.focus * 60000 && !suggestion) {
    if (completed && !block.interruptions) { successes++; failures = 0; }
    else { failures++; successes = 0; }
    const duration = data.settings.focus;
    if (duration >= 15 && duration <= 90) {
      if (successes >= 3 && duration < 90) suggestion = Math.min(90, duration + 5);
      if (failures >= 2 && duration > 15) suggestion = Math.max(15, duration - 5);
    }
  }
  return block;
}

function tick() {
  const now = performance.now(), wall = Date.now();
  const delta = now - last, wallDelta = wall - lastWall;
  last = now; lastWall = wall;
  if (timer.running && wallDelta > 15000 && wallDelta - delta > 5000) {
    timer.running = false;
    if (current) current.interruptions++;
    status('Pausado após suspensão.');
    save(); syncSound();
  }
  const previous = timer.phase;
  const next = advance(timer, delta, data.settings);
  timer = next.timer;
  if (next.completed) {
    finishBlock(true, next.completed.elapsed, 'elapsed');
    completedArtwork = true;
    guideVisible = true;
    if (timer.phase === 'short') shortBreaks++;
    if (data.settings.chime) playChime();
    if (native) invoke('notify_phase', { body: 'Tempo de descansar.' }).catch(() => {});
  }
  if ((previous === 'short' || previous === 'long') && timer.phase === 'idle' && data.settings.returnChime) {
    playChime('return');
  }
  if (previous !== timer.phase) { save(); syncSound(); renderPanel(); }
  update();
}

function syncSound() {
  const s = data.settings;
  setAmbient(s.sound, s.volume, sound && (!s.onlyFocus || timer.phase === 'focus' && timer.running));
}

function paint(now) {
  if (document.hidden) return;
  const pause = timer.phase === 'short' || timer.phase === 'long';
  const visualElapsed = Math.min(timer.planned, timer.elapsed + (timer.running ? Math.max(0,Math.min(125,now-last)) : 0));
  const canvas = document.querySelector('.artwork canvas');
  const finished = timer.phase === 'idle' && completedArtwork;
  const fraction = timer.planned > 0 ? visualElapsed / timer.planned : 0;
  const opacity = pause ? 1 - fraction : finished ? 0 : 1;
  const alpha = opacity.toFixed(4);
  if (canvas.style.getPropertyValue('--break-opacity') !== alpha) {
    canvas.style.setProperty('--break-opacity', alpha);
  }
  if (finished) return;
  const progress = pause ? 1 : timer.phase === 'focus' ? fraction : .08;
  const emphasis = pause ? 1 : timer.phase === 'focus'
    ? 1 - Math.min(1, (timer.planned - visualElapsed) / Math.min(180000, timer.planned * .22))
    : 0;
  draw(canvas, seed, progress, data.settings.dark, emphasis);
}

function animate(now) {
  paint(now);
  requestAnimationFrame(animate);
}

function update() {
  const remaining = Math.ceil((timer.phase === 'idle' ? data.settings.focus * 60000 : timer.planned - timer.elapsed) / 1000);
  document.querySelector('#clock').textContent = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
  document.querySelector('#phase').textContent = phases[timer.phase] + (timer.phase !== 'idle' && !timer.running ? ' · pausado' : '');
  document.querySelector('#toggle').textContent = timer.phase === 'idle' ? 'Iniciar foco' : timer.running ? 'Pausar' : 'Retomar';
  document.querySelector('#intention').hidden = timer.phase !== 'idle';
  document.querySelector('#skip').hidden = timer.phase === 'idle';
  document.querySelector('#restart').hidden = timer.phase === 'idle';
  document.querySelector('#clock').title = current?.intention || '';
  const pause = timer.phase === 'short' || timer.phase === 'long';
  document.querySelector('.shell').dataset.phase = timer.phase;

  const guide = document.querySelector('#guide');
  guide.hidden = !pause || !guideVisible || data.settings.guide === 'off';
  if (!guide.hidden) guide.querySelector('span').textContent = timer.phase === 'long' ? 'Levante, beba água ou olhe pela janela.' :
    (data.settings.guide === 'eyes' || data.settings.guide === 'alternate' && shortBreaks % 2 === 0) ? (timer.elapsed < 20000 ? 'Olhe para longe · ' + Math.ceil((20000-timer.elapsed)/1000) + ' s' : 'Descanse o olhar.') :
      ['Inspire','Segure','Expire','Segure'][Math.floor(timer.elapsed / 4000) % 4];
  const card = document.querySelector('#suggestion');
  card.hidden = suggestion === null || timer.phase === 'focus';
  if (!card.hidden) card.querySelector('span').textContent = `Experimentar ${suggestion} min de foco?`;
}

function showTab(name) {
  tab = tab === name ? '' : name;
  document.querySelector('.drawer').hidden = !tab;
  document.querySelector('.drawer').dataset.side = data.settings.drawerSide || 'left';
  document.querySelectorAll('button[data-action^="tab:"]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.action === 'tab:' + tab)));
  renderPanel();
  document.querySelector('.panel').scrollTop = 0;
}

function renderPanel() {
  if (!tab) return;
  const panel = document.querySelector('.panel');
  const s = data.settings;
  const option = (value, label, selected) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${label}</option>`;
  if (tab === 'Pastas') panel.innerHTML = `<h2>Pastas de estudo</h2><p>Tenha seu material à mão.</p>${btn('Adicionar pasta', 'folder-add')}` +
    data.folders.map(f => `<div class="list-item"><button data-action="folder-open:${f.id}">${esc(f.name)}</button><button data-action="folder-up:${f.id}" aria-label="Mover para cima">↑</button><button data-action="folder-rename:${f.id}" aria-label="Renomear">✎</button><button data-action="folder-delete:${f.id}" aria-label="Remover pasta">×</button></div>`).join('');
  if (tab === 'Distrações') panel.innerHTML = `<h2>Distrações</h2><p>Guarde o pensamento e volte ao foco.</p>${btn('Anotar pensamento', 'capture')}` +
    [...data.notes].reverse().map(n => `<div class="list-item"><label><input type="checkbox" data-note="${n.id}" ${n.done ? 'checked' : ''}> ${esc(n.text)}</label><button data-action="note-delete:${n.id}" aria-label="Apagar anotação">×</button></div>`).join('');
  if (tab === 'Sons') panel.innerHTML = `<h2>Sons ambiente</h2><p>Uma companhia discreta, mesmo offline.</p><label>Som<select data-setting="sound">${Object.entries({white:'Ruído branco',pink:'Ruído rosa',brown:'Ruído marrom',rain:'Chuva',cafe:'Café',forest:'Floresta'}).map(([v,l]) => option(v,l,s.sound)).join('')}</select></label><label>Volume<input type="range" min="0" max="100" value="${s.volume}" data-setting="volume"></label><label><input type="checkbox" data-setting="onlyFocus" ${s.onlyFocus?'checked':''}> Tocar só no foco</label><p>${btn(sound?'Desligar som':'Ligar som','sound')}</p>`;
  if (tab === 'Histórico') {
    const m = statistics(data.blocks);
    const values = [['Hoje', mins(m.today)+' min'],['Semana',mins(m.week)+' min'],['Mês',mins(m.month)+' min'],['Melhor foco',mins(m.best)+' min'],['Média de 7 dias',m.average === null?'—':mins(m.average)+' min'],['Sequência',m.streak+' dias'],['Conclusão',m.completion === null?'—':Math.round(m.completion*100)+'%']];
    const rated = data.sessions.filter(x => Number.isInteger(x.rating));
    values.push(['Avaliação média', rated.length ? (rated.reduce((a,b)=>a+b.rating,0)/rated.length).toFixed(1)+'/5' : '—']);
    const days = Array.from({length:28}, (_, index) => { const date = new Date(); date.setDate(date.getDate()-27+index); return localDay(date); });
    const calendar = days.map(day => { const total = data.blocks.filter(x=>x.day===day).reduce((a,b)=>a+b.elapsed,0); return `<span title="${day} · ${mins(total)} min" style="--heat:${Math.min(.88,total/3600000)}"></span>`; }).join('');
    const averages = days.map(day => statistics(data.blocks, new Date(day+'T12:00:00')).average);
    const ceiling = Math.max(1,...averages.filter(x=>x!==null));
    const trend = averages.some(x=>x!==null) ? '<h3>Resistência ao longo do tempo</h3><div class="trend" aria-label="Médias móveis de sete dias">'+averages.map((value,index)=>`<span title="${days[index]} · ${value===null?'Sem dados':mins(value)+' min'}" style="--height:${value===null?0:Math.max(3,100*value/ceiling)}%"></span>`).join('')+'</div>' : '';
    panel.innerHTML = `<h2>Histórico</h2><div class="metric-grid">${values.map(([label,value])=>`<div><small>${label}</small><strong>${value}</strong></div>`).join('')}</div><h3>Últimos 28 dias</h3><div class="heatmap">${calendar}</div><h3>Blocos recentes</h3>` +
      ([...data.blocks].reverse().slice(0,30).map(b => `<div class="list-item"><div><strong>${esc(b.intention || 'Bloco de estudo')}</strong><br><small>${b.day} · ${mins(b.elapsed)} min · ${b.completed?'Completo':'Parcial'}</small>${b.completed?`<br><label>Intenção <select data-result="${b.id}">${[ ['','Sem resposta'],['yes','Concluída'],['partial','Parcialmente'],['no','Não concluída'] ].map(([v,l])=>option(v,l,b.result || '')).join('')}</select></label>`:''}</div>${b.completed?btn('Ver traço','drawing:'+b.id):''}</div>`).join('') || '<p>Seu primeiro bloco vai aparecer aqui.</p>') +
      trend + (data.changes.length ? '<h3>Escada de foco</h3>'+data.changes.slice(-10).reverse().map(c=>`<p>${c.day} · ${c.from} → ${c.to} min</p>`).join('') : '');
  }
  if (tab === 'Ajustes') {
    const toggle = (key,label) => `<label class="setting-toggle"><span>${label}</span><input type="checkbox" data-setting="${key}" ${s[key]?'checked':''}></label>`;
    const durations = [['focus','Foco (min)'],['short','Pausa curta (min)'],['long','Pausa longa (min)'],['cycles','Ciclos até a pausa longa']];
    panel.innerHTML = `<h2>Ajustes</h2>
      <section class="setting-group"><h3>Ritmo de estudo</h3>
        <div class="controls">${btn('Clássico','preset:classic')}${btn('Ultradiano','preset:ultra')}</div>
        <div class="duration-grid">${durations.map(([key,label])=>`<label>${label}<input type="number" min="1" max="${key==='cycles'?12:180}" value="${s[key]}" data-setting="${key}"></label>`).join('')}</div>
        ${toggle('ladder','Escada de foco')}</section>
      <section class="setting-group"><h3>Pausas e sons</h3>
        <label>Pausa guiada<select data-setting="guide">${[['box','Respiração'],['eyes','Descanso para os olhos'],['alternate','Alternar as duas'],['off','Desligada']].map(([v,l])=>option(v,l,s.guide)).join('')}</select></label>
        ${toggle('chime','Som ao concluir o foco')}${toggle('returnChime','Som ao terminar a pausa')}</section>
      <section class="setting-group"><h3>Janela e atalhos</h3>
        ${native ? toggle('transparentMini','Fundo transparente na janela flutuante') : ''}
        <label>Lado do painel<select data-setting="drawerSide">${option('left','Esquerda',s.drawerSide || 'left')}${option('right','Direita',s.drawerSide)}</select></label>
        <label>Atalho global<input data-setting="shortcut" value="${esc(s.shortcut)}"></label>
        <label>Playlist do Spotify<input data-setting="playlist" value="${esc(s.playlist)}" placeholder="https://open.spotify.com/playlist/…"></label></section>
      <section class="setting-group"><h3>Sessão e histórico</h3><div class="controls">${btn('Encerrar sessão','checkout','secondary')}${btn('Apagar histórico','clear','secondary')}${savingError?btn('Tentar salvar novamente','retry'):''}</div></section>`;
  }
}

function openDialog(title, content, onSave, submit = 'Salvar') {
  const dialog = document.querySelector('dialog');
  if (dialog.open) return;
  dialog.innerHTML = `<form><h2>${title}</h2>${content}<div class="controls"><button type="button" class="secondary" id="cancel-dialog">Cancelar</button><button class="primary" type="submit">${submit}</button></div></form>`;
  dialog.querySelector('#cancel-dialog').onclick = () => dialog.close();
  dialog.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    const submitter = event.submitter;
    if (submitter) submitter.disabled = true;
    try { if (await onSave(new FormData(event.currentTarget)) !== false) dialog.close(); }
    finally { if (submitter) submitter.disabled = false; }
  };
  dialog.showModal();
  dialog.querySelector('input,textarea,select')?.focus();
}

function capture() {
  openDialog('Anotar distração','<label>Pensamento<input name="text" maxlength="500" required placeholder="Posso voltar a isso depois…"></label>', async fields => {
    const message = fields.get('text').trim();
    if (!message) return false;
    const note = { id: crypto.randomUUID(), text: message, done: false, session: session.id, block: current?.id || null };
    data.notes.push(note);
    await save();
    if (savingError) { data.notes.pop(); return false; }
    renderPanel();
  });
}

async function checkout() {
  if (checkoutOpen) return;
  const dialog = document.querySelector('dialog');
  if (dialog.open) dialog.close();
  tick();
  if (timer.running) { timer.running = false; if (current) current.interruptions++; }
  save(); syncSound(); update();
  checkoutOpen = true;
  dialog.setAttribute('aria-label', 'Avaliar a sessão');
  dialog.innerHTML = '<div class="rating-row"></div>';
  const row = dialog.firstElementChild;
  let submitting = false;
  for (let value = 0; value <= 5; value++) {
    const button = document.createElement('button');
    button.textContent = value === 0 ? '0' : '☆';
    button.setAttribute('aria-label', value === 1 ? '1 estrela' : value + ' estrelas');
    button.type = 'button';
    const preview = () => Array.from(row.children).forEach((star, i) => {
      if (i) star.textContent = i <= value ? '★' : '☆';
    });
    button.onpointerenter = button.onfocus = preview;
    button.onclick = () => finish(value);
    row.append(button);
  }
  dialog.showModal();
  dialog.oncancel = event => { if (submitting) event.preventDefault(); };
  dialog.onclose = () => {
    if (dialog.open) return;
    checkoutOpen = false;
    dialog.removeAttribute('aria-label');
    dialog.oncancel = dialog.onclose = null;
  };
  async function finish(value) {
    if (submitting) return;
    submitting = true;
    try {
      if (!session.ended) {
        finishBlock(false, timer.elapsed, 'closed');
        timer = fresh();
        session.ended = Date.now();
        session.rating = value;
        session.note = '';
        data.sessions.push({ ...session });
      }
      await save();
      if (savingError) return false;
      if (native) await invoke('finish_exit');
      else { session = { id: crypto.randomUUID(), started: Date.now() }; save(); update(); }
      dialog.close();
    } finally { submitting = false; }
  }
}

async function act(action) {
  const [name, id] = action.split(':');
  if (name === 'tab') return showTab(id);
  if (name === 'menu') return showTab(tab || 'Pastas');
  if (name === 'capture') return capture();
  if (name === 'checkout') return checkout();
  if (name === 'toggle') {
    if (readingError) return status('O histórico não pôde ser lido. Feche e abra o aplicativo para tentar novamente.');
    tick();
    if (timer.phase === 'idle') {
      const intention = document.querySelector('#intention').value.trim();
      completedArtwork = false;
      seed = newArtworkSeed();
      current = { id: crypto.randomUUID(), seed, intention, day: localDay(), session: session.id, planned: data.settings.focus * 60000, interruptions: 0 };
      timer = { ...timer, phase: 'focus', running: false, elapsed: 0, planned: current.planned };
      data.settings.lastIntention = intention;
      await save();
      if (!savingError) timer.running = true;
    } else {
      if (timer.running && current) current.interruptions++;
      timer.running = !timer.running;
    }
    last = performance.now(); lastWall = Date.now();
  }
  if (name === 'skip' || name === 'restart') {
    tick();
    if (timer.phase === 'focus') {
      if (timer.running) current.interruptions++;
      finishBlock(false, timer.elapsed, name);
      timer = { ...fresh(), cycles: timer.cycles };
      if (name === 'restart') { update(); document.querySelector('#intention').focus(); }
    } else if (name === 'restart' && timer.phase !== 'idle') timer = { ...timer, elapsed: 0, running: true };
    else timer = { ...fresh(), cycles: timer.cycles };
  }
  if (name === 'guide') guideVisible = false;
  if (name === 'sound') sound = !sound;
  if (name === 'theme') { data.settings.dark = !data.settings.dark; data.settings.themeChosen = true; document.documentElement.dataset.theme = data.settings.dark?'dark':'light'; }
  if (name === 'accept' || name === 'decline') {
    if (name === 'accept' && suggestion !== null) { data.changes.push({ day: localDay(), from: data.settings.focus, to: suggestion }); data.settings.focus = suggestion; }
    suggestion = null; successes = 0; failures = 0;
  }
  if (name === 'preset') {
    Object.assign(data.settings, id === 'ultra' ? { focus:90, short:20, long:20, cycles:1 } : { focus:25, short:5, long:20, cycles:4 });
    suggestion = null; successes = 0; failures = 0;
  }
  if (name === 'mini-hide' && native) { await invoke('window_minimize'); return; }
  if (name === 'mini') {
    if (native) await invoke('set_mini', { mini: !mini });
    document.querySelector('.shell').classList.remove('full-screen');
    mini = !mini; document.querySelector('.shell').classList.toggle('mini', mini);
    document.querySelector('#mini-return').hidden = !mini;
    document.querySelector('#mini-minimize').hidden = !mini || !native;
    if (mini && tab) showTab(tab);
  }
  if (name === 'spotify') {
    if (native) await invoke('open_spotify', { playlist: data.settings.playlist || null });
    else window.open(data.settings.playlist || 'https://open.spotify.com','_blank','noopener');
  }
  if (name === 'folder-add') {
    if (!native) return status('O seletor de pastas está disponível no aplicativo Windows.');
    const path = await invoke('pick_folder');
    if (path && !data.folders.some(f=>f.path===path)) data.folders.push({ id:crypto.randomUUID(), name:path.split(/[\\/]/).filter(Boolean).at(-1) || path, path });
  }
  const folderIndex = data.folders.findIndex(f=>f.id===id);
  if (name === 'folder-open' && folderIndex !== -1) await invoke('open_folder', { path:data.folders[folderIndex].path });
  if (name === 'folder-up' && folderIndex > 0) [data.folders[folderIndex-1],data.folders[folderIndex]] = [data.folders[folderIndex],data.folders[folderIndex-1]];
  if (name === 'folder-delete' && folderIndex !== -1) data.folders.splice(folderIndex,1);
  if (name === 'folder-rename' && folderIndex !== -1) return openDialog('Renomear pasta',`<label>Nome<input name="name" required maxlength="80" value="${esc(data.folders[folderIndex].name)}"></label>`, fields=>{data.folders[folderIndex].name=fields.get('name');save();renderPanel();});
  if (name === 'note-delete') data.notes = data.notes.filter(n=>n.id!==id);
  if (name === 'drawing') {
    const block = data.blocks.find(b=>b.id===id);
    if (!block) return;
    openDialog('Traço do bloco','<canvas id="saved-drawing" width="512" height="384"></canvas>', () => {
      const link = document.createElement('a'); link.download = 'meandro-'+block.day+'.png';
      link.href = document.querySelector('#saved-drawing').toDataURL('image/png'); link.click(); return false;
    },'Salvar PNG');
    draw(document.querySelector('#saved-drawing'),block.seed,1,data.settings.dark);
    return;
  }
  if (name === 'clear') return openDialog('Apagar histórico?', '<p>Os blocos, avaliações e distrações serão excluídos.</p>', async () => {
    if (timer.phase !== 'idle') { status('Encerre o bloco atual antes de apagar.'); return false; }
    data.blocks=[]; data.notes=[]; data.sessions=[]; data.changes=[]; data.settings.lastIntention='';
    session = { id: crypto.randomUUID(), started: Date.now() };
    successes=0; failures=0; suggestion=null;
    document.querySelector('#intention').value='';
    await save(); return !savingError;
  }, 'Apagar histórico');
  syncSound(); await save(); renderPanel(); update();
}

async function boot() {
  let saved;
  try { saved = JSON.parse(native ? await invoke('load_state') : localStorage.getItem('meandro-v1')); }
  catch { saved = null; savingError = true; readingError = true; }
  data = { ...empty(), ...saved, settings: { ...defaults,...saved?.settings } };
  if (!data.settings.themeChosen) data.settings.dark = true;
  if (saved?.active) data.blocks.push({ ...saved.active, completed:false, reason:'recovered' });
  if (saved?.session && !saved.session.ended) data.sessions.push({ ...saved.session, ended:saved.checkpoint || saved.session.started, rating:null });
  const nav = ['Pastas','Distrações','Sons','Histórico','Ajustes'].map(t=>btn(t,'tab:'+t,'icon-btn')).join('');
  app.innerHTML = `<div class="shell"><header class="topbar"><div class="brand"><span class="brand-mark" aria-hidden="true">∿</span> Meandro</div><nav class="actions" aria-label="Controles">${nav}${btn('Spotify','spotify','icon-btn')}${btn('Janela flutuante','mini','icon-btn')}${btn('Tema','theme','icon-btn')}</nav></header><main class="workspace"><section class="artwork" aria-label="Desenho generativo do bloco"><canvas width="640" height="480"></canvas></section><section class="timer-card"><div class="clock" id="clock" tabindex="0" aria-label="Tempo restante"></div><p id="phase" class="phase"></p><input id="intention" class="intention" maxlength="240" aria-label="Intenção do bloco" placeholder="O que você quer estudar?" value="${esc(data.settings.lastIntention)}"><div class="controls"><button class="primary" id="toggle" data-action="toggle">Iniciar foco</button><button class="secondary" id="skip" data-action="skip">Pular</button><button class="secondary" id="restart" data-action="restart">Reiniciar</button></div><div id="guide" hidden><span></span> ${btn('Dispensar','guide')}</div><div id="suggestion" hidden><span></span> ${btn('Aceitar','accept')} ${btn('Agora não','decline')}</div></section><aside class="drawer" hidden><section class="panel"></section></aside></main><p id="status" role="status"></p><dialog></dialog></div>`;
  document.documentElement.dataset.theme = data.settings.dark?'dark':'light';
  document.querySelector('.drawer').insertAdjacentHTML('afterbegin', '<button class="drawer-close" aria-label="Fechar menu" data-action="menu">×</button><nav class="drawer-nav" aria-label="Seções">'+nav+'</nav>');
  document.querySelector('.timer-card .controls').insertAdjacentHTML('beforeend','<button id="mini-return" data-action="mini" hidden>Expandir</button><button id="mini-minimize" data-action="mini-hide" hidden aria-label="Minimizar janela flutuante">─</button>');
  const artwork = document.querySelector('.artwork');
  let dragOrigin;
  artwork.addEventListener('pointerdown', event => {
    if (mini && native && event.button === 0) dragOrigin = [event.clientX,event.clientY];
  });
  artwork.addEventListener('pointermove', event => {
    if (!dragOrigin || !(event.buttons & 1)) { dragOrigin = null; return; }
    if (Math.hypot(event.clientX-dragOrigin[0],event.clientY-dragOrigin[1]) < 5) return;
    dragOrigin = null;
    invoke('start_drag').catch(error=>status(String(error)));
  });
  const shell = document.querySelector('.shell');
  async function toggleFullScreen() {
    if (native) shell.classList.toggle('full-screen',await invoke('window_fullscreen'));
    else if (document.fullscreenElement) await document.exitFullscreen();
    else await shell.requestFullscreen();
  }
  artwork.addEventListener('dblclick', () => toggleFullScreen().catch(error=>status(String(error))));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && shell.classList.contains('full-screen') && !document.querySelector('dialog').open)
      toggleFullScreen().catch(error=>status(String(error)));
  });
  if (native) {
    const header = document.querySelector('.topbar');
    header.insertAdjacentHTML('beforeend', '<div class="window-actions" role="group" aria-label="Controles da janela"><button type="button" data-window="minimize" aria-label="Minimizar" title="Minimizar">─</button><button type="button" data-window="maximize" aria-label="Maximizar" title="Maximizar">□</button><button type="button" data-window="close" aria-label="Fechar" title="Fechar">×</button></div>');
    const maximize = async () => {
      const maximized = await invoke('window_maximize');
      shell.classList.remove('full-screen');
      const button = header.querySelector('[data-window="maximize"]');
      button.textContent = maximized ? '❐' : '□';
      button.title = maximized ? 'Restaurar' : 'Maximizar';
      button.setAttribute('aria-label', button.title);
    };
    header.addEventListener('click', event => {
      const action = event.target.closest('[data-window]')?.dataset.window;
      if (action) (action === 'maximize' ? maximize() : invoke('window_' + action)).catch(error => status(String(error)));
    });
    header.addEventListener('pointerdown', event => {
      if (event.button === 0 && !event.target.closest('button')) invoke('start_drag').catch(error => status(String(error)));
    });
    header.addEventListener('dblclick', event => {
      if (!event.target.closest('button')) maximize().catch(error => status(String(error)));
    });
    document.querySelector('.shell').insertAdjacentHTML('beforeend','<div class="window-resize" aria-hidden="true"></div>');
    document.querySelector('.window-resize').addEventListener('pointerdown', event => {
      if (event.button === 0) invoke('window_resize').catch(error => status(String(error)));
    });
  }
  app.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (button && !button.disabled) {
      button.disabled = true;
      act(button.dataset.action).catch(error=>status(String(error))).finally(()=>{ button.disabled=false; });
    }
  });
  document.querySelector('#intention').addEventListener('keydown', event => { if (event.key === 'Enter') document.querySelector('#toggle').click(); });
  app.addEventListener('change', async event => {
    const el = event.target;
    const key = el.dataset.setting;
    if (key) {
      const old = data.settings[key];
      const value = el.type === 'checkbox' ? el.checked : ['number','range'].includes(el.type) ? Number(el.value) : el.value.trim();
      if (el.type === 'number' && (!Number.isInteger(value) || value < 1 || value > Number(el.max))) { el.value = old; return status('Informe um valor dentro do intervalo.'); }
      if (key === 'playlist' && value && !/^https:\/\/open\.spotify\.com\/playlist\/[A-Za-z0-9]+$/.test(value)) { el.value = old; return status('Informe o endereço de uma playlist do Spotify, sem parâmetros.'); }
      if (key === 'shortcut' && native) {
        try { await invoke('set_shortcut', { shortcut:value }); }
        catch { el.value=old; return status('Atalho indisponível. A combinação anterior foi mantida.'); }
      }
      data.settings[key]=value;
      if (key === 'drawerSide') document.querySelector('.drawer').dataset.side = value;
      if (key === 'focus' || key === 'ladder') { suggestion=null; successes=0; failures=0; }
    }
    if (el.dataset.note) data.notes.find(n=>n.id===el.dataset.note).done=el.checked;
    if (el.dataset.result) data.blocks.find(b=>b.id===el.dataset.result).result=el.value;
    syncSound(); save(); update();
  });
  document.addEventListener('keydown', event => { if (!native && event.ctrlKey && event.code === 'Space') { event.preventDefault(); capture(); } });
  if (native) {
    await listen('capture-shortcut', capture);
    await listen('checkout-request', checkout);
    await listen('power-suspend', () => {
      if (!timer.running) return;
      timer.running = false;
      if (current) current.interruptions++;
      last = performance.now(); lastWall = Date.now();
      save(); syncSound(); update(); status('Pausado após suspensão.');
    });
    invoke('set_shortcut', { shortcut:data.settings.shortcut }).catch(()=>status('Atalho global indisponível.'));
  }
  document.addEventListener('visibilitychange',tick);
  last = performance.now(); lastWall = Date.now();
  if (native) {
    const sample = document.createElement('canvas');
    const ctx = sample.getContext('2d', { willReadFrequently:true });
    let previousMask = '';
    let pending = false;
    setInterval(async () => {
      if (!mini || pending || document.hidden) { previousMask = ''; return; }
      const shell = document.querySelector('.shell');
      const visibleUI = shell.classList.contains('full-screen') || shell.querySelector('dialog[open], .timer-card :focus-visible');
      const canvas = shell.querySelector('.artwork canvas');
      let bits = null;
      if (data.settings.transparentMini && !visibleUI) {
        const scale = Math.min(1, 1024 / Math.max(canvas.width,canvas.height));
        const w = Math.max(1,Math.round(canvas.width*scale)), h = Math.max(1,Math.round(canvas.height*scale));
        if (sample.width !== w) sample.width = w;
        if (sample.height !== h) sample.height = h;
        ctx.clearRect(0,0,w,h);
        ctx.globalAlpha = Number(getComputedStyle(canvas).opacity);
        ctx.drawImage(canvas,0,0,w,h);
        const pixels = ctx.getImageData(0,0,w,h).data;
        const mask = new Uint8Array(Math.ceil(w*h/8));
        for (let i=0;i<w*h;i++) if (pixels[4*i+3]>10) mask[i>>3] |= 1 << (i&7);
        let binary = '';
        for (let i=0;i<mask.length;i+=8192) binary += String.fromCharCode(...mask.subarray(i,i+8192));
        bits = btoa(binary);
      }
      const key = sample.width + ':' + sample.height + ':' + bits;
      if (key === previousMask) return;
      pending = true;
      try {
        await invoke('mini_ink',{bits,width:sample.width,height:sample.height});
        previousMask = key;
      } catch (error) { status(String(error)); }
      finally { pending = false; }
    }, 150);
  }
  setInterval(tick, 125);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    paint(last);
    setInterval(()=>paint(last), 1000);
  } else requestAnimationFrame(animate);
  setInterval(()=>{ if(current) save(); },5000);
  update();
  if (savingError) status('Não foi possível ler o histórico local.');
  else save();
}

boot().catch(error=>{ app.textContent = 'Não foi possível iniciar o Meandro. ' + String(error); });
