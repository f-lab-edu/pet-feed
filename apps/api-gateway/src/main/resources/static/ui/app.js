/* Temporary client: demo data stays local; API requests use the Gateway origin. */
'use strict';
const API_V1 = '/api/v1';
const $ = (selector, root = document) => root.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeImage = value => { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : ''; } catch { return ''; } };
function readStorage(storage, key, fallback) { try { return JSON.parse(storage.getItem(key)) ?? fallback; } catch { return fallback; } }
function persist(storage, key, value) { try { storage.setItem(key, JSON.stringify(value)); } catch { /* Private browsing can disable storage. */ } }
const seed = () => ({
  posts: [
    {postId: 3, memberKey: 'demo-me', author: {displayName: '모카와 나'}, content: '산책이라는 말에 귀가 쫑긋. 🐾\n오늘도 모카 덕분에 조금 더 걸었어요. 가을은 천천히 같이 걷기 좋은 계절이네요.', art: 'park', emoji: '🐕', createdAt: new Date(Date.now() - 1800000).toISOString()},
    {postId: 2, memberKey: 'demo-bori', author: {displayName: '보리의 오후'}, content: '햇살이 제일 잘 드는 자리는 언제나 보리 차지.\n아무것도 안 해도 좋은 오후예요. ☁', art: 'nap', emoji: '🐈', createdAt: new Date(Date.now() - 7200000).toISOString()},
    {postId: 1, memberKey: 'demo-me', author: {displayName: '모카와 나'}, content: '우리의 첫 번째 기록.\n별일 없는 하루도 함께라서 특별하니까요. 🌿', createdAt: new Date(Date.now() - 86400000).toISOString()}
  ],
  comments: [
    {commentId: 2, postId: 3, memberKey: 'demo-bori', author: {displayName: '보리의 오후'}, content: '귀가 너무 귀여워요! 오늘도 즐거운 산책 🐾', createdAt: new Date().toISOString()},
    {commentId: 1, postId: 3, memberKey: 'demo-me', author: {displayName: '모카와 나'}, content: '이 길이 모카의 최애 산책 코스예요.', createdAt: new Date().toISOString()}
  ]
});
let demoData = readStorage(localStorage, 'petfeed-demo-v1', null);
if (!demoData || !Array.isArray(demoData.posts) || !Array.isArray(demoData.comments)) demoData = seed();
// Preserve ownership of records saved before the member API rename.
for (const record of [...demoData.posts, ...demoData.comments]) {
  if (record.memberKey == null && typeof record.userKey === 'string') record.memberKey = record.userKey;
}
persist(localStorage, 'petfeed-demo-v1', demoData);
const state = { mode: 'demo', token: readStorage(sessionStorage, 'petfeed-token', ''), memberKey: '', target: '', posts: [], cursor: 0, busy: false, generation: 0, commentPages: new Map(), editor: null, signup: false, deletion: null };
const feedMediaUrls = new Set();
const visibleFeedVideos = new Map();
let activeFeedVideo = null;
const feedAttachmentObserver = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    feedAttachmentObserver.unobserve(entry.target);
    if (entry.target.isConnected) void loadAttachment(entry.target);
  }
}, {threshold: 0.1});
const feedVideoObserver = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.isIntersecting && entry.intersectionRatio >= 0.6 && entry.target.isConnected)
      visibleFeedVideos.set(entry.target, entry.intersectionRatio);
    else {
      visibleFeedVideos.delete(entry.target);
      entry.target.pause();
    }
  }
  syncFeedPlayback();
}, {threshold: [0, 0.6, 0.8, 1]});

function syncFeedPlayback() {
  let next = null;
  let best = 0;
  for (const [video, ratio] of visibleFeedVideos) {
    if (!video.isConnected) { visibleFeedVideos.delete(video); continue; }
    if (!document.hidden && ratio > best) { next = video; best = ratio; }
  }
  if (activeFeedVideo === next) return;
  if (activeFeedVideo) activeFeedVideo.pause();
  activeFeedVideo = next;
  if (next) {
    // Browsers can reject autoplay. Native controls remain available for manual playback.
    const playing = next.play();
    if (playing) playing.catch(() => {});
  }
}

document.addEventListener('visibilitychange', syncFeedPlayback);

function clearFeedPlayback() {
  feedAttachmentObserver?.disconnect();
  feedVideoObserver?.disconnect();
  for (const video of $('#feed').querySelectorAll('video')) video.pause();
  visibleFeedVideos.clear();
  activeFeedVideo = null;
}
let editorBusy = false;

async function fetchMedia(postId, mediaId) {
  const response = await fetch(`${API_V1}/posts/${postId}/media/${encodeURIComponent(mediaId)}`, {
    headers: {Authorization: `Bearer ${state.token}`}
  });
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403
    ? '첨부를 보려면 다시 로그인해 주세요.' : '첨부 파일을 불러올 수 없어요.');
  const blob = await response.blob();
  return {url: URL.createObjectURL(blob), type: blob.type};
}

function mediaElement(url, type) {
  const node = document.createElement(type.startsWith('video/') ? 'video' : 'img');
  node.src = url;
  if (node.tagName === 'VIDEO') { node.controls = true; node.playsInline = true; node.preload = 'metadata'; }
  else { node.alt = '게시물 첨부 사진'; node.loading = 'lazy'; }
  node.addEventListener('error', () => {
    const message = document.createElement('p');
    message.textContent = '재생할 수 없는 파일이에요. MP4 영상은 브라우저에서 지원하는 코덱이 필요해요.';
    node.replaceWith(message);
  }, {once: true});
  return node;
}

async function loadAttachment(button) {
  if (button.disabled) return;
  button.disabled = true;
  button.textContent = '첨부 불러오는 중…';
  try {
    const media = await fetchMedia(button.dataset.postId, button.dataset.mediaId);
    if (!button.isConnected) { URL.revokeObjectURL(media.url); return; }
    feedMediaUrls.add(media.url);
    const node = mediaElement(media.url, media.type);
    if (node.tagName === 'VIDEO') {
      node.muted = true;
      node.loop = true;
      node.addEventListener('play', () => {
        if (document.hidden) { node.pause(); return; }
        for (const other of $('#feed').querySelectorAll('video')) if (other !== node) other.pause();
        activeFeedVideo = node;
      });
      node.addEventListener('error', () => {
        feedVideoObserver?.unobserve(node);
        visibleFeedVideos.delete(node);
        syncFeedPlayback();
      }, {once: true});
    }
    button.replaceWith(node);
    if (node.tagName === 'VIDEO') feedVideoObserver?.observe(node);
  } catch (error) { button.textContent = `${error.message} 다시 시도`; button.disabled = false; }
}

function renderEditorMedia() {
  const container = $('#media-previews');
  container.replaceChildren();
  (state.editor?.attachments || []).forEach((item, index) => {
    const tile = document.createElement('div'); tile.className = 'media-preview';
    if (item.url) tile.append(mediaElement(item.url, item.type));
    const label = document.createElement('span'); label.textContent = `${index + 1}. ${item.file?.name || '기존 첨부'}`;
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'button quiet'; remove.textContent = '제거';
    remove.disabled = editorBusy;
    remove.onclick = () => {
      if (editorBusy) return;
      state.editor.attachments.splice(index, 1);
      if (item.url) URL.revokeObjectURL(item.url);
      renderEditorMedia();
    };
    tile.append(label, remove); container.append(tile);
  });
}

$('#editor-files').addEventListener('change', event => {
  const files = Array.from(event.target.files);
  event.target.value = '';
  if (!state.editor || editorBusy) return;
  if (files.length + state.editor.attachments.length > 6) { $('#editor-error').textContent = '첨부는 최대 6개까지 선택할 수 있어요.'; return; }
  for (const file of files) {
    const limit = file.type === 'video/mp4' ? 50 : 10;
    if (!['image/jpeg', 'image/png', 'video/mp4'].includes(file.type) || !file.size || file.size > limit * 1024 * 1024) {
      $('#editor-error').textContent = 'JPEG·PNG 사진은 10MB, MP4 동영상은 50MB까지 첨부할 수 있어요.'; return;
    }
  }
  $('#editor-error').textContent = '';
  for (const file of files) state.editor.attachments.push({file, type: file.type, url: URL.createObjectURL(file)});
  renderEditorMedia();
});

async function uploadAttachments() {
  const attachments = state.editor.attachments;
  for (let index = 0; index < attachments.length; index++) {
    const item = attachments[index];
    if (item.mediaId) { await waitForVideo(item); continue; }
    $('#upload-status').textContent = `첨부 업로드 중 ${index + 1} / ${attachments.length} · ${item.file.name}`;
    const response = await fetch(`${API_V1}/media`, {method: 'POST',
      headers: {Authorization: `Bearer ${state.token}`, 'Content-Type': item.type}, body: item.file});
    if (!response.ok) {
      const messages = {413: '파일이 너무 커요.', 415: '파일 형식을 확인해 주세요. JPEG·PNG·MP4 파일만 지원해요.', 401: '다시 로그인해 주세요.', 403: '파일 업로드 권한이 없어요.'};
      throw new Error(messages[response.status] || '업로드에 실패했어요. 다시 저장하면 실패한 파일부터 재시도해요.');
    }
    const uploaded = await response.json();
    item.mediaId = uploaded.mediaId;
    item.status = uploaded.status;
    await waitForVideo(item);
  }
  $('#upload-status').textContent = '게시글 저장 중…';
  return attachments.map(item => item.mediaId);
}

async function waitForVideo(item) {
  if (!item.status || item.status === 'READY') return;
  for (let poll = 0; poll < 90; poll++) {
    if (item.status === 'FAILED') {
      if (item.file) { delete item.mediaId; delete item.status; }
      throw new Error('영상 처리에 실패했어요. 파일을 확인한 뒤 다시 저장해 주세요.');
    }
    $('#upload-status').textContent = item.status === 'PROCESSING' ? '영상 변환·썸네일 생성 중…' : '영상 처리 대기 중…';
    await new Promise(resolve => setTimeout(resolve, 2000));
    const response = await fetch(`${API_V1}/media/${encodeURIComponent(item.mediaId)}`, {
      headers: {Authorization: `Bearer ${state.token}`}
    });
    if (!response.ok) throw new Error('영상 상태를 확인하지 못했어요. 잠시 후 다시 저장해 주세요.');
    item.status = (await response.json()).status;
    if (item.status === 'READY') return;
  }
  throw new Error('영상 처리에 시간이 걸리고 있어요. 잠시 후 다시 저장하면 진행 상태를 확인해요.');
}

$('#editor-dialog').addEventListener('cancel', event => { if (editorBusy) event.preventDefault(); });
$('#editor-dialog').addEventListener('close', () => {
  for (const item of state.editor?.attachments || []) if (item.url) URL.revokeObjectURL(item.url);
  state.editor = null;
});
function tokenKey(token) {
  try { const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(atob(part)).sub || ''; } catch { return ''; }
}
state.memberKey = tokenKey(state.token);
const me = () => state.mode === 'demo' ? 'demo-me' : state.memberKey;
const saveDemo = () => persist(localStorage, 'petfeed-demo-v1', demoData);
const nameOf = item => item.author?.displayName || '이름 없는 친구';
function timeOf(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString('ko-KR', {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'});
}
function notice(message = '', error = false) { const node = $('#notice'); node.textContent = message; node.hidden = !message; node.classList.toggle('error', error); }
async function api(path, method = 'GET', body) {
  const headers = {Accept: 'application/json'};
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try { response = await fetch(`${API_V1}${path}`, {method, headers, body: body === undefined ? undefined : JSON.stringify(body)}); }
  catch { throw new Error('서버에 연결할 수 없어요. Gateway와 각 서비스 실행 상태를 확인해 주세요.'); }
  const raw = await response.text();
  let data; try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!response.ok) {
    const messages = {400: '입력 내용을 확인해 주세요.', 401: '로그인이 필요하거나 세션이 만료됐어요.', 403: '접근 권한이 없어요. 로그인 상태와 작성자를 확인해 주세요.', 404: '해당 기록이나 회원을 찾을 수 없어요.', 409: '이미 사용 중인 정보예요.', 410: '피드가 만료됐어요. 새로고침으로 새로운 기록을 만나보세요.'};
    throw new Error(messages[response.status] || data?.detail || data?.message || `요청에 실패했어요. (${response.status})`);
  }
  return data;
}
function feedDescription() {
  if (state.mode === 'demo') return '함께 나누는 오늘의 순간';
  if (state.target) return state.targetName ? `${state.targetName}님의 기록` : '회원의 기록';
  return state.token ? '팔로우한 친구들의 소식과 새롭게 만나는 기록' : '로그인 후 새로운 기록을 만나보세요';
}
function syncChrome() {
  $('#mode-badge').textContent = state.mode === 'demo' ? '데모 모드' : '실제 API';
  $('#mode-button').textContent = state.mode === 'demo' ? '실제 API로 전환 ↗' : '데모 모드로 돌아가기 ↗';
  $('#account-button').textContent = state.mode === 'api' && state.token ? '로그아웃' : '로그인';
  $('#demo-note').textContent = state.mode === 'demo' ? '데모 기록은 이 브라우저에 저장돼요.' : '현재 Gateway의 실제 API를 사용해요.';
  $('#member-key').value = state.target === me() ? '' : state.target;
  $('#feed-title').textContent = state.target === me() ? '나의 기록 ☀' : '우리들의 기록 ☀';
  $('#home-button').classList.toggle('active', state.target !== me());
  $('#mine-button').classList.toggle('active', state.target === me());
  $('#feed-description').textContent = feedDescription();
}
function renderPosts() {
  clearFeedPlayback();
  for (const url of feedMediaUrls) URL.revokeObjectURL(url);
  feedMediaUrls.clear();
  $('#feed').innerHTML = state.posts.map(post => {
    const mine = post.memberKey === me();
    const image = safeImage(post.thumbnailUrl);
    const count = state.mode === 'demo' ? demoData.comments.filter(c => c.postId === post.postId).length : post.commentCount ?? 0;
    return `<article class="post-card" data-post="${esc(post.postId)}">
      <div class="post-header"><div class="avatar">${esc(nameOf(post).slice(0, 1))}</div><div><div class="post-author">${esc(nameOf(post))}</div><div class="post-time">${esc(timeOf(post.createdAt))}</div></div>${mine ? '<div class="post-actions"><button class="icon-button" data-action="edit-post">수정</button><button class="icon-button" data-action="delete-post">삭제</button></div>' : ''}</div>
      ${image ? `<div class="post-image"><img src="${esc(image)}" alt="게시물 사진" loading="lazy" referrerpolicy="no-referrer"></div>` : post.art ? `<div class="post-image ${esc(post.art)}" aria-label="데모 일러스트"><span class="pet-emoji">${esc(post.emoji)}</span><span class="art-label">LITTLE MOMENTS, BIG LOVE</span></div>` : ''}
      ${(post.mediaIds || []).length ? `<div class="post-media">${post.mediaIds.map((id, index) => `<div class="media-frame"><button type="button" class="button quiet load-attachment" data-post-id="${esc(post.postId)}" data-media-id="${esc(id)}">사진·동영상 ${index + 1} 보기</button></div>`).join('')}</div>` : ''}
      <div class="post-content"><p>${esc(post.content)}</p></div><div class="post-footer"><button class="comment-toggle" data-action="comments" aria-expanded="false">☏ 댓글 ${count} <span>· 이야기 나누기</span></button><span class="post-id">RECORD ${String(post.postId).padStart(3, '0')}</span></div><div class="comments" hidden></div></article>`;
  }).join('') || '<div class="empty-state"><span>🌱</span>아직 남긴 기록이 없어요.<br>첫 번째 순간을 남겨보세요.</div>';
  $('#more-posts').hidden = !state.cursor;
  $('#feed').querySelectorAll('img').forEach(img => img.addEventListener('error', () => { img.closest('.post-image').hidden = true; }));
  $('#feed').querySelectorAll('.load-attachment').forEach(button => {
    button.addEventListener('click', () => loadAttachment(button));
    feedAttachmentObserver?.observe(button);
  });
}
async function fetchPostPage(append, cursor) {
  if (state.mode === 'demo') {
    return {posts: demoData.posts.filter(post => !state.target || post.memberKey === state.target)
      .sort((a,b) => b.postId - a.postId), next: null};
  }
  if (!state.token) return {posts: [], next: null, message: '실제 데이터를 보려면 로그인해 주세요.'};
  if (!state.target) return fetchHomePage(append, cursor);
  const memberPath = `/members/${encodeURIComponent(state.target)}`;
  const [page, profile] = await Promise.all([
    api(`${memberPath}/posts?cursor=${cursor}`),
    api(memberPath).catch(() => null)
  ]);
  const posts = await Promise.all(page.posts.map(async summary => ({...summary, ...await api(`/posts/${summary.postId}`)})));
  return {posts, next: page.hasNext ? page.nextCursor : null,
    targetName: page.posts[0]?.author?.displayName || profile?.nickname || ''};
}
async function fetchHomePage(append, cursor) {
  const path = append && cursor ? `/feed?cursor=${encodeURIComponent(cursor)}` : '/feed';
  const page = await api(path);
  return {posts: page.items.map(item => ({...item.post, commentCount: item.commentCount, feedSource: item.source})),
    next: page.hasNext ? page.nextCursor : null};
}
async function loadPosts(append = false) {
  const generation = ++state.generation;
  const cursor = append ? state.cursor : 0;
  if (!append) state.targetName = '';
  $('#feed').setAttribute('aria-busy', 'true');
  $('#more-posts').disabled = true;
  notice();
  syncChrome();
  try {
    const {posts, next, message, targetName} = await fetchPostPage(append, cursor);
    if (generation !== state.generation) return;
    state.targetName = targetName || '';
    syncChrome();
    state.posts = append ? [...state.posts, ...posts] : posts;
    state.cursor = next; state.commentPages.clear(); renderPosts();
    if (message) notice(message);
  } catch (error) { if (generation === state.generation) { state.posts = []; state.cursor = null; renderPosts(); notice(error.message, true); } }
  finally { if (generation === state.generation) { $('#feed').setAttribute('aria-busy', 'false'); $('#more-posts').disabled = false; } }
}
function commentMarkup(comment) {
  return `<div class="comment" data-comment="${esc(comment.commentId)}"><div class="avatar">${esc(nameOf(comment).slice(0,1))}</div><div class="comment-main"><div class="comment-meta"><strong>${esc(nameOf(comment))}</strong><time>${esc(timeOf(comment.createdAt))}</time>${comment.memberKey === me() ? '<button class="icon-button" data-action="edit-comment">수정</button><button class="icon-button" data-action="delete-comment">삭제</button>' : ''}</div><p>${esc(comment.content)}</p></div></div>`;
}
async function loadComments(card, append = false) {
  const postId = Number(card.dataset.post);
  const node = $('.comments', card);
  node.hidden = false;
  const toggle = $('.comment-toggle', card);
  toggle.setAttribute('aria-expanded', 'true');
  toggle.disabled = true;
  try {
    const previous = state.commentPages.get(postId);
    let page;
    if (state.mode === 'demo') page = {comments: demoData.comments.filter(c => c.postId === postId).sort((a,b) => b.commentId - a.commentId), hasNext: false};
    else page = await api(`/posts/${postId}/comments?cursor=${append ? previous?.nextCursor || 0 : 0}`);
    if (!card.isConnected) return;
    if (append) page.comments = [...previous.comments, ...page.comments];
    state.commentPages.set(postId, page);
    node.innerHTML = `<div class="comment-list">${page.comments.map(commentMarkup).join('') || '<div class="comment-empty">첫 번째 이야기를 남겨주세요 🌿</div>'}</div>${page.hasNext ? '<button class="button quiet" data-action="more-comments">댓글 더 보기 ↓</button>' : ''}<form class="comment-form"><label class="sr-only" for="comment-${postId}">댓글 내용</label><textarea id="comment-${postId}" rows="1" maxlength="1000" required placeholder="다정한 한마디를 남겨주세요."></textarea><button class="button primary" type="submit">등록 ↗</button></form><p class="form-error" role="alert"></p>`;
  } catch (error) { notice(error.message, true); } finally { toggle.disabled = false; }
}
function canWrite() {
  if (state.mode === 'api' && !state.token) { openAuth(); return false; }
  return true;
}
function openEditor(kind, postId, commentId) {
  if (!canWrite()) return;
  const post = state.posts.find(p => p.postId === postId);
  const comment = state.commentPages.get(postId)?.comments.find(c => c.commentId === commentId);
  state.editor = {kind, postId, commentId, attachments: (kind === 'post' ? post?.mediaIds || [] : []).map(mediaId => ({mediaId}))};
  const editor = state.editor;
  $('#media-field').hidden = kind === 'comment';
  $('#editor-files').value = '';
  $('#editor-files').disabled = state.mode === 'demo';
  $('#media-help').textContent = state.mode === 'demo' ? '사진·동영상 업로드는 실제 API 모드에서 사용할 수 있어요.' : '최대 6개 · 사진 10MB / 동영상 50MB · JPEG, PNG, MP4';
  $('#upload-status').textContent = '';
  renderEditorMedia();
  for (const item of editor.attachments) fetchMedia(postId, item.mediaId).then(media => {
    if (state.editor !== editor || !editor.attachments.includes(item)) { URL.revokeObjectURL(media.url); return; }
    Object.assign(item, media); renderEditorMedia();
  }).catch(() => { /* Keep the existing ID even if preview loading fails. */ });
  $('#editor-title').textContent = kind === 'comment' ? '댓글 수정하기' : postId ? '순간 수정하기' : '순간 남기기';
  $('#editor-content').maxLength = kind === 'comment' ? 1000 : 5000;
  $('#editor-content').value = kind === 'comment' ? comment.content : post?.content || '';
  $('#thumbnail-field').hidden = kind === 'comment';
  $('#editor-thumbnail').value = post?.thumbnailUrl || '';
  $('#editor-thumbnail').disabled = kind === 'comment';
  $('#editor-error').textContent = '';
  $('#editor-dialog').showModal();
}
$('#editor-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (editorBusy) return;
  const content = $('#editor-content').value;
  if (!content.trim()) { $('#editor-error').textContent = '내용을 입력해 주세요.'; return; }
  const {kind, postId, commentId} = state.editor;
  const thumbnailUrl = $('#editor-thumbnail').value.trim() || null;
  if (kind === 'post' && thumbnailUrl && !safeImage(thumbnailUrl)) { $('#editor-error').textContent = 'http 또는 https 사진 URL을 입력해 주세요.'; return; }
  $('#editor-submit').disabled = true;
  editorBusy = true;
  $('#editor-dialog').querySelectorAll('input, textarea, [data-close]').forEach(node => { node.disabled = true; });
  renderEditorMedia();
  try {
    if (state.mode === 'demo') {
      if (kind === 'comment') Object.assign(demoData.comments.find(c => c.commentId === commentId), {content, updatedAt: new Date().toISOString()});
      else if (postId) Object.assign(demoData.posts.find(p => p.postId === postId), {content, thumbnailUrl, updatedAt: new Date().toISOString()});
      else demoData.posts.unshift({postId: Date.now(), memberKey: me(), author: {displayName: '모카와 나'}, content, thumbnailUrl, createdAt: new Date().toISOString()});
      saveDemo();
    } else {
      const path = kind === 'comment' ? `/posts/${postId}/comments/${commentId}` : postId ? `/posts/${postId}` : '/posts';
      const mediaIds = kind === 'post' ? await uploadAttachments() : undefined;
      await api(path, postId ? 'PUT' : 'POST', kind === 'comment' ? {content} : {content, thumbnailUrl, mediaIds});
    }
    $('#editor-dialog').close();
    if (kind === 'comment') await loadComments($(`[data-post="${postId}"]`));
    else { state.target = me(); await loadPosts(); }
  } catch (error) { $('#editor-error').textContent = error.message; }
  finally {
    editorBusy = false;
    $('#editor-submit').disabled = false;
    $('#editor-dialog').querySelectorAll('input, textarea, [data-close]').forEach(node => { node.disabled = false; });
    $('#editor-files').disabled = state.mode === 'demo';
    $('#upload-status').textContent = '';
    renderEditorMedia();
  }
});
$('#feed').addEventListener('submit', async event => {
  if (!event.target.matches('.comment-form')) return;
  event.preventDefault();
  if (!canWrite()) return;
  const form = event.target, card = form.closest('.post-card'), postId = Number(card.dataset.post);
  const content = $('textarea', form).value;
  if (!content.trim()) return;
  $('button', form).disabled = true;
  try {
    if (state.mode === 'demo') {
      demoData.comments.push({commentId: Date.now(), postId, memberKey: me(), author: {displayName:'모카와 나'}, content, createdAt: new Date().toISOString()}); saveDemo();
    } else await api(`/posts/${postId}/comments`, 'POST', {content});
    const post = state.posts.find(p => p.postId === postId);
    post.commentCount = (post.commentCount || 0) + 1;
    updateCount(card);
    await loadComments(card);
  } catch (error) { $('.form-error', card).textContent = error.message; }
  finally { if (form.isConnected) $('button', form).disabled = false; }
});
function updateCount(card) {
  const postId = Number(card.dataset.post);
  const count = state.mode === 'demo' ? demoData.comments.filter(c => c.postId === postId).length : state.posts.find(p => p.postId === postId).commentCount;
  $('.comment-toggle', card).textContent = `☏ 댓글 ${count} · 이야기 나누기`;
}
$('#feed').addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const card = button.closest('.post-card'), postId = Number(card.dataset.post);
  const commentId = Number(button.closest('[data-comment]')?.dataset.comment);
  const action = button.dataset.action;
  if (action === 'comments') {
    const node = $('.comments', card);
    if (!node.hidden) { node.hidden = true; button.setAttribute('aria-expanded', 'false'); }
    else await loadComments(card);
  } else if (action === 'more-comments') {
    button.disabled = true;
    await loadComments(card, true);
    if (button.isConnected) button.disabled = false;
  } else if (action.startsWith('edit-')) openEditor(action === 'edit-post' ? 'post' : 'comment', postId, commentId);
  else if (action.startsWith('delete-')) {
    state.deletion = {postId, commentId: action === 'delete-comment' ? commentId : null};
    $('#confirm-dialog').showModal();
  }
});
$('#confirm-delete').addEventListener('click', async () => {
  const {postId, commentId} = state.deletion;
  $('#confirm-delete').disabled = true;
  try {
    if (state.mode === 'demo') {
      if (commentId) demoData.comments = demoData.comments.filter(c => c.commentId !== commentId);
      else { demoData.posts = demoData.posts.filter(p => p.postId !== postId); demoData.comments = demoData.comments.filter(c => c.postId !== postId); }
      saveDemo();
    } else await api(commentId ? `/posts/${postId}/comments/${commentId}` : `/posts/${postId}`, 'DELETE');
    $('#confirm-dialog').close();
    if (commentId) {
      const card = $(`[data-post="${postId}"]`);
      const post = state.posts.find(p => p.postId === postId); post.commentCount = Math.max(0, (post.commentCount || 0) - 1);
      updateCount(card); await loadComments(card);
    } else await loadPosts();
  } catch (error) { $('#confirm-dialog').close(); notice(error.message, true); }
  finally { $('#confirm-delete').disabled = false; }
});
function openAuth() {
  state.signup = false; syncAuth(); $('#auth-error').textContent = ''; $('#auth-dialog').showModal();
}
function syncAuth() {
  $('#signup-fields').hidden = !state.signup;
  $('#nickname').required = state.signup; $('#phone').required = state.signup;
  $('#auth-title').textContent = state.signup ? '우리의 기록을 시작해요' : '다시 만나 반가워요';
  $('#auth-submit').textContent = state.signup ? '회원가입' : '로그인';
  $('#auth-toggle').textContent = state.signup ? '이미 계정이 있어요 · 로그인' : '처음인가요? 회원가입';
  $('#password').autocomplete = state.signup ? 'new-password' : 'current-password';
}
$('#auth-toggle').addEventListener('click', () => { state.signup = !state.signup; $('#auth-error').textContent = ''; syncAuth(); });
$('#auth-form').addEventListener('submit', async event => {
  event.preventDefault(); $('#auth-submit').disabled = true; $('#auth-error').textContent = '';
  try {
    const body = {email: $('#email').value, password: $('#password').value};
    if (state.signup) {
      await api('/members/signup', 'POST', {...body, nickname: $('#nickname').value, phone: $('#phone').value});
      state.signup = false; syncAuth(); $('#auth-error').textContent = '가입했어요. 같은 계정으로 로그인해 주세요.';
    } else {
      const response = await api('/auth/login', 'POST', body);
      const key = tokenKey(response.accessToken);
      if (!key) throw new Error('로그인 응답의 사용자 정보를 확인할 수 없어요.');
      state.token = response.accessToken; state.memberKey = key; state.target = ''; state.mode = 'api';
      persist(sessionStorage, 'petfeed-token', state.token);
      $('#password').value = ''; $('#auth-dialog').close(); await loadPosts();
    }
  } catch (error) { $('#auth-error').textContent = error.message; }
  finally { $('#auth-submit').disabled = false; }
});
$('#account-button').addEventListener('click', async () => {
  if (state.mode === 'api' && state.token) { state.token = ''; state.memberKey = ''; state.target = ''; persist(sessionStorage, 'petfeed-token', ''); await loadPosts(); }
  else openAuth();
});
$('#mode-button').addEventListener('click', async () => { state.mode = state.mode === 'demo' ? 'api' : 'demo'; state.target = ''; await loadPosts(); });
$('#compose-button').addEventListener('click', () => openEditor('post'));
$('#write-button').addEventListener('click', () => openEditor('post'));
$('#refresh-button').addEventListener('click', () => loadPosts());
$('#more-posts').addEventListener('click', () => loadPosts(true));
$('#home-button').addEventListener('click', async () => { state.target = ''; await loadPosts(); });
$('#mine-button').addEventListener('click', async () => { if (!canWrite()) return; state.target = me(); await loadPosts(); });
$('#search-form').addEventListener('submit', async event => { event.preventDefault(); state.target = $('#member-key').value.trim(); await loadPosts(); });
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
loadPosts().catch(error => notice(error.message, true));
