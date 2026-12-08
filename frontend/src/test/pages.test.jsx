import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import App from "../App";
import { AuthProvider } from "../context/AuthContext";
import { ToastProvider } from "../components/ui";
import api from "../utils/api";

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("routing & pages", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("renders the landing page", () => {
    renderAt("/");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/gets your context/);
    expect(screen.getByText("Try it now — no account needed")).toBeInTheDocument();
  });

  it("redirects /signup to the register page (V1 link bug)", () => {
    renderAt("/signup");
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
  });

  it("protects app routes", () => {
    renderAt("/documents");
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("validates the login form before calling the API", async () => {
    const post = vi.spyOn(api, "post");
    renderAt("/login");
    await userEvent.click(screen.getByRole("button", { name: /Sign in/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Please enter your email and password");
    expect(post).not.toHaveBeenCalled();
  });

  it("logs in and opens the chat", async () => {
    vi.spyOn(api, "post").mockResolvedValue({ data: { token: "t", username: "Asha" } });
    vi.spyOn(api, "get").mockImplementation((url) =>
      Promise.resolve({ data: url === "/documents" ? { documents: [], limits: {} } : [] })
    );
    renderAt("/login");
    await userEvent.type(screen.getByLabelText("Email"), "a@b.co");
    await userEvent.type(screen.getByLabelText("Password"), "secret1");
    await userEvent.click(screen.getByRole("button", { name: /Sign in/ }));
    expect(await screen.findByText("What's on your mind?")).toBeInTheDocument();
    expect(localStorage.getItem("token")).toBe("t");
  });

  it("shows server errors on login", async () => {
    vi.spyOn(api, "post").mockRejectedValue({ response: { status: 401, data: { error: "Invalid credentials" } } });
    renderAt("/login");
    await userEvent.type(screen.getByLabelText("Email"), "a@b.co");
    await userEvent.type(screen.getByLabelText("Password"), "nope");
    await userEvent.click(screen.getByRole("button", { name: /Sign in/ }));
    expect(await screen.findByText("Invalid credentials")).toBeInTheDocument();
  });

  it("register shows live validation", async () => {
    renderAt("/register");
    await userEvent.type(screen.getByLabelText("Password"), "123");
    await userEvent.click(screen.getByRole("button", { name: /Create account/ }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Please check/);
  });
});
