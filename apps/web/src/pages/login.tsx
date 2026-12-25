import { Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../lib/auth.js";

const ERROR_MESSAGES: Record<string, string> = {
  oauth_cancelled: "Google sign-in was cancelled. Please try again when ready.",
  oauth_missing_params: "Google sign-in was cancelled or missing required parameters.",
  oauth_invalid_state: "Invalid sign-in state detected. Please try again.",
  oauth_failed: "Could not verify your Google account. Please try again."
};

export function LoginPage() {
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  const errorKey = params.get("error");
  const errorMessage = errorKey ? ERROR_MESSAGES[errorKey] ?? "Sign-in failed." : null;

  if (!loading && user) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="stack" style={{ marginTop: "2.5rem" }}>
      <div className="card stack" style={{ textAlign: "center", padding: "2.25rem 1.5rem" }}>
        <div
          className="emoji-stage"
          style={{ padding: "1.25rem 1rem", fontSize: "2.8rem" }}
          aria-hidden="true"
        >
          🎬🍿✨
        </div>
        <h1 className="title">Guess the film. Beat the clock.</h1>
        <p className="subtitle">
          10 emoji puzzles · 3 tries per film · 180 seconds total play time.
        </p>

        {errorMessage && <div className="alert alert-error">{errorMessage}</div>}

        <a href="/api/auth/google/start" className="btn btn-primary btn-block">
          Sign in with Google
        </a>
        <p className="muted" style={{ fontSize: "0.82rem", margin: 0 }}>
          Sign-in is required to play, save scores, and join the leaderboard.
        </p>
      </div>
    </div>
  );
}
