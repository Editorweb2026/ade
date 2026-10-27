// Cloudflare Pages Function: SOLO verifica el captcha (Cloudflare Turnstile).
// El envío del mensaje lo sigue haciendo la página directo a FormSubmit, como antes.
//
// Variable necesaria (Cloudflare Pages > Settings > Variables and Secrets):
//   TURNSTILE_SECRET -> "Secret Key" de tu widget de Turnstile

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json" },
  });

export async function onRequestPost({ request, env }) {
  try {
    if (!env.TURNSTILE_SECRET) {
      return json({ success: false, error: "config" });
    }

    const form = await request.formData();
    const token = form.get("cf-turnstile-response");
    if (!token) return json({ success: false, error: "captcha" });

    const verify = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({
          secret: env.TURNSTILE_SECRET,
          response: String(token),
          remoteip: request.headers.get("CF-Connecting-IP") || "",
        }),
      }
    );
    const outcome = await verify.json().catch(() => ({}));

    return json({ success: outcome.success === true });
  } catch (e) {
    return json({ success: false, error: "servidor" });
  }
}

// Prueba rápida: abre https://www.canalrtv.com/api/contacto en el navegador.
export async function onRequestGet({ env }) {
  return json({
    activa: true,
    turnstile_secret_configurada: !!env.TURNSTILE_SECRET,
  });
}
