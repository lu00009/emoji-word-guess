import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout.js";
import { AuthProvider } from "./lib/auth.js";
import { RequireAuth, RequireRole } from "./lib/guards.js";
import { AdminPage } from "./pages/admin.js";
import { GamePage } from "./pages/game.js";
import { HomePage } from "./pages/home.js";
import { LeaderboardPage } from "./pages/leaderboard.js";
import { LoginPage } from "./pages/login.js";
import { ResultsPage } from "./pages/results.js";

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route
            path="/login"
            element={
              <Layout>
                <LoginPage />
              </Layout>
            }
          />
          <Route
            path="/"
            element={
              <Layout>
                <RequireAuth>
                  <HomePage />
                </RequireAuth>
              </Layout>
            }
          />
          <Route
            path="/game/:gameId"
            element={
              <Layout>
                <RequireAuth>
                  <GamePage />
                </RequireAuth>
              </Layout>
            }
          />
          <Route
            path="/results/:gameId"
            element={
              <Layout>
                <RequireAuth>
                  <ResultsPage />
                </RequireAuth>
              </Layout>
            }
          />
          <Route
            path="/leaderboard"
            element={
              <Layout wide>
                <RequireAuth>
                  <LeaderboardPage />
                </RequireAuth>
              </Layout>
            }
          />
          <Route
            path="/admin"
            element={
              <Layout wide>
                <RequireRole role="admin">
                  <AdminPage />
                </RequireRole>
              </Layout>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
