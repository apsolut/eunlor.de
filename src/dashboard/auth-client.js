/** Minimal browser stub. The Better Auth plugin endpoints still live under /api/auth. */
export function createAuthClient() {
  async function post(path, body) {
    const res = await fetch(path, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { data: null, error: { message: data.message || data.error || res.statusText } };
    return { data, error: null };
  }
  return {
    signIn: {
      passkey: () => post('/api/auth/sign-in/passkey'),
    },
    passkey: {
      addPasskey: (body) => post('/api/auth/passkey/add-passkey', body),
    },
  };
}
