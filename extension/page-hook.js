// Runs inside the page so it can see X's own responses. It only listens: it makes no
// requests, sends nothing anywhere, and never reads the text of a post.
(() => {
  const CREATE = /\/graphql\/[^/]+\/(CreateTweet|CreateNoteTweet)(\?|$)/;
  const PROFILE = /\/graphql\/[^/]+\/(Viewer|UserByScreenName)(\?|$)/;
  const SCHEDULE = /\/graphql\/[^/]+\/(Create|Edit|Delete)ScheduledTweet(\?|$)/;
  // X renamed these: the profile tabs now load UserOriginalsTimeline and UserRepliesTimeline.
  const TIMELINE = /\/graphql\/[^/]+\/User(Tweets(AndReplies)?|OriginalsTimeline|RepliesTimeline)(\?|$)/;
  const watched = (url) => [CREATE, PROFILE, SCHEDULE, TIMELINE].some((kind) => kind.test(url));
  const post = (type, detail) => window.postMessage({ source: 'reply-pacer', type, ...detail }, location.origin);

  // X keeps these fields in more than one place depending on the response.
  function reportAccount(user, own) {
    if (!user) return;
    const legacy = user.legacy || user;
    const counts = user.relationship_counts || {};
    const followers = legacy.followers_count ?? counts.followers;
    const following = legacy.friends_count ?? counts.following;
    const id = user.rest_id || user.id_str;
    if (!id || !Number.isFinite(followers) || !Number.isFinite(following)) return;
    const handle = user.core?.screen_name || legacy.screen_name || '';
    post('account', { own, account: { id: String(id), handle, followers, following } });
  }

  function reportCreated(requestBody, data) {
    const created = data.create_tweet || data.notetweet_create;
    let tweet = created.tweet_results.result;
    if (tweet.tweet) tweet = tweet.tweet;
    if (!tweet.rest_id) return;
    const legacy = tweet.legacy || {};
    const reply = JSON.parse(requestBody).variables.reply;
    const isReply = Boolean(reply && reply.in_reply_to_tweet_id);
    // Replying to yourself (threads) is not outreach, so it is a post, not a reply.
    const toSelf = legacy.user_id_str && legacy.user_id_str === legacy.in_reply_to_user_id_str;
    const accountId = legacy.user_id_str || tweet.core?.user_results?.result?.rest_id;
    if (isReply && !toSelf) post('reply-sent', { accountId, id: String(tweet.rest_id), targetId: String(reply.in_reply_to_tweet_id) });
    else post('post-sent', { accountId });
    reportAccount(tweet.core?.user_results?.result, true);
  }

  // Notes when a scheduled post will go out, or that it was cancelled. Not what it says.
  function reportScheduled(url, requestBody, data) {
    const { scheduled_tweet_id: known, execute_at: seconds } = JSON.parse(requestBody).variables;
    if (/DeleteScheduledTweet/.test(url)) { if (known) post('schedule', { id: String(known), at: null }); return; }
    const id = known || data.tweet?.rest_id;
    if (id && Number.isFinite(Number(seconds)) && Number(seconds) > 0) post('schedule', { id: String(id), at: Number(seconds) * 1000 });
  }

  // Post ids contain the time they were made.
  const madeAt = (tweet) => Date.parse(tweet.legacy.created_at) || Number((BigInt(tweet.rest_id) >> 22n) + 1288834974657n);

  // The newest post by the owner of a profile, leaving out reposts and replies to others.
  function reportTimeline(data) {
    const latest = {};
    (function walk(node, depth) {
      if (!node || typeof node !== 'object' || depth > 30) return;
      const legacy = node.legacy;
      if (node.rest_id && legacy && legacy.user_id_str) {
        const toOthers = legacy.in_reply_to_user_id_str && legacy.in_reply_to_user_id_str !== legacy.user_id_str;
        if (!legacy.retweeted_status_result && !toOthers) latest[legacy.user_id_str] = Math.max(latest[legacy.user_id_str] || 0, madeAt(node));
      }
      for (const key in node) walk(node[key], depth + 1);
    })(data, 0);
    for (const [accountId, at] of Object.entries(latest)) post('post-seen', { accountId, at });
  }

  function handle(url, requestBody, response) {
    try {
      const { data } = typeof response === 'string' ? JSON.parse(response) : response;
      if (CREATE.test(url)) reportCreated(requestBody, data);
      else if (SCHEDULE.test(url)) reportScheduled(url, requestBody, data);
      else if (TIMELINE.test(url)) reportTimeline(data);
      else if (data.viewer) reportAccount(data.viewer.user_results?.result, true);
      else reportAccount(data.user?.result, false);
    } catch {
      // Failed send or a changed response format: ignore it.
    }
  }

  const { open, send } = XMLHttpRequest.prototype;
  const urls = new WeakMap();
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    urls.set(this, String(url));
    return open.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const url = urls.get(this) || '';
    if (watched(url)) {
      this.addEventListener('load', () => {
        if (this.status !== 200) return;
        const isText = this.responseType === '' || this.responseType === 'text';
        handle(url, body, isText ? this.responseText : this.response);
      });
    }
    return send.call(this, body);
  };

  const originalFetch = window.fetch;
  window.fetch = function (input, init) {
    const result = originalFetch.apply(this, arguments);
    const url = String(input && input.url ? input.url : input);
    if (watched(url)) {
      result.then((r) => (r.ok ? r.clone().json().then((json) => handle(url, init && init.body, json)) : null)).catch(() => {});
    }
    return result;
  };

  // X also puts the signed-in account in a startup script. It deletes the variable before
  // the page finishes loading, so read the text of the script instead.
  document.addEventListener('DOMContentLoaded', () => {
    try {
      const START = 'window.__INITIAL_STATE__=';
      const script = [...document.scripts].find((s) => !s.src && s.textContent.trimStart().startsWith(START));
      const text = script.textContent.trim().slice(START.length);
      const end = text.lastIndexOf(';window.__META_DATA__');
      const state = JSON.parse(end > 0 ? text.slice(0, end) : text.replace(/;$/, ''));
      reportAccount(state.entities.users.entities[state.session.user_id], true);
    } catch {
      // Not there: the counts fill in after the next reply or post.
    }
  });
})();
