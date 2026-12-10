import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../apps/api-gateway/src/main/resources/static/ui/app.js', import.meta.url), 'utf8');

function boot(saved, blockedStorage = false) {
  const nodes = new Map();
  const observers = [];
  function node(selector) {
    if (!nodes.has(selector)) nodes.set(selector, {
      value: '', innerHTML: '', textContent: '', hidden: false, isConnected: true,
      dataset: {}, handlers: {}, classList: {toggle() {}},
      addEventListener(type, handler) { this.handlers[type] = handler; },
      setAttribute() {}, querySelectorAll() { return []; },
      querySelector(child) { return node(`${selector} ${child}`); },
      replaceChildren() {}, showModal() {}, close() {}
    });
    return nodes.get(selector);
  }
  const stored = new Map([['petfeed-demo-v1', JSON.stringify(saved)]]);
  const context = vm.createContext({
    document: {querySelector: node, querySelectorAll: () => [], addEventListener() {}}, URL,
    IntersectionObserver: class {
      constructor(callback) { this.callback = callback; this.targets = new Set(); observers.push(this); }
      observe(target) { this.targets.add(target); }
      unobserve(target) { this.targets.delete(target); }
      disconnect() { this.targets.clear(); }
    },
    setTimeout: callback => { callback(); },
    localStorage: {
      getItem: key => stored.get(key),
      setItem(key, value) { if (blockedStorage) throw new Error('Storage disabled'); stored.set(key, value); }
    },
    sessionStorage: {getItem: () => null},
    fetch: async () => { throw new Error('Offline'); }
  });
  vm.runInContext(source, context);
  return {node, stored, observers, setFetch: handler => { context.fetch = handler; }, run: code => vm.runInContext(code, context)};
}

test('feed videos switch with visibility and stop when the tab is hidden or feed is replaced', () => {
  const app = boot({posts: [], comments: []});
  function video() {
    return {isConnected: true, paused: true, plays: 0,
      play() { this.paused = false; this.plays++; return Promise.resolve(); },
      pause() { this.paused = true; }};
  }
  const first = video(), second = video();
  const visible = (target, ratio) => ({target, intersectionRatio: ratio, isIntersecting: ratio > 0});
  app.node('#feed').querySelectorAll = selector => selector === 'video' ? [first, second] : [];
  app.observers[1].callback([visible(first, 0.8), visible(second, 0.3)]);
  assert.equal(first.paused, false);
  assert.equal(second.paused, true);
  app.observers[1].callback([visible(first, 0.2), visible(second, 0.9)]);
  assert.equal(first.paused, true);
  assert.equal(second.paused, false);
  app.run('document.hidden = true; syncFeedPlayback()');
  assert.equal(second.paused, true);
  app.run('document.hidden = false; syncFeedPlayback()');
  assert.equal(second.paused, false);
  app.run('renderPosts()');
  assert.equal(second.paused, true);
  assert.equal(app.run('visibleFeedVideos.size'), 0);
});

test('visible attachments load once and detached attachments are ignored', async () => {
  const app = boot({posts: [], comments: []});
  let requests = 0;
  app.setFetch(async () => { requests++; return {ok: false, status: 404}; });
  const button = {isConnected: true, disabled: false, dataset:{postId:1, mediaId:'missing'}};
  app.observers[0].observe(button);
  app.observers[0].callback([{target:button, isIntersecting:false}]);
  assert.equal(requests, 0);
  app.observers[0].callback([{target:button, isIntersecting:true}]);
  assert.equal(requests, 1);
  assert.equal(app.observers[0].targets.has(button), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(button.disabled, false);
  assert.match(button.textContent, /다시 시도/);
  button.isConnected = false;
  app.observers[0].callback([{target:button, isIntersecting:true}]);
  assert.equal(requests, 1);
});

test('video processing is polled before an attachment becomes ready', async () => {
  const app = boot({posts: [], comments: []});
  let calls = 0;
  app.setFetch(async path => {
    assert.equal(path, '/api/v1/media/video-id');
    return {ok: true, json: async () => ({status: ++calls === 1 ? 'PROCESSING' : 'READY'})};
  });
  app.run("globalThis.item = {mediaId: 'video-id', status: 'PENDING'}");
  await app.run('waitForVideo(item)');
  assert.equal(calls, 2);
  assert.equal(app.run('item.status'), 'READY');
});

test('failed video clears its upload ID so saving can upload again', async () => {
  const app = boot({posts: [], comments: []});
  app.run("globalThis.item = {mediaId: 'video-id', status: 'FAILED', file: {name: 'test.mp4'}}");
  await assert.rejects(app.run('waitForVideo(item)'), /영상 처리에 실패/);
  assert.equal(app.run('item.mediaId'), undefined);
});

test('status network failure preserves video ID for a later status retry', async () => {
  const app = boot({posts: [], comments: []});
  app.run("globalThis.item = {mediaId: 'video-id', status: 'PENDING'}");
  app.setFetch(async () => ({ok: false}));
  await assert.rejects(app.run('waitForVideo(item)'), /상태를 확인하지 못/);
  assert.equal(app.run('item.mediaId'), 'video-id');
});

test('legacy posts and comments retain ownership, editing, deletion and persistence', async () => {
  const app = boot({
    posts: [{postId: 7, userKey: 'demo-me', content: 'legacy post'}],
    comments: [{commentId: 9, postId: 7, userKey: 'demo-me', content: 'legacy comment'}]
  });
  await app.node('#mine-button').handlers.click();
  assert.match(app.node('#feed').innerHTML, /legacy post/);
  assert.match(app.node('#feed').innerHTML, /data-action="edit-post"/);
  assert.match(app.node('#feed').innerHTML, /data-action="delete-post"/);
  assert.match(app.run('commentMarkup(demoData.comments[0])'), /data-action="edit-comment"/);
  assert.match(app.run('commentMarkup(demoData.comments[0])'), /data-action="delete-comment"/);
  app.run("state.editor = {kind: 'post', postId: 7, attachments: []}");
  app.node('#editor-content').value = 'edited legacy post';
  await app.node('#editor-form').handlers.submit({preventDefault() {}});
  assert.match(app.node('#feed').innerHTML, /edited legacy post/);
  const persisted = JSON.parse(app.stored.get('petfeed-demo-v1'));
  assert.equal(persisted.posts[0].memberKey, 'demo-me');
  assert.equal(persisted.comments[0].memberKey, 'demo-me');
  const reloaded = boot(persisted);
  await reloaded.node('#refresh-button').handlers.click();
  assert.match(reloaded.node('#feed').innerHTML, /edited legacy post/);
  app.run('state.deletion = {postId: 7, commentId: null}');
  await app.node('#confirm-delete').handlers.click();
  assert.deepEqual(JSON.parse(app.stored.get('petfeed-demo-v1')), {posts: [], comments: []});
});

test('mixed records keep current ownership and do not grant another member controls', async () => {
  const app = boot({posts: [
    {postId: 1, memberKey: 'demo-other', userKey: 'demo-me', content: 'other record'},
    {postId: 2, memberKey: 'demo-me', content: 'current record'},
    {postId: 3, content: 'unowned record'}
  ], comments: []});
  await app.node('#mine-button').handlers.click();
  assert.match(app.node('#feed').innerHTML, /current record/);
  assert.doesNotMatch(app.node('#feed').innerHTML, /other record|unowned record/);
});

test('migration works in memory when storage writes are disabled', async () => {
  const app = boot({posts: [{postId: 1, userKey: 'demo-me', content: 'private browsing'}], comments: []}, true);
  await app.node('#mine-button').handlers.click();
  assert.match(app.node('#feed').innerHTML, /private browsing/);
});

test('invalid saved data falls back to demo records', () => {
  const app = boot({posts: null});
  assert.equal(app.run('demoData.posts.length'), 3);
});

test('API failure finishes navigation and restores controls', async () => {
  const app = boot(null);
  app.run("state.mode = 'api'; state.memberKey = 'member'; state.token = 'token'");
  await app.node('#home-button').handlers.click();
  assert.match(app.node('#notice').textContent, /서버에 연결/);
  assert.equal(app.node('#more-posts').disabled, false);
});

test('home uses mixed feed and its opaque cursor without fetching each post again', async () => {
  const app = boot(null);
  const requests = [];
  app.setFetch(async url => {
    requests.push(url);
    return {ok: true, text: async () => JSON.stringify({
      items: [{post: {postId: requests.length, memberKey: 'friend', content: 'feed record'}, commentCount: 4, source: 'FOLLOWING'}],
      nextCursor: requests.length === 1 ? 'session:10' : null, hasNext: requests.length === 1
    })};
  });
  app.run("state.mode = 'api'; state.memberKey = 'me'; state.token = 'token'");
  await app.node('#home-button').handlers.click();
  await app.node('#more-posts').handlers.click();
  assert.deepEqual(requests, ['/api/v1/feed', '/api/v1/feed?cursor=session%3A10']);
  assert.equal(app.run('state.posts.length'), 2);
  assert.match(app.node('#feed').innerHTML, /댓글 4/);
  assert.equal(app.node('#more-posts').hidden, true);
  await app.node('#refresh-button').handlers.click();
  assert.equal(requests.at(-1), '/api/v1/feed');
});

test('expired feed gives a refresh instruction and clears the unusable cursor', async () => {
  const app = boot(null);
  app.setFetch(async () => ({ok: false, status: 410, text: async () => '{}'}));
  app.run("state.mode = 'api'; state.token = 'token'; state.cursor = 'expired:10'");
  await app.node('#more-posts').handlers.click();
  assert.match(app.node('#notice').textContent, /새로고침/);
  assert.equal(app.run('state.cursor'), null);
});

test('empty member feed uses the profile nickname and hides own key in search', async () => {
  const app = boot(null);
  app.setFetch(async url => ({ok: true, text: async () => JSON.stringify(
    url.includes('/posts?') ? {posts: [], hasNext: false} : {nickname: '모카'}
  )}));
  app.run("state.mode = 'api'; state.memberKey = 'private-key'; state.token = 'token'");
  await app.node('#mine-button').handlers.click();
  assert.equal(app.node('#feed-description').textContent, '모카님의 기록');
  assert.equal(app.node('#member-key').value, '');
  assert.equal(app.run("nameOf({memberKey: 'private-key'})"), '이름 없는 친구');
});

test('late profile response cannot replace a newer home feed', async () => {
  const app = boot(null);
  let resolveProfile;
  app.setFetch(async url => {
    if (url === '/api/v1/members/member') {
      return new Promise(resolve => { resolveProfile = resolve; });
    }
    const body = url.includes('/posts?') ? {posts: [], hasNext: false} : {items: [], hasNext: false};
    return {ok: true, text: async () => JSON.stringify(body)};
  });
  app.run("state.mode = 'api'; state.memberKey = 'member'; state.token = 'token'");
  const pending = app.node('#mine-button').handlers.click();
  await app.node('#home-button').handlers.click();
  resolveProfile({ok: true, text: async () => JSON.stringify({nickname: '늦은 응답'})});
  await pending;
  assert.equal(app.run('state.targetName'), '');
  assert.match(app.node('#feed-description').textContent, /팔로우한 친구/);
});

test('profile failure still renders posts using their author display name', async () => {
  const app = boot(null);
  app.setFetch(async url => {
    if (url === '/api/v1/members/member') throw new Error('Profile unavailable');
    const post = {postId: 1, memberKey: 'member', content: '기록', author: {displayName: '모카'}};
    const body = url.includes('/posts?') ? {posts: [post], hasNext: false} : post;
    return {ok: true, text: async () => JSON.stringify(body)};
  });
  app.run("state.mode = 'api'; state.memberKey = 'member'; state.token = 'token'");
  await app.node('#mine-button').handlers.click();
  assert.equal(app.node('#feed-description').textContent, '모카님의 기록');
  assert.equal(app.run('state.posts.length'), 1);
});
