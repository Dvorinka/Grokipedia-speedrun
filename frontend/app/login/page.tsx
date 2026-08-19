"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { login, signup } from "@/lib/auth";

export default function LoginPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"login" | "signup">("login");

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupLoading, setSignupLoading] = useState(false);
  const [signupError, setSignupError] = useState<string | null>(null);

  async function onLoginSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!identifier.trim() || !password.trim()) {
      setLoginError("Identifier and password are required.");
      return;
    }

    setLoginLoading(true);
    setLoginError(null);
    try {
      await login(identifier.trim(), password);
      router.push("/");
    } catch (err) {
      setLoginError((err as Error).message || "Login failed.");
    } finally {
      setLoginLoading(false);
    }
  }

  async function onSignupSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!username.trim() || !email.trim() || !signupPassword.trim()) {
      setSignupError("All fields are required.");
      return;
    }
    if (signupPassword.length < 8) {
      setSignupError("Password must be at least 8 characters.");
      return;
    }

    setSignupLoading(true);
    setSignupError(null);
    try {
      await signup(username.trim(), email.trim(), signupPassword);
      router.push("/");
    } catch (err) {
      setSignupError((err as Error).message || "Signup failed.");
    } finally {
      setSignupLoading(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 py-8">
      <section className="flex flex-col gap-2">
        <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Authentication</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {activeTab === "login" ? "Log in" : "Sign up"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {activeTab === "login"
            ? "Log in to save your Grokipedia speedruns and see them on your profile."
            : "Create an account to save your Grokipedia speedruns and track your stats."}
        </p>
      </section>
      <div className="flex flex-col gap-4 rounded-3xl border border-border/70 bg-slate-950/70 p-5 shadow-lg">
        <div className="flex gap-2 rounded-full bg-slate-900 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveTab("login")}
            className={`flex-1 rounded-full px-3 py-1 transition-colors ${
              activeTab === "login" ? "bg-slate-100 text-slate-900" : "text-muted-foreground hover:text-slate-100"
            }`}
          >
            Log in
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("signup")}
            className={`flex-1 rounded-full px-3 py-1 transition-colors ${
              activeTab === "signup" ? "bg-slate-100 text-slate-900" : "text-muted-foreground hover:text-slate-100"
            }`}
          >
            Sign up
          </button>
        </div>

        {activeTab === "login" ? (
          <form onSubmit={onLoginSubmit} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">Username or email</label>
              <input
                value={identifier}
                onChange={event => setIdentifier(event.target.value)}
                className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                placeholder="you@example.com or nickname"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">Password</label>
              <input
                type="password"
                value={password}
                onChange={event => setPassword(event.target.value)}
                className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                placeholder="••••••••"
              />
            </div>
            {loginError && <p className="text-sm text-destructive">{loginError}</p>}
            <div className="flex justify-end">
              <Button type="submit" disabled={loginLoading}>
                {loginLoading ? "Logging in..." : "Log in"}
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={onSignupSubmit} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">Username</label>
              <input
                value={username}
                onChange={event => setUsername(event.target.value)}
                className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                placeholder="Your nickname"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">Email</label>
              <input
                type="email"
                value={email}
                onChange={event => setEmail(event.target.value)}
                className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                placeholder="you@example.com"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">Password</label>
              <input
                type="password"
                value={signupPassword}
                onChange={event => setSignupPassword(event.target.value)}
                className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                placeholder="At least 8 characters"
              />
            </div>
            {signupError && <p className="text-sm text-destructive">{signupError}</p>}
            <div className="flex justify-end">
              <Button type="submit" disabled={signupLoading}>
                {signupLoading ? "Signing up..." : "Sign up"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
