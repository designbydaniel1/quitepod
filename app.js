// SimplePod: pick your shows, then just listen. No ads, no noise.
// Plain JavaScript with no build step. Shows and episodes come from the free Apple Podcasts directory.
// Where the directory can't be reached (an offline preview), sample shows from sample.js stand in.
// Everything you pick and play is kept in this browser only.
(() => {
  const app = document.getElementById('app');
  const KEY = 'simplepod', EP_KEY = 'simplepod-episodes', STALE = 30 * 60 * 1000;
  // The app used to be called QuietPod: carry over anything saved under the old name.
  try { [['quietpod', KEY], ['quietpod-episodes', EP_KEY]].forEach(([o, n]) => { const v = localStorage.getItem(o); if (v && !localStorage.getItem(n)) localStorage.setItem(n, v); if (v) localStorage.removeItem(o); }); } catch (e) { /* storage blocked */ }
  const SAMPLE = window.QP_SAMPLE || { shows: [], episodes: {} };

  // ---------- Saved state ----------
  const load = (k, d) => { try { return Object.assign(d, JSON.parse(localStorage.getItem(k)) || {}); } catch (e) { return d; } };
  const S = load(KEY, { onboarded: false, shows: [], positions: {}, finished: [], started: {}, current: null, rate: 1, saved: [], recent: [],
    theme: 'system', notify: false, autoNext: true, dl: {}, seen: {} });
  const EP = load(EP_KEY, {}); // showId -> { t, list }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); localStorage.setItem(EP_KEY, JSON.stringify(EP)); } catch (e) { /* storage full or blocked */ } };
  const applyTheme = () => { if (S.theme === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', S.theme); };
  applyTheme();

  // Screen state that isn't saved
  const V = { step: S.onboarded ? null : 'welcome', tab: 'feed', show: null, playerOpen: false, playing: false, sleep: 0,
    q: '', scope: 'all', results: null, searching: false, searchErr: false, toast: '', loading: {}, savedTab: 'next', demo: !!window.QP_PREVIEW, feedback: false };

  // ---------- Apple Podcasts directory (JSONP, so it works from any static host) ----------
  let jn = 0;
  const jsonp = (url) => new Promise((resolve, reject) => {
    const cb = '__qp' + (++jn), s = document.createElement('script');
    const done = () => { clearTimeout(timer); delete window[cb]; s.remove(); };
    const timer = setTimeout(() => { done(); reject(new Error('timeout')); }, 8000);
    window[cb] = (d) => { done(); resolve(d); };
    s.onerror = () => { done(); reject(new Error('network')); };
    s.src = url + '&callback=' + cb;
    document.head.appendChild(s);
  });
  const toShow = (r) => ({ id: String(r.collectionId), name: r.collectionName, author: r.artistName || '', art: r.artworkUrl600 || r.artworkUrl100 || '', genre: r.primaryGenreName || '', count: r.trackCount || 0 });
  const sampleSearch = (term) => {
    const t = term.toLowerCase();
    return SAMPLE.shows.filter((s) => (s.name + ' ' + s.author + ' ' + s.genre).toLowerCase().includes(t) || t.split(' ').every((w) => (s.name + s.genre).toLowerCase().includes(w)));
  };
  const searchShows = (term) => {
    if (V.demo) return Promise.resolve(sampleSearch(term));
    return jsonp('https://itunes.apple.com/search?media=podcast&entity=podcast&limit=25&term=' + encodeURIComponent(term))
      .then((d) => (d.results || []).filter((r) => r.collectionId).map(toShow));
  };
  const loadEpisodes = (show, force) => {
    if (show.sample) { EP[show.id] = { t: Date.now(), list: SAMPLE.episodes[show.id] || [] }; return Promise.resolve(EP[show.id].list); }
    const c = EP[show.id];
    if (!force && c && Date.now() - c.t < STALE) return Promise.resolve(c.list);
    if (V.loading[show.id]) return V.loading[show.id];
    const p = jsonp(`https://itunes.apple.com/lookup?id=${show.id}&media=podcast&entity=podcastEpisode&limit=60`).then((d) => {
      const list = (d.results || []).filter((r) => r.wrapperType === 'podcastEpisode' && r.episodeUrl).map((r) => ({
        id: String(r.trackId), showId: show.id, title: r.trackName, date: r.releaseDate, dur: Math.round((r.trackTimeMillis || 0) / 1000),
        audio: r.episodeUrl, art: r.artworkUrl600 || '', desc: (r.shortDescription || r.description || '').slice(0, 400) }));
      EP[show.id] = { t: Date.now(), list }; persist(); return list;
    }).finally(() => { delete V.loading[show.id]; render(); });
    V.loading[show.id] = p;
    return p;
  };
  const refreshAll = (force) => Promise.allSettled(S.shows.map((s) => loadEpisodes(s, force)));

  // ---------- Helpers ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const showById = (id) => S.shows.find((s) => s.id === id) || (V.show && V.show.id === id ? V.show : null) || SAMPLE.shows.find((s) => s.id === id);
  const isAdded = (id) => S.shows.some((s) => s.id === id);
  const epsOf = (id) => (EP[id] ? EP[id].list : []);
  const allEps = () => S.shows.flatMap((s) => epsOf(s.id)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const findEp = (id) => S.started[id] || S.saved.find((e) => e.id === id) || Object.values(EP).flatMap((c) => c.list).find((e) => e.id === id);
  const upNext = () => allEps().filter((e) => e.id !== S.current && !S.finished.includes(e.id)).slice(0, 20);
  const newCount = (s) => epsOf(s.id).filter((e) => !S.finished.includes(e.id) && !S.positions[e.id] && (!S.seen[s.id] || e.date > S.seen[s.id])).length;
  const mins = (s) => { const m = Math.max(1, Math.round(s / 60)); return m >= 60 ? `${Math.floor(m / 60)} hr${m % 60 ? ' ' + (m % 60) + ' min' : ''}` : m + ' min'; };
  const clock = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
  const day = (iso) => {
    if (!iso) return ''; const d = new Date(iso), now = new Date(), diff = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
    if (diff <= 0) return 'Today'; if (diff === 1) return 'Yesterday'; if (diff < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
    return d.toLocaleDateString(undefined, d.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  };
  const cover = (url, size, extra = '') => `<span class="cover" style="${size ? `width:${size}px;height:${size}px;` : ''}${url ? `background-image:url(&quot;${esc(url)}&quot;)` : ''};${extra}" aria-hidden="true"></span>`;
  const artOf = (e) => e.art || (showById(e.showId) || {}).art || '';

  const svg = (d, s = 22, w = 2.2) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    play: (s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>`,
    pause: (s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1.2"/><rect x="14" y="4.5" width="4" height="15" rx="1.2"/></svg>`,
    plus: (s = 20, w = 2.4) => svg('<path d="M12 5v14M5 12h14"/>', s, w),
    check: (s = 16) => svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', s, 2.6),
    search: (s = 22) => svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>', s),
    x: (s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor" opacity=".9"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="var(--bg)" stroke-width="2" stroke-linecap="round"/></svg>`,
    back: svg('<path d="M15 5l-7 7 7 7"/>', 24, 2.4),
    down: svg('<path d="M6 9.5l6 6 6-6"/>', 22, 2.4),
    chev: svg('<path d="M9 6l6 6-6 6"/>', 16, 2.2),
    feed: svg('<path d="M4 6h16M4 12h16M4 18h10"/>'),
    grid: svg('<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>'),
    bookmark: (on, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5h11a1 1 0 0 1 1 1v16l-6.5-4.2-6.5 4.2v-16a1 1 0 0 1 1-1z"/></svg>`,
    gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>', 22, 1.9),
    rew: svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4v4h4"/>', 34, 1.8),
    fwd: svg('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4v4h-4"/>', 34, 1.8),
    share: svg('<path d="M12 15V3.5M7.5 8L12 3.5 16.5 8"/><path d="M5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7"/>', 22, 2),
    dl: svg('<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19.5h14"/>', 22, 2),
    moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>', 22, 2),
    clock: svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2"/>', 18, 2),
    chat: svg('<path d="M5 18.5V6.5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9z"/>', 22, 2),
    headphones: (s = 30) => svg('<path d="M5 15v-3a7 7 0 0 1 14 0v3"/><rect x="4" y="14" width="4" height="6" rx="1.6" fill="currentColor"/><rect x="16" y="14" width="4" height="6" rx="1.6" fill="currentColor"/>', s, 2),
  };

  // ---------- Pieces ----------
  const searchField = (ph, id = 'q') => `<label class="search-field">${I.search(20)}
      <input id="${id}" type="search" enterkeyhint="search" value="${esc(V.q)}" placeholder="${esc(ph)}" aria-label="Search podcasts" autocomplete="off" autocorrect="off" spellcheck="false">
      <button class="search-clear" data-act="clearQ" aria-label="Clear search" ${V.q ? '' : 'hidden'}>${I.x(18)}</button></label>`;
  const IDEAS = [...(window.QP_PREVIEW ? ['Hashevaynu'] : []), 'News', 'Comedy', 'True crime', 'Technology', 'History', 'Business', 'Health', 'Sports', 'Science', 'Kids'];
  const sampleIdeas = () => `<div class="chips" style="justify-content:center">${['Hashevaynu', 'History', 'Comedy', 'Science', 'Kids'].map((t) => `<button class="chip" data-act="idea" data-arg="${t}">${t}</button>`).join('')}</div>`;
  const ideas = () => `<div class="chips">${IDEAS.map((t) => `<button class="chip" data-act="idea" data-arg="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
  const BROWSE = [['News', '#0F172A'], ['Comedy', '#B45309'], ['True crime', '#334155'], ['Technology', '#15803D'], ['History', '#C2410C'], ['Science', '#BE185D'], ['Business', '#0E7490'], ['Kids', '#7C3AED']];

  const showRow = (s) => {
    const on = isAdded(s.id);
    return `<div class="row"><button class="row-main" data-act="openShow" data-arg="${esc(s.id)}">${cover(s.art, 60, 'border-radius:12px')}
      <span class="row-text"><span class="row-title">${esc(s.name)}</span><span class="row-meta">${esc(s.author)}</span><span class="row-meta">${esc([s.genre, s.count ? s.count + ' episodes' : ''].filter(Boolean).join(' · '))}</span></span></button>
      <button class="add-btn ${on ? 'on' : ''}" data-act="toggleShow" data-arg="${esc(s.id)}" aria-pressed="${on}" aria-label="${on ? 'Remove ' : 'Add '}${esc(s.name)}">${on ? I.check(14) + 'Added' : I.plus(14) + 'Add'}</button></div>`;
  };
  const showResults = () => {
    if (V.searching && !V.results) return '<div class="spinner" role="status" aria-label="Searching"></div>';
    if (V.searchErr) return `<div class="empty"><p>Couldn’t reach the podcast directory. Check your connection and try again.</p><button class="pill solid" data-act="retrySearch">Try again</button></div>`;
    if (!V.results) return '';
    if (!V.results.length) return V.demo
      ? `<div class="empty"><p>“${esc(V.q)}” isn’t in the sample shows. This preview can’t reach the real podcast directory, so only sample shows can be found. Try one of these:</p>${sampleIdeas()}</div>`
      : `<div class="empty"><p>No shows found for “${esc(V.q)}”. Try the show’s name or its host.</p></div>`;
    return V.results.map(showRow).join('');
  };
  const epMatches = () => { const t = V.q.trim().toLowerCase(); return t ? allEps().filter((e) => e.title.toLowerCase().includes(t)).slice(0, 30) : []; };

  const epRow = (e, showArt = true, preview = false) => {
    const show = showById(e.showId) || {}, pos = S.positions[e.id] || 0, done = S.finished.includes(e.id), cur = S.current === e.id;
    const left = pos && e.dur ? `${mins(e.dur - pos)} left` : e.dur ? mins(e.dur) : '';
    const tag = preview ? 'div' : 'button';
    return `<div class="row ${done ? 'done' : ''}"><${tag} class="row-main" ${preview ? '' : `data-act="playOpen" data-arg="${esc(e.id)}"`}>${showArt ? cover(artOf(e), 56) : ''}
      <span class="row-text"><span class="row-meta">${esc(showArt ? (show.name || '') + ' · ' + day(e.date) : day(e.date))}</span><span class="row-title">${esc(e.title)}</span>
      <span class="row-meta">${done ? 'Played' : esc(left)}${S.dl[e.id] === 2 ? ' · Downloaded' : ''}</span>${pos && !done && e.dur ? `<span class="bar"><i style="width:${Math.min(100, pos / e.dur * 100)}%"></i></span>` : ''}</span></${tag}>
      ${preview ? '' : `<button class="play-btn" data-act="play" data-arg="${esc(e.id)}" aria-label="${cur && V.playing ? 'Pause' : 'Play'} ${esc(e.title)}">${cur && V.playing ? I.pause(16) : I.play(16)}</button>`}</div>`;
  };

  // ---------- Onboarding: welcome, with search right on it ----------
  const welcome = () => {
    const n = S.shows.length;
    return `<section class="welcome ${fx('welcome')}">
      <div class="welcome-top"><img class="logo" src="${ICON}" alt="">
        <div><h1>Welcome to SimplePod</h1><p class="sub" style="font-size:16px;margin-top:6px">Search for the podcasts you love and add them. No ads, no noise.</p></div>
        ${searchField('Show name, host or topic')}${V.q ? '' : ideas()}</div>
      <div class="welcome-list" id="results">${V.demo && V.results ? '<p class="demo-note">Preview: only sample shows can be found here. Real search works once SimplePod is online.</p>' : ''}${showResults()}</div>
      <div class="welcome-foot">${n ? `<div class="picked" aria-hidden="true">${S.shows.map((s) => cover(s.art, 34)).join('')}</div>` : ''}
        <button class="pill solid big" data-act="finish" ${n ? '' : 'disabled'}>${n ? `Continue with ${n} show${n > 1 ? 's' : ''}` : 'Add a show to continue'}</button></div></section>`;
  };

  // ---------- Tabs ----------
  const headBtns = () => `<button class="icon-btn" data-act="goFind" data-arg="all" aria-label="Search">${I.search(22)}</button>`;
  const feed = () => {
    const header = `<div class="head"><h1 class="title">Feed</h1>${headBtns()}</div>`;
    if (!S.shows.length) return header + `<div class="empty"><span class="empty-ico">${I.headphones()}</span><h2>Your feed is quiet</h2><p>Add the shows you want, and their new episodes show up here.</p>
      <button class="pill solid" data-act="goFind" data-arg="shows">${I.plus(16)}Add a show</button></div>`;
    const eps = allEps(), loading = Object.keys(V.loading).length;
    if (!eps.length) return header + (loading ? '<div class="spinner" role="status" aria-label="Loading episodes"></div>' : '<div class="empty"><p>No episodes yet. Pull down to refresh.</p></div>');
    const hero = eps.find((e) => !S.finished.includes(e.id)) || eps[0], hs = showById(hero.showId) || {};
    const cont = Object.keys(S.positions).filter((id) => !S.finished.includes(id) && S.started[id] && S.positions[id] > 20).map((id) => S.started[id]).slice(0, 10);
    const heroPlaying = S.current === hero.id && V.playing;
    return header + `<div class="feed-top ${cont.length ? 'has-cont' : ''}">
      <div class="hero"><div class="hero-top">${cover(artOf(hero), 84)}<div style="min-width:0"><p class="hero-kicker">Newest · ${esc(hs.name || '')}</p><p class="hero-title">${esc(hero.title)}</p></div></div>
        <div class="hero-actions"><button class="pill white" data-act="playOpen" data-arg="${esc(hero.id)}">${heroPlaying ? I.pause(16) : I.play(16)}${heroPlaying ? 'Pause' : S.positions[hero.id] ? 'Resume' : 'Play'}</button>
          <span class="meta">${esc(day(hero.date))} · ${esc(mins(hero.dur || 60))}</span></div></div>
      ${cont.length ? `<div class="feed-cont"><div class="sec-head"><h2 class="h2">Continue listening</h2></div><div class="hscroll">${cont.map((e) => {
        const p = e.dur ? Math.min(100, (S.positions[e.id] || 0) / e.dur * 100) : 0;
        return `<button class="cont" data-act="playOpen" data-arg="${esc(e.id)}">${cover(artOf(e), 52)}<span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px"><span class="cont-title">${esc(e.title)}</span><span class="bar"><i style="width:${p}%"></i></span></span></button>`; }).join('')}</div></div>` : ''}</div>
      <div class="sec-head"><h2 class="h2">Your shows</h2><button class="link" data-act="tab" data-arg="series">See all</button></div>
      <div class="hscroll">${S.shows.map((s) => { const n = newCount(s); return `<button class="tile" data-act="openShow" data-arg="${esc(s.id)}"><span class="cover" style="background-image:url(&quot;${esc(s.art)}&quot;)">${n ? `<span class="badge">${n > 9 ? '9+' : n} new</span>` : ''}</span><span class="tile-name">${esc(s.name)}</span></button>`; }).join('')}
        <button class="tile" data-act="goFind" data-arg="shows"><span class="cover add-cover">${I.plus(30)}Add a show</span></button></div>
      <div class="sec-head"><h2 class="h2">Latest</h2></div>
      <div class="cols">${eps.filter((e) => e.id !== hero.id).slice(0, 60).map((e) => epRow(e)).join('')}</div>`;
  };
  const series = () => `<div class="head"><h1 class="title">Series</h1>${headBtns()}</div>
      <p class="pad sub" style="margin:0 0 16px">${S.shows.length ? `${S.shows.length} show${S.shows.length > 1 ? 's' : ''} you follow` : 'Shows you add appear here'}</p>
      <div class="grid">${S.shows.map((s) => { const n = newCount(s); return `<button class="show-tile" data-act="openShow" data-arg="${esc(s.id)}"><span class="cover" style="background-image:url(&quot;${esc(s.art)}&quot;)">${n ? `<span class="badge">${n > 9 ? '9+' : n} new</span>` : ''}</span><span class="show-name">${esc(s.name)}</span></button>`; }).join('')}
        <button class="show-tile" data-act="goFind" data-arg="shows"><span class="cover add-cover">${I.plus(34)}</span><span class="show-name">Add a show</span></button></div>`;

  const find = () => {
    const hasQ = !!V.q.trim(), eps = hasQ && V.scope !== 'shows' ? epMatches() : [];
    let body;
    if (!hasQ) {
      body = `${S.recent.length ? `<div class="sec-head" style="margin-top:4px"><h2 class="h2">Recent</h2><button class="link" data-act="clearRecent">Clear</button></div>
        ${S.recent.map((r) => `<button class="recent" data-act="idea" data-arg="${esc(r)}">${I.clock(18)}${esc(r)}</button>`).join('')}` : ''}
        ${V.demo ? '<p class="demo-note" style="padding-top:0">Preview: only sample shows can be found here. Real search works once SimplePod is online.</p>' : ''}
        <div class="sec-head"><h2 class="h2">Browse</h2></div>
        <div class="browse">${BROWSE.map(([t, c]) => `<button class="browse-tile" style="background:${c}" data-act="idea" data-arg="${esc(t)}">${I.headphones(28)}${esc(t)}</button>`).join('')}</div>`;
    } else if (V.scope === 'episodes') {
      body = eps.length ? eps.map((e) => epRow(e)).join('') : `<div class="empty"><p>No episodes of your shows match “${esc(V.q)}”.</p></div>`;
    } else {
      const shows = `${V.demo && V.results ? '<p class="demo-note">Preview: only sample shows can be found here. Real search works once SimplePod is online.</p>' : ''}${showResults()}`;
      body = V.scope === 'shows' ? shows : `<div class="sec-head" style="margin-top:4px"><h2 class="h2">Shows</h2></div>${shows}
        ${eps.length ? `<div class="sec-head"><h2 class="h2">Episodes of your shows</h2></div>${eps.slice(0, 10).map((e) => epRow(e)).join('')}` : ''}`;
    }
    return `<div id="results" class="cols">${body}</div>`;
  };
  const findChrome = () => `<div class="scope-bar"><div class="scope glass" role="group" aria-label="Search in">${[['all', 'All'], ['shows', 'Shows'], ['episodes', 'Episodes']].map(([k, l]) =>
      `<button aria-pressed="${V.scope === k}" data-act="scope" data-arg="${k}">${l}</button>`).join('')}</div></div>
    <div class="dock">${searchField(V.scope === 'episodes' ? 'Search your episodes' : 'Find a podcast to add')}</div>`;

  const saved = () => {
    const list = V.savedTab === 'next' ? upNext() : S.saved;
    return `<div class="head"><h1 class="title">Saved</h1>${headBtns()}</div>
      <div class="seg" role="group" aria-label="Saved lists">${[['next', 'Up Next'], ['saved', 'Saved']].map(([k, l]) => `<button aria-pressed="${V.savedTab === k}" data-act="savedTab" data-arg="${k}">${l}</button>`).join('')}</div>
      ${V.savedTab === 'next' ? `<p class="hint">${S.autoNext ? 'New episodes from your shows. The next one plays when the current one ends.' : 'New episodes from your shows. Turn on “Play next automatically” in Settings to keep listening.'}</p>` : ''}
      ${list.length ? `<div class="cols">${list.map((e) => epRow(e)).join('')}</div>` : V.savedTab === 'next'
        ? `<div class="empty"><span class="empty-ico">${I.headphones()}</span><h2>You’re all caught up</h2><p>New episodes from your shows land here.</p></div>`
        : `<div class="empty"><span class="empty-ico">${I.bookmark(false, 28)}</span><h2>Nothing saved yet</h2><p>Tap Save in the player to keep an episode for later.</p></div>`}`;
  };
  const settings = () => `<div class="head"><h1 class="title">Settings</h1></div>
      <a class="feedback-card maker-card top" href="https://designbydaniel.com" target="_blank" rel="noopener"><span class="feedback-icon maker-icon">D</span><span class="grow" style="flex:1"><span style="display:block;font-weight:600">App Design by Daniel</span><span class="row-meta" style="white-space:normal">designbydaniel.com</span></span><span style="color:var(--chevron)">${I.chev}</span></a>
      <div class="set-cols"><div><p class="label">Appearance</p><div class="group"><div class="group-row" style="display:block"><div class="seg three" role="group" aria-label="Appearance">${[['system', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) =>
        `<button aria-pressed="${S.theme === k}" data-act="theme" data-arg="${k}">${l}</button>`).join('')}</div></div></div>
      <p class="label">Listening</p><div class="group">
        <button class="group-row" data-act="autoNext" role="switch" aria-checked="${S.autoNext}"><span class="grow">Play next automatically<small>Plays the next episode in Up Next</small></span><span class="switch" data-on="${S.autoNext}" aria-hidden="true"></span></button></div></div>
      <div><p class="label">Notifications</p><div class="group">
        <button class="group-row" data-act="notify" role="switch" aria-checked="${S.notify}"><span class="grow">New episodes<small>From the shows you follow</small></span><span class="switch" data-on="${S.notify}" aria-hidden="true"></span></button></div>
      <p class="foot-note">Off unless you turn it on. At most one a day, never at night.</p>
      <button class="feedback-card" data-act="feedback"><span class="feedback-icon">${I.chat}</span><span class="grow" style="flex:1"><span style="display:block;font-weight:600">Send us feedback</span><span class="row-meta" style="white-space:normal">Ideas, bugs, a show that won’t load</span></span><span style="color:var(--chevron)">${I.chev}</span></button></div></div>
      <p class="app-foot">SimplePod 0.2 · No ads, no tracking</p>`;

  const showPage = () => {
    const s = V.show, on = isAdded(s.id), list = EP[s.id] ? EP[s.id].list : null, pre = !!V.step;
    return `<section class="screen stack ${fx('show-' + s.id)}" style="z-index:${pre ? 15 : 5}">
      <div class="scroll ${S.current && !pre ? 'with-mini' : ''}" data-key="show-${esc(s.id)}" style="${pre ? 'bottom:0' : ''}">
        <div class="pad"><button class="back" data-act="closeShow">${I.back}Back</button></div>
        <div class="show-hero">${cover(s.art, 196)}<h1>${esc(s.name)}</h1><p class="muted" style="font-size:15px">${esc(s.author)}</p>
          <p class="row-meta">${esc([s.genre, s.count ? s.count + ' episodes' : ''].filter(Boolean).join(' · '))}</p>
          <div class="show-actions">${!pre && list && list.length ? `<button class="pill solid" data-act="playOpen" data-arg="${esc(list[0].id)}">${I.play(16)}Play latest</button>` : ''}
            <button class="pill ${on ? 'fill' : 'solid'}" style="min-width:140px" data-act="toggleShow" data-arg="${esc(s.id)}" aria-pressed="${on}">${on ? I.check(16) + 'Following' : I.plus(16) + 'Add show'}</button></div></div>
        <div class="sec-head"><h2 class="h2">${pre ? 'Latest episodes' : 'Episodes'}</h2></div>
        ${list ? (list.length ? `<div class="cols">${list.slice(0, pre ? 5 : 60).map((e) => epRow(e, false, pre)).join('')}</div>` : '<div class="empty"><p>This show has no episodes we can play.</p></div>') : (V.loading[s.id] ? '<div class="spinner" role="status" aria-label="Loading episodes"></div>' : `<div class="empty"><p>Couldn’t load episodes. Check your connection.</p><button class="pill solid" data-act="openShow" data-arg="${esc(s.id)}">Try again</button></div>`)}
      </div></section>`;
  };

  const TABS = [['feed', 'Feed', I.feed], ['series', 'Series', I.grid], ['add', 'Add', null], ['saved', 'Saved', I.bookmark(false)], ['settings', 'Settings', I.gear]];
  const tabbar = () => `<nav class="tabbar" aria-label="Tabs">${TABS.map(([k, l, ic]) => {
      const cur = V.tab === k && !V.show;
      return k === 'add' ? `<button class="tab tab-add" data-act="goFind" data-arg="shows" aria-label="Add a show" ${cur ? 'aria-current="page"' : ''}><span class="plus">${I.plus(22, 2.6)}</span></button>`
        : `<button class="tab" data-act="tab" data-arg="${k}" aria-label="${l}" ${cur ? 'aria-current="page"' : ''}>${ic}<span class="tab-label">${l}</span></button>`; }).join('')}</nav>`;

  const mini = () => {
    const e = findEp(S.current); if (!e) return '';
    const p = e.dur ? (media.currentTime || S.positions[e.id] || 0) / e.dur : 0;
    return `<div class="mini ${miniShown ? '' : 'anim'}"><button class="mini-open" data-act="openPlayer" aria-label="Open player">${cover(artOf(e), 44)}
      <span class="mini-title">${esc(e.title)}</span></button>
      <button class="icon-btn" data-act="toggle" aria-label="${V.playing ? 'Pause' : 'Play'}">${V.playing ? I.pause(22) : I.play(22)}</button>
      <button class="icon-btn p-skip mini-skip" data-act="skip" data-arg="30" aria-label="Forward 30 seconds">${I.fwd.replace(/34/g, '30')}<b>30</b></button>
      <span class="mini-progress" id="mini-p" style="width:${p * 100}%"></span></div>`;
  };
  const SLEEP = ['Off', '15m', '30m', 'End'];
  const player = () => {
    const e = findEp(S.current); if (!e) return '';
    const show = showById(e.showId) || {}, t = media.currentTime || S.positions[e.id] || 0, d = media.duration || e.dur || 0;
    const isSaved = S.saved.some((x) => x.id === e.id), dl = S.dl[e.id] || 0, nxt = S.autoNext ? upNext()[0] : null;
    return `<div class="sheet-backdrop" data-act="closePlayer"></div>
      <section class="sheet ${sheetShown ? '' : 'anim'}" id="sheet" role="dialog" aria-modal="true" aria-label="Now playing"><span class="grabber" aria-hidden="true"></span>
        <button class="icon-btn sheet-close" data-act="closePlayer" aria-label="Close player">${I.down}</button>
        <span class="cover art ${V.playing ? '' : 'paused'}" style="background-image:url(&quot;${esc(artOf(e))}&quot;)" aria-hidden="true"></span>
        <div class="p-info"><h2 class="p-title">${esc(e.title)}</h2><button class="p-show" data-act="showFromPlayer" data-arg="${esc(e.showId)}">${esc(show.name || '')}</button></div>
        <div style="width:100%"><input class="scrub" id="scrub" type="range" min="0" max="${Math.max(1, Math.floor(d))}" value="${Math.floor(t)}" style="--p:${d ? t / d * 100 : 0}%" aria-label="Position" aria-valuetext="${spoken(t)} of ${spoken(d)}">
          <div class="p-times"><span id="t-now">${clock(t)}</span><span id="t-left">-${clock(d - t)}</span></div></div>
        <div class="p-controls"><button class="p-skip" data-act="skip" data-arg="-15" aria-label="Back 15 seconds">${I.rew}<b>15</b></button>
          <button class="p-play" data-act="toggle" aria-label="${V.playing ? 'Pause' : 'Play'}">${V.playing ? I.pause(34) : I.play(34)}</button>
          <button class="p-skip" data-act="skip" data-arg="30" aria-label="Forward 30 seconds">${I.fwd}<b>30</b></button></div>
        <div class="p-actions">
          <button class="icon-row-btn" data-act="share" data-arg="${esc(e.id)}" aria-label="Share">${I.share}</button>
          <button class="icon-row-btn ${dl === 2 ? 'on' : ''}" data-act="download" aria-label="${['Download', 'Downloading', 'Downloaded, tap to remove'][dl]}">${dl === 1 ? '<span class="mini-spin" aria-hidden="true"></span>' : dl === 2 ? I.check(22) : I.dl}</button>
          <button class="icon-row-btn ${isSaved ? 'on' : ''}" data-act="save" aria-label="${isSaved ? 'Remove from Saved' : 'Save for later'}" aria-pressed="${isSaved}">${I.bookmark(isSaved)}</button>
          <button class="icon-row-btn ${V.sleep ? 'on' : ''}" data-act="sleep" aria-label="Sleep timer ${SLEEP[V.sleep]}" style="font-size:13px">${V.sleep ? SLEEP[V.sleep] : I.moon}</button>
          <button class="icon-row-btn" data-act="rate" aria-label="Playback speed ${S.rate}×">${S.rate}×</button></div>
        ${nxt ? `<p class="p-next">Up next: ${esc(nxt.title)}</p>` : ''}
      </section>`;
  };
  const feedbackSheet = () => `<div class="sheet-backdrop" data-act="closeFeedback"></div>
    <section class="sheet anim feedback-sheet" role="dialog" aria-modal="true" aria-label="Send feedback" style="align-items:stretch;touch-action:auto;user-select:auto"><span class="grabber" aria-hidden="true"></span>
      <button class="icon-btn sheet-close" data-act="closeFeedback" aria-label="Close">${I.down}</button>
      <h2 class="h2" style="margin-top:22px">Send us feedback</h2><p class="sub">What would make SimplePod better?</p>
      <textarea id="fb" placeholder="Type here" aria-label="Your feedback"></textarea>
      <button class="pill solid big" data-act="sendFeedback">Send</button></section>`;

  // ---------- Render ----------
  let miniShown = false, sheetShown = false, seen = new Set(), seenNow = new Set();
  // Fade a screen in only the first time it appears, not on every update.
  const fx = (k) => { seenNow.add(k); return seen.has(k) ? '' : 'fade-in'; };
  function render() {
    const scrolls = {}; app.querySelectorAll('[data-key]').forEach((el) => { scrolls[el.dataset.key] = el.scrollTop; });
    const wl = app.querySelector('.welcome-list'), wlTop = wl ? wl.scrollTop : 0;
    const act = document.activeElement, focusQ = act && act.id === 'q', sel = focusQ ? [act.selectionStart, act.selectionEnd] : null;
    const was = act && act !== document.body && app.contains(act) && !focusQ ? focusKey(act) : null;
    const screenBefore = lastScreen, dialogBefore = dialogOpen();
    let html;
    if (V.step) html = welcome() + (V.show ? showPage() : '');
    else {
      const isFind = V.tab === 'add', body = V.tab === 'feed' ? feed() : V.tab === 'series' ? series() : isFind ? find() : V.tab === 'saved' ? saved() : settings();
      html = `<section class="screen ${isFind ? 'find' : ''} ${V.tab === 'settings' ? 'grouped' : ''}"><div class="scroll ${S.current ? 'with-mini' : ''}" data-key="${V.tab}${isFind ? '-' + V.scope : ''}">${body}</div>${isFind ? findChrome() : ''}</section>
        ${V.show ? showPage() : ''}${S.current && !(isFind && !V.show) ? mini() : ''}${tabbar()}${V.playerOpen && S.current ? player() : ''}${V.feedback ? feedbackSheet() : ''}`;
    }
    if (V.toast) html += `<div class="toast" aria-hidden="true">${esc(V.toast)}</div>`;
    app.innerHTML = html;
    seen = seenNow; seenNow = new Set();
    app.classList.toggle('sheet-up', (V.playerOpen && !!S.current || V.feedback) && !V.step);
    app.classList.toggle('sheet-in', V.playerOpen && !sheetShown);
    miniShown = !!S.current && !V.step; sheetShown = V.playerOpen;
    app.querySelectorAll('[data-key]').forEach((el) => { if (scrolls[el.dataset.key]) el.scrollTop = scrolls[el.dataset.key]; });
    const wl2 = app.querySelector('.welcome-list'); if (wl2) wl2.scrollTop = wlTop;
    const q = document.getElementById('q');
    if (q && focusQ) { q.focus(); try { q.setSelectionRange(sel[0], sel[1]); } catch (e) { /* type=search */ } }
    // Everything behind an open sheet is out of reach for keyboard and screen readers.
    const dlg = app.querySelector('[role=dialog]');
    if (dlg) app.querySelectorAll(':scope > :not(.sheet):not(.sheet-backdrop):not(.toast)').forEach((el) => el.setAttribute('inert', ''));
    if (dlg && !dialogBefore) { opener = was; const c = dlg.querySelector('.sheet-close'); if (c) c.focus({ preventScroll: true }); }
    else if (!dlg && dialogBefore) restoreFocus(opener);
    else if (screenKey() !== screenBefore && was) { // a new screen: start reading from its heading
      const top = app.querySelector('.screen.stack') || app.querySelector('.welcome') || app.querySelector('.screen'), h1 = top && top.querySelector('h1');
      if (h1) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); } }
    else if (was) restoreFocus(was);
    lastScreen = screenKey();
  }
  let opener = null, lastScreen = '';
  const focusKey = (el) => { if (el.tagName === 'H1') return 'h1'; const b = el.closest('[data-act], input, textarea, a'); if (!b) return null; return b.id ? '#' + b.id : b.dataset.act ? `[data-act="${b.dataset.act}"]${b.dataset.arg != null ? `[data-arg="${CSS.escape(b.dataset.arg)}"]` : ''}` : null; };
  const restoreFocus = (k) => { if (!k) return; if (k === 'h1') { const top = app.querySelector('.screen.stack') || app.querySelector('.welcome') || app.querySelector('.screen'), h = top && top.querySelector('h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } return; } try { const dlg = app.querySelector('[role=dialog]'); const el = (dlg || app).querySelector(k); if (el) el.focus({ preventScroll: true }); } catch (e) { /* stale selector */ } };
  const screenKey = () => V.step ? 'w' + (V.show ? V.show.id : '') : V.tab + (V.show ? '/' + V.show.id : '');
  const dialogOpen = () => !!app.querySelector('[role=dialog]');
  const live = document.getElementById('live');
  const announce = (m) => { if (!live) return; live.textContent = ''; setTimeout(() => { live.textContent = m; }, 60); };
  const spoken = (sec) => { sec = Math.max(0, Math.floor(sec || 0)); const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, x = sec % 60; return [h ? h + (h === 1 ? ' hour' : ' hours') : '', m ? m + (m === 1 ? ' minute' : ' minutes') : '', !h && (x || !m) ? x + (x === 1 ? ' second' : ' seconds') : ''].filter(Boolean).join(' '); };
  // Update only the results, so typing never loses focus.
  const renderResults = () => {
    const box = document.getElementById('results');
    if (box) { if (V.step) box.innerHTML = (V.demo && V.results ? '<p class="demo-note">Preview: only sample shows can be found here. Real search works once SimplePod is online.</p>' : '') + showResults(); else box.outerHTML = find(); }
    const clr = app.querySelector('.search-clear'); if (clr) clr.hidden = !V.q;
  };

  // ---------- Search ----------
  let searchTimer, searchSeq = 0;
  const runSearch = (term) => {
    V.q = term; clearTimeout(searchTimer);
    if (!term.trim()) { V.results = null; V.searching = false; V.searchErr = false; return renderResults(); }
    if (!V.step && V.scope === 'episodes') return renderResults();
    V.searching = true; V.searchErr = false; renderResults();
    const seq = ++searchSeq;
    searchTimer = setTimeout(() => {
      searchShows(term.trim()).then((r) => { if (seq !== searchSeq) return; V.results = r; V.searching = false; renderResults(); announce(r.length ? `${r.length} show${r.length === 1 ? '' : 's'} found` : 'No shows found'); })
        .catch(() => { if (seq !== searchSeq) return; V.searching = false; V.searchErr = true; renderResults(); announce('Couldn’t reach the podcast directory'); });
    }, 300);
  };
  const remember = (t) => { t = t.trim(); if (!t) return; S.recent = [t, ...S.recent.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 6); persist(); };
  app.addEventListener('input', (ev) => {
    if (ev.target.id === 'q') { const had = !!V.q; runSearch(ev.target.value); if (had !== !!V.q && V.step) render(); }
    if (ev.target.id === 'scrub') { media.currentTime = +ev.target.value; tick(); }
  });
  app.addEventListener('keydown', (ev) => { if (ev.target.id === 'q' && ev.key === 'Enter') { remember(ev.target.value); ev.target.blur(); } });
  // Sheets: Escape closes, and Tab stays inside until they close.
  document.addEventListener('keydown', (ev) => {
    const dlg = app.querySelector('[role=dialog]'); if (!dlg) return;
    if (ev.key === 'Escape') { ev.preventDefault(); if (V.feedback) A.closeFeedback(); else A.closePlayer(); return; }
    if (ev.key !== 'Tab') return;
    const f = [...dlg.querySelectorAll('button:not([disabled]), input, textarea, a[href]')].filter((el) => el.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (ev.shiftKey && (document.activeElement === first || !dlg.contains(document.activeElement))) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && (document.activeElement === last || !dlg.contains(document.activeElement))) { ev.preventDefault(); first.focus(); }
  });
  // Keep the docked search field just above the on-screen keyboard.
  if (window.visualViewport) {
    const kb = () => { const h = window.innerHeight - visualViewport.height - visualViewport.offsetTop;
      app.style.setProperty('--kb', (h > 80 && h < window.innerHeight * 0.6 ? h : 0) + 'px'); };
    visualViewport.addEventListener('resize', kb); visualViewport.addEventListener('scroll', kb);
  }

  // ---------- Actions ----------
  const toast = (m) => { V.toast = m; announce(m); render(); clearTimeout(toast.t); toast.t = setTimeout(() => { V.toast = ''; render(); }, 2000); };
  const lookupShow = (id) => showById(id) || (V.results || []).find((s) => s.id === id);
  const markSeen = (s) => { const l = epsOf(s.id); if (l.length) S.seen[s.id] = l[0].date; };
  const A = {
    finish: () => { S.onboarded = true; V.step = null; V.show = null; V.tab = 'feed'; V.q = ''; V.results = null; persist(); render(); refreshAll(); },
    idea: (t) => { remember(t); if (!V.step && V.scope === 'episodes') V.scope = 'all'; V.q = t; runSearch(t); render(); },
    retrySearch: () => runSearch(V.q),
    clearQ: () => { runSearch(''); if (!V.step) render(); const q = document.getElementById('q'); if (q) q.focus(); },
    clearRecent: () => { S.recent = []; persist(); render(); },
    scope: (k) => { V.scope = k; render(); if (V.q.trim() && k !== 'episodes' && !V.results) runSearch(V.q); },
    toggleShow: (id) => {
      const s = lookupShow(id); if (!s) return;
      if (isAdded(id)) { S.shows = S.shows.filter((x) => x.id !== id); toast('Removed ' + s.name); }
      else { S.shows = [...S.shows, s]; loadEpisodes(s).then(() => render()).catch(() => {}); if (!V.step) toast('Added to your feed'); }
      persist(); render();
    },
    openShow: (id) => { const s = lookupShow(id); if (!s) return; V.show = s; const pr = loadEpisodes(s); render(); pr.then(() => { if (isAdded(s.id)) { markSeen(s); persist(); } render(); }).catch(() => render()); },
    closeShow: () => { V.show = null; render(); },
    tab: (k) => { V.tab = k; V.show = null; render(); },
    goFind: (scope) => { V.tab = 'add'; V.show = null; V.scope = scope || 'all'; render(); setTimeout(() => { const q = document.getElementById('q'); if (q && !V.q && matchMedia('(pointer: fine)').matches) q.focus(); }, 50); },
    savedTab: (k) => { V.savedTab = k; render(); },
    theme: (k) => { S.theme = k; applyTheme(); persist(); render(); },
    autoNext: () => { S.autoNext = !S.autoNext; persist(); render(); },
    notify: () => { S.notify = !S.notify; persist(); toast(S.notify ? 'We’ll tell you about new episodes' : 'Notifications off'); },
    feedback: () => { V.feedback = true; render(); },
    closeFeedback: () => { V.feedback = false; render(); },
    sendFeedback: () => { const t = (document.getElementById('fb') || {}).value || ''; V.feedback = false; toast(t.trim() ? 'Thanks for the feedback' : 'Nothing to send'); },
    play: (id) => playEpisode(id),
    playOpen: (id) => { if (S.current !== id || !V.playing) playEpisode(id, true); V.playerOpen = true; render(); },
    openPlayer: () => { V.playerOpen = true; render(); },
    closePlayer: () => { V.playerOpen = false; render(); },
    showFromPlayer: (id) => { V.playerOpen = false; A.openShow(id); },
    toggle: () => { if (!media.src && S.current) return playEpisode(S.current, true); media.paused ? media.play().catch(() => {}) : media.pause(); },
    skip: (n) => skip(+n),
    rate: () => { const r = [1, 1.25, 1.5, 2, 0.75]; S.rate = r[(r.indexOf(S.rate) + 1) % r.length]; media.playbackRate = S.rate; persist(); render(); },
    sleep: () => { V.sleep = (V.sleep + 1) % 4; clearTimeout(sleepTimer); if (V.sleep === 1 || V.sleep === 2) sleepTimer = setTimeout(() => { media.pause(); V.sleep = 0; render(); }, (V.sleep === 1 ? 15 : 30) * 60000); render(); },
    save: () => { const e = findEp(S.current); if (!e) return; const on = S.saved.some((x) => x.id === e.id); S.saved = on ? S.saved.filter((x) => x.id !== e.id) : [e, ...S.saved]; persist(); toast(on ? 'Removed from Saved' : 'Saved for later'); },
    // Downloads are shown as a design for now; real offline audio comes later.
    download: () => { const id = S.current, st = S.dl[id] || 0; if (st === 2) { delete S.dl[id]; persist(); return toast('Download removed'); } S.dl[id] = 1; render(); setTimeout(() => { S.dl[id] = 2; persist(); render(); }, 1500); },
    share: async (id) => {
      const e = findEp(id), show = e && showById(e.showId); if (!e) return;
      const url = show && show.sample ? 'https://soundcloud.com/user-964674366-190790323' : `https://podcasts.apple.com/podcast/id${e.showId}?i=${e.id}`;
      try { if (navigator.share) await navigator.share({ title: e.title, text: `${e.title} · ${show ? show.name : ''}`, url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch (err) { toast('Couldn’t share from here'); }
    },
  };
  // Tapping a result while the keyboard is up: keep the field focused so the keyboard doesn't drop and shift the button away mid-tap.
  app.addEventListener('mousedown', (ev) => { if (document.activeElement && document.activeElement.id === 'q' && ev.target.closest('#results [data-act], .welcome-foot [data-act]')) ev.preventDefault(); });
  app.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]'); if (!b || b.disabled) return;
    const f = A[b.dataset.act]; if (f) { ev.preventDefault(); f(b.dataset.arg); }
  });

  // ---------- Audio ----------
  // A stand-in player for sample episodes with no audio, so previews still play.
  class SimAudio extends EventTarget {
    constructor() { super(); this.currentTime = 0; this.duration = 0; this.paused = true; this.playbackRate = 1; this.src = ''; this.t = null; }
    load(src, dur) { this.pause(true); this.src = src; this.duration = dur || 1800; this.currentTime = 0; setTimeout(() => this.dispatchEvent(new Event('loadedmetadata')), 0); }
    play() { if (!this.paused) return Promise.resolve(); this.paused = false; this.dispatchEvent(new Event('play'));
      this.t = setInterval(() => { this.currentTime = Math.min(this.duration, this.currentTime + 0.25 * this.playbackRate); this.dispatchEvent(new Event('timeupdate'));
        if (this.currentTime >= this.duration) { this.pause(); this.dispatchEvent(new Event('ended')); } }, 250); return Promise.resolve(); }
    pause(quiet) { clearInterval(this.t); if (this.paused) return; this.paused = true; if (!quiet) this.dispatchEvent(new Event('pause')); }
  }
  const real = new Audio(); real.preload = 'metadata';
  const sim = new SimAudio();
  let media = real, sleepTimer, lastSave = 0;
  const tick = () => {
    const e = findEp(S.current); if (!e) return;
    const t = media.currentTime, d = media.duration || e.dur || 0;
    if (Date.now() - lastSave > 5000 && t > 0) { S.positions[e.id] = Math.floor(t); lastSave = Date.now(); persist(); }
    const mp = document.getElementById('mini-p'); if (mp && d) mp.style.width = (t / d * 100) + '%';
    const sc = document.getElementById('scrub');
    if (sc) { if (document.activeElement !== sc) sc.value = Math.floor(t); sc.setAttribute('aria-valuetext', `${spoken(t)} of ${spoken(d)}`); sc.max = Math.max(1, Math.floor(d)); sc.style.setProperty('--p', (d ? t / d * 100 : 0) + '%'); }
    const n = document.getElementById('t-now'), l = document.getElementById('t-left');
    if (n) n.textContent = clock(t); if (l) l.textContent = '-' + clock(d - t);
  };
  [real, sim].forEach((m) => {
    m.addEventListener('timeupdate', () => { if (m === media) tick(); });
    m.addEventListener('play', () => { if (m === media) { V.playing = true; render(); } });
    m.addEventListener('pause', () => { if (m !== media) return; V.playing = false; if (S.current) { S.positions[S.current] = Math.floor(m.currentTime); persist(); } render(); });
    m.addEventListener('ended', () => {
      if (m !== media) return;
      const id = S.current; if (id && !S.finished.includes(id)) S.finished.push(id); delete S.positions[id]; V.playing = false;
      if (V.sleep === 3) { V.sleep = 0; persist(); return render(); }
      const nxt = S.autoNext && upNext()[0]; persist();
      if (nxt) playEpisode(nxt.id); else render();
    });
  });
  // If a real episode can't load (offline preview), keep the design usable with the stand-in player.
  real.addEventListener('error', () => {
    const e = findEp(S.current); if (!e || media !== real || !real.src) return;
    // Some feeds only serve plain http: try the original address once before giving up.
    if (/^http:/.test(e.audio) && real.src.startsWith('https:')) { const at = real.currentTime; real.src = e.audio; real.addEventListener('loadedmetadata', function once() { real.currentTime = at; real.removeEventListener('loadedmetadata', once); }); real.play().catch(() => {}); return; }
    const show = showById(e.showId);
    if (!window.QP_PREVIEW && !(show && show.sample)) { real.removeAttribute('src'); V.playing = false; toast('Couldn’t play this episode. Try again in a moment.'); return; }
    const start = S.positions[e.id] || 0; real.removeAttribute('src'); media = sim; sim.load('sim:' + e.id, e.dur); sim.playbackRate = S.rate;
    sim.addEventListener('loadedmetadata', function once() { sim.currentTime = start; sim.removeEventListener('loadedmetadata', once); sim.play(); });
  });
  const skip = (n) => { media.currentTime = Math.max(0, Math.min((media.duration || 1e9) - 1, media.currentTime + n)); tick(); };
  function playEpisode(id, keepOpen) {
    const e = findEp(id); if (!e) return;
    if (S.current === id && media.src) { media.paused ? media.play().catch(() => {}) : media.pause(); return; }
    if (S.current && media.src) S.positions[S.current] = Math.floor(media.currentTime);
    media.pause(); S.current = id; S.started[id] = e;
    const keep = new Set([id, ...Object.keys(S.positions)]); Object.keys(S.started).forEach((k) => { if (!keep.has(k)) delete S.started[k]; });
    S.finished = S.finished.filter((x) => x !== id);
    const start = S.positions[id] || 0;
    if (e.audio) { media = real; real.src = e.audio.replace(/^http:/, 'https:'); } else { media = sim; sim.load('sim:' + id, e.dur); }
    media.playbackRate = S.rate;
    if (start) media.addEventListener('loadedmetadata', function once() { media.currentTime = start; media.removeEventListener('loadedmetadata', once); });
    media.play().catch(() => {});
    const show = showById(e.showId) || {};
    if ('mediaSession' in navigator) {
      const art = artOf(e);
      try { navigator.mediaSession.metadata = new MediaMetadata({ title: e.title, artist: show.name || '', album: show.author || '', artwork: art && !art.startsWith('data:') ? [{ src: art, sizes: '600x600' }] : [] }); } catch (err) { /* not supported */ }
      navigator.mediaSession.setActionHandler('play', () => media.play());
      navigator.mediaSession.setActionHandler('pause', () => media.pause());
      navigator.mediaSession.setActionHandler('seekbackward', () => skip(-15));
      navigator.mediaSession.setActionHandler('seekforward', () => skip(30));
    }
    persist(); if (!keepOpen) render();
  }

  // ---------- Swipe the player down to close (from the Hashevaynu prototype) ----------
  let drag = null;
  const behind = () => app.querySelectorAll(':scope > .screen, :scope > .tabbar, :scope > .mini');
  app.addEventListener('pointerdown', (ev) => {
    const sh = ev.target.closest('#sheet');
    if (!sh || ev.target.closest('input[type=range], button, a')) return;
    drag = { sh, y: ev.clientY, t: Date.now(), dy: 0, id: ev.pointerId, moved: false };
  });
  app.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    drag.dy = Math.max(0, ev.clientY - drag.y);
    if (drag.dy > 4 && !drag.moved) { drag.moved = true; try { drag.sh.setPointerCapture(drag.id); } catch (e) { /* not supported */ } }
    const k = Math.min(1, drag.dy / drag.sh.offsetHeight);
    drag.sh.style.transition = 'none'; drag.sh.style.transform = `translateY(${drag.dy}px)`;
    const bd = app.querySelector('.sheet-backdrop'); if (bd) bd.style.opacity = String(1 - k);
    behind().forEach((el) => { el.style.transition = 'none'; el.style.transform = `translateY(calc((var(--top) - 14px) * ${1 - k})) scale(${0.93 + 0.07 * k})`; el.style.filter = `brightness(${0.82 + 0.18 * k})`; });
  });
  const endDrag = () => {
    if (!drag) return;
    const { sh, dy, t } = drag; drag = null;
    const fast = dy / Math.max(1, Date.now() - t) > 0.6, ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
    if (dy > 140 || (fast && dy > 40)) {
      sh.style.transition = `transform 240ms ${ease}`; sh.style.transform = 'translateY(100%)';
      behind().forEach((el) => { el.style.transition = `transform 240ms ${ease}, filter 240ms`; el.style.transform = 'none'; el.style.filter = 'none'; });
      setTimeout(() => { V.playerOpen = false; render(); }, 230);
    } else {
      sh.style.transition = `transform 280ms ${ease}`; sh.style.transform = '';
      const bd = app.querySelector('.sheet-backdrop'); if (bd) bd.style.opacity = '';
      behind().forEach((el) => { el.style.transition = `transform 280ms ${ease}, filter 280ms`; el.style.transform = ''; el.style.filter = ''; });
    }
  };
  app.addEventListener('pointerup', endDrag);
  app.addEventListener('pointercancel', endDrag);

  // ---------- Pull down on the feed to check for new episodes (from the Hashevaynu prototype) ----------
  let pull = null;
  app.addEventListener('touchstart', (ev) => { const sc = ev.target.closest('.scroll[data-key="feed"]'); if (sc && sc.scrollTop <= 0 && !V.playerOpen) pull = { sc, y: ev.touches[0].clientY, dy: 0 }; }, { passive: true });
  app.addEventListener('touchmove', (ev) => {
    if (!pull) return; pull.dy = Math.max(0, ev.touches[0].clientY - pull.y);
    const d = Math.min(pull.dy * 0.5, 80); pull.sc.style.transform = `translateY(${d}px)`;
    let ind = document.getElementById('ptr'); if (!ind) { ind = document.createElement('div'); ind.id = 'ptr'; ind.className = 'ptr'; app.appendChild(ind); }
    ind.style.opacity = Math.min(1, d / 60); ind.style.transform = `translateX(-50%) rotate(${d * 4}deg)`;
  }, { passive: true });
  app.addEventListener('touchend', () => {
    if (!pull) return; const { sc, dy } = pull; pull = null;
    sc.style.transition = 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)'; sc.style.transform = ''; setTimeout(() => { sc.style.transition = ''; }, 320);
    const ind = document.getElementById('ptr'); if (dy * 0.5 < 60) { if (ind) ind.remove(); return; }
    if (ind) ind.classList.add('spin');
    const before = allEps().length;
    Promise.all([refreshAll(true), new Promise((r) => setTimeout(r, 600))]).then(() => {
      const el = document.getElementById('ptr'); if (el) el.remove(); const after = allEps().length;
      toast(after > before && before ? (after - before) + ' new episodes' : 'You’re up to date');
    });
  });

  // ---------- Start ----------
  const ICON = (document.querySelector('link[rel=icon]') || {}).href || 'icon.svg';
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.onboarded) refreshAll(); });
  render();
  if (S.onboarded) refreshAll();
})();
