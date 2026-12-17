// One authenticated response per visible edition. Only the first frame includes
// the caller's own selection. Never forward a database snapshot verbatim.
export function streamCounts(req, res, ref, loadMember) {
  if (res.destroyed || req.signal?.aborted) return;
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store, no-transform');
  return new Promise(resolve => {
    let closed = false, first = true;
    let member, pending;
    let ready = !loadMember;
    const deadline = setTimeout(finish, 240000);
    const startup = setTimeout(finish, 10000);
    const heartbeat = setInterval(() => send('\n'), 20000);
    function finish() {
      if (closed) return;
      closed = true;
      clearTimeout(startup);
      clearTimeout(deadline);
      clearInterval(heartbeat);
      res.off('close', finish);
      req.signal?.removeEventListener('abort', finish);
      ref.off('value', update);
      if (!res.destroyed && !res.writableEnded) {
        if (first) res.statusCode = 503;
        res.end();
      }
      resolve();
    }
    function send(line) {
      if (closed) return;
      if (res.destroyed || res.writableEnded || !res.write(line)) finish();
    }
    function update(snapshot) {
      if (closed) return;
      if (!ready) { pending = snapshot; return; }
      clearTimeout(startup);
      const counts = snapshot.val() || {};
      const frame = {};
      for (const key of ['like', 'love', 'fire', 'interested', 'shares']) {
        frame[key] = Number.isSafeInteger(counts[key]) && counts[key] > 0 ? counts[key] : 0;
      }
      if (first) {
        frame.reaction = member?.reaction || null;
        frame.joined = !!member?.joined;
        first = false;
      }
      send(JSON.stringify(frame) + '\n');
    }
    res.once('close', finish);
    req.signal?.addEventListener('abort', finish, { once: true });
    // Start both reads together. Keep only the newest snapshot until the
    // caller's selection is known so we never display a false unselected state.
    try {
      if (loadMember) loadMember().then(value => {
        if (closed) return;
        member = value;
        ready = true;
        if (pending) update(pending);
        pending = undefined;
      }, finish);
      ref.on('value', update, finish);
    } catch { finish(); }
  });
}
