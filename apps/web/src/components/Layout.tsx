import type { ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth.js";

function TmdbLogo() {
  return (
    <svg
      width="84"
      height="18"
      viewBox="0 0 180 38"
      role="img"
      aria-label="TMDB"
    >
      <rect width="180" height="38" rx="8" fill="#0d253f" />
      <text
        x="24"
        y="25"
        fill="#01b4e4"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="18"
        letterSpacing="2"
      >
        TMDB
      </text>
      <rect x="114" y="11" width="44" height="16" rx="8" fill="#90cea1" />
    </svg>
  );
}

export function Layout({
  children,
  wide = false
}: {
  children: ReactNode;
  wide?: boolean;
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <NavLink to="/" className="brand">
          <span>🎬</span>
          <span>Emoji Movie Quiz</span>
        </NavLink>

        {user && (
          <nav className="nav-links" aria-label="Main navigation">
            <NavLink to="/" end className="nav-link">
              Home
            </NavLink>
            <NavLink to="/leaderboard" className="nav-link">
              Leaderboard
            </NavLink>
            {user.role === "admin" && (
              <NavLink to="/admin" className="nav-link">
                Admin
              </NavLink>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleLogout}
            >
              Sign out
            </button>
          </nav>
        )}
      </header>

      <main className={`main-container${wide ? " wide" : ""}`}>{children}</main>

      <footer className="footer" id="about">
        <div className="tmdb-attribution">
          <strong>About</strong>
          <TmdbLogo />
          <span>
            This product uses the TMDB API but is not endorsed or certified by
            TMDB.
          </span>
        </div>
      </footer>
    </div>
  );
}
