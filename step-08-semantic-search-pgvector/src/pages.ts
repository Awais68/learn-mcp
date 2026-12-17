/**
 * The two pages a person sees during sign-in.
 *
 * Better Auth's OAuth provider needs somewhere to send a browser when an
 * authorization request arrives with no session (`loginPage`) or with no
 * consent yet (`consentPage`). It owns the endpoints; the HTML is ours.
 *
 * They are deliberately plain. The signed authorization query arrives in the
 * URL, and each page's only job is to hand it back:
 *
 *   - `/login` signs in (or signs up) and then re-enters the authorization
 *     request with the same signed query;
 *   - `/consent` posts that query to the consent endpoint and follows the
 *     redirect the server returns.
 *
 * No framework, no bundler, and no secrets: everything here is public, and
 * the only credentials touched are the ones the person types.
 */

import { AUTH_BASE_PATH } from "./auth.ts";

function page(title: string, body: string): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Stockroom</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 16px/1.5 system-ui, sans-serif; margin: 0; display: grid;
         place-items: center; min-height: 100vh; }
  main { width: min(26rem, 90vw); padding: 1.5rem; }
  h1 { font-size: 1.25rem; margin: 0 0 0.25rem; }
  p.sub { margin: 0 0 1.5rem; opacity: 0.7; font-size: 0.9rem; }
  label { display: block; margin: 0 0 1rem; font-size: 0.9rem; }
  input { width: 100%; padding: 0.6rem; margin-top: 0.25rem; font: inherit;
          border: 1px solid currentColor; border-radius: 0.4rem;
          background: transparent; color: inherit; box-sizing: border-box; }
  button { width: 100%; padding: 0.7rem; font: inherit; font-weight: 600;
           border: 0; border-radius: 0.4rem; cursor: pointer; }
  button.primary { background: #1a73e8; color: #fff; }
  button.secondary { background: transparent; color: inherit;
                     border: 1px solid currentColor; margin-top: 0.6rem; }
  .error { color: #b3261e; font-size: 0.9rem; min-height: 1.5rem; }
  .scopes { font-size: 0.9rem; opacity: 0.8; }
</style>
</head>
<body><main>${body}</main></body>
</html>`;

  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      // These pages carry an authorization query. Keeping them out of caches
      // and out of frames is cheap and removes a whole class of mistake.
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
    },
  });
}

/** `GET /login` — sign in, then return to the authorization request. */
export function loginPage(): Response {
  return page(
    "Sign in",
    `<h1>Sign in to Stockroom</h1>
<p class="sub">Your company's sales data is private to your company.</p>
<form id="form">
  <label>Email
    <input type="email" name="email" autocomplete="email" required>
  </label>
  <label>Password
    <input type="password" name="password" autocomplete="current-password"
           minlength="10" required>
  </label>
  <label>Your name <span style="opacity:.6">(only needed to sign up)</span>
    <input type="text" name="name" autocomplete="name">
  </label>
  <p class="error" id="error" role="alert"></p>
  <button class="primary" type="submit" value="sign-in">Sign in</button>
  <button class="secondary" type="button" id="signup">Create an account</button>
</form>
<script type="module">
  const form = document.getElementById("form");
  const errorBox = document.getElementById("error");

  async function submit(path, extra) {
    errorBox.textContent = "";
    const data = new FormData(form);
    const body = {
      email: data.get("email"),
      password: data.get("password"),
      ...extra ? { name: data.get("name") || data.get("email") } : {},
    };

    const response = await fetch(${JSON.stringify(AUTH_BASE_PATH)} + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const problem = await response.json().catch(() => ({}));
      errorBox.textContent = problem.message ?? "That did not work. Check your email and password.";
      return;
    }

    // Signed in. Re-enter the authorization request with the same signed
    // query the provider sent us here with.
    const query = location.search.slice(1);
    location.href = ${JSON.stringify(`${AUTH_BASE_PATH}/oauth2/authorize`)} + (query ? "?" + query : "");
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit("/sign-in/email", false);
  });

  document.getElementById("signup").addEventListener("click", () => {
    submit("/sign-up/email", true);
  });
</script>`,
  );
}

/** `GET /consent` — approve the app that is asking, then follow the redirect. */
export function consentPage(): Response {
  return page(
    "Allow access",
    `<h1>Allow access?</h1>
<p class="sub">An AI app is asking to use Stockroom's sales server as you.</p>
<p class="scopes">It will be able to read <strong>your company's sales data</strong>,
inside your company only. It cannot see another company's data.</p>
<p class="error" id="error" role="alert"></p>
<button class="primary" id="allow">Allow</button>
<button class="secondary" id="deny">Cancel</button>
<script type="module">
  const errorBox = document.getElementById("error");

  async function decide(accept) {
    errorBox.textContent = "";

    const response = await fetch(${JSON.stringify(`${AUTH_BASE_PATH}/oauth2/consent`)}, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accept, oauth_query: location.search.slice(1) }),
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result.url) {
      errorBox.textContent = result.message ?? "Could not record that choice. Try reconnecting from your app.";
      return;
    }

    location.href = result.url;
  }

  document.getElementById("allow").addEventListener("click", () => decide(true));
  document.getElementById("deny").addEventListener("click", () => decide(false));
</script>`,
  );
}

/** Signed-in browser page for accepting a Better Auth organization invitation. */
export function invitationAcceptPage(invitationId: string): Response {
  return page(
    "Accept company invitation",
    `<h1>Accept your invitation</h1>
<p class="sub">Sign in with the verified email address that received this invitation.</p>
<p class="error" id="error" role="alert"></p>
<button class="primary" id="accept">Accept invitation</button>
<script type="module">
  const invitationId = ${JSON.stringify(invitationId)};
  const errorBox = document.getElementById("error");
  document.getElementById("accept").addEventListener("click", async () => {
    errorBox.textContent = "";
    const response = await fetch(${JSON.stringify(`${AUTH_BASE_PATH}/organization/accept-invitation`)}, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invitationId }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      errorBox.textContent = result.message ?? "Sign in with the invited verified email, then try again.";
      return;
    }
    document.querySelector("h1").textContent = "You joined the company";
  });
</script>`,
  );
}

/** Signed-in browser picker; Better Auth verifies membership before changing session state. */
export function companyPickerPage(): Response {
  return page(
    "Choose a company",
    `<h1>Choose a company</h1>
<p class="sub">This changes the company for your next connector connection. Existing tokens stay bound to their original company.</p>
<p class="error" id="error" role="alert"></p>
<div id="companies"></div>
<script type="module">
  const errorBox = document.getElementById("error");
  const list = document.getElementById("companies");
  const response = await fetch(${JSON.stringify(`${AUTH_BASE_PATH}/organization/list`)}, { credentials: "include" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(result)) {
    errorBox.textContent = "Sign in first, then reload this page.";
  } else {
    for (const company of result) {
      const button = document.createElement("button");
      button.className = "secondary";
      button.textContent = company.name + " (" + company.role + ")";
      button.addEventListener("click", async () => {
        const changed = await fetch(${JSON.stringify(`${AUTH_BASE_PATH}/organization/set-active`)}, {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ organizationId: company.id }),
        });
        if (!changed.ok) {
          errorBox.textContent = "Could not select that company. Sign in and try again.";
          return;
        }
        errorBox.textContent = "Company selected. Reconnect your MCP client to use it.";
      });
      list.append(button, document.createElement("br"));
    }
  }
</script>`,
  );
}
