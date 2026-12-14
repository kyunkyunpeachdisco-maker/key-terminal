/* キー・ターミナル本体
 * 保存は2つに分ける：台帳（秘密でない：リポジトリ名・用途・期限など）と、値（トークン・キー）
 *   key-terminal-ledger  … { v:1, repos:[{repo, app}], tokens:[{id, repo, role, expires, device, added}], keys:[{id, service, expires, device, added}] }
 *   key-terminal-secrets … { <id>: <値> }
 * 値は画面の文・AI に渡す文・URL に出さない。受け渡しと書き出しでは、合言葉で age 暗号にしたものだけを出す
 */
(function () {
  'use strict';
  const APP_VERSION = 'master-791e2b4';
  const { age, qrcode, sealBox } = window.KTVendor;
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---- 対象のアプリとサービス ----
  const ROLES = {
    'owner-rw': { label: '自分用（読み書き）', perm: 'Read and write' },
    'friend-ro': { label: '友達に渡す（読むだけ）', perm: 'Read-only' },
    'friend-rw': { label: '友達に渡す（読み書き）', perm: 'Read and write' },
  };
  const SERVICES = {
    gemini: { name: 'Gemini（Google）', url: 'https://aistudio.google.com/apikey', note: '無料枠あり（カード登録不要）。', ph: 'AIza…' },
    groq: { name: 'Groq', url: 'https://console.groq.com/keys', note: '無料枠あり。', ph: 'gsk_…' },
    youtube: { name: 'YouTube Data API', url: 'https://console.cloud.google.com/apis/credentials', note: 'Google Cloud の「認証情報」で API キーを作り、YouTube Data API v3 を有効にします。', ph: 'AIza…' },
    gtts: { name: '読み上げ（Google Cloud Text-to-Speech）', url: 'https://console.cloud.google.com/apis/credentials', note: 'Google Cloud の「認証情報」で API キーを作り、Text-to-Speech API を有効にします。', ph: 'AIza…' },
  };
  // 登録できるサービスから外したもの（2026-12-13。対象のアプリが使わない）。前に登録したキーは「登録してあるもの」に出して消せるようにし、送る・書き出しには入れない
  const REMOVED = { anthropic: 'Claude（Anthropic）', openai: 'OpenAI', openrouter: 'OpenRouter' };
  const svcName = s => SERVICES[s] ? SERVICES[s].name : REMOVED[s] || s;
  // legacy：アプリが自分で保存している場所（取り込み用）
  const APPS = [
    { id: 'honkowa-soup', name: '本当にあった怖いスープ', path: 'honkowa-soup/', repoName: 'honkowa-soup-data',
      // 友達に渡す読み書き（friend-rw）は新しく作らない（2026-12-13。問題を追加できる招待は共同編集者の招待に変えた）。前に登録した分は、「登録してあるもの」にそのまま出る
      roles: { 'owner-rw': 'honkowa-soup', 'friend-ro': 'honkowa-soup-friends' },
      services: ['gemini', 'groq'],
      // 友達への招待リンク（読むだけ）。アプリの #i= の受け口と同じ形（{ r: リポジトリ, t: トークン, n: 名前 }）で作る
      // can：友達にできること。warn：リンクで読めるもの（{repo} はリポジトリ名）。after：渡すのをやめたあと、友達の端末に残るもの。止め方の文は3アプリ共通（renderInvite）
      invite: { hash: 'i', what: '問題集', nameLabel: '問題集の名前（友達の画面に出ます）',
                can: '友達は、リンクを開くと、本当にあった怖いスープの一覧で、あなたの問題集の問題を遊べます。友達ができるのは遊ぶことだけで、問題の追加は、共同編集者に招待した友達だけができます。',
                warn: 'リンクを知っている人は誰でも、{repo} の問題集を、答えも含めてすべて読めます。',
                after: '友達の端末には、読み込み済みの問題が残ります。新しく足した問題は、友達に届かなくなります。',
                collab: '問題を追加できる招待は、本当にあった怖いスープの中で作ります。共同編集者に招待した友達は、自分の GitHub アカウントで問題を追加します。' },
      // キーごとの使い道（#18）。need：必須か任意か（いつ要るか）
      keyUse: { gemini: { need: 'AI が審判のとき（AI と遊ぶとき）は必須', what: 'AI の審判に使います。' },
                groq: { need: '任意', what: 'Gemini の回数が足りないときの予備に使います。' } },
      keyNone: '人どうしで遊ぶ（誰か1人が出題者になる）ときは、API キーを登録しなくても遊べます。',
      legacy: { repo: 'honkowa-soup-data-repo', token: 'honkowa-soup-github-pat', keys: { gemini: 'honkowa-soup-gemini-api-key', groq: 'honkowa-soup-groq-api-key' } } },
    { id: 'drive-wipe', name: 'ドライブワイプ', path: 'drive-wipe/', repoName: 'drive-wipe-data',
      roles: { 'owner-rw': 'drive-wipe', 'friend-ro': 'drive-wipe-friends' }, services: ['gemini', 'youtube', 'gtts'],
      // 友達への招待リンク（読むだけ）。ドライブワイプの #i= の受け口（見る画面だけ。書き込みは止める）と同じ形で作る。リポジトリを丸ごと渡す（2026-12-14 Inoue 判断）
      invite: { hash: 'i', what: '台本', nameLabel: '台本の持ち主として出す名前（友達の画面に出ます）',
                can: '友達は、リンクを開くと、ドライブワイプの台本の一覧で、あなたの台本を選んで、声つきで再生できます。友達ができるのは見ることだけで、台本づくりと保存は、あなたの画面でだけできます。',
                warn: 'リンクを知っている人は誰でも、{repo} の中身をすべて読めます。台本と声のほかに、台本のもとにした記事の写し、キャラクターの設定、アバターのモデル、これまでの変更の履歴も読めます。',
                after: '友達の端末には、取り込み済みの声が残ります。台本は毎回このリポジトリから読むので、トークンを削除すると、友達は台本を選べなくなります。' },
      // Actions の Secret の行は、保存先の Actions がキーを読むアプリだけに出す（第5弾。怖いスープの保存先には Actions がないので出さない）
      secret: '保存先の Actions が、台本の材料にする動画を記録するときに、Gemini と YouTube Data API のキーを読みます。',
      secretKeys: ['gemini', 'youtube'],   // Secret として送れるキー（watch-video.yml が読む GEMINI_API_KEY・YOUTUBE_API_KEY）
      // 保存先を新しく作ったときの知らせに足す1文（ターミナルが作るのは空のリポジトリで、音声を作るワークフローは入らない）
      madeNote: '音声を作る仕組みは、別に置く必要があります。',
      keyUse: { gemini: { need: '必須', what: '動画の解析と台本づくり、Gemini の声での読み上げに使います。' },
                youtube: { need: '任意', what: '動画のコメントを読み上げるときだけ使います。' },
                gtts: { need: '任意', what: '読み上げを Google Cloud の声にするときだけ使います。' } },
      legacy: { repo: 'drive-wipe-data-repo', token: 'drive-wipe-github-pat', keys: { gemini: 'drive-wipe-gemini-api-key', youtube: 'drive-wipe-yt-api-key', gtts: 'drive-wipe-gtts-api-key' } } },
    { id: 'stock-defense', name: 'Stock Defenders', path: 'stock-defense/', repoName: 'stock-defense-data',
      roles: { 'owner-rw': 'stock-defense', 'friend-ro': 'stock-defense-friends' }, services: [],
      // 友達への招待リンク（読むだけ）。Stock Defenders の #i= の受け口（対局の記録を見る）と同じ形で作る
      invite: { hash: 'i', what: '対局の記録', nameLabel: '記録の持ち主として出す名前（友達の画面に出ます）',
                can: '友達は、リンクを開くと、Stock Defenders の「対局の記録を見る」で、あなたの記録を選んで、1手ずつ見られます。友達ができるのは見ることだけで、記録を書き込めるのは、あなたの保存先のトークンだけです。',
                warn: 'リンクを知っている人は誰でも、{repo} の対局の記録をすべて読めます。記録には、遊んだ人の名前と、記録を保存した端末の名前も入っています。',
                after: '友達は記録を開くたびにこのリポジトリから読むので、トークンを削除すると、友達は記録を選べなくなります。' },
      legacy: { repo: 'stock-defense-data-repo', token: 'stock-defense-github-pat', keys: {} } },
    { id: 'joining-the-living-dead', name: 'Joining the Living Dead', path: 'joining-the-living-dead/', repoName: 'joining-the-living-dead-work',
      roles: { 'owner-rw': 'joining-the-living-dead' }, services: [],
      perms: { 'owner-rw': ['Contents', 'Issues'] },
      alsoRepo: { name: 'joining-the-living-dead-share', when: 'リンクで公開するなら、公開用の' }, // トークンで、作業用と一緒に選ぶリポジトリ（#28）
      legacy: { repo: 'jtld-election-gh-repo', token: 'jtld-election-gh-pat', keys: {} } },
  ];
  const appById = id => APPS.find(a => a.id === id);
  // 一覧から外したアプリ（#20）。この端末に前の登録が残っていれば、「登録してあるもの」に「一覧から外したアプリ」として出し、消せるようにする（消すまでは残る）
  const RETIRED = [{ id: 'ohire', name: 'Ohire' }, { id: 'note-analyzer', name: 'note アナライザー' }];
  // GitHub 連携（GitHub App）。名前は 2026-12-11 に登録した App「key-terminal」（https://github.com/apps/key-terminal）
  const GH_APP_SLUG = 'key-terminal';
  const GH_RELAY = 'https://game-relay.game-relay-worker.workers.dev', GH_API = 'https://api.github.com';
  const LINK_RETURN = 'key-terminal-link-return';
  // 保存先の画面の［非公開で … を作る］：storeMsg＝画面に残す知らせ { app, kind:'pick'|'noperm', made }、storeBusy＝作っている途中
  let storeMsg = null, storeBusy = false;

  // ---- 保存 ----
  const LEDGER = 'key-terminal-ledger', SECRETS = 'key-terminal-secrets', DEVICE = 'key-terminal-device';
  const OWNER = 'key-terminal-github-owner'; // 一度登録したリポジトリの、GitHub のユーザー名（#16。2つ目からの登録で、欄に最初から入れる）
  let warned = false;
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => {
    try { localStorage.setItem(k, v); return true; }
    catch (e) { if (!warned) { warned = true; notice('この端末のブラウザに保存できませんでした（プライベートモードなど）。閉じると消えます。', true); } return false; }
  };
  const readJson = (k, d) => { try { return JSON.parse(lsGet(k) || 'null') || d; } catch (e) { return d; } };
  let ledger = readJson(LEDGER, null);
  if (!ledger || ledger.v !== 1) ledger = { v: 1, repos: [], tokens: [], keys: [] };
  ['repos', 'tokens', 'keys'].forEach(k => { if (!Array.isArray(ledger[k])) ledger[k] = []; });
  let secrets = readJson(SECRETS, {});
  const save = () => { lsSet(LEDGER, JSON.stringify(ledger)); lsSet(SECRETS, JSON.stringify(secrets)); };
  // ほかのタブ（同じ github.io のアプリを含む）で変わったら読み直す
  window.addEventListener('storage', e => {
    if (e.key === LEDGER || e.key === SECRETS) { ledger = readJson(LEDGER, ledger); secrets = readJson(SECRETS, secrets); renderLink(); }
  });
  const device = () => (lsGet(DEVICE) || '').slice(0, 40);
  const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
  const today = () => new Date().toISOString().slice(0, 10);
  const addDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const repoSlug = s => (String(s || '').trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//, '').replace(/^github\.com\//, '')
    .replace(/\.git$/, '').match(/^[\w.-]+\/[\w.-]+/) || [''])[0].replace(/\.git$/, '');
  const sameRepo = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const cleanSecret = v => { v = String(v || '').trim(); return /^[\x21-\x7e]{8,500}$/.test(v) ? v : ''; };

  // 1アプリの保存先は1つ（I-1、2026-12-14 決定）。
  // putRepo：自動で入れるとき（受け取り・連携の読み直し・前の保存の取り込み）。そのアプリに保存先がまだ無いときだけ入れる
  function putRepo(repo, app) {
    if (!ledger.repos.some(x => x.app === app)) ledger.repos.push({ repo, app });
  }
  // setStore：本人が保存先を選んだとき（登録・作成・自分用のトークンの登録）。新しいほうを先頭に置き、そのアプリの古い保存先の登録は外す。
  // 古い保存先のトークンは消さずに「登録してあるもの」に残す（消すかは本人が選ぶ）。外した保存先を返す
  function setStore(repo, app) {
    const old = ledger.repos.filter(x => x.app === app && !sameRepo(x.repo, repo)).map(x => x.repo);
    ledger.repos = [{ repo, app }, ...ledger.repos.filter(x => x.app !== app)];
    return old;
  }
  // 外した保存先に、値のあるトークンが残っているとき、知らせに足す1文
  function oldStoreNote(old) {
    const left = old.filter(r => ledger.tokens.some(t => sameRepo(t.repo, r) && secrets[t.id]));
    return left.length ? `前の保存先（${left.join('・')}）のトークンは、「登録してあるもの」に残してあります。要らなければ、そこで消せます。` : '';
  }
  // 同じリポジトリ×用途は1本。上書きのときは id を引き継ぐ
  function putToken(meta, value) {
    const old = ledger.tokens.find(x => sameRepo(x.repo, meta.repo) && x.role === meta.role);
    const id = old ? old.id : newId();
    const t = { id, repo: meta.repo, role: meta.role, expires: meta.expires || '', device: meta.device || device(), added: meta.added || today() };
    if (old) Object.assign(old, t); else ledger.tokens.push(t);
    secrets[id] = value;
  }
  function putKey(meta, value) {
    const old = ledger.keys.find(x => x.service === meta.service);
    const id = old ? old.id : newId();
    const k = { id, service: meta.service, expires: meta.expires || '', device: meta.device || device(), added: meta.added || today() };
    if (old) Object.assign(old, k); else ledger.keys.push(k);
    secrets[id] = value;
  }
  function removeToken(id) { ledger.tokens = ledger.tokens.filter(x => x.id !== id); delete secrets[id]; save(); }
  function removeKey(id) { ledger.keys = ledger.keys.filter(x => x.id !== id); delete secrets[id]; save(); }

  // ---- 期限 ----
  function daysLeft(exp) {
    if (!exp || exp === 'none') return null;
    const d = new Date(exp + 'T23:59:59');
    return Math.floor((d - new Date()) / 86400000);
  }
  function stateOf(exp) {
    if (exp === 'none') return { cls: 'ok', text: '期限なし' };
    if (!exp) return { cls: 'none', text: '期限不明' };
    const n = daysLeft(exp);
    if (n < 0) return { cls: 'bad', text: '期限切れ' };
    if (n <= 14) return { cls: 'soon', text: `あと${n}日` };
    return { cls: 'ok', text: `あと${n}日` };
  }
  const badge = s => el('span', 'badge ' + s.cls, s.text);

  // ---- 知らせ・確かめ（alert・confirm は使わない） ----
  let noticeTimer = 0;
  function notice(text, err) {
    const n = $('notice');
    n.textContent = text; n.classList.toggle('err', !!err); n.classList.remove('hidden');
    clearTimeout(noticeTimer); noticeTimer = setTimeout(() => n.classList.add('hidden'), err ? 12000 : 6000);
  }
  let askDone = null;
  // 意味の決まったアイコンのボタン（pencil＝書く・直す、trash＝消す）。押すと何が起きるかは、読み上げと長押しの名前（label）で言う
  const ICONS = {
    pencil: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
    trash: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
  };
  function iconBtn(icon, label) {
    const b = el('button', 'small icon'); b.setAttribute('aria-label', label); b.title = label;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', ICONS[icon]); svg.appendChild(p); b.appendChild(svg);
    return b;
  }
  function ask(text, yes = 'はい', no = 'やめる') {
    if (askDone) askDone(false);
    $('ask-text').textContent = text; $('ask-yes').textContent = yes; $('ask-no').textContent = no;
    $('ask').classList.remove('hidden');
    return new Promise(res => {
      const done = v => { if (askDone !== done) return; askDone = null; $('ask').classList.add('hidden'); res(v); };
      askDone = done;
      $('ask-yes').onclick = () => done(true);
      $('ask-no').onclick = () => done(false);
    });
  }

  // ---- 画面の切り替え ----
  // メニュー（2026-12-13 の第4弾でタブの帯をやめた）：apps＝アプリ（GitHub 連携とアプリごとのカード）／keys＝登録してあるもの／share＝端末の引っ越し・控え／about＝説明
  // app は、アプリの設定画面（#app=<アプリ id>。項目の行を並べる）。item は、その項目の画面（#app=<アプリ id>&item=<項目>）。どちらもメニューでは「アプリ」の行をハイライトする
  // send は、受け取りのアドレスから開く専用の画面。メニューは出さない（#37）
  const VIEWS = ['apps', 'app', 'item', 'keys', 'share', 'about', 'send', 'check'];
  const OLD_VIEWS = { status: 'apps', setup: 'apps', transfer: 'share' };   // 前のタブの名前（#status など）で開かれたとき
  const MENU_OF = { apps: 'apps', app: 'apps', item: 'apps', keys: 'keys', share: 'share', about: 'about' };
  let curApp = null;   // 設定画面で開いているアプリ
  let curItem = null;  // 開いている項目
  let setupSvc = null; // app の無い #setup で頼まれたサービス（アプリのカードに「…を使います。」と出す）
  function menuOpen(on) {
    $('menu').classList.toggle('hidden', !on);
    $('menu-btn').textContent = on ? 'メニューを閉じる' : 'メニュー';
    $('menu-btn').setAttribute('aria-expanded', String(on));
  }
  function show(v) {
    VIEWS.forEach(x => $('view-' + x).classList.toggle('hidden', x !== v));
    const cur = MENU_OF[v];
    document.querySelectorAll('#menu button').forEach(b => {
      const on = b.dataset.view === cur;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $('menu-btn').classList.toggle('hidden', v === 'send');   // 送る画面は、ほかの画面を見せずに、送ることだけにする
    menuOpen(false);
    if (v === 'apps' || v === 'keys' || v === 'app' || v === 'item') renderStatus();
    if (v === 'keys') renderAiApps(); // ほかの画面で登録したら、依頼文の一覧の状態を出し直す（#15）
    window.scrollTo(0, 0);
  }
  const setHash = (h, st) => history.replaceState(st === undefined ? history.state : st, '', location.pathname + location.search + h);
  // 固定の見出しの実際の高さを --head に入れる（scrollIntoView で欄の頭が見出しに隠れないように。style.css の .card）
  const headH = () => document.documentElement.style.setProperty('--head', document.querySelector('header').offsetHeight + 'px');
  headH(); window.addEventListener('resize', headH);
  $('menu-btn').onclick = () => menuOpen($('menu').classList.contains('hidden'));
  document.addEventListener('click', e => {
    if ($('menu').classList.contains('hidden') || !(e.target instanceof Element)) return;
    if (!e.target.closest('#menu') && !e.target.closest('#menu-btn')) menuOpen(false);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('menu').classList.contains('hidden')) { menuOpen(false); $('menu-btn').focus(); } });
  document.querySelectorAll('#menu button').forEach(b => { b.onclick = () => {
    if (location.hash.startsWith('#app=')) setHash('', null);   // 設定画面を閉じる
    setupSvc = null; $('setup-msg').classList.add('hidden');
    show(b.dataset.view);
  }; });

  // ---- アプリと「登録してあるもの」 ----
  function readLegacy(k) {
    let v = lsGet(k);
    if (v == null) return '';
    if (/^".*"$/.test(v)) { try { v = JSON.parse(v); } catch (e) { /* そのまま */ } }
    return String(v || '').trim();
  }
  const known = v => Object.values(secrets).includes(v);
  function legacyFound(a) {
    const out = { repo: repoSlug(readLegacy(a.legacy.repo)), token: cleanSecret(readLegacy(a.legacy.token)), keys: {} };
    Object.entries(a.legacy.keys).forEach(([svc, k]) => { const v = cleanSecret(readLegacy(k)); if (v) out.keys[svc] = v; });
    const newToken = out.token && !known(out.token);
    const newKeys = Object.keys(out.keys).filter(s => !known(out.keys[s]) && !keyOf(s)); // 登録済みのサービスは、取り込みに出さない（アプリ側をそろえる。#22）
    return (newToken || newKeys.length) ? { ...out, newToken, newKeys } : null;
  }
  // ここに登録済みのサービスのキー（値があるもの）
  const keyOf = s => ledger.keys.find(x => x.service === s && secrets[x.id]);
  // キーを1本にそろえる（#22）：ここに登録済みのサービスは、アプリに保存してあるキーを、ここの登録の値で上書きする。上書きするのはアプリ側だけで、確認は出さない
  // アプリにキーが保存されていなければ、何もしない（アプリは、ここの登録を読む）。保存の形（"…" で囲むか）は、アプリのとおりにする
  function unifyAppKeys() {
    const done = [];
    APPS.forEach(a => Object.entries(a.legacy.keys).forEach(([svc, k]) => {
      const reg = keyOf(svc), raw = lsGet(k); if (!reg || raw == null) return;
      const cur = readLegacy(k), want = secrets[reg.id]; if (!cleanSecret(cur) || cur === want) return;
      if (lsSet(k, /^".*"$/.test(raw) ? JSON.stringify(want) : want)) done.push(`${a.name}の${SERVICES[svc].name}のキー`);
    }));
    if (done.length) notice('アプリに保存してあったキーを、ここに登録してあるキーにそろえました：' + done.join('、'));
  }
  function renderLegacy() {
    unifyAppKeys();
    const list = $('legacy-list'); list.textContent = '';
    let any = false;
    APPS.forEach(a => {
      const f = legacyFound(a);
      if (!f) return;
      any = true;
      const what = [];
      if (f.newToken) what.push('トークン' + (f.repo ? `（${f.repo}）` : ''));
      f.newKeys.forEach(s => what.push(SERVICES[s].name + ' のキー'));
      const row = el('div', 'row');
      row.appendChild(el('span', 'grow', `${a.name}：${what.join('、')}`));
      const b = el('button', 'small', `${a.name}の分を取り込む`);
      b.onclick = async () => {
        let n = 0;
        if (f.newToken && f.repo) { putRepo(f.repo, a.id); putToken({ repo: f.repo, role: 'owner-rw', expires: '' }, f.token); n++; }
        for (const s of f.newKeys) {
          if (keyOf(s)) continue; // ほかのアプリの分で、もう登録した（このアプリの分は、このあと、その登録にそろえる）
          putKey({ service: s, expires: '' }, f.keys[s]);
          n++;
        }
        save(); renderStatus();
        const noRepo = f.newToken && !f.repo ? `${a.name}のトークンは、どのリポジトリのものか分からなかったので、取り込みを見送りました。${a.name}の設定の「トークン」で登録してください。` : '';
        if (n) notice(`${a.name}の分を取り込みました。期限は分からないので「期限不明」になっています。分かれば、上の一覧の期限の鉛筆のボタンで日付を書いてください。` + (noRepo ? '\n' + noRepo : ''), !!noRepo);
        else if (noRepo) notice(noRepo, true);
      };
      row.appendChild(b);
      list.appendChild(row);
    });
    $('legacy').classList.toggle('hidden', !any);
    $('legacy-notice').classList.toggle('hidden', !any);   // 「アプリ」には、見つかったことだけを知らせる
  }
  $('legacy-open').onclick = () => { show('keys'); $('legacy').scrollIntoView({ block: 'start' }); };
  const roleLabel = ro => ROLES[ro] ? ROLES[ro].label : ro;
  // 招待リンクを作れるアプリ（そのリポジトリを登録したアプリが invite を持つとき）
  function inviteAppOf(repo) {
    const r = ledger.repos.find(x => sameRepo(x.repo, repo)), a = r && appById(r.app);
    return a && a.invite ? a : null;
  }
  // 連携の様子（「アプリ」）と、連携を前提にした文を出し直す
  function renderStatus() {
    renderLegacy();
    $('ls-text').textContent = linkOn() ? `GitHub の ${ledger.link.login} と連携しています。連携が届くリポジトリは ${linkRepos().length} 件です。` : 'GitHub と連携すると、アプリの記録をあなたのリポジトリに保存できます。下の［GitHub と連携する］から始めてください。';
    renderApps();
    renderExpiry();
    renderSecret();
    if (curApp && !$('view-app').classList.contains('hidden')) renderAppHead();
    if (curApp && !$('view-item').classList.contains('hidden')) renderItem();
  }
  // そのアプリの、自分用のトークン（値があるもの）
  function ownTokenOf(a) {
    const repos = ledger.repos.filter(r => r.app === a.id);
    return ledger.tokens.find(t => t.role === 'owner-rw' && secrets[t.id] && repos.some(r => sameRepo(r.repo, t.repo))) || null;
  }
  // アプリの状態のバッジ（一覧のカードと設定画面で共通）
  function appBadge(a) {
    const on = linkOn(), l = on ? linkRepoOf(a) : null, tok = ownTokenOf(a);
    if (l) return l.push ? { cls: 'ok', text: '連携で読み書きできる' } : { cls: 'soon', text: '連携で読むだけ' };
    if (tok) return stateOf(tok.expires).cls === 'bad' ? { cls: 'bad', text: 'トークンの期限が切れている' } : { cls: 'ok', text: 'トークンで使っている' };
    if (on) return { cls: 'soon', text: '保存先がまだ連携にない' };
    return { cls: 'none', text: '未連携' };
  }
  // 保存先の行と、トークンの期限切れの知らせ（一覧のカードと設定画面で共通）
  //   expired：トークンの期限切れの知らせの文（カードと保存先の画面で、次にすることの言い方が違う）
  function appRepoLines(a, box, expired) {
    const l = linkOn() ? linkRepoOf(a) : null, tok = ownTokenOf(a);
    const repo = l ? l.repo : (ledger.repos.find(r => r.app === a.id) || {}).repo;
    if (repo) box.appendChild(el('p', 'repo', `保存先：${repo}`));
    if (!l && tok && stateOf(tok.expires).cls === 'bad') box.appendChild(el('p', 'warn', expired));
  }
  // 「アプリ」：アプリごとのカード（状態・保存先・API キーの数）と［設定を開く］。設定は、アプリの設定画面で
  function renderApps() {
    $('apps-note').textContent = linkOn() ? 'アプリを選ぶと、そのアプリで使う項目（保存先やトークンなど）を設定できます。' : '上で連携してから、アプリを選んで保存先を設定してください。API キーだけなら、連携しなくても、アプリを選んで登録できます。';
    const box = $('app-cards'); box.textContent = '';
    APPS.forEach(a => {
      const c = el('div', 'card app-card'); c.id = 'app-' + a.id;
      const head = el('div', 'head');
      head.appendChild(el('b', '', a.name));
      head.appendChild(badge(appBadge(a)));
      c.appendChild(head);
      appRepoLines(a, c, 'トークンの期限が切れています。［設定を開く］の「トークン」で入れ直してください。');
      // API キー：必須か任意かはアプリごとに書き方が違うので、登録した数で出す
      const n = a.services.length, m = a.services.filter(k => keyOf(k)).length;
      c.appendChild(el('p', '', !n ? 'API キー：登録しなくても使えます。' : m === n ? 'API キー：全部登録しています。' : !m ? 'API キー：登録はこれからです。' : `API キー：${n}つのうち${m}つを登録しています。`));
      if (setupSvc && a.services.includes(setupSvc)) c.appendChild(el('p', '', `${svcName(setupSvc)}を使います。`));
      const ob = el('button', 'small', '設定を開く');
      ob.onclick = () => { history.pushState({ fromList: true }, '', location.pathname + location.search + appHash(a)); openApp(a.id); };
      c.appendChild(ob);
      box.appendChild(c);
    });
  }
  // アプリの設定画面の項目（そのアプリにあるものだけを、この順に並べる）
  const ITEMS = { store: '保存先', key: 'API キー', secret: 'Actions の Secret', invite: '招待リンク', token: 'トークン' };
  const ITEM_CARD = { store: 'ap-store', key: 'su-keys', secret: 'su-secret', invite: 'su-invite', token: 'su-token' };
  const rowsOf = a => ['store', ...(a.services.length ? ['key'] : []), ...(a.secret ? ['secret'] : []), ...(a.invite ? ['invite'] : []), 'token'];
  const appHash = (a, it) => '#app=' + a.id + (it ? '&item=' + it : '');
  const expText = e => e === 'none' ? 'なし' : e || '不明';
  // 行の2段目に出す、今の状態の1行
  function rowState(a, it) {
    const on = linkOn(), l = on ? linkRepoOf(a) : null, tok = ownTokenOf(a);
    if (it === 'store') {
      if (l) return l.push ? `${l.repo}に、連携で保存しています。` : `${l.repo}を、連携で読んでいます。保存するには、書き込みの許可が要ります。`;
      if (tok) return stateOf(tok.expires).cls === 'bad' ? `${tok.repo}のトークンの期限が切れています。「トークン」で入れ直してください。` : `${tok.repo}に、トークンで保存しています。`;
      return on ? '保存先を作ると、保存できるようになります。ここで作れます。' : 'GitHub と連携すると、ここで保存先を選べます。';
    }
    if (it === 'key') {
      const n = a.services.length, m = a.services.filter(k => keyOf(k)).length;
      const miss = a.services.filter(k => !keyOf(k) && ((a.keyUse || {})[k] || {}).need === '必須').map(k => svcName(k));
      const need = miss.length ? `${miss.join('・')}を登録すると使えます。` : '';
      if (m === n) return '全部登録しています。';
      if (!m) return need || '登録はこれからです。';
      return `${n}つのうち${m}つを登録しています。` + need;
    }
    if (it === 'secret') return l && l.push ? a.secret : '保存先を連携に加えると、登録できます。';
    if (it === 'invite') {
      const r = ivRepo(a), t = r && inviteToken(r);
      if (!t) return '友達に渡すトークンを登録すると、リンクを作れます。';
      return stateOf(t.expires).cls === 'bad' ? '友達に渡すトークンの期限が切れています。入れ直してください。' : '友達に渡すトークンを登録してあります。リンクを作れます。';
    }
    if (tok) return `自分用のトークンを登録しています（期限${expText(tok.expires)}）。`;
    return l && l.push ? '連携で保存できるので、ふだんは登録しなくて大丈夫です。' : '連携を使わずに保存するときに登録します。';
  }
  // アプリの設定画面：見出し・バッジ・共有の説明と、項目の行
  function renderAppHead() {
    const a = curApp; if (!a) return;
    $('ap-title').textContent = `${a.name}の設定`;
    $('ap-intro').textContent = a.services.length ? '設定するのは、使う機能に要る項目だけです。要るかどうかは、各行に書いてあります。GitHub 連携と API キーは、ほかのアプリと共有です。ここで登録したキーは、同じサービスを使うほかのアプリでも使えます。' : '設定するのは、使う機能に要る項目だけです。要るかどうかは、各行に書いてあります。GitHub 連携は、ほかのアプリと共有です。';
    const bd = $('ap-badge'); bd.textContent = ''; bd.appendChild(badge(appBadge(a)));
    $('ap-nokey').classList.toggle('hidden', !!a.services.length);
    const box = $('ap-rows'); box.textContent = '';
    rowsOf(a).forEach(it => {
      const b = el('button'); b.id = 'row-' + it;
      const t = el('span', 'row-text');
      t.append(el('b', '', ITEMS[it]), el('span', 'row-state', rowState(a, it)));
      b.append(t, el('span', 'row-go', '›'));
      b.onclick = () => { history.pushState({ fromRows: true }, '', location.pathname + location.search + appHash(a, it)); openItem(it); };
      box.appendChild(b);
    });
  }
  // 保存先の画面：連携に入っているか、加える手順
  function renderStore() {
    const a = curApp; if (!a) return;
    const box = $('ap-store-body'); box.textContent = '';
    const on = linkOn(), l = on ? linkRepoOf(a) : null;
    appRepoLines(a, box, rowState(a, 'store'));
    if (!on) {
      const tok = ownTokenOf(a), tokOk = tok && stateOf(tok.expires).cls !== 'bad';
      box.appendChild(el('p', '', tokOk ? '今は、登録したトークンで保存しています。連携で保存したいときは、「アプリ」の画面の上の「GitHub 連携」で連携してください。' : '保存するには、先に GitHub と連携してください。連携は、「アプリ」の画面の上の「GitHub 連携」でします。'));
      const go = el('button', 'small', 'GitHub 連携の欄へ移る');
      go.onclick = () => { if (location.hash.startsWith('#app=')) setHash('', null); show('apps'); $('link-status').scrollIntoView({ block: 'start' }); };
      box.appendChild(go);
      return;
    }
    if (l) { box.appendChild(el('p', '', l.push ? '連携で、記録や作品を保存できます。' : '連携で、このリポジトリを読めます。保存するには、このリポジトリに書き込める連携が要ります。')); return; }
    // ターミナルが作る（GitHub App の「Repository creation」）。作れないときの受け皿として、自分で作る手順を下に畳んで残す
    const msg = storeMsg && storeMsg.app === a.id ? storeMsg : null;
    box.appendChild(el('p', '', `保存先のリポジトリ（${a.repoName}）を、あなたの GitHub に非公開で作ります。作ると、そのままこのアプリの保存先になります。`));
    const mk = el('button', '', storeBusy ? '作っています…' : `非公開で ${a.repoName} を作る`); mk.id = 'st-create'; mk.disabled = storeBusy;
    mk.onclick = () => createStore(a);
    box.appendChild(mk);
    if (msg && msg.kind === 'pick') {
      const p = el('p', '', msg.made ? `${a.repoName} を非公開で作りました。続けて、下の画面で ${a.repoName} を選ぶと、保存先になります。${a.madeNote || ''}` : `${a.repoName} は、すでにあなたの GitHub にあります。保存先にするなら、下の画面で ${a.repoName} を選んでください。`);
      const pa = el('a', '', 'キー・ターミナルの GitHub App で、保存先を選ぶ画面'); pickLink(a, pa);
      const lp = el('p'); lp.appendChild(pa); box.append(p, lp);
    }
    if (msg && msg.kind === 'noperm') box.appendChild(el('p', 'warn', 'キー・ターミナルに、リポジトリを作る許可がまだありません。下の「GitHub の画面で自分で作る」の手順で作ってください。'));
    const own = el('details'); own.id = 'st-own';
    if (msg && msg.kind === 'noperm') own.open = true;
    own.appendChild(el('summary', '', 'GitHub の画面で自分で作る'));
    box.appendChild(own);
    own.appendChild(el('p', '', '保存先のリポジトリは、あなたが GitHub の画面で作ります。作ったら、キー・ターミナルの連携に加えます。次の順に進めてください。'));
    const ol = el('ol');
    const li1 = el('li'), a1 = el('a', '', 'GitHub のリポジトリの作成画面');
    a1.href = newRepoUrl(a); a1.target = '_blank'; a1.rel = 'noopener';
    li1.append(a1, document.createTextNode(`を開きます。名前（${a.repoName}）と「Private」は、入力済みで開きます。すでに作ってあれば、3へ進んでください。`));
    const li2 = el('li', '', '開いた GitHub の画面で「Create repository」を押して、リポジトリを作ります。');
    const li3 = el('li'), a2 = el('a', '', 'キー・ターミナルの GitHub App で、保存先を選ぶ画面');
    pickLink(a, a2);
    li3.append(a2, document.createTextNode(`を開きます。「Only select repositories」で ${a.repoName} を選んで保存すると、この画面に戻り、${a.repoName} がこのアプリの保存先になります。`));
    ol.append(li1, li2, li3); own.appendChild(ol);
    const re = el('button', 'small', '連携が届くリポジトリを読み直す');
    re.onclick = async () => { re.disabled = true; const ok = await refreshLinkRepos(); re.disabled = false; renderStatus(); if (ok && linkRepoOf(a)) { notice(`${a.name} の保存先を、連携で使えるようになりました。`); showBack(); } };
    own.appendChild(re);
    own.appendChild(el('p', 'note', 'この画面に戻ってこなかったときは、［連携が届くリポジトリを読み直す］を押してください。'));
  }
  // 保存先を選ぶ画面（GitHub App のインストール画面）へのリンク。戻ったとき、どのアプリの途中だったかが分かるようにする
  function pickLink(a, link) {
    link.href = `https://github.com/apps/${GH_APP_SLUG}/installations/new`;
    link.addEventListener('click', () => rememberReturn(a.id));
  }
  // ［非公開で … を作る］：連携トークンで POST /user/repos。作ったリポジトリが連携に入れば、そのアプリの保存先にする
  async function createStore(a) {
    if (storeBusy || !linkOn()) return;
    storeBusy = true; storeMsg = null; renderStore();
    const done = () => { storeBusy = false; renderStatus(); };
    const mine = () => { const login = String((ledger.link || {}).login || '').toLowerCase(); return linkRepos().find(x => x.repo.toLowerCase() === `${login}/${a.repoName}`.toLowerCase()) || null; };
    let oldNote = '';
    const take = repo => { oldNote = oldStoreNote(setStore(repo, a.id)); save(); };
    if (!await refreshLinkRepos()) { done(); return; }
    let x = mine();
    if (x) { take(x.repo); done(); notice(`${a.repoName} が見つかったので、${a.name}の保存先にしました。${oldNote}`); showBack(); return; }
    let r, j = {};
    try {
      r = await ghSend('POST', '/user/repos', secrets.link, { name: a.repoName, private: true, auto_init: true, description: `${a.name}のデータを置くリポジトリ` });
      try { j = await r.json() || {}; } catch (e) { j = {}; }
    } catch (e) { r = null; }
    if (r && r.status === 201) {
      await refreshLinkRepos();
      x = mine();
      if (x) { take(x.repo); done(); notice(`${a.repoName} を非公開で作り、${a.name}の保存先にしました。${a.madeNote || ''}${oldNote}`); showBack(); return; }
      storeMsg = { app: a.id, kind: 'pick', made: true }; done(); return;
    }
    const exists = r && r.status === 422 && (Array.isArray(j.errors) ? j.errors : []).some(e => /already exists/i.test(String((e && e.message) || '')));
    if (exists) { storeMsg = { app: a.id, kind: 'pick', made: false }; done(); return; }
    if (r && r.status === 403) { storeMsg = { app: a.id, kind: 'noperm' }; done(); return; }
    done();
    if (r && r.status === 401) notice('GitHub の連携が使えなくなっています。GitHub 側で外された可能性があります。［この端末の連携をやめる］を押してから、もう一度連携してください。', true);
    else notice('作れませんでした。通信を確かめて、もう一度押してください。続けて失敗するときは、下の「GitHub の画面で自分で作る」の手順で作れます。', true);
  }
  // アプリを選んだときの準備（API キーの欄・トークンの欄・招待リンクの欄を、そのアプリに合わせる）
  function prepApp(a) {
    if (curApp === a) return;
    curApp = a;
    keyMenu(a);
    $('su-app').value = a.id; setupFill();
    if (a.invite) $('iv-app').value = a.id;
    const f = $('su-token-friend'); f.textContent = '';
    if (a.invite) {
      f.appendChild(el('p', '', '友達に渡すトークンは、「招待リンク」で登録します。'));
      const b = el('button', 'small', '招待リンクの画面を開く'); b.onclick = () => gotoItem('invite'); f.appendChild(b);
    }
    f.classList.toggle('hidden', !a.invite);
  }
  // アプリの設定画面（項目の行）を開く。from：項目の画面から戻ったとき、その行が見える位置にする
  function openApp(id, from) {
    const a = appById(id);
    if (!a) { if (location.hash.startsWith('#app=')) setHash('', null); show('apps'); return; }
    prepApp(a);
    showBack();
    show('app');
    if (from && $('row-' + from)) $('row-' + from).scrollIntoView({ block: 'center' });
  }
  // 項目の画面を開く（curApp のアプリの）。opt.service：API キーや Secret で選んでおくサービス、opt.secret：Secret の名前
  function openItem(it, opt = {}) {
    const a = curApp; if (!a) return;
    if (!rowsOf(a).includes(it)) it = 'store';
    curItem = it;
    $('it-back').textContent = `‹ ${a.name}の設定に戻る`;
    $('it-title').textContent = `${a.name}の${/^[A-Za-z]/.test(ITEMS[it]) ? ' ' : ''}${ITEMS[it]}`;
    Object.entries(ITEM_CARD).forEach(([k, id]) => $(id).classList.toggle('hidden', k !== it));
    if (it === 'invite') renderInvite();
    showBack();
    show('item');
    if (it === 'key' && opt.service && [...$('su-service').options].some(o => o.value === opt.service)) { $('su-service').value = opt.service; keyFill(); }
    if (it === 'secret') scPrefill(opt.service, opt.secret);
  }
  function renderItem() { renderStore(); if (curApp) keyMenu(curApp); }
  // 同じアプリのほかの項目へ移る（未連携の案内のボタン）
  function gotoItem(it) { if (!curApp) return; setHash(appHash(curApp, it)); openItem(it); }
  $('it-back').onclick = () => {
    const a = curApp, from = curItem; if (!a) return;
    if (history.state && history.state.fromRows) history.back();
    else { setHash(appHash(a), null); openApp(a.id, from); }
  };
  // 設定画面から一覧へ戻る（一覧のそのアプリのカードの位置へ）
  function backToList() {
    const a = curApp;
    if (location.hash.startsWith('#app=')) setHash('', null);
    show('apps');
    if (a && $('app-' + a.id)) $('app-' + a.id).scrollIntoView({ block: 'start' });
  }
  $('ap-list').onclick = () => { if (history.state && history.state.fromList) history.back(); else backToList(); };
  // API キーの欄を、アプリのメニューとして出す（使うサービスだけ。#18）
  //   キーはサービスごとに1本で、どのアプリの設定で登録しても、同じサービスを使うアプリ全部で使える
  let keyApp = null;
  function keyMenu(a) {
    keyApp = a || null;
    const svc = $('su-service'), cur = svc.value, list = a ? a.services : [];
    svc.textContent = '';
    list.forEach(k => svc.appendChild(new Option(SERVICES[k].name + (a.keyUse && a.keyUse[k] ? `（${a.keyUse[k].need}）` : ''), k)));
    if (list.includes(cur)) svc.value = cur;
    const box = $('su-key-app'); box.textContent = '';
    if (!list.length) return;
    box.appendChild(el('p', '', 'このアプリで使うキー：'));
    const ul = el('ul', 'items');
    list.forEach(k => { const u = (a.keyUse || {})[k] || {}; const li = el('li'); li.appendChild(el('span', 'what', `${SERVICES[k].name}：${u.need ? u.need + '。' : ''}${u.what || ''}${keyOf(k) ? '登録済みです。' : '登録はこれからです。'}`)); ul.appendChild(li); });
    box.appendChild(ul);
    if (a.keyNone) box.appendChild(el('p', 'note', a.keyNone));
    keyFill();
  }
  // 「登録してあるもの」：トークン・キー・リポジトリの登録と期限。トークンは［使えるか確かめる］とゴミ箱、リポジトリの登録はゴミ箱
  function renderExpiry() {
    const appName = id => (appById(id) || RETIRED.find(x => x.id === id) || { name: id }).name;
    const rows = [
      ...ledger.tokens.map(t => ({ kind: 't', what: `${t.repo}（${roleLabel(t.role)}）`, exp: t.expires, has: !!secrets[t.id], ref: t })),
      ...ledger.keys.map(k => ({ kind: 'k', what: `${svcName(k.service)} のキー`, exp: k.expires, has: !!secrets[k.id], ref: k })),
    ];
    const box = $('expiry-list'); box.textContent = '';
    const notes = $('retired-notes'); notes.textContent = '';
    if (!rows.length && !ledger.repos.length) { box.appendChild(el('p', 'note', '登録したトークンとキーが、ここに期限つきで並びます。')); return; }
    const key = r => r.exp === 'none' ? 1e9 : r.exp ? daysLeft(r.exp) : 1e8;
    rows.sort((a, b) => key(a) - key(b));
    const tb = el('table');
    const hr = el('tr'); ['登録したもの', '期限', '残り'].forEach(h => hr.appendChild(el('th', '', h))); tb.appendChild(hr);
    rows.forEach(r => {
      const tr = el('tr');
      const wd = el('td'); wd.appendChild(el('div', 'what', r.what));
      if (r.kind === 't') {
        const t = r.ref, bs = el('div', 'row');
        const chk = el('button', 'small', '使えるか確かめる'); chk.onclick = () => checkToken(t); bs.appendChild(chk);
        const ia = t.role === 'friend-ro' && inviteAppOf(t.repo);
        if (ia) { const iv = el('button', 'small', '招待リンクの画面へ'); iv.onclick = () => openInvite(ia.id); bs.appendChild(iv); }
        const del = iconBtn('trash', 'このトークンの登録を消す');
        del.onclick = async () => { if (await ask(`このトークン（${t.repo}・${roleLabel(t.role)}）を、この端末の登録から消しますか？\n消えるのは、この端末の登録だけです。トークンを使えなくするには、GitHub の設定でも削除してください。`, '消す')) { removeToken(t.id); renderStatus(); } };
        bs.appendChild(del); wd.appendChild(bs);
      }
      // 外したサービス（Claude・OpenAI・OpenRouter）のキー：対象のアプリは使わないので、消せるようにする
      if (r.kind === 'k' && !SERVICES[r.ref.service]) {
        const k = r.ref;
        wd.appendChild(el('div', 'note', '対象のアプリが使うのをやめたキーです。要らなければ、ゴミ箱のボタンで消してください。'));
        const bs = el('div', 'row'), del = iconBtn('trash', 'このキーの登録を消す');
        del.onclick = async () => { if (await ask(`${svcName(k.service)} のキーを、この端末の登録から消しますか？`, '消す')) { removeKey(k.id); renderStatus(); } };
        bs.appendChild(del); wd.appendChild(bs);
      }
      tr.appendChild(wd);
      // 期限は、あとから日付だけを書く・直せる（#30。GitHub から読み戻せないので、ここのメモ。トークンやキーの値は触らない）
      const ed = el('td'); ed.appendChild(document.createTextNode(r.exp === 'none' ? 'なし' : r.exp || '不明'));
      const eb = iconBtn('pencil', r.exp ? '期限を直す' : '期限を書く'); eb.style.marginLeft = '6px'; eb.onclick = () => expiryEdit(tr, r.ref); ed.appendChild(eb); tr.appendChild(ed);
      const td = el('td', 'num'); td.appendChild(badge(r.has ? stateOf(r.exp) : { cls: 'bad', text: '値がない' })); tr.appendChild(td);
      tb.appendChild(tr);
    });
    // リポジトリの登録（期限はない）。消すと、そのリポジトリのトークンの登録も消える
    ledger.repos.forEach(r => {
      const tr = el('tr'), wd = el('td');
      const gone = RETIRED.some(x => x.id === r.app);
      wd.appendChild(el('div', 'what', `リポジトリ：${r.repo}（${appName(r.app)}${gone ? '・一覧から外したアプリ' : ''}）`));
      const d = iconBtn('trash', 'このリポジトリの登録を消す');
      d.onclick = async () => {
        if (!await ask(`リポジトリ ${r.repo} の登録を消しますか？\nこのリポジトリのトークンの登録も一緒に消えます。GitHub のリポジトリとトークンは、そのまま残ります。`, '消す')) return;
        ledger.tokens.filter(t => sameRepo(t.repo, r.repo)).forEach(t => removeToken(t.id));
        ledger.repos = ledger.repos.filter(x => x !== r); save(); renderStatus();
      };
      const bs = el('div', 'row'); bs.appendChild(d); wd.appendChild(bs);
      tr.appendChild(wd); tr.appendChild(el('td', '', '―')); tr.appendChild(el('td'));
      tb.appendChild(tr);
    });
    box.appendChild(tb);
    if (rows.length >= 2) { const bb = el('button', 'small', '期限をまとめて書く'); bb.id = 'exp-bulk-open'; bb.style.marginTop = '8px'; bb.onclick = () => expiryBulk(box, rows); box.appendChild(bb); }
    // 一覧から外したアプリ（#20）：登録は消すまでこの端末に残る。要らなければ、リポジトリの行のゴミ箱のボタンで消せる
    RETIRED.filter(a => ledger.repos.some(r => r.app === a.id)).forEach(a => {
      notes.appendChild(el('p', 'note', `${a.name}（一覧から外したアプリ）：このアプリは、一覧から外しました。この端末に残っている登録は、消すまで残ります（ほかの端末へ送るときや書き出しにも入ります）。要らなければ、リポジトリの行のゴミ箱のボタンで、トークンの登録と一緒に消せます。`));
    });
  }
  // 選んだもの（初めはトークンを全部）に、同じ期限をまとめて書く（#30 の追加。値は触らない）
  function expiryBulk(box, rows) {
    const old = $('exp-bulk'); if (old) { old.remove(); return; } // もう一度押すと閉じる
    const p = el('div', 'exp-bulk'); p.id = 'exp-bulk';
    p.appendChild(el('p', 'note', '同じ日に同じ期限で発行したものに、まとめて日付を書きます。書く先を選んでください（初めは、トークンを全部選んであります）。'));
    const picks = rows.map(r => { const lb = el('label', 'check'); const c = el('input'); c.type = 'checkbox'; c.checked = ledger.tokens.includes(r.ref); lb.append(c, document.createTextNode(` ${r.what}（今：${r.exp === 'none' ? 'なし' : r.exp || '不明'}）`)); p.appendChild(lb); return { c, ref: r.ref }; });
    const all = el('button', 'small', '全部選ぶ'), none = el('button', 'small', '全部外す');
    all.onclick = () => picks.forEach(x => { x.c.checked = true; }); none.onclick = () => picks.forEach(x => { x.c.checked = false; });
    const pr = el('div', 'row'); pr.append(all, none); p.appendChild(pr);
    const lb = el('label', '', '期限（発行画面で選んだ日）'); const inp = el('input'); inp.type = 'date'; lb.appendChild(inp);
    const nl = el('label', 'check'); const no = el('input'); no.type = 'checkbox'; nl.append(no, document.createTextNode(' 期限なしで発行した'));
    no.onchange = () => { inp.disabled = no.checked; };
    const ok = el('button', 'small primary', '選んだものに期限を書く'), cancel = el('button', 'small', '期限の欄を閉じる');
    ok.onclick = () => {
      const sel = picks.filter(x => x.c.checked);
      if (!sel.length) { notice('書く先を1つ以上選んでください。', true); return; }
      if (!no.checked && !/^\d{4}-\d{2}-\d{2}$/.test(inp.value)) { notice('日付を入れるか、「期限なしで発行した」を選んでください。', true); return; }
      sel.forEach(x => { x.ref.expires = no.checked ? 'none' : inp.value; }); save(); renderStatus(); notice(`${sel.length} 件に期限を書きました。`);
    };
    cancel.onclick = () => p.remove();
    const btns = el('div', 'row'); btns.append(ok, cancel);
    p.append(lb, nl, btns); box.appendChild(p);
  }
  // 期限の日付を書く欄を、その行の下に開く。保存すると、日付（か「期限なし」）だけを書き換える（#30）
  function expiryEdit(tr, ref) {
    const open = tr.nextSibling && tr.nextSibling.classList && tr.nextSibling.classList.contains('exp-edit');
    document.querySelectorAll('#expiry-list tr.exp-edit').forEach(x => x.remove()); if (open) return; // もう一度押すと閉じる
    const row = el('tr', 'exp-edit'), td = el('td'); td.colSpan = 3;
    const lb = el('label', '', '期限（発行画面で選んだ日）'); const inp = el('input'); inp.type = 'date'; inp.value = /^\d{4}-\d{2}-\d{2}$/.test(ref.expires || '') ? ref.expires : ''; lb.appendChild(inp);
    const nl = el('label', 'check'); const no = el('input'); no.type = 'checkbox'; no.checked = ref.expires === 'none'; nl.append(no, document.createTextNode(' 期限なしで発行した'));
    inp.disabled = no.checked; no.onchange = () => { inp.disabled = no.checked; };
    const ok = el('button', 'small primary', '期限を保存する'), cancel = el('button', 'small', '期限の欄を閉じる');
    ok.onclick = () => {
      if (!no.checked && !/^\d{4}-\d{2}-\d{2}$/.test(inp.value)) { notice('日付を入れるか、「期限なしで発行した」を選んでください。', true); return; }
      ref.expires = no.checked ? 'none' : inp.value; save(); renderStatus(); notice('期限を書きました。');
    };
    cancel.onclick = () => row.remove();
    const btns = el('div', 'row'); btns.append(ok, cancel);
    td.append(lb, nl, btns); row.appendChild(td); tr.after(row); inp.focus();
  }
  // トークンでリポジトリが読めるかを GitHub に聞く（値は画面に出さない）
  async function checkToken(t) {
    const v = secrets[t.id];
    if (!v) { notice('このトークンは値がありません。入れ直してください。', true); return; }
    notice('GitHub に問い合わせています…');
    try {
      const r = await fetch(`https://api.github.com/repos/${t.repo}`, { headers: { Authorization: `Bearer ${v}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
      if (r.ok) {
        const j = await r.json();
        const p = j.permissions || {};
        notice(`使えます：${t.repo} を読めました（${j.private ? '非公開' : '公開'}・${p.push ? '書き込みもできる' : '読むだけ'}）。`);
      } else if (r.status === 401) notice('使えません：トークンが無効か、期限が切れています。発行し直して入れ直してください。', true);
      else if (r.status === 404 || r.status === 403) notice(`使えません：このトークンでは ${t.repo} が見えません。発行画面で、このリポジトリを選んだか確かめてください。`, true);
      else notice(`確かめられませんでした（GitHub の応答 ${r.status}）。少し待ってから、もう一度［使えるか確かめる］を押してください。`, true);
    } catch (e) { notice('確かめられませんでした。GitHub と通信できませんでした。通信を確かめてから、もう一度［使えるか確かめる］を押してください。', true); }
  }

  // ---- アプリの設定の「API キー」と「トークン」（連携の代わりに使う、自分用のトークン） ----
  APPS.forEach(a => $('su-app').appendChild(new Option(a.name, a.id)));
  Object.entries(SERVICES).forEach(([k, s]) => $('su-service').appendChild(new Option(s.name, k)));
  APPS.filter(a => a.invite).forEach(a => $('iv-app').appendChild(new Option(a.name, a.id)));
  let backUrl = '';
  // 発行画面のリンクに、名前・説明・期限（90日）・権限を入れて開く。リポジトリが分かれば、持ち主も入れる。リポジトリの選択だけは、GitHub に入れる仕組みがない（#19）
  // 自分用（トークン）と友達用（招待リンク）の欄で共通に使う。ids：{ name, link, perm, access }
  function patFill(a, ro, repo, ids) {
    const name = a.roles[ro];
    $(ids.name).textContent = name;
    const names = (a.perms && a.perms[ro]) || ['Contents'];
    const lv = ro === 'friend-ro' ? 'read' : 'write', owner = (repo || '').split('/')[0];
    const q = new URLSearchParams({ name, description: `${a.name}（キー・ターミナルから）`, expires_in: '90' });
    if (owner) q.set('target_name', owner);
    names.forEach(n => q.set(n.toLowerCase(), lv));
    $(ids.link).href = `https://github.com/settings/personal-access-tokens/new?${q}`;
    const box = $(ids.perm); box.textContent = '';
    names.forEach((n, i) => { if (i) box.appendChild(document.createTextNode(' と ')); box.appendChild(el('code', '', n)); });
    box.appendChild(document.createTextNode(names.length > 1 ? ' を、どちらも ' : ' を '));
    box.appendChild(el('code', '', ROLES[ro].perm));
    box.appendChild(document.createTextNode(' にする'));
    // 手順2：選ぶリポジトリの名前を、分かっている名前（無ければ案内どおりの名前）で差しこむ（#28）
    const acc = $(ids.access), rname = (repo || '').split('/')[1] || a.repoName;
    acc.textContent = '「'; acc.appendChild(el('b', '', rname)); acc.appendChild(document.createTextNode('」を選んでください'));
    if (a.alsoRepo && ro === 'owner-rw') { acc.appendChild(document.createTextNode(`（${a.alsoRepo.when}「`)); acc.appendChild(el('b', '', a.alsoRepo.name)); acc.appendChild(document.createTextNode('」も選びます）')); }
  }
  function setupFill() {
    const a = appById($('su-app').value); if (!a) return;
    $('su-app-note').textContent = `公開ページ：https://kyunkyunpeachdisco-maker.github.io/${a.path}`;
    $('su-repo-name').textContent = a.repoName;
    $('su-new-repo').href = newRepoUrl(a);
    const r = ledger.repos.find(x => x.app === a.id), og = ownerGuess();
    // 未登録のアプリは、覚えたユーザー名と、案内どおりのリポジトリ名を最初から入れる。使う人は確かめるだけ（#16）
    $('su-repo').value = r ? r.repo : og ? `${og}/${a.repoName}` : '';
    $('su-repo-note').textContent = r ? '' : og ? `覚えているユーザー名（${og}）と、このアプリのリポジトリ名を入れてあります。GitHub の作成画面で名前を変えずに作ったなら、そのまま［リポジトリを登録する］を押してください。違うリポジトリを使うときは、名前を直してください。` : '1つ目の登録では、ユーザー名も入れてください。次のアプリからは、ユーザー名を覚えておいて最初から入れます。';
    roleFill();
  }
  function roleFill() {
    const a = appById($('su-app').value); if (!a) return;
    patFill(a, 'owner-rw', repoSlug($('su-repo').value), { name: 'su-pat-name', link: 'su-new-pat', perm: 'su-perm', access: 'su-access' });
    if (!$('su-token-exp').value) $('su-token-exp').value = addDays(90);
  }
  // API キー：サービスを選ぶと、取得先と注意を出す（このアプリでの必須か任意かは、上のキーの一覧に出す。#18）
  function keyFill() {
    const k = $('su-service').value, s = SERVICES[k]; if (!s) return;
    $('su-key-url').href = s.url; $('su-key-url').textContent = s.url;
    $('su-key-note').textContent = s.note;
    $('su-key').placeholder = s.ph;
  }
  $('su-app').onchange = setupFill;
  $('su-repo').addEventListener('input', roleFill); // リポジトリの持ち主を、発行画面のリンクに入れ直す（#19）
  $('su-service').onchange = keyFill;
  $('su-token-noexp').onchange = () => { $('su-token-exp').disabled = $('su-token-noexp').checked; };
  $('su-save-repo').onclick = () => {
    const a = appById($('su-app').value), r = repoSlug($('su-repo').value);
    if (!r) { notice('リポジトリは「ユーザー名/リポジトリ名」の形で入れてください。', true); return; }
    const oldNote = oldStoreNote(setStore(r, a.id)); save(); lsSet(OWNER, r.split('/')[0]); // ユーザー名を覚える（#16）
    $('su-repo').value = r; $('su-repo-note').textContent = '';
    renderStatus();
    notice(`リポジトリ ${r} を${a.name}の保存先にしました。続けてトークンを登録してください。${oldNote}`);
  };
  // トークンの登録（自分用と友達用で共通）。登録できなければ false
  async function saveToken(a, r, ro, f) {
    const v = cleanSecret($(f.value).value);
    if (!v) { notice('トークンの形が違います。発行画面に出た github_pat_… をそのまま貼ってください。', true); return false; }
    const noexp = $(f.noexp).checked, exp = noexp ? 'none' : $(f.exp).value;
    if (!noexp && !exp) { notice('期限の日付を入れてください。分からなければ、だいたいの日付でかまいません（期限なしで発行したときだけ、「期限なしで発行した」に印を付けます）。', true); return false; }
    if (ledger.tokens.some(t => sameRepo(t.repo, r) && t.role === ro && secrets[t.id]) &&
        !await ask(`${r} の「${ROLES[ro].label}」のトークンは、もう登録してあります。新しいトークンで置き換えますか？`, '置き換える')) return false;
    const oldNote = ro === 'owner-rw' ? oldStoreNote(setStore(r, a.id)) : (putRepo(r, a.id), '');
    putToken({ repo: r, role: ro, expires: exp }, v);
    save();
    $(f.value).value = '';
    renderStatus();
    return { oldNote };   // 登録できたら、前の保存先のトークンが残っていることを知らせる1文（無ければ空）を返す
  }
  $('su-save-token').onclick = async () => {
    const a = appById($('su-app').value), r = repoSlug($('su-repo').value);
    if (!r) { notice('先に「1. データを置くリポジトリ」を入れてください。', true); return; }
    const done = await saveToken(a, r, 'owner-rw', { value: 'su-token-value', exp: 'su-token-exp', noexp: 'su-token-noexp' });
    if (!done) return;
    notice(`トークンを登録しました（${r}）。「登録してあるもの」の［使えるか確かめる］で、GitHub に聞いて確かめられます。${done.oldNote}`);
    showBack();
  };
  $('su-save-key').onclick = async () => {
    const s = $('su-service').value, v = cleanSecret($('su-key').value);
    if (!v) { notice('キーの形が違います。取得先に出たキーをそのまま貼ってください。', true); return; }
    if (ledger.keys.some(k => k.service === s && secrets[k.id]) && !await ask(`${SERVICES[s].name} のキーは、もう登録してあります。置き換えますか？`, '置き換える')) return;
    putKey({ service: s, expires: $('su-key-exp').value || '' }, v);
    save();
    $('su-key').value = '';
    notice(`${SERVICES[s].name} のキーを登録しました。`);
    renderStatus();
    if (keyApp) keyMenu(keyApp);
    showBack();
  };
  // アプリから来たときの［アプリに戻る］（「アプリ」の一覧・設定画面・項目の画面、「登録してあるもの」「端末の引っ越し・控え」に置く）
  let backApp = null;   // 戻り先のアプリ（#setup に app が付いていたとき）。設定画面の［{アプリ名}に戻る］に使う
  function showBack() {
    document.querySelectorAll('.back-link').forEach(x => { if (backUrl) x.href = backUrl; });
    $('ap-back-link').textContent = backApp ? `${backApp.name}に戻る` : 'アプリに戻る';
    document.querySelectorAll('.back-row').forEach(x => x.classList.toggle('hidden', !backUrl));
  }
  // 戻り先は、同じ github.io（と手元の確かめ用の localhost）のページだけ
  function safeBack(u) {
    try {
      const x = new URL(u);
      if (x.origin === location.origin && (x.protocol === 'https:' || x.hostname === 'localhost' || x.hostname === '127.0.0.1')) return x.href;
    } catch (e) { /* 使わない */ }
    return '';
  }
  // アプリから来たアドレス（#setup?app&role&service&back&secret）を振り分ける
  //   app があれば、そのアプリの項目の画面へ：友達用の role → 招待リンク／secret → Secret／service → API キー／role=owner-rw → トークン／app だけ → 保存先
  //   app がなければ、サービスから行き先を決める（下の setupNoApp）
  function openSetup({ app, role, service, back, secret } = {}) {
    backUrl = back ? safeBack(back) : '';
    let a = app && appById(app);
    if (!a && !app) a = setupNoApp(service, secret);
    backApp = backUrl && a ? a : null;
    showBack();
    if (!a) { show('apps'); return; }
    let sec = 'store';
    if ((role === 'friend-ro' || role === 'friend-rw') && a.invite) sec = 'invite';
    else if (secret && a.secret) sec = 'secret';
    else if (service && a.services.includes(service)) sec = 'key';
    else if (role) sec = 'token';
    setHash(appHash(a, sec), null);
    prepApp(a);
    openItem(sec, { service, secret });
  }
  // app の無い #setup：開くアプリを返す（開くアプリが無ければ、「アプリ」の上に知らせを出して null）
  //   1. 外したサービスか知らないサービス → 知らせ／2. back が、そのサービスを使う対象のアプリのページ → そのアプリ
  //   3. back が無く、そのサービスを使うアプリが1つだけ → そのアプリ／4. ほか → 知らせと、カードに「使います」の1行
  function setupNoApp(service, secret) {
    setupSvc = '';
    const m = $('setup-msg');
    if (!service) return null;
    if (!SERVICES[service]) {
      m.textContent = `${svcName(service)}のキーは、それを使うアプリの画面で設定してください。キー・ターミナルで登録できるのは、Gemini・Groq・YouTube Data API・読み上げ（Google Cloud Text-to-Speech）のキーです。`;
      m.classList.remove('hidden'); return null;
    }
    const users = APPS.filter(x => x.services.includes(service));
    if (backUrl) {
      const bp = new URL(backUrl).pathname, hit = users.find(x => bp.startsWith('/' + x.path));
      if (hit) return hit;
    } else if (users.length === 1) return users[0];
    setupSvc = service;
    m.textContent = `${SERVICES[service].name}のキーは、使うアプリの設定で登録します。キーは共有なので、どのアプリで登録しても同じです。`;
    m.classList.remove('hidden');
    return null;
  }

  // ---- アプリの設定画面：友達への招待リンク（読むだけ） ----
  // 友達に渡すトークン（読むだけ）を登録して、そのトークンを入れたリンクを作る。リンクの文字は画面に出さない（コピー・送る・QR だけ）。作ったリンクは、画面を離れたら捨てる
  let ivUrl = '';
  const ivApp = () => appById($('iv-app').value);
  const ivRepo = a => { const r = a && ledger.repos.find(x => x.app === a.id); return r ? r.repo : ''; };
  function openInvite(id) {
    const a = appById(id); if (!a) return;
    setHash(appHash(a, 'invite'));
    prepApp(a);
    openItem('invite');
  }
  function inviteToken(repo) { return ledger.tokens.find(t => sameRepo(t.repo, repo) && t.role === 'friend-ro' && secrets[t.id]); }
  function renderInvite() {
    const a = ivApp();
    $('su-invite').classList.toggle('hidden', !a);
    ivUrl = ''; $('iv-out').classList.add('hidden'); $('iv-qr').classList.add('hidden'); $('iv-qr').textContent = '';
    $('iv-show').setAttribute('aria-expanded', 'false'); $('iv-show').textContent = 'QR を表示する';
    if (!a) return;
    const r = ivRepo(a), t = r && inviteToken(r);
    $('iv-what').textContent = `${a.name}の${a.invite.what}を、読むだけで友達に渡すリンクを作ります。友達は、GitHub のアカウントがなくても使えます。`;
    const nr = $('iv-norepo'); nr.textContent = '';
    if (!r) {
      nr.appendChild(el('p', '', '招待リンクは、保存先のリポジトリから作ります。先に、保存先を連携に加えてください。'));
      const b = el('button', 'small', '保存先の画面を開く'); b.onclick = () => gotoItem('store'); nr.appendChild(b);
    }
    nr.classList.toggle('hidden', !!r);
    $('iv-steps').classList.toggle('hidden', !r);
    if (!r) return;
    patFill(a, 'friend-ro', r, { name: 'iv-pat-name', link: 'iv-new-pat', perm: 'iv-perm', access: 'iv-access' });
    if (!$('iv-token-exp').value) $('iv-token-exp').value = addDays(90);
    const ts = $('iv-token-state'); ts.textContent = ''; if (t) ts.appendChild(badge(stateOf(t.expires)));
    $('iv-name-label').textContent = a.invite.nameLabel;
    if ($('iv-name').dataset.app !== a.id) { $('iv-name').value = ''; $('iv-name').dataset.app = a.id; }   // ほかのアプリの名前を持ち越さない
    if (!$('iv-name').value) $('iv-name').value = r.split('/')[0] || ownerGuess() || '';
    $('iv-need').classList.toggle('hidden', !!t);
    $('iv-form').classList.toggle('hidden', !t);
    $('iv-can').textContent = a.invite.can;
    $('iv-warn').textContent = a.invite.warn.replace('{repo}', r) + '渡した全員が、同じトークンを使います。';
    $('iv-stop-name').textContent = a.roles['friend-ro'];
    $('iv-after').textContent = a.invite.after + 'キー・ターミナルの「登録してあるもの」で消すのは、この端末の登録だけで、渡したリンクは使えたままです。';
    $('iv-collab').textContent = a.invite.collab || '';
    $('iv-collab').classList.toggle('hidden', !a.invite.collab);
    $('iv-share').classList.toggle('hidden', !navigator.share);
  }
  $('iv-app').onchange = renderInvite;
  $('iv-token-noexp').onchange = () => { $('iv-token-exp').disabled = $('iv-token-noexp').checked; };
  $('iv-save-token').onclick = async () => {
    const a = ivApp(), r = ivRepo(a);
    if (!a || !r) { renderInvite(); return; }
    if (!await saveToken(a, r, 'friend-ro', { value: 'iv-token', exp: 'iv-token-exp', noexp: 'iv-token-noexp' })) return;
    renderInvite();
    notice(`トークンを登録しました（${r}・${ROLES['friend-ro'].label}）。続けて「2. リンクを作る」でリンクを作れます。`);
  };
  // アプリの受け口と同じ作り：JSON → deflate-raw（使えなければそのまま）→ base64url。先頭の z / j で見分ける
  const b64url = bytes => { let bin = ''; bytes.forEach(b => { bin += String.fromCharCode(b); }); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  async function inviteCode(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    if (window.CompressionStream) return 'z' + b64url(new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()));
    return 'j' + b64url(bytes);
  }
  $('iv-make').onclick = async () => {
    const a = ivApp(), r = ivRepo(a), t = r && inviteToken(r);
    if (!a || !a.invite || !t) { renderInvite(); return; }
    const v = secrets[t.id], name = $('iv-name').value.trim().slice(0, 30) || r.split('/')[0];
    const own = ledger.tokens.find(x => sameRepo(x.repo, r) && x.role !== 'friend-ro' && secrets[x.id] === v);
    if (own) { notice('このトークンは、自分用のトークンと同じです。友達用（読むだけ）のトークンを別に発行して登録してください（渡すのをやめるとき、友達の分だけ止められるようにするため）。', true); return; }
    $('iv-make').disabled = true; notice('GitHub に問い合わせています…');
    try {
      const res = await fetch(`https://api.github.com/repos/${r}`, { headers: { Authorization: `Bearer ${v}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
      if (res.status === 401) { notice('招待リンクを作れませんでした。このトークンは無効か、期限が切れています。発行し直して、入れ直してください。', true); return; }
      if (!res.ok) { notice(`招待リンクを作れませんでした。このトークンでは ${r} が見えません。発行画面で、このリポジトリを選んだかを確かめてください。`, true); return; }
      const j = await res.json();
      if (j.permissions && j.permissions.push) { notice('招待リンクを作れませんでした。このトークンは書き込みもできます。権限を「Read-only」にして、友達用（読むだけ）のトークンを発行し直してください。', true); return; }
      ivUrl = `https://kyunkyunpeachdisco-maker.github.io/${a.path}#${a.invite.hash}=` + await inviteCode({ r, t: v, n: name });
      $('iv-out').classList.remove('hidden'); $('iv-qr').classList.add('hidden'); $('iv-qr').textContent = '';
      $('iv-show').setAttribute('aria-expanded', 'false'); $('iv-show').textContent = 'QR を表示する';
      notice('招待リンクを作りました。');
    } catch (e) { notice('招待リンクを作れませんでした。GitHub と通信できませんでした。通信を確かめてから、もう一度［招待リンクを作る］を押してください。', true); }
    finally { $('iv-make').disabled = false; }
  };
  $('iv-name').addEventListener('input', () => { if (ivUrl) renderInvite(); });
  const IV_COPY_FAIL = 'コピーできませんでした。［リンクをほかのアプリで送る］か［QR を表示する］で、友達に渡してください。';
  $('iv-copy').onclick = () => copy(ivUrl, IV_COPY_FAIL);
  $('iv-share').onclick = async () => {
    const a = ivApp(); if (!ivUrl || !a) return;
    try { await navigator.share({ title: a.name, text: `「${$('iv-name').value.trim() || a.name}」の${a.invite.what}への招待`, url: ivUrl }); }
    catch (e) { if (e.name !== 'AbortError') copy(ivUrl, IV_COPY_FAIL); }
  };
  $('iv-show').onclick = () => {
    const box = $('iv-qr'), open = box.classList.contains('hidden');
    box.textContent = '';
    if (open && ivUrl) { try { const q = qrcode(0, 'L'); q.addData(ivUrl); q.make(); const img = el('img'); img.alt = '招待リンクの QR'; img.src = q.createDataURL(4, 4); box.appendChild(img); } catch (e) { notice('QR にできませんでした。リンクをコピーして送ってください。', true); } }
    box.classList.toggle('hidden', !open);
    $('iv-show').setAttribute('aria-expanded', String(open)); $('iv-show').textContent = open ? 'QR を隠す' : 'QR を表示する';
  };
  // ---- GitHub 連携（GitHub App・デバイスフロー） ----
  // 連携トークンは secrets.link に置き、台帳には ledger.link（ユーザー名など）と ledger.linkRepos（連携で届くリポジトリ）だけを置く。
  // ほかの端末へ送るときや書き出しには入れない（端末ごとに連携する）。GitHub への取り次ぎは game-relay の /gh/device/*（秘密は持たない）
  const linkOn = () => !!(ledger.link && secrets.link);
  const linkRepos = () => (linkOn() && Array.isArray(ledger.linkRepos) ? ledger.linkRepos : []);
  const linkHas = repo => linkRepos().some(l => sameRepo(l.repo, repo));
  function linkRepoOf(a) {
    const mine = ledger.repos.filter(r => r.app === a.id);
    return linkRepos().find(l => mine.some(r => sameRepo(r.repo, l.repo))) || null;
  }
  const newRepoUrl = a => `https://github.com/new?name=${encodeURIComponent(a.repoName)}&visibility=private`;
  const ghUrlOk = u => { try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === 'github.com' ? x.href : ''; } catch (e) { return ''; } };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function relayPost(path, body) {
    const r = await fetch(GH_RELAY + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    let j = null; try { j = await r.json(); } catch (e) { /* 形が違えば空として扱う */ }
    return { status: r.status, j: j && typeof j === 'object' ? j : {} };
  }
  async function ghGet(path, token) {
    const r = await fetch(GH_API + path, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
    if (!r.ok) { const e = new Error('github'); e.status = r.status; throw e; }
    return r.json();
  }
  // 連携で届くリポジトリを読み直す。アプリのリポジトリがまだ台帳に無ければ、案内どおりの名前のものを登録する
  async function refreshLinkRepos() {
    if (!linkOn()) return false;
    const tok = secrets.link;
    try {
      const ins = await ghGet('/user/installations?per_page=100', tok), list = [];
      for (const i of (ins.installations || [])) {
        const id = Number(i.id); if (!Number.isSafeInteger(id) || id <= 0) continue;
        for (let page = 1; page <= 10; page++) {
          const r = await ghGet(`/user/installations/${id}/repositories?per_page=100&page=${page}`, tok), rs = r.repositories || [];
          rs.forEach(x => {
            const repo = repoSlug(x && x.full_name);
            if (repo && !list.some(y => sameRepo(y.repo, repo))) list.push({ repo, installationId: id, push: x.permissions ? !!x.permissions.push : true });
          });
          if (rs.length < 100) break;
        }
      }
      ledger.linkRepos = list;
      APPS.forEach(a => {
        if (ledger.repos.some(r => r.app === a.id)) return;
        const l = list.find(x => x.repo.split('/')[1].toLowerCase() === a.repoName.toLowerCase());
        if (l) putRepo(l.repo, a.id);
      });
      save();
      return true;
    } catch (e) {
      if (e.status === 401) notice('GitHub の連携が使えなくなっています。GitHub 側で外された可能性があります。［この端末の連携をやめる］を押してから、もう一度連携してください。', true);
      else notice('連携で使えるリポジトリを読めませんでした。通信を確かめて、もう一度試してください。', true);
      return false;
    }
  }
  let lkRun = 0;   // 進んでいる連携の番号。やめる・やり直すときに、古い待ちを止める
  function lkWait(on) { $('lk-wait').classList.toggle('hidden', !on); renderLink(); }
  async function startLink() {
    const run = ++lkRun;
    $('lk-start').disabled = true;
    let res = null;
    try { res = await relayPost('/gh/device/code'); } catch (e) { /* 下で知らせる */ }
    $('lk-start').disabled = false;
    if (run !== lkRun) return;
    const j = res ? res.j : {};
    if (res && res.status === 503 && j.error === 'not_configured') { notice('連携は、準備が整うと使えるようになります。それまでは、アプリを選び、その設定の「トークン」で登録してください。', true); return; }
    const user = String(j.user_code || ''), dev = String(j.device_code || '');
    if (!res || res.status !== 200 || !/^[A-Z0-9-]{4,20}$/.test(user) || !/^[A-Za-z0-9_-]{1,200}$/.test(dev)) { notice('GitHub との連携を始められませんでした。通信を確かめて、もう一度押してください。', true); return; }
    const uri = ghUrlOk(j.verification_uri) || 'https://github.com/login/device';
    let every = Math.min(Math.max(Number(j.interval) || 5, 1), 60) * 1000;
    const until = Date.now() + Math.min(Math.max(Number(j.expires_in) || 900, 60), 1800) * 1000;
    $('lk-code').textContent = user;
    $('lk-open').href = uri;
    const qr = $('lk-qr'); qr.textContent = '';
    try { const q = qrcode(0, 'L'); q.addData(uri); q.make(); const img = el('img'); img.alt = 'GitHub のコード入力画面を開く QR'; img.src = q.createDataURL(4, 4); qr.appendChild(img); } catch (e) { /* QR にできなくても、リンクで開ける */ }
    lkWait(true);
    $('link-status').scrollIntoView({ block: 'start' });
    while (run === lkRun) {
      await wait(every);
      if (run !== lkRun) return;
      if (Date.now() > until) { lkRun++; lkWait(false); notice('コードの期限が切れました。もう一度［GitHub と連携する］を押してください。', true); return; }
      let r;
      try { r = await relayPost('/gh/device/token', { device_code: dev }); } catch (e) { continue; }   // 通信が途切れても、期限までは待ち続ける
      if (run !== lkRun) return;
      const t = r.j, tok = typeof t.access_token === 'string' ? cleanSecret(t.access_token) : '';
      if (tok) { lkRun++; await finishLink(tok); return; }
      if (t.error === 'authorization_pending') continue;
      if (t.error === 'slow_down') { every = Math.max(every + 5000, (Number(t.interval) || 0) * 1000); continue; }
      lkRun++; lkWait(false);
      if (t.error === 'access_denied') notice('GitHub で連携が断られました。連携するときは、もう一度押してください。', true);
      else if (t.error === 'expired_token') notice('コードの期限が切れました。もう一度［GitHub と連携する］を押してください。', true);
      else notice('連携できませんでした。もう一度［GitHub と連携する］を押してください。', true);
      return;
    }
  }
  async function finishLink(tok) {
    let u;
    try { u = await ghGet('/user', tok); } catch (e) { lkWait(false); notice('連携のあと、GitHub のユーザー名を読めませんでした。もう一度押してください。', true); return; }
    const login = String(u.login || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 39);
    ledger.link = { login, userId: Number(u.id) || 0, linkedAt: today() };
    ledger.linkRepos = [];
    secrets.link = tok;
    save();
    if (login) lsSet(OWNER, login);
    $('lk-wait').classList.add('hidden');
    await refreshLinkRepos();
    notice(`GitHub の ${login} と連携しました。`);
    renderLink();
  }
  function dropLink() { delete ledger.link; delete ledger.linkRepos; delete secrets.link; save(); }
  // 保存先を選ぶ画面（GitHub）から戻ったとき、どのアプリの登録の途中だったかを覚えておく（同じタブで開くので sessionStorage が残る）
  function rememberReturn(app) {
    try { sessionStorage.setItem(LINK_RETURN, JSON.stringify({ app, back: backUrl })); } catch (e) { /* 戻ったあと、アプリを選び直せばよい */ }
  }
  function renderLink() {
    const on = linkOn(), waiting = !$('lk-wait').classList.contains('hidden');
    $('lk-off').classList.toggle('hidden', on || waiting);
    $('lk-on').classList.toggle('hidden', !on);
    renderStatus();
  }
  $('lk-start').onclick = startLink;
  $('lk-cancel').onclick = () => { lkRun++; lkWait(false); };
  $('lk-copy').onclick = () => copy($('lk-code').textContent);
  $('lk-drop').onclick = async () => {
    if (!await ask('この端末の GitHub 連携をやめますか？\nGitHub 側の許可は残ります。完全にやめるときは、GitHub の設定の「Applications」で外してください。', '連携をやめる', 'このままにする')) return;
    lkRun++; dropLink(); renderLink(); notice('この端末の GitHub 連携をやめました。');
  };
  // ---- Actions の Secret に登録する ----
  // 連携トークンでリポジトリの公開鍵を読み、キーをこの端末で暗号にしてから送る（GitHub の決まり：libsodium の sealed box）。
  // 要るのは GitHub App の「Secrets: Read and write」。値は画面・ログ・URL に出さない
  // Secret として送れるのは、保存先のワークフローが実際に読むキーだけ（アプリの secretKeys。I-4、2026-12-14 決定）
  const SECRET_NAMES = { gemini: 'GEMINI_API_KEY', youtube: 'YOUTUBE_API_KEY' };
  const secretNameOk = n => /^[A-Z_][A-Z0-9_]{0,99}$/.test(n) && !/^GITHUB_/.test(n);
  const SC_PERM = 'キー・ターミナルの GitHub App に、Secret を書き込む権限がまだありません。App の権限に「Secrets: Read and write」が入っていて、GitHub から届く権限追加の確認を承認してあるかを確かめてから、もう一度押してください。';
  let scAuto = true;   // 名前を自分で書き換えるまでは、キーに合わせた名前を入れる
  function scPrefill(service, name) {
    if (service && SERVICES[service] && [...$('sc-key').options].some(o => o.value === service)) $('sc-key').value = service;
    const n = String(name || '').trim().toUpperCase();
    if (secretNameOk(n)) { $('sc-name').value = n; scAuto = false; }
  }
  // アプリの Secret の画面：送るキーはそのアプリのサービスだけ、登録先はそのアプリの保存先に固定
  function renderSecret() {
    const sa = curApp; if (!sa) return;
    $('sc-use').textContent = sa.secret ? `用途：${sa.secret}` : ''; $('sc-use').classList.toggle('hidden', !sa.secret);
    const can = (sa.secretKeys || []).filter(k => SERVICES[k]);
    const keys = [...new Set(ledger.keys.filter(k => secrets[k.id] && can.includes(k.service)).map(k => k.service))];
    const own = linkOn() && linkRepoOf(sa), ready = own && own.push;
    const nd = $('sc-need'); nd.textContent = '';
    if (!ready) {
      nd.appendChild(el('p', '', 'Secret は、保存先のリポジトリに登録します。先に、保存先を連携に加えてください。'));
      const b = el('button', 'small', '保存先の画面を開く'); b.onclick = () => gotoItem('store'); nd.appendChild(b);
    } else if (!keys.length) {
      nd.appendChild(el('p', '', `Secret として送れるのは、${can.map(k => SERVICES[k].name).join(' と ')} のキーです。先に「API キー」で登録してください。`));
      const b = el('button', 'small', 'API キーの画面を開く'); b.onclick = () => gotoItem('key'); nd.appendChild(b);
    }
    const need = !ready || !keys.length;
    nd.classList.toggle('hidden', !need);
    $('sc-form').classList.toggle('hidden', need);
    if (need) return;
    const ks = $('sc-key'), kcur = ks.value || $('su-service').value;
    ks.textContent = '';
    keys.forEach(k => ks.appendChild(new Option(`${SERVICES[k].name} のキー`, k)));
    if (keys.includes(kcur)) ks.value = kcur;
    $('sc-repo-fixed').textContent = `登録先：${own.repo}（このアプリの保存先）`;
    if (scAuto) $('sc-name').value = SECRET_NAMES[ks.value] || '';
  }
  $('sc-key').onchange = () => { if (scAuto) $('sc-name').value = SECRET_NAMES[$('sc-key').value] || ''; };
  $('sc-name').addEventListener('input', () => { scAuto = false; });
  function ghSend(method, path, token, body) {
    const h = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (body) h['Content-Type'] = 'application/json';
    return fetch(GH_API + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  }
  function scError(status) {
    if (status === 401) return 'GitHub の連携が使えなくなっています。［この端末の連携をやめる］を押してから、もう一度連携してください。';
    if (status === 403) return SC_PERM;
    if (status === 404) return 'このリポジトリの Secret に届きませんでした。リポジトリがキー・ターミナルの保存先に選んであるかを確かめてください。選んであるなら、次のことを確かめてください。' + SC_PERM;
    if (status === 422) return 'GitHub が、この Secret の名前か中身を受け付けませんでした。名前を確かめてください。';
    return `GitHub に登録できませんでした（${status}）。通信を確かめて、もう一度押してください。`;
  }
  $('sc-save').onclick = async () => {
    const svc = $('sc-key').value, k = ledger.keys.find(x => x.service === svc && secrets[x.id]);
    const own = curApp && linkOn() && linkRepoOf(curApp), repo = own ? own.repo : '', name = $('sc-name').value.trim().toUpperCase();
    if (!k || !repo || !linkHas(repo)) { renderSecret(); return; }
    if (!secretNameOk(name)) { notice('Secret の名前は、英大文字・数字・「_」で入れてください。数字と「GITHUB_」で始まる名前は使えません。', true); return; }
    const [o, r] = repoSlug(repo).split('/'), base = `/repos/${encodeURIComponent(o)}/${encodeURIComponent(r)}/actions/secrets`, tok = secrets.link;
    const btn = $('sc-save'); btn.disabled = true;
    try {
      const pk = await ghSend('GET', `${base}/public-key`, tok);
      if (!pk.ok) { notice(scError(pk.status), true); return; }
      const j = await pk.json(), keyId = String(j.key_id || '');
      let pub = null;
      try { pub = Uint8Array.from(atob(String(j.key || '')), c => c.charCodeAt(0)); } catch (e) { /* 下で断る */ }
      if (!pub || pub.length !== 32 || !/^[\w-]{1,100}$/.test(keyId)) { notice('GitHub から受け取った鍵の形が違います。もう一度押してください。', true); return; }
      const ex = await ghSend('GET', `${base}/${name}`, tok);
      if (ex.status === 200 && !await ask(`${repo} には、Secret「${name}」がもう登録してあります。${SERVICES[svc].name} のキーで置き換えますか？`, '置き換える')) return;
      if (ex.status !== 200 && ex.status !== 404) { notice(scError(ex.status), true); return; }
      const sealed = sealBox(new TextEncoder().encode(secrets[k.id]), pub);
      let bin = ''; sealed.forEach(b => { bin += String.fromCharCode(b); });
      const put = await ghSend('PUT', `${base}/${name}`, tok, { encrypted_value: btoa(bin), key_id: keyId });
      if (put.status === 201 || put.status === 204) notice(`${repo} に、Secret「${name}」として ${SERVICES[svc].name} のキーを登録しました。Actions はこの名前でキーを読めます。`);
      else notice(scError(put.status), true);
    } catch (e) {
      notice('GitHub に登録できませんでした。通信を確かめて、もう一度押してください。', true);
    } finally { btn.disabled = false; }
  };

  // GitHub の「保存先を選ばせる」画面から戻ったとき（Setup URL。アドレスに installation_id などが付く）
  function linkReturn() {
    const q = new URLSearchParams(location.search);
    if (!q.has('installation_id') && !q.has('setup_action')) return false;
    history.replaceState(null, '', location.pathname + location.hash);
    let r = {};
    try { r = JSON.parse(sessionStorage.getItem(LINK_RETURN) || '{}') || {}; sessionStorage.removeItem(LINK_RETURN); } catch (e) { r = {}; }
    openSetup({ app: typeof r.app === 'string' ? r.app : undefined, back: typeof r.back === 'string' ? r.back : '' });
    if (!linkOn()) { notice('先に、「アプリ」の［GitHub と連携する］で連携してください。'); return true; }
    refreshLinkRepos().then(ok => {
      renderLink(); renderStatus();
      const a = curApp;
      if (ok && a && linkRepoOf(a)) { notice(`${a.name} の保存先を、連携で使えるようになりました。`); showBack(); }
    });
    return true;
  }

  // ---- 暗号（age・合言葉） ----
  const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';
  const genPass = groups => Array.from({ length: groups }, () => [...crypto.getRandomValues(new Uint8Array(4))].map(b => ALPHA[b % ALPHA.length]).join('')).join('-');
  async function seal(obj, pass) {
    const e = new age.Encrypter(); e.setPassphrase(pass);
    return e.encrypt(JSON.stringify(obj));
  }
  async function open(bytes, pass) {
    const d = new age.Decrypter(); d.addPassphrase(pass);
    const t = await d.decrypt(bytes, 'text');
    const o = JSON.parse(t);
    if (!o || o.kt !== 1) throw new Error('form');
    return o;
  }
  const b64u = bytes => { let s = ''; bytes.forEach(b => { s += String.fromCharCode(b); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  // 貼られたもの（age の文・ターミナルのアドレス・#recv= の中身）から暗号のバイト列を取り出す
  function toBytes(text) {
    const t = String(text || '').trim();
    if (t.includes('BEGIN AGE ENCRYPTED FILE')) return age.armor.decode(t);
    const m = t.match(/#recv=([A-Za-z0-9_-]+)/);
    const raw = m ? m[1] : t;
    if (/^[A-Za-z0-9_-]{40,}$/.test(raw)) return unb64u(raw);
    throw new Error('form');
  }
  // 中身：台帳の項目に値を添えたもの
  function pack(type, tokenIds, keyIds) {
    const toks = ledger.tokens.filter(t => tokenIds.includes(t.id) && secrets[t.id]);
    return {
      kt: 1, type, from: device(), at: new Date().toISOString(),
      repos: ledger.repos.filter(r => toks.some(t => sameRepo(t.repo, r.repo)) || type === 'backup'),
      tokens: toks.map(t => ({ repo: t.repo, role: t.role, expires: t.expires, device: t.device, added: t.added, value: secrets[t.id] })),
      keys: ledger.keys.filter(k => keyIds.includes(k.id) && secrets[k.id] && SERVICES[k.service]).map(k => ({ service: k.service, expires: k.expires, device: k.device, added: k.added, value: secrets[k.id] })),
    };
  }
  // 取り込む。同じものに別の値があれば、1件ずつ置き換えてよいか聞く
  async function merge(o) {
    let added = 0, replaced = 0, kept = 0;
    (o.repos || []).forEach(r => { const s = repoSlug(r.repo); if (s && (appById(r.app) || RETIRED.some(x => x.id === r.app))) putRepo(s, r.app); }); // 一覧から外したアプリの分も、そのまま受け取る（#20）
    for (const t of o.tokens || []) {
      const repo = repoSlug(t.repo), v = cleanSecret(t.value);
      if (!repo || !v || !ROLES[t.role]) continue;
      const old = ledger.tokens.find(x => sameRepo(x.repo, repo) && x.role === t.role);
      if (old && secrets[old.id] === v) { Object.assign(old, { expires: t.expires || old.expires }); kept++; continue; }
      if (old && secrets[old.id] && !await ask(`${repo} の「${ROLES[t.role].label}」のトークンは、この端末にも別のものが登録してあります。受け取ったもので置き換えますか？`, '置き換える', 'この端末のを残す')) { kept++; continue; }
      putToken({ repo, role: t.role, expires: t.expires, device: t.device, added: t.added }, v);
      if (!ledger.repos.some(r => sameRepo(r.repo, repo))) { const a = APPS.find(x => repo.toLowerCase().endsWith('/' + x.repoName)); if (a) putRepo(repo, a.id); }
      old ? replaced++ : added++;
    }
    for (const k of o.keys || []) {
      const v = cleanSecret(k.value);
      if (!SERVICES[k.service] || !v) continue;
      const old = ledger.keys.find(x => x.service === k.service);
      if (old && secrets[old.id] === v) { kept++; continue; }
      if (old && secrets[old.id] && !await ask(`${SERVICES[k.service].name} のキーは、この端末にも別のものが登録してあります。受け取ったもので置き換えますか？`, '置き換える', 'この端末のを残す')) { kept++; continue; }
      putKey({ service: k.service, expires: k.expires, device: k.device, added: k.added }, v);
      old ? replaced++ : added++;
    }
    save();
    return { added, replaced, kept };
  }
  const mergeText = r => `取り込みました：新しく ${r.added} 件、置き換え ${r.replaced} 件、そのまま ${r.kept} 件。`;

  // ---- 暗号文の取り出し（読み込みで使う） ----
  async function openInto(text, pass, out) {
    out.textContent = '';
    let bytes;
    try { bytes = toBytes(text); } catch (e) { notice('暗号文の形が違います。全部そのまま貼ってください。', true); return; }
    if (!pass) { notice('合言葉を入れてください。', true); return; }
    notice('取り出しています…');
    let o;
    try { o = await open(bytes, pass); } catch (e) { notice('取り出せませんでした。合言葉が違うか、暗号文が途中で切れています。', true); return; }
    const r = await merge(o);
    out.appendChild(el('p', '', mergeText(r) + (o.from ? `（${o.from}から）` : '')));
    notice(mergeText(r));
    renderStatus();
  }

  // ---- 書き出し・読み込み ----
  $('bk-gen').onclick = () => { $('bk-pass').value = genPass(5); };
  $('bk-make').onclick = async () => {
    const pass = $('bk-pass').value.trim();
    if (pass.length < 12) { notice('合言葉は12文字以上にしてください（［作る］でも作れます）。', true); return; }
    if (!ledger.tokens.length && !ledger.keys.length) { notice('書き出すものがありません。メニューの「アプリ」でトークンかキーを登録してから、書き出してください。', true); return; }
    notice('暗号にしています…');
    try {
      const bytes = await seal(pack('backup', ledger.tokens.map(t => t.id), ledger.keys.map(k => k.id)), pass);
      const blob = new Blob([age.armor.encode(bytes)], { type: 'text/plain' });
      const a = el('a'); a.href = URL.createObjectURL(blob); a.download = `key-terminal-${today()}.age`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      $('bk-msg').textContent = `書き出しました（key-terminal-${today()}.age）。合言葉は、ファイルとは別の所に控えてください。`;
      notice('書き出しました。');
    } catch (e) { notice('書き出せませんでした。ページを読み込み直してから、もう一度［書き出す］を押してください。', true); }
  };
  $('im-open').onclick = async () => {
    let text = $('im-text').value;
    const f = $('im-file').files[0];
    if (f) { if (f.size > 2000000) { notice('ファイルが大きすぎます（2MB まで）。キー・ターミナルで書き出した、名前が .age で終わるファイルを選んでください。', true); return; } text = await f.text(); }
    await openInto(text, $('im-pass').value.trim(), $('im-result'));
    $('im-pass').value = '';
  };
  $('dev-name').value = device();
  $('dev-name').onchange = () => { lsSet(DEVICE, $('dev-name').value.trim().slice(0, 40)); };

  // ---- AI に貼る文（知らせる文と依頼文は、どちらも「登録してあるもの」に置く。#32） ----
  function statusObj() {
    return {
      terminal: location.origin + location.pathname, updated: new Date().toISOString(), device: device() || null,
      githubLink: linkOn() ? { login: ledger.link.login } : null,
      apps: APPS.map(a => {
        const repos = ledger.repos.filter(r => r.app === a.id).map(r => r.repo);
        return {
          app: a.id, name: a.name, page: `https://kyunkyunpeachdisco-maker.github.io/${a.path}`,
          dataRepos: repos.map(r => ({
            repo: r, url: `https://github.com/${r}`, linked: linkHas(r),
            tokens: ledger.tokens.filter(t => sameRepo(t.repo, r)).map(t => ({ role: t.role, permission: ROLES[t.role] ? ((a.perms && a.perms[t.role]) || ['Contents']).map(n => `${n}: ${ROLES[t.role].perm}`).join(', ') : '', registered: !!secrets[t.id], expires: t.expires || 'unknown', daysLeft: daysLeft(t.expires) })),
          })),
          apiKeys: a.services.map(s => { const k = ledger.keys.find(x => x.service === s); return { service: s, registered: !!(k && secrets[k.id]), expires: k ? (k.expires || 'unknown') : null }; }),
          setupDone: repos.length > 0 && (repos.some(r => linkHas(r)) || ledger.tokens.some(t => repos.some(r => sameRepo(r, t.repo)) && t.role === 'owner-rw' && secrets[t.id])),
        };
      }),
    };
  }
  function statusMd() {
    const o = statusObj();
    const L = ['# キー・ターミナルの登録状況', '', `- ターミナル：${o.terminal}`, `- 作った日時：${o.updated}${o.device ? `（${o.device}）` : ''}`, '- トークンやキーの値は入っていない。値を会話で尋ねないこと', `- GitHub 連携：${o.githubLink ? `${o.githubLink.login} と連携済み` : 'なし'}`, ''];
    o.apps.forEach(a => {
      L.push(`## ${a.name}（${a.app}）`, `- 公開ページ：${a.page}`, `- セットアップ：${a.setupDone ? '完了' : '未完了'}`);
      if (!a.dataRepos.length) L.push('- データのリポジトリ：未登録');
      a.dataRepos.forEach(r => {
        L.push(`- データのリポジトリ：${r.repo}（${r.url}）`);
        if (r.linked) L.push('  - GitHub 連携：使える');
        if (!r.tokens.length) L.push('  - トークン：未登録');
        r.tokens.forEach(t => L.push(`  - トークン（${t.role}・${t.permission}）：${t.registered ? '登録済み' : '値がない'}・期限 ${t.expires}${t.daysLeft != null ? `（あと${t.daysLeft}日）` : ''}`));
      });
      a.apiKeys.forEach(k => L.push(`- ${k.service} の API キー：${k.registered ? `登録済み・期限 ${k.expires}` : '未登録'}`));
      L.push('');
    });
    return L.join('\n');
  }
  $('ai-md').onclick = () => { $('ai-status').value = statusMd(); };
  $('ai-json').onclick = () => { $('ai-status').value = JSON.stringify(statusObj(), null, 2); };
  $('ai-status-copy').onclick = () => copy($('ai-status').value);
  // アプリの状態：トークン登録済み（データのリポジトリとトークンがそろっている）／リポジトリだけ登録済み／まだ（#15）
  function appState(a) {
    const repos = ledger.repos.filter(r => r.app === a.id).map(r => r.repo);
    if (!repos.length) return { k: 'none', label: 'まだ', repos };
    const tok = ledger.tokens.some(t => repos.some(r => sameRepo(r, t.repo)) && secrets[t.id]);
    if (!tok && repos.some(r => linkHas(r))) return { k: 'ok', label: '連携で使える', repos };
    return tok ? { k: 'ok', label: 'トークン登録済み', repos } : { k: 'soon', label: 'リポジトリだけ登録済み', repos };
  }
  // GitHub のユーザー名：登録してあるリポジトリの持ち主から（いちばん多いもの）。無ければ ''
  function ownerGuess() {
    const n = {}; ledger.repos.forEach(r => { const o = String(r.repo || '').split('/')[0]; if (/^[A-Za-z0-9-]{1,39}$/.test(o)) n[o] = (n[o] || 0) + 1; });
    const o = Object.keys(n).sort((x, y) => n[y] - n[x])[0] || '', kept = String(lsGet(OWNER) || '');
    return o || (/^[A-Za-z0-9-]{1,39}$/.test(kept) ? kept : ''); // 登録してあるリポジトリが無くなっても、前に覚えたユーザー名を使う（#16）
  }
  // アプリの一覧：名前で絞りこみ、チェックで選ぶ。リポジトリを登録してあるものは、作る必要がないので選べない
  const aiPicked = new Set();
  function renderAiApps() {
    const q = $('ai-find').value.trim().toLowerCase(), box = $('ai-apps'); box.textContent = '';
    APPS.filter(a => !q || a.name.toLowerCase().includes(q) || a.id.includes(q)).forEach(a => {
      const st = appState(a), done = st.k !== 'none';
      const lb = document.createElement('label'); lb.className = 'pick';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.dataset.app = a.id; cb.checked = !done && aiPicked.has(a.id); cb.disabled = done;
      cb.onchange = () => { if (cb.checked) aiPicked.add(a.id); else aiPicked.delete(a.id); };
      const w = document.createElement('span'); w.className = 'grow';
      const nm = document.createElement('b'); nm.textContent = a.name;
      const bd = document.createElement('span'); bd.className = 'badge ' + st.k; bd.textContent = st.label; bd.style.marginLeft = '6px';
      w.append(nm, bd);
      if (done) { const n = document.createElement('div'); n.className = 'note'; n.textContent = 'リポジトリ ' + st.repos.join('・') + ' を登録してあります。このアプリの分は、そのまま使えます。' + (st.k === 'soon' ? '（トークンは、そのアプリの設定の「トークン」で登録します）' : ''); w.append(n); }
      lb.append(cb, w); box.append(lb);
    });
    if (!box.children.length) { const p = document.createElement('p'); p.className = 'note'; p.textContent = 'この名前に合うアプリは、一覧にありません。探す欄の文字を変えてください。'; box.append(p); }
    const og = ownerGuess();
    $('ai-owner-auto').textContent = og ? 'GitHub のユーザー名：' + og + '（登録してあるリポジトリから）' : '';
    $('ai-owner-auto').classList.toggle('hidden', !og); $('ai-owner-box').classList.toggle('hidden', !!og);
  }
  $('ai-find').oninput = renderAiApps;
  $('ai-pick-all').onclick = () => { APPS.forEach(a => { if (appState(a).k === 'none') aiPicked.add(a.id); }); renderAiApps(); };
  $('ai-pick-none').onclick = () => { aiPicked.clear(); renderAiApps(); };
  renderAiApps();
  // 依頼文を開いたとき、登録中のアプリがまだなら、選んだ状態にしておく
  $('ai-repo-card').addEventListener('toggle', () => { if (!$('ai-repo-card').open) return; const a = curApp; if (a && appState(a).k === 'none') aiPicked.add(a.id); renderAiApps(); });
  // 選んだアプリの分を、1つの依頼文にまとめる
  $('ai-setup-make').onclick = () => {
    const list = APPS.filter(a => aiPicked.has(a.id) && appState(a).k === 'none'), owner = ownerGuess() || $('ai-owner').value.trim();
    if (!list.length) { notice('アプリを1つ以上選んでください。', true); return; }
    if (!/^[A-Za-z0-9-]{1,39}$/.test(owner)) { notice('GitHub のユーザー名を入れてください。', true); return; }
    $('ai-setup').value = [
      list.map(a => `「${a.name}」`).join('') + 'のデータを置くリポジトリを、GitHub に作ってください。',
      '',
      '作るもの（どれも非公開）',
      ...list.map(a => `- ${owner}/${a.repoName}：README.md に「${a.name}（https://kyunkyunpeachdisco-maker.github.io/${a.path}）のデータを置くリポジトリ」と1行書く`),
      '',
      '作り方',
      '- 公開範囲：非公開（private）にする。公開にはしない',
      '- 同じ名前のリポジトリがすでにあれば、作らずにそう知らせる',
      '- 中身は README.md を1つだけ（空のリポジトリはブランチがなく、アプリが書き込めないため）',
      '- CLAUDE.md は作らない（アプリが初めて保存するときに、データの説明を書いた CLAUDE.md を自分で作るため）',
      ...list.map(a => `- gh が使えるなら：gh repo create ${owner}/${a.repoName} --private --add-readme`),
      '',
      'してはいけないこと',
      '- トークン（Personal Access Token）の発行。GitHub にそのための仕組みがないので、ユーザーが行う',
      '- トークンや API キーの値を会話で尋ねること',
      '',
      '作り終えたら、ユーザーに、キー・ターミナルの「アプリ」で、アプリの保存先を連携に加えるよう伝える（トークンで使うときは、そのアプリの設定の「トークン」で登録する。アプリごとの入口は次のとおり）',
      ...list.map(a => `- ${a.name}：https://kyunkyunpeachdisco-maker.github.io/key-terminal/#setup?app=${a.id}（リポジトリ ${owner}/${a.repoName}）`),
    ].join('\n');
  };
  $('ai-setup-copy').onclick = () => copy($('ai-setup').value);

  // fail：コピーできなかったときの次の手（文を画面に出さない所では、ほかの渡し方を言う）
  async function copy(text, fail) {
    if (!text) return;
    try { await navigator.clipboard.writeText(text); notice('コピーしました。'); return true; }
    catch (e) { notice(fail || 'コピーできませんでした。文を長押しして選んでください。', true); return false; }
  }

  // ---- ほかの端末とのやり取り（中継役 game-relay 経由。中継役が見るのは暗号にしたものだけ） ----
  // 受け取る側：secret-receive.js（game-relay の部品の写し）で待ち、送る側のアドレス（このページ #s=…&k=…&f=bundle）を出す
  // 送る側：そのアドレスで開いたこのページ。選んだもの（全部も可）を、受け取る側の鍵で暗号にして送る
  const RELAY = 'wss://game-relay.game-relay-worker.workers.dev';
  const RELAY_APP = 'key-terminal';
  const BUNDLE = [{ k: 'bundle', kind: 'bundle', label: '登録簿' }];
  let rvStop = null, rvLink = '';
  // 頼む対象（#35）：app＝そのアプリのリポジトリのトークン（自分用）と、そのアプリが使うキー／key＝そのサービスのキー。知っている名前だけ通す
  function readWant(p) {
    const list = n => String(p.get(n) || '').split(',').map(x => x.trim()).filter(Boolean);
    const apps = [...new Set(list('app'))].filter(id => APPS.some(a => a.id === id));
    const keys = [...new Set(list('key'))].filter(s => SERVICES[s]);
    return apps.length || keys.length ? { apps, keys } : null;
  }
  const wantQuery = w => !w ? '' : (w.apps.length ? '&app=' + w.apps.join(',') : '') + (w.keys.length ? '&key=' + w.keys.join(',') : '');
  const wantText = w => [...w.apps.map(id => `「${appById(id).name}」のリポジトリのトークン（自分用）と、使う API キー`), ...w.keys.map(s => `${SERVICES[s].name} のキー`)].join('、');
  // 戻り先がアプリのページなら、そのアプリの分を頼んでいるものとみなす（アプリの #receive から回ってきたとき）
  function wantFromBack(b) {
    try { const path = new URL(b).pathname; const a = APPS.find(x => path.startsWith('/' + x.path)); return a ? { apps: [a.id], keys: [] } : null; } catch (e) { return null; }
  }
  function rvState(text, kind) {
    $('rv-state').textContent = text;
    $('rv-state').className = kind === 'err' || kind === 'warn' ? 'warn' : 'note';
    if (kind) { $('rv-box').classList.add('hidden'); rvLink = ''; }   // もう使えないアドレスは消す
  }
  // アドレスと QR は、初めは隠しておく（画面を人に見せているときに、先に使われないように）
  function showAddr(on) {
    $('rv-addr').classList.toggle('hidden', !on);
    $('rv-show').textContent = on ? 'アドレスと QR を隠す' : 'アドレスと QR を表示する'; $('rv-show').setAttribute('aria-expanded', on);
  }
  function startReceive(back, want) {
    if (rvStop) rvStop();
    $('rv-box').classList.add('hidden'); $('rv-back').classList.add('hidden'); showAddr(false);
    const b = back ? safeBack(back) : '';
    const w = want || (b ? wantFromBack(b) : null);
    $('rv-want').textContent = w ? '頼んでいるもの：' + wantText(w) + '（送る端末で「頼まれたものだけ」を選べます）' : '';
    $('rv-want').classList.toggle('hidden', !w);
    rvStop = window.secretReceive({
      app: RELAY_APP, page: './', fields: BUNDLE, minutes: 15,
      onLink: u => {
        const url = u + wantQuery(w);   // 送る側のアドレスに、頼む対象も入れる（値は入れない）
        rvLink = url;
        const a = $('rv-link'); a.href = url; a.textContent = url;
        const box = $('rv-qr'); box.textContent = '';
        try { const q = qrcode(0, 'L'); q.addData(url); q.make(); const img = el('img'); img.alt = '送ってもらうための QR'; img.src = q.createDataURL(4, 4); box.appendChild(img); } catch (e) { /* QR にできなくても、アドレスで送れる */ }
        $('rv-box').classList.remove('hidden');
      },
      onState: rvState,
      onGot: async v => {
        let o;
        try { o = JSON.parse(v.bundle); } catch (e) { throw new Error('中身が読めません'); }
        if (!o || o.kt !== 1) throw new Error('中身の形が違います');
        const r = await merge(o);
        renderStatus();
        if (b) { $('rv-back-link').href = b; $('rv-back').classList.remove('hidden'); }
        return mergeText(r) + (o.from ? `（${o.from}から）` : '');
      },
    });
  }
  $('rv-start').onclick = () => startReceive('', null);
  $('rv-stop').onclick = () => { if (rvStop) rvStop(); rvStop = null; rvState('受け取りをやめました。', 'warn'); };
  $('rv-copy').onclick = async () => { if (!await copy(rvLink)) showAddr(true); };   // コピーできないときは、長押しで選べるように出す
  $('rv-show').onclick = () => showAddr($('rv-addr').classList.contains('hidden'));

  // 送る側
  const SEND_SS = 'key-terminal-send';
  let sendTo = null;   // { room, k, hash, want }
  const b64uBuf = buf => b64u(new Uint8Array(buf));
  function renderSdItems() {
    const box = $('sd-items'); box.textContent = '';
    const items = [
      ...ledger.tokens.filter(t => secrets[t.id]).map(t => ({ id: t.id, kind: 't', text: `トークン：${t.repo}（${ROLES[t.role] ? ROLES[t.role].label : t.role}）` })),
      ...ledger.keys.filter(k => secrets[k.id] && SERVICES[k.service]).map(k => ({ id: k.id, kind: 'k', text: `${SERVICES[k.service].name} のキー` })),
    ];
    if (!items.length) { box.appendChild(el('p', 'note', 'この端末では、まだ何も登録していません。登録してある端末で、このアドレスを開いてください。')); return; }
    // 印は付けずに出す（このアドレスは誰でも作れるので、押すだけで渡る作りにしない）
    items.forEach(i => {
      const l = el('label', 'pick');
      const c = el('input'); c.type = 'checkbox'; c.dataset.id = i.id; c.dataset.kind = i.kind; c.autocomplete = 'off'; c.checked = false;
      c.onchange = sdScopeSync;
      l.append(c, el('span', '', i.text));
      box.appendChild(l);
    });
  }
  // 頼まれたものに当たる、この端末の登録（トークンは自分用のもの。キーはサービスで）
  function wantIds(w) {
    const ids = new Set(), missing = [];
    w.apps.forEach(id => {
      const a = appById(id), r = ledger.repos.find(x => x.app === id);
      const t = ledger.tokens.find(x => secrets[x.id] && x.role === 'owner-rw' && (r ? sameRepo(x.repo, r.repo) : x.repo.toLowerCase().endsWith('/' + a.repoName)));
      if (t) ids.add(t.id); else missing.push(`「${a.name}」のトークン`);
      a.services.forEach(s => { const k = ledger.keys.find(x => x.service === s && secrets[x.id]); if (k) ids.add(k.id); });
    });
    w.keys.forEach(s => { const k = ledger.keys.find(x => x.service === s && secrets[x.id]); if (k) ids.add(k.id); else missing.push(`${SERVICES[s].name} のキー`); });
    return { ids, missing };
  }
  // 範囲を選んだら、それに合わせて印を付ける（初めはどちらも選ばない。押すだけで渡る作りにしない）
  function sdScope(v) {
    const ids = v === 'want' && sendTo && sendTo.want ? wantIds(sendTo.want).ids : null;
    document.querySelectorAll('#sd-items input').forEach(c => { c.checked = v === 'all' || !!(ids && ids.has(c.dataset.id)); });
    if (v === 'want' && ids && !ids.size) $('sd-state').textContent = '頼まれたものは、この端末に登録してありません。登録してある端末で、このアドレスを開いてください。';
  }
  // 印を手で変えて、選んだ範囲と合わなくなったら、範囲の選びを外す
  function sdScopeSync() {
    const cur = document.querySelector('input[name=sd-scope]:checked'); if (!cur) return;
    const boxes = [...document.querySelectorAll('#sd-items input')], ids = cur.value === 'want' && sendTo && sendTo.want ? wantIds(sendTo.want).ids : null;
    if (!boxes.every(c => c.checked === (cur.value === 'all' || !!(ids && ids.has(c.dataset.id))))) cur.checked = false;
  }
  document.querySelectorAll('input[name=sd-scope]').forEach(r => { r.onchange = () => { if (r.checked) sdScope(r.value); }; });
  const sendHashOk = hash => { const q = new URLSearchParams(hash); return new RegExp('^' + RELAY_APP + '-secret-[a-f0-9]{24}$').test(q.get('s') || '') && /^[A-Za-z0-9_-]{80,100}$/.test(q.get('k') || '') && q.get('f') === 'bundle'; };
  function enterSend(hash) {
    const q = new URLSearchParams(hash);
    const room = q.get('s') || '', k = q.get('k') || '';
    history.replaceState(null, '', location.pathname + location.search);   // 鍵を、アドレス欄と履歴に残さない
    if (!sendHashOk(hash)) {
      openSendPaste(); notice('受け取りのアドレスが、途中で切れています。受け取る画面で、もう一度アドレスを出してください。', true); return;
    }
    sendTo = { room, k, hash, want: readWant(q) };
    try { sessionStorage.setItem(SEND_SS, hash); } catch (e) { /* 読み込み直すと消えるだけ */ }
    show('send');
    $('sd-paste-box').classList.add('hidden');
    $('sd-card').classList.remove('hidden');
    $('sd-state').textContent = ''; $('sd-go').disabled = false;
    renderSdItems();
    document.querySelectorAll('input[name=sd-scope]').forEach(r => { r.checked = false; });
    const w = sendTo.want;
    $('sd-want').classList.toggle('hidden', !w);
    $('sd-pick').classList.toggle('hidden', !!w);   // 頼まれたものがあるときは、範囲の選びで印を付ける
    $('sd-elsewhere').classList.toggle('hidden', !!document.querySelector('#sd-items input'));   // 登録が無い＝いつもと別のブラウザで開いた
    if (w) { const m = wantIds(w).missing; $('sd-want-text').textContent = '頼まれているもの：' + wantText(w) + '。' + (m.length ? 'このうち' + m.join('、') + 'は、この端末に登録してありません。ほかの端末に登録してあれば、その端末でこのアドレスを開いて送ってください。どの端末にも無ければ、メニューの「アプリ」で登録してから送ってください。' : ''); }
  }
  // 送る画面を、貼る欄から開く（アドレスを、いつもと別のブラウザでもらったとき）
  function openSendPaste() {
    if (!sendTo) { $('sd-card').classList.add('hidden'); $('sd-paste-box').classList.remove('hidden'); }
    show('send');
  }
  $('open-send').onclick = () => { openSendPaste(); $('sd-paste').focus(); };
  $('sd-close').onclick = () => {
    sendTo = null; try { sessionStorage.removeItem(SEND_SS); } catch (e) { /* なくてよい */ }
    $('sd-card').classList.add('hidden'); $('sd-paste-box').classList.remove('hidden');
    show('share');
  };
  // 送り先のアドレス（値は入っていない）をコピーして、いつものブラウザのターミナルに貼れるようにする
  $('sd-copy').onclick = () => { if (sendTo) copy(location.origin + location.pathname + '#' + sendTo.hash); };
  // 貼られたアドレスから、送る画面を開く
  function pasteSend(text) {
    const t = String(text || '').trim(), i = t.indexOf('#s=');
    if (i < 0 || !sendHashOk(t.slice(i + 1))) { if (t) notice('受け取りのアドレス（#s= で始まるもの）として読めません。途中で切れていないか確かめてください。', true); return false; }
    $('sd-paste').value = ''; enterSend(t.slice(i + 1)); return true;
  }
  $('sd-paste').addEventListener('input', () => { if ($('sd-paste').value.includes('#s=')) pasteSend($('sd-paste').value); });
  $('sd-paste-clip').onclick = async () => {
    try { pasteSend(await navigator.clipboard.readText()); }
    catch (e) { $('sd-paste').focus(); notice('コピーしたものを読めませんでした。上の欄を長押しして貼ってください。', true); }
  };
  const sdPick = on => document.querySelectorAll('#sd-items input').forEach(c => { c.checked = on; });
  $('sd-all').onclick = () => sdPick(true);
  $('sd-none').onclick = () => sdPick(false);
  $('sd-go').onclick = async () => {
    if (!sendTo) return;
    const picked = [...document.querySelectorAll('#sd-items input:checked')];
    if (!picked.length) { $('sd-state').textContent = '送るものに印を付けてください（端末を替えるときは［全部選ぶ］）。'; return; }
    const all = picked.length === document.querySelectorAll('#sd-items input').length;
    const o = pack(all ? 'backup' : 'transfer', picked.filter(p => p.dataset.kind === 't').map(p => p.dataset.id), picked.filter(p => p.dataset.kind === 'k').map(p => p.dataset.id));
    $('sd-go').disabled = true; $('sd-state').textContent = '送っています…';
    const { room, k } = sendTo, te = new TextEncoder(), ECDH = { name: 'ECDH', namedCurve: 'P-256' };
    const end = (t, bad) => { $('sd-state').textContent = t; $('sd-go').disabled = !bad; };
    try {
      // 受け取る側（secret-receive.js）と同じ作り：ECDH → HKDF-SHA256（部屋の名前と使い道の名前を混ぜる）→ AES-GCM
      const peer = await crypto.subtle.importKey('raw', unb64u(k), ECDH, false, []);
      const eph = await crypto.subtle.generateKey(ECDH, false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, eph.privateKey, 256);
      const ikm = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode(room), info: te.encode('app-secret v1 ' + RELAY_APP) }, ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const msg = { v: 1, e: b64uBuf(await crypto.subtle.exportKey('raw', eph.publicKey)), i: b64u(iv), c: b64uBuf(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(room) }, key, te.encode(JSON.stringify({ bundle: JSON.stringify(o) })))) };
      const ws = new WebSocket(RELAY + '/room/' + room + '?role=guest');
      let fin = false, limit = 0;
      const GONE = '受け取る画面が、もう待っていません（やめたか、もう受け取っています）。受け取る画面で、もう一度アドレスを出してください。';
      const done = (t, bad) => { if (fin) return; fin = true; clearTimeout(limit); end(t, bad); try { ws.close(); } catch (e) { /* 閉じるだけ */ } };
      limit = setTimeout(() => done(GONE, true), 20000);
      ws.onmessage = ev => {
        const m = String(ev.data);
        if (m[0] === 'c') { try { const c = JSON.parse(m.slice(1)); if (c.t === 'open') ws.send('d' + JSON.stringify(msg)); else if (c.t === 'error' || c.t === 'close') done(GONE, true); } catch (e) { /* 読めない知らせは捨てる */ } return; }
        if (m[0] === 'd') {
          let r = {}; try { r = JSON.parse(m.slice(1)); } catch (e) { /* 下で失敗として扱う */ }
          if (r.ok) {
            sendTo = null; try { sessionStorage.removeItem(SEND_SS); } catch (e) { /* なくてよい */ }
            sdPick(false); $('sd-go').disabled = true; document.querySelectorAll('input[name=sd-scope]').forEach(r => { r.checked = false; });
            done(`送りました（${picked.length}件）。受け取った画面で、結果を確かめてください。`);
          } else if (r.why === 'save') done('届きましたが、受け取る画面で保存できませんでした。受け取る画面の様子を見て、もう一度アドレスを出してもらってください。', true);
          else done('受け取る画面が、送ったものを読めませんでした。もう一度アドレスを出してもらってください。', true);
        }
      };
      ws.onerror = () => done('中継のサーバーにつながりません。つながりやすい所で、もう一度送ってください。', true);
      ws.onclose = ev => done(ev && ev.code >= 4000 ? GONE : '返事が来る前に、中継のサーバーとの接続が切れました。もう一度送ってください。', true);
    } catch (e) { end('送れませんでした。受け取る画面で、もう一度アドレスを出してもらってください。', true); }
  };

  // ---- 確かめ用（一時的）：保存先を作る仕組みを実機で確かめる（#create-check。メニューには出さない。確かめ終わったら外す） ----
  const CHECK_TEMPLATE = 'kyunkyunpeachdisco-maker/drive-wipe-data-template';
  const CHECKS = {
    blank: { name: 'key-terminal-check-blank', out: 'ck-blank-out', btn: 'ck-blank' },
    template: { name: 'key-terminal-check-template', out: 'ck-template-out', btn: 'ck-template' }
  };
  const checkLogin = () => String((ledger.link || {}).login || '');
  function openCheck() {
    show('check');
    const on = linkOn() && /^[A-Za-z0-9-]+$/.test(checkLogin());
    $('ck-link').textContent = on ? `連携している GitHub：${checkLogin()}` : '先に GitHub と連携してください。連携は、メニューの「アプリ」の画面の上の「GitHub 連携」でします。';
    Object.values(CHECKS).forEach(c => { $(c.btn).disabled = !on; });
  }
  function checkLinks(box, repo, withActions) {
    const p = el('p'), add = (text, path) => { const x = el('a', '', text); x.href = `https://github.com/${repo}${path}`; x.target = '_blank'; x.rel = 'noopener'; p.append(x, document.createTextNode('　')); };
    add('作ったリポジトリを開く', '');
    if (withActions) add('Actions の画面を開く', '/actions');
    add('消す画面（Settings）を開く', '/settings');
    box.appendChild(p);
  }
  async function checkInLink(box, repo) {
    let ok = await refreshLinkRepos();
    let inLink = ok && linkRepos().some(x => sameRepo(x.repo, repo));
    if (ok && !inLink) { await new Promise(r => setTimeout(r, 5000)); ok = await refreshLinkRepos(); inLink = ok && linkRepos().some(x => sameRepo(x.repo, repo)); }
    box.appendChild(el('p', '', !ok ? '連携のリポジトリを読めませんでした。少し待ってから、下の［連携を読み直す］を押してください。'
      : inLink ? 'キー・ターミナルの連携に、自動で入りました。' : 'キー・ターミナルの連携には、まだ入っていません。少しあとで［連携を読み直す］を押して、もう一度確かめてください。'));
    return ok;
  }
  async function runCheck(kind) {
    const c = CHECKS[kind], box = $(c.out), btn = $(c.btn), login = checkLogin();
    if (!linkOn() || !/^[A-Za-z0-9-]+$/.test(login)) return;
    const repo = `${login}/${c.name}`, desc = 'キー・ターミナルの確かめ用（確かめたら消す）';
    btn.disabled = true; box.textContent = ''; box.appendChild(el('p', 'note', '作っています…'));
    let r = null, j = {};
    try {
      r = kind === 'template'
        ? await ghSend('POST', `/repos/${CHECK_TEMPLATE}/generate`, secrets.link, { owner: login, name: c.name, private: true, description: desc })
        : await ghSend('POST', '/user/repos', secrets.link, { name: c.name, private: true, auto_init: true, description: desc });
      try { j = await r.json() || {}; } catch (e) { j = {}; }
    } catch (e) { r = null; }
    box.textContent = '';
    if (!r) { box.appendChild(el('p', 'warn', 'GitHub と通信できませんでした。通信を確かめてから、もう一度押してください。')); btn.disabled = false; return; }
    const exists = r.status === 422 && (Array.isArray(j.errors) ? j.errors : []).some(e => /already exists/i.test(String((e && e.message) || '')));
    if (r.status === 201) box.appendChild(el('p', '', `作れました（GitHub の応答 ${r.status}）。`));
    else if (exists) box.appendChild(el('p', 'warn', `${c.name} は、すでにあります（GitHub の応答 ${r.status}）。消してから、もう一度押してください。`));
    else {
      box.appendChild(el('p', 'warn', `作れませんでした（GitHub の応答 ${r.status}）。下の GitHub の説明を、そのまま Muse に伝えてください。`));
      box.appendChild(el('p', 'note', `GitHub の説明：${String(j.message || '（説明なし）').slice(0, 300)}`));
      btn.disabled = false; return;
    }
    await checkInLink(box, repo);
    const re = el('button', 'small', '連携を読み直す');
    re.onclick = async () => { re.disabled = true; const out = el('div'); box.insertBefore(out, re); await checkInLink(out, repo); re.disabled = false; };
    box.appendChild(re);
    checkLinks(box, repo, kind === 'template');
    if (kind === 'template') box.appendChild(el('p', 'note', 'このリポジトリには、毎日・毎週動くワークフローが入っています。確かめ終わったら、その日のうちに消してください。'));
    box.appendChild(el('p', 'note', 'この画面の結果を、そのまま Muse に伝えてください。'));
  }
  $('ck-blank').onclick = () => runCheck('blank');
  $('ck-template').onclick = () => runCheck('template');

  // ---- 入口（アドレスの # で始める） ----
  function route() {
    const h = location.hash;
    if (h.startsWith('#s=')) { enterSend(h.slice(1)); return; }
    if (h === '#create-check') { openCheck(); return; }   // 確かめ用（一時的）
    if (h === '#send') { history.replaceState(null, '', location.pathname + location.search); openSendPaste(); return; }
    if (h.startsWith('#receive')) {
      const p = new URLSearchParams(h.split('?')[1] || '');
      history.replaceState(null, '', location.pathname + location.search);
      show('share');
      startReceive(p.get('back') || '', readWant(p));
      return;
    }
    if (h.startsWith('#recv=')) {   // 合言葉の受け渡しは外した（#37）。前に作った QR で開かれたら、読み込みの欄で取り出せるようにする
      $('im-text').value = location.origin + location.pathname + h;
      history.replaceState(null, '', location.pathname + location.search);   // 暗号文を履歴に残さない
      show('share');
      notice('暗号文を受け取りました。送った人から聞いた合言葉を入れて［読み込む］を押してください。');
      $('im-pass').focus();
      return;
    }
    if (h.startsWith('#setup')) {
      const p = new URLSearchParams(h.split('?')[1] || '');
      history.replaceState(null, '', location.pathname + location.search);
      openSetup({ app: p.get('app') || undefined, role: p.get('role'), service: p.get('service'), back: p.get('back'), secret: p.get('secret') });
      return;
    }
    // アプリの設定画面（#app=<id>）と項目の画面（#app=<id>&item=<項目>）。再読み込みしても同じ画面
    if (h.startsWith('#app=')) {
      const p = new URLSearchParams(h.slice(1)), a = appById(p.get('app') || ''), it = p.get('item');
      if (a && it && rowsOf(a).includes(it)) { prepApp(a); openItem(it); return; }
      const from = !$('view-item').classList.contains('hidden') ? curItem : null;
      openApp(p.get('app') || '', from);
      return;
    }
    if (!h || h === '#') { if (!$('view-app').classList.contains('hidden') || !$('view-item').classList.contains('hidden')) backToList(); return; }   // ブラウザの戻るで一覧へ
    const v = h.slice(1);
    if (v !== 'app' && v !== 'item' && v !== 'check' && (VIEWS.includes(v) || OLD_VIEWS[v])) show(OLD_VIEWS[v] || v);
  }
  window.addEventListener('hashchange', route);

  $('version').textContent = APP_VERSION.startsWith('__') ? '開発版' : APP_VERSION;
  setupFill();
  renderStatus();
  // 送る途中で、発行の画面などへ行って戻ってタブが読み込み直されたら、同じ送り先の続きから
  let resumeSend = '';
  try { resumeSend = location.hash ? '' : sessionStorage.getItem(SEND_SS) || ''; } catch (e) { /* なくてよい */ }
  if (resumeSend) enterSend(resumeSend); else if (!linkReturn()) route();
})();
