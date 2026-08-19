const API_BASE = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:8080";

const TOKEN_KEY = "grokipedia_session_token";

export type AuthUser = {
  id: number;
  username: string;
  email: string;
  created_at: string;
};

export type AuthResponse = {
  user: AuthUser;
  token: string;
};

export function getAuthToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function setAuthToken(token: string) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // ignore storage errors
  }
}

export function clearAuthToken() {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

export async function signup(username: string, email: string, password: string): Promise<AuthUser> {
  const res = await fetch(`${API_BASE}/api/v1/session/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ username, email, password })
  });

  if (!res.ok) {
    throw new Error("signup failed");
  }

  const data = (await res.json()) as AuthResponse;
  if (data.token) {
    setAuthToken(data.token);
  }
  return data.user;
}

export async function login(identifier: string, password: string): Promise<AuthUser> {
  const res = await fetch(`${API_BASE}/api/v1/session/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ identifier, password })
  });

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error("invalid credentials");
    }
    throw new Error("login failed");
  }

  const data = (await res.json()) as AuthResponse;
  if (data.token) {
    setAuthToken(data.token);
  }
  return data.user;
}

export async function logout(): Promise<void> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  try {
    await fetch(`${API_BASE}/api/v1/session/logout`, {
      method: "POST",
      headers
    });
  } finally {
    clearAuthToken();
  }
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  const token = getAuthToken();
  if (!token) {
    return null;
  }

  const res = await fetch(`${API_BASE}/api/v1/session/me`, {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });

  if (res.status === 401) {
    return null;
  }

  if (!res.ok) {
    throw new Error("failed to load current user");
  }

  const user = (await res.json()) as AuthUser;
  return user;
}

function generateGuestCredentials(): { username: string; email: string; password: string } {
  const random = Math.random().toString(36).slice(2, 10);
  const stamp = Date.now().toString(36);
  const base = `guest-${stamp}-${random}`;
  const username = base.slice(0, 20);
  const email = `${base}@guest.local`;
  const password = `guest-${random}-${stamp}`;
  return { username, email, password };
}

export async function ensureAuthUser(): Promise<AuthUser | null> {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const existing = await fetchCurrentUser();
    if (existing) {
      return existing;
    }
  } catch {
    // ignore and fall through to guest creation
  }

  const { username, email, password } = generateGuestCredentials();
  try {
    const user = await signup(username, email, password);
    return user;
  } catch {
    return null;
  }
}
