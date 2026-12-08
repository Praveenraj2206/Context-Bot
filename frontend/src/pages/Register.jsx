import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Check, Eye, EyeOff } from "lucide-react";
import api, { errorMessage } from "../utils/api";
import AuthLayout from "../components/AuthLayout";
import { ErrorBanner, Spinner } from "../components/ui";

export default function Register() {
  const [form, setForm] = useState({ username: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [show, setShow] = useState(false);
  const navigate = useNavigate();

  const checks = [
    { ok: form.username.trim().length >= 2, text: "Name has at least 2 characters" },
    { ok: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim()), text: "Valid email address" },
    { ok: form.password.length >= 6, text: "Password has at least 6 characters" },
  ];
  const valid = checks.every((c) => c.ok);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!valid) {
      setError(`Please check: ${checks.find((c) => !c.ok).text.toLowerCase()}.`);
      return;
    }
    setLoading(true);
    try {
      await api.post("/auth/register", { ...form, username: form.username.trim(), email: form.email.trim() });
      sessionStorage.setItem("registered", "1");
      navigate("/login");
    } catch (err) {
      setError(errorMessage(err, "Registration failed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Free to use. Your chats, documents and memories stay private."
      footer={<>Already have an account? <Link to="/login" className="font-medium text-violet-300 hover:text-violet-200">Sign in</Link></>}
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <ErrorBanner>{error}</ErrorBanner>
        <div>
          <label className="label" htmlFor="username">Name</label>
          <input id="username" autoComplete="nickname" maxLength={40} className="input" placeholder="Your name" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="email" className="input" placeholder="you@example.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <div className="relative">
            <input id="password" type={show ? "text" : "password"} autoComplete="new-password" className="input pr-11" placeholder="At least 6 characters" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 icon-btn h-8 w-8" aria-label={show ? "Hide password" : "Show password"}>
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <ul className="space-y-1 text-xs">
          {checks.map((c) => (
            <li key={c.text} className={`flex items-center gap-2 ${c.ok ? "text-emerald-300" : "text-slate-500"}`}>
              <Check className={`h-3.5 w-3.5 ${c.ok ? "" : "opacity-30"}`} /> {c.text}
            </li>
          ))}
        </ul>
        <button type="submit" className="btn-primary w-full !py-3" disabled={loading}>
          {loading ? <Spinner /> : null} Create account {!loading && <ArrowRight className="h-4 w-4" />}
        </button>
      </form>
    </AuthLayout>
  );
}
