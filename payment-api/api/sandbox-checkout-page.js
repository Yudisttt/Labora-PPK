// Simple browser UI for manually exercising the sandbox checkout endpoint.
const page = `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Labora Sandbox Checkout Test</title>
    <style>
      :root { color-scheme: dark; font-family: system-ui, sans-serif; }
      body { max-width: 42rem; margin: 3rem auto; padding: 0 1rem; background: #111; color: #f5f5f5; }
      main { padding: 1.5rem; border: 1px solid #444; border-radius: 1rem; background: #1b1b1b; }
      h1 { margin-top: 0; font-size: 1.5rem; }
      p { color: #c8c8c8; line-height: 1.5; }
      label { display: block; margin: 1rem 0 .4rem; }
      input, button { box-sizing: border-box; width: 100%; min-height: 2.8rem; padding: .7rem; border-radius: .5rem; font: inherit; }
      input { border: 1px solid #666; background: #101010; color: white; }
      button { margin-top: 1rem; border: 0; background: #9bc53d; color: #111; font-weight: 700; cursor: pointer; }
      button:disabled { opacity: .6; cursor: wait; }
      #result { margin-top: 1rem; overflow-wrap: anywhere; }
      a { color: #b9dc68; }
      .hint { font-size: .9rem; }
    </style>
  </head>
  <body>
    <main>
      <h1>Uji checkout Midtrans Sandbox</h1>
      <p>Halaman ini membuat satu tagihan uji tetap Rp10.000. Token hanya dipakai selama request ini dan tidak disimpan di browser.</p>
      <form id="checkout-form">
        <label for="token">Token uji</label>
        <input id="token" type="password" autocomplete="off" required />
        <button id="submit" type="submit">Buat checkout uji</button>
      </form>
      <p id="result" role="status" aria-live="polite"></p>
      <p class="hint">Jangan gunakan halaman atau token ini di aplikasi praktikan.</p>
    </main>
    <script>
      const form = document.getElementById('checkout-form');
      const tokenInput = document.getElementById('token');
      const submitButton = document.getElementById('submit');
      const result = document.getElementById('result');

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const token = tokenInput.value.trim();
        tokenInput.value = '';
        submitButton.disabled = true;
        result.textContent = 'Meminta checkout Sandbox...';

        try {
          const response = await fetch('/api/sandbox-checkout', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token },
          });
          const data = await response.json();
          if (!response.ok) {
            throw new Error(data.error || 'Request gagal (HTTP ' + response.status + ').');
          }

          result.textContent = 'Order ' + data.orderId + ' · Rp' + data.amount.toLocaleString('id-ID') + ' ';
          const link = document.createElement('a');
          link.href = data.redirectUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = 'Buka checkout Midtrans';
          result.appendChild(link);
        } catch (error) {
          result.textContent = error instanceof Error ? error.message : 'Request gagal.';
        } finally {
          submitButton.disabled = false;
        }
      });
    </script>
  </body>
</html>`;

export default function handler(request, response) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return response.status(405).json({ error: 'Method not allowed.' });
  }

  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  return response.status(200).send(page);
}
