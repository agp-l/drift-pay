// Handle only opening the terminal. The running page keeps its local countdown;
// payments and their verification always use the live PHP API.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  const scope = self.registration.scope;
  if (![scope, new URL("index.html", scope).href].includes(url.origin + url.pathname)) return;
  event.respondWith(fetch(request).catch(() => new Response(
    `<!doctype html><html lang="cs"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Pojďte závodit!</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fafbf8;color:#17171a;font:1rem/1.5 system-ui}main{max-width:22rem;padding:1.5rem}a{display:inline-block;background:#2fd35a;color:inherit;padding:.7rem 1rem;border-radius:.5rem}</style>
    <main><h1>Terminál je offline</h1><p>Pro načtení jízdy a ověření platby obnovte připojení.</p><a href="">Zkusit znovu</a></main></html>`,
    {status: 503, headers: {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"}}
  )));
});
