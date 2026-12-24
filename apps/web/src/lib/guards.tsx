import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import type { UserRole } from "@emoji-movie-quiz/shared";
import { useAuth } from "./auth.js";

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="main-container">
        <div className="card">Checking session…</div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

export function RequireRole({
  role,
  children
}: {
  role: UserRole;
  children: ReactNode;
}) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="main-container">
        <div className="card">Checking permissions…</div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.role !== role) {
    return (
      <div className="main-container">
        <div className="card stack">
          <h1 className="title">Access denied</h1>
          <p className="subtitle">This page is restricted to {role} accounts.</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
