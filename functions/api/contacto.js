// Cloudflare Pages Function: recibe el formulario de contacto,
// verifica el captcha (Turnstile) y recién entonces envía el correo.
//
// Variables de entorno necesarias (Cloudflare Pages > Settings > Variables):
//   TURNSTILE_SECRET     -> "Secret Key" de tu widget de Turnstile
//   FORMSUBMIT_ENDPOINT  -> tu correo (contacto@canalrtv.com) o el código
//                           alias que te da FormSubmit (recomendado)

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json" },
  });

export async function onRequestPost({ request, env }) {
  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ success: false, error: "invalido" }, 400);
  }

  // Honeypot: si viene lleno es un bot; se responde "ok" sin enviar nada
  if (form.get("_honey")) return json({ success: true });

  // 1) Verificar el captcha en el servidor
  const token = form.get("cf-turnstile-response");
  if (!token) return json({ success: false, error: "captcha" }, 400);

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
  const outcome = await verify.json();
  if (!outcome.success) return json({ success: false, error: "captcha" }, 400);

  // 2) Validar los datos en el servidor
  const nombre = String(form.get("nombre") || "").trim();
  const email = String(form.get("email") || "").trim();
  const mensaje = String(form.get("mensaje") || "").trim();

  if (!/^[\p{L}\s'.-]{1,60}$/u.test(nombre))
    return json({ success: false, error: "nombre" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120)
    return json({ success: false, error: "email" }, 400);
  if (mensaje.length < 1 || mensaje.length > 3000)
    return json({ success: false, error: "mensaje" }, 400);

  // 3) Enviar el correo (desde el servidor, el destino no queda expuesto en la página)
  const res = await fetch(
    `https://formsubmit.co/ajax/${env.FORMSUBMIT_ENDPOINT}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Origin: "https://www.canalrtv.com",
        Referer: "https://www.canalrtv.com/contacto/",
      },
      body: JSON.stringify({
        nombre,
        email,
        mensaje,
        _subject: "Nuevo mensaje desde canalrtv.com",
        _replyto: email,
        _captcha: "false",
      }),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (res.ok && (data.success === true || data.success === "true")) {
    return json({ success: true });
  }
  return json({ success: false, error: "envio" }, 502);
}
