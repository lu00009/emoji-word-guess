import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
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
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    navigate("/login");
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-row">
          <NavLink to="/" className="brand">
            <span className="brand-icon" aria-hidden="true">
              🎬
            </span>
            <span className="brand-text">Emoji Movie Quiz</span>
          </NavLink>

          {user && (
            <>
              <nav className="nav-links desktop-nav" aria-label="Main navigation">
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

              <button
                type="button"
                className={`nav-toggle${menuOpen ? " open" : ""}`}
                aria-label={menuOpen ? "Close menu" : "Open menu"}
                aria-expanded={menuOpen}
                aria-controls="mobile-nav"
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                {menuOpen ? "✕" : "☰"}
              </button>
            </>
          )}
        </div>

        {user && menuOpen && (
          <nav
            id="mobile-nav"
            className="mobile-nav"
            aria-label="Mobile navigation"
          >
            <NavLink to="/" end className="nav-link mobile-nav-link">
              Home
            </NavLink>
            <NavLink to="/leaderboard" className="nav-link mobile-nav-link">
              Leaderboard
            </NavLink>
            {user.role === "admin" && (
              <NavLink to="/admin" className="nav-link mobile-nav-link">
                Admin
              </NavLink>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-block mobile-signout"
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
