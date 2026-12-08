const groups = document.getElementById('deviceGroups');
let generation = 0;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function productCard(unit) {
  const li = element('li');
  const link = element('a', '', 'registered-device');
  link.href = '/editor?' + new URLSearchParams({space:'my', app:'thinq', homeAction:'device', deviceId:unit.id});
  const figure = element('span', '', 'device-figure');
  const category = element('small', unit.category);
  figure.append(category);
  if (unit.photoId) {
    const photo = new Image();
    photo.alt = '';
    photo.loading = 'lazy';
    photo.onload = () => { category.hidden = true; photo.classList.add('ready'); };
    photo.onerror = () => photo.remove();
    photo.src = '/api/catalog/photo?' + new URLSearchParams({id:unit.photoId, size:'card'});
    figure.append(photo);
  }
  const state = element('span', unit.placed ? '마이룸에 배치됨' : '미배치', 'device-placement');
  if (unit.placed) state.classList.add('placed');
  const model = element('small', [unit.category,unit.modelCode].filter(Boolean).join(' · '));
  link.append(figure, element('strong', unit.name), model, state);
  li.append(link);
  return li;
}

function render(devices) {
  const rooms = new Map();
  for (const unit of devices) {
    const name = unit.room || '등록 가전';
    if (!rooms.has(name)) rooms.set(name, []);
    rooms.get(name).push(unit);
  }
  const sections = [];
  for (const [name, units] of rooms) {
    const section = element('section');
    const heading = element('h2', name);
    heading.append(element('span', units.length + '대'));
    const list = element('ul', '', 'registered-devices');
    list.append(...units.map(productCard));
    section.append(heading, list);
    sections.push(section);
  }
  groups.replaceChildren(...(sections.length ? sections : [element('p', '마이룸에 등록된 가전이 없어요.')]));
}

function showLogin() {
  const login = element('a', '로그인');
  login.href = '/login';
  groups.replaceChildren(element('p','로그인하면 마이룸에 등록한 가전을 볼 수 있어요.'), login);
}

async function refresh() {
  const version = ++generation;
  groups.replaceChildren(element('p','등록 가전을 불러오고 있어요.'));
  try {
    const response = await fetch('/api/thinq/devices', {cache:'no-store'});
    if (version !== generation) return;
    if (response.status === 401) {
      showLogin();
      return;
    }
    if (!response.ok) throw Error();
    const {devices} = await response.json();
    if (version === generation) render(devices);
  } catch {
    if (version !== generation) return;
    const retry = element('button', '다시 시도');
    retry.onclick = refresh;
    groups.replaceChildren(element('p','등록 가전을 불러오지 못했어요.'), retry);
  }
}

if (groups.dataset.member === 'true') refresh();
else showLogin();
window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
