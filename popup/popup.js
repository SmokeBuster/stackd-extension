const CODE_CATEGORIES = ['Food', 'Shopping', 'Streaming', 'Music', 'Education', 'Productivity', 'Design', 'Other'];
const PERK_CATEGORIES = ['Software & Tools', 'Banking & Money', 'Food & Dining', 'Travel & Transport', 'Health & Wellness', 'Career & Jobs', 'Entertainment', 'Local Deals'];
const SCHOOLS = ['USC', 'UCLA', 'Harvard', 'MIT', 'Stanford', 'NYU', 'University of Michigan', 'UC Berkeley', 'Columbia', 'Cornell', 'Yale', 'Princeton', 'Duke', 'Northwestern', 'Georgetown', 'Boston University', 'University of Texas Austin', 'University of Illinois', 'Purdue', 'Penn State'];

const $ = sel => document.querySelector(sel);
const view = $('#view');
const state = { tab: 'deals', token: null, user: null, codes: [], site: '', category: 'All', query: '' };

// Build elements with textContent, so text from other users can never run as code.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
}
const button = (label, cls, onclick) => el('button', { className: `btn ${cls}`, textContent: label, onclick });
const link = (label, href, cls = '') => /^https?:\/\//i.test(href || '')
  ? el('a', { className: `btn ${cls}`, textContent: label, href, target: '_blank', rel: 'noopener noreferrer' }) : null;
const empty = text => el('div', { className: 'empty', textContent: text });

let toastTimer;
function toast(text) {
  const box = $('#toast');
  box.textContent = text;
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), 2600);
}

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(STACKD_API + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(state.token && { Authorization: `Bearer ${state.token}` }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach Stackd. Check your connection.");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) await signOut();
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

// Runs an action from a button, blocking double clicks and showing errors.
const guard = fn => async event => {
  const btn = event.currentTarget;
  btn.disabled = true;
  try { await fn(btn); } catch (err) { toast(err.message); }
  btn.disabled = false;
};

const signIn = () => chrome.tabs.create({ url: `${STACKD_API}/auth/google` });

async function signOut() {
  await chrome.storage.local.remove('authToken');
  state.token = state.user = null;
  renderAccount();
}

function renderAccount() {
  const btn = $('#account');
  btn.textContent = state.user ? 'Sign out' : 'Sign in';
  btn.title = state.user?.email || '';
  btn.onclick = state.user ? async () => { await signOut(); render(); } : signIn;
}

const signInPrompt = text => el('div', { className: 'empty' },
  el('p', { textContent: text }), button('Sign in with Google', 'primary wide', signIn));

// ── Deals ────────────────────────────────────────────────────────────────────
function dealCard(c) {
  const official = c.source === 'official';
  const card = el('div', { className: 'card' },
    el('div', { className: 'row' },
      el('div', { className: 'mark', textContent: c.brand.charAt(0).toUpperCase() }),
      el('div', { className: 'grow' },
        el('div', { className: 'title', textContent: c.brand }),
        el('div', { className: 'muted', textContent: c.description }),
        el('div', { className: official ? 'tag' : 'tag community', textContent: official ? 'Official student program' : `Shared by ${c.user?.name?.split(' ')[0] || 'a student'} · ${c.yesVotes} worked, ${c.noVotes} didn't` })),
      official ? link('Get deal', c.url, 'primary small') : null));

  if (c.code) {
    card.append(el('div', { className: 'code' }, el('span', { textContent: c.code }),
      button('Copy', 'primary small', async () => {
        await navigator.clipboard.writeText(c.code);
        toast('Code copied');
      })));
  }
  if (!official) {
    const vote = value => guard(async () => {
      if (!state.user) return toast('Sign in to vote.');
      Object.assign(c, await api(`/api/codes/${c.id}/vote`, { method: 'POST', body: { vote: value } }));
      toast('Thanks for the feedback');
      drawList();
    });
    card.append(el('div', { className: 'actions' },
      el('span', { className: 'muted grow', textContent: 'Did it work?' }),
      button('Yes', 'small', vote('yes')), button('No', 'small', vote('no'))));
  }
  return card;
}

function drawList() {
  const list = $('#list');
  if (!list) return;
  const q = state.query.toLowerCase();
  const matches = state.codes.filter(c => !c.isExpired
    && (state.category === 'All' || c.category === state.category)
    && `${c.brand} ${c.description} ${c.domain}`.toLowerCase().includes(q));
  const here = matches.filter(c => state.site === c.domain || state.site.endsWith(`.${c.domain}`));
  const rest = matches.filter(c => !here.includes(c));

  list.replaceChildren();
  if (here.length) list.append(el('h2', { textContent: `On ${state.site}` }), ...here.map(dealCard));
  if (rest.length) list.append(el('h2', { textContent: here.length ? 'More deals' : 'All deals' }), ...rest.map(dealCard));
  if (!matches.length) {
    list.append(empty(q ? `Nothing listed for "${state.query}" yet.` : 'No deals in this category yet.'));
    if (q) list.append(button(state.user ? 'Ask AI for ideas' : 'Sign in to ask AI', 'wide', state.user ? guard(askAi) : signIn));
  }
}

async function askAi(btn) {
  btn.textContent = 'Searching…';
  try {
    const { results } = await api('/api/search/ai', { method: 'POST', body: { query: state.query } });
    $('#list').replaceChildren(
      el('h2', { textContent: 'AI suggestions · check before relying on them' }),
      ...(results.length ? results.map(r => el('div', { className: 'card row' },
        el('div', { className: 'grow' }, el('div', { className: 'title', textContent: r.brand }), el('div', { className: 'muted', textContent: r.discount })),
        link('Visit', `https://${r.domain}`, 'small'))) : [empty('No ideas found.')]));
  } finally {
    btn.textContent = 'Ask AI for ideas';
  }
}

async function showDeals() {
  const search = el('input', { type: 'search', placeholder: 'Search a brand or website', value: state.query, ariaLabel: 'Search deals' });
  search.oninput = () => { state.query = search.value.trim(); drawList(); };
  const chips = el('div', { className: 'chips' }, ...['All', ...CODE_CATEGORIES].map(name => {
    const chip = el('button', { textContent: name, className: name === state.category ? 'active' : '' });
    chip.onclick = () => {
      state.category = name;
      chips.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === chip));
      drawList();
    };
    return chip;
  }));
  const list = el('div', { id: 'list' }, empty('Loading deals…'));
  view.replaceChildren(search, chips, list);
  try {
    state.codes = await api('/api/codes');
    drawList();
  } catch (err) {
    list.replaceChildren(empty(err.message), button('Try again', 'wide', render));
  }
}

// ── Campus perks ─────────────────────────────────────────────────────────────
function perkCard(p) {
  const up = button(`▲ ${p.upvotes}`, `small${p.userUpvoted ? ' primary' : ''}`, guard(async () => {
    const r = await api(`/api/benefits/${p.id}/upvote`, { method: 'POST' });
    Object.assign(p, r);
    up.textContent = `▲ ${r.upvotes}`;
    up.classList.toggle('primary', r.userUpvoted);
  }));
  const source = p.isAiDiscovered ? 'AI-suggested · confirm first' : p.communityAdded ? 'Shared by a student' : 'Confirm with the provider';
  return el('div', { className: 'card' },
    el('div', { className: 'title', textContent: p.title }),
    el('div', { className: 'muted', textContent: p.description }),
    el('div', { className: 'tag', textContent: p.savings }),
    el('div', { textContent: p.howToClaim }),
    el('div', { className: 'actions' }, el('span', { className: 'muted grow', textContent: source }), link('Source', p.sourceUrl, 'small'), up));
}

function field(label, props = {}, options) {
  const input = options
    ? el('select', props, ...options.map(o => el('option', { value: o, textContent: o })))
    : el(props.rows ? 'textarea' : 'input', { required: true, ...props });
  return { input, nodes: [el('label', { textContent: label }, input)] };
}

function form(fields, submitLabel, onSubmit) {
  const submit = el('button', { className: 'btn primary wide', textContent: submitLabel, type: 'submit' });
  const node = el('form', {}, ...Object.values(fields).flatMap(f => f.nodes), submit);
  node.onsubmit = async event => {
    event.preventDefault();
    submit.disabled = true;
    try {
      await onSubmit(Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.input.value.trim()])));
      node.reset();
    } catch (err) { toast(err.message); }
    submit.disabled = false;
  };
  return node;
}

async function showPerks() {
  if (!state.user) return view.replaceChildren(signInPrompt('Sign in to see perks for your school.'));

  const school = el('select', { ariaLabel: 'Your school' },
    el('option', { value: 'Generic', textContent: 'Choose your school' }),
    ...SCHOOLS.map(s => el('option', { value: s, textContent: s })));
  school.value = SCHOOLS.includes(state.user.university) ? state.user.university : 'Generic';
  school.onchange = async () => {
    try {
      state.user = await api('/api/me/university', { method: 'PUT', body: { university: school.value } });
      render();
    } catch (err) { toast(err.message); }
  };
  view.replaceChildren(school, empty('Loading perks…'));

  try {
    const { benefits } = await api('/api/benefits');
    if (state.tab !== 'perks') return;
    view.replaceChildren(school, el('h2', { textContent: 'Perks' }),
      ...(benefits.length ? benefits.map(perkCard) : [empty('No perks yet. Be the first to add one.')]));
  } catch (err) {
    return view.replaceChildren(school, empty(err.message), button('Try again', 'wide', render));
  }
  if (school.value === 'Generic') return;

  view.append(button('Find more with AI', 'wide', guard(async btn => {
    btn.textContent = 'Searching…';
    try {
      const { added } = await api('/api/benefits/discover', { method: 'POST' });
      if (added) return render();
      toast('Already checked this week.');
    } finally { btn.textContent = 'Find more with AI'; }
  })));
  view.append(el('h2', { textContent: 'Add a perk' }), form({
    title: field('Name', { maxLength: 80 }),
    description: field('What you get', { rows: 2, maxLength: 300 }),
    savings: field('Savings', { maxLength: 50, placeholder: '50% off' }),
    howToClaim: field('How to claim', { rows: 2, maxLength: 300 }),
    category: field('Category', {}, PERK_CATEGORIES),
  }, 'Add perk', async body => {
    await api('/api/benefits/community', { method: 'POST', body });
    toast('Perk added');
    render();
  }));
}

// ── Share a code ─────────────────────────────────────────────────────────────
function showShare() {
  if (!state.user) return view.replaceChildren(signInPrompt('Sign in to share your referral code.'));
  view.replaceChildren(
    el('p', { className: 'muted', textContent: 'Share only codes you are allowed to share. Your first name shows next to it.' }),
    form({
      brand: field('Brand', { maxLength: 40 }),
      domain: field('Website', { maxLength: 100, placeholder: 'nike.com', value: state.site }),
      code: field('Code', { maxLength: 30 }),
      description: field('What it gets you', { rows: 2, maxLength: 200 }),
      category: field('Category', {}, CODE_CATEGORIES),
    }, 'Share code', async body => {
      await api('/api/codes', { method: 'POST', body });
      await chrome.storage.local.remove('codesCache');
      toast('Your code is live');
    }));
}

function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
  view.scrollTop = 0;
  ({ deals: showDeals, perks: showPerks, share: showShare })[state.tab]();
}

async function init() {
  $('#tabs').onclick = e => {
    if (!e.target.dataset.tab) return;
    state.tab = e.target.dataset.tab;
    render();
  };
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const url = new URL(tab.url);
    if (url.protocol.startsWith('http')) state.site = url.hostname.replace(/^www\./, '');
  } catch { /* no readable page */ }
  state.token = (await chrome.storage.local.get('authToken')).authToken || null;
  renderAccount();
  render();
  if (state.token) {
    try {
      state.user = await api('/api/me');
      renderAccount();
      if (state.tab !== 'deals') render();
    } catch (err) { toast(err.message); }
  }
}

init();
