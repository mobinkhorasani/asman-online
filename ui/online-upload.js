(function () {
  const LIMIT = 3 * 1024 * 1024;
  function uploadId() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }
  function asBytes(body) {
    if (body == null) return null;
    if (typeof body === 'string') return new TextEncoder().encode(body);
    if (body instanceof ArrayBuffer) return new Uint8Array(body);
    if (ArrayBuffer.isView(body)) return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    return null;
  }
  function chunkHeaders(id, index, total) {
    return {
      'content-type': 'application/octet-stream',
      'x-asman-upload': id,
      'x-asman-chunk': String(index),
      'x-asman-chunks': String(total)
    };
  }
  async function sendChunks(buf) {
    const id = uploadId();
    const total = Math.ceil(buf.byteLength / LIMIT) || 1;
    for (let i = 0; i < total; i++) {
      const response = await fetch('/api/asman-chunk', {
        method: 'POST',
        credentials: 'same-origin',
        headers: chunkHeaders(id, i, total),
        body: buf.subarray(i * LIMIT, (i + 1) * LIMIT)
      });
      if (!response.ok) throw new Error('بارگذاری انجام نشد.');
    }
    return id;
  }
  function sendChunksSync(buf) {
    const id = uploadId();
    const total = Math.ceil(buf.byteLength / LIMIT) || 1;
    for (let i = 0; i < total; i++) {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/asman-chunk', false);
      const headers = chunkHeaders(id, i, total);
      for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
      xhr.send(buf.subarray(i * LIMIT, (i + 1) * LIMIT));
      if (xhr.status < 200 || xhr.status >= 300) throw new Error('بارگذاری انجام نشد.');
    }
    return id;
  }
  const originalFetch = window.fetch;
  window.fetch = async function (input, init) {
    init = init ? Object.assign({}, init) : {};
    let body = init.body;
    if (body instanceof Blob) body = new Uint8Array(await body.arrayBuffer());
    const buf = asBytes(body);
    const url = typeof input === 'string' ? input : input && input.url;
    if (!buf || buf.byteLength <= LIMIT || String(url || '').includes('/api/asman-chunk')) {
      return originalFetch.call(this, input, init);
    }
    const id = await sendChunks(buf);
    const headers = new Headers(init.headers || (input && input.headers) || {});
    headers.set('x-asman-upload', id);
    init.headers = headers;
    init.body = '{}';
    return originalFetch.call(this, input, init);
  };
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  const setRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (method, url, async) {
    this._asmanAsync = async !== false;
    this._asmanUrl = String(url || '');
    return open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const buf = asBytes(body);
    if (!buf || buf.byteLength <= LIMIT || this._asmanUrl.includes('/api/asman-chunk')) return send.call(this, body);
    const finish = id => {
      setRequestHeader.call(this, 'x-asman-upload', id);
      return send.call(this, '{}');
    };
    if (this._asmanAsync) {
      sendChunks(buf).then(finish).catch(() => send.call(this, body));
      return;
    }
    return finish(sendChunksSync(buf));
  };
})();
