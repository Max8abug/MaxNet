/** Goes in the game's page: a WebSocket that falls back to ordinary requests. */
export const WEBFISHING_BOOTSTRAP = `<script>
/* webfishing-multiplayer */
(() => {
  const RealSocket = window.WebSocket, realFetch = window.fetch.bind(window);
  // The port looks for a page of the site it was made for; it is not needed here.
  window.fetch = (...args) => /undefined\\/pages\\/home\\.html$/.test(String(args[0]?.url || args[0])) ? new Promise(() => {}) : realFetch(...args);
  let plain = false;
  class Socket {
    constructor(url) {
      this.url = url; this.readyState = 0; this.protocol = ""; this.extensions = ""; this.bufferedAmount = 0; this.binaryType = "arraybuffer";
      this.queue = []; this.sending = false;
      if (plain) this.request(); else this.socket();
    }
    tell(kind, event) { this["on" + kind]?.(event); }
    done(clean) {
      if (this.readyState === 3) return;
      this.readyState = 3; this.stop?.abort();
      if (!clean) this.tell("error", new Event("error"));
      this.tell("close", new CloseEvent("close", { code: clean ? 1000 : 1006, wasClean: clean }));
    }
    opened() { this.readyState = 1; this.tell("open", new Event("open")); }
    socket() {
      const real = this.real = new RealSocket(this.url);
      real.binaryType = "arraybuffer";
      real.onopen = () => this.opened();
      real.onmessage = event => this.tell("message", event);
      real.onclose = event => {
        if (this.readyState === 0) { this.real = null; this.request(); }
        else this.done(event.wasClean);
      };
    }
    async request() {
      const base = this.url.replace(/^ws/, "http");
      this.stop = new AbortController();
      try {
        const response = await realFetch(base, { signal: this.stop.signal, cache: "no-store" });
        if (!response.ok) throw new Error("unavailable");
        const reader = response.body.getReader();
        let rest = new Uint8Array(0);
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const all = new Uint8Array(rest.length + value.length);
          all.set(rest); all.set(value, rest.length);
          let at = 0;
          while (all.length - at >= 4) {
            const size = new DataView(all.buffer).getUint32(at, true);
            if (all.length - at - 4 < size) break;
            const data = all.slice(at + 4, at + 4 + size);
            at += 4 + size;
            if (this.path) this.tell("message", new MessageEvent("message", { data: data.buffer }));
            else { this.path = base + "/" + new TextDecoder().decode(data); plain = true; this.opened(); }
          }
          rest = all.slice(at);
        }
        this.done(this.readyState === 2);
      } catch (_) { this.done(this.readyState === 2); }
    }
    send(data) {
      if (this.real) { this.real.send(data); return; }
      // The game reuses its memory, so keep a copy.
      this.queue.push(typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(ArrayBuffer.isView(data) ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data.slice(0)));
      if (!this.sending) { this.sending = true; setTimeout(() => this.flush(), 40); }
    }
    async flush() {
      const parts = this.queue.splice(0).flatMap(data => [new Uint32Array([data.length]), data]);
      try {
        const response = await realFetch(this.path, { method: "POST", body: new Blob(parts), signal: this.stop.signal });
        if (!response.ok) throw new Error("gone");
      } catch (_) { this.sending = false; this.done(false); return; }
      if (this.queue.length) setTimeout(() => this.flush(), 40); else this.sending = false;
    }
    close(...args) {
      if (this.readyState > 1) return;
      if (this.real) { this.readyState = 2; this.real.close(...args); return; }
      this.readyState = 2; this.done(true);
    }
  }
  Object.assign(Socket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  Object.assign(Socket.prototype, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  window.WebSocket = Socket;
})();
</script>`;
