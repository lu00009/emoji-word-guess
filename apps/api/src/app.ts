import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { createDb } from "@emoji-movie-quiz/db";
import { loadEnvConfig, type EnvConfig } from "./config.js";
import { requireAuth } from "./middleware/auth.js";
import { csrfProtection, ensureCsrfCookie } from "./middleware/csrf.js";
import { rateLimit } from "./middleware/rateLimit.js";
import { requireRole } from "./middleware/roles.js";
import { securityHeaders } from "./middleware/security.js";
import { createAdminRouter } from "./routes/admin.js";
import { createAuthRouter, type GoogleOidcClient } from "./routes/auth.js";
import { createGameRouter } from "./routes/game.js";
import { createLeaderboardRouter } from "./routes/leaderboard.js";
import { createMoviesRouter } from "./routes/movies.js";
import { createCacheClient, type CacheClient } from "./services/cache.js";
import { HttpTmdbService, type TmdbService } from "./services/tmdb.js";
import { DrizzleAppStore, type AppStore } from "./store.js";

export interface AppDependencies {
  config?: EnvConfig;
  store?: AppStore;
  cache?: CacheClient;
  tmdb?: TmdbService;
  googleClient?: GoogleOidcClient;
  now?: () => Date;
  rateLimitAuthMax?: number;
  rateLimitSearchMax?: number;
}

export function createApp(deps: AppDependencies = {}): Express {
  const config = deps.config ?? loadEnvConfig();
  let lazyStore: AppStore | undefined = deps.store;

  const getStore = (): AppStore => {
    if (!lazyStore) {
      const db = createDb(config.databaseUrl);
      lazyStore = new DrizzleAppStore(db);
    }
    return lazyStore;
  };

  const cache = deps.cache ?? createCacheClient(config.upstashRedisRestUrl, config.upstashRedisRestToken);
  const tmdb = deps.tmdb ?? new HttpTmdbService(config.tmdbReadToken, config.tmdbApiKey);

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(securityHeaders());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || origin === config.appOrigin) {
          callback(null, origin === config.appOrigin);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "X-CSRF-Token"],
      exposedHeaders: ["X-Cache"]
    })
  );
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use(ensureCsrfCookie(config.cookieSecure));
  app.use(csrfProtection(config.appOrigin));

  app.get("/api/health", async (_req, res) => {
    const checks: { db: "ok" | "error"; cache: "ok" | "error" } = {
      db: "ok",
      cache: "ok"
    };

    try {
      await getStore().checkHealth();
    } catch {
      checks.db = "error";
    }

    try {
      await cache.ping();
    } catch {
      checks.cache = "error";
    }

    const healthy = checks.db === "ok" && checks.cache === "ok";
    res.status(healthy ? 200 : 503).json({
      status: healthy ? "ok" : "degraded",
      service: "emoji-movie-quiz-api",
      checks
    });
  });

  app.use(
    "/api/auth",
    rateLimit({
      cache,
      prefix: "auth",
      maxRequests: deps.rateLimitAuthMax ?? 240,
      windowSeconds: 60,
      skip: (req) => req.path === "/csrf" || req.path === "/me"
    }),
    createAuthRouter({
      config,
      getStore,
      googleClient: deps.googleClient
    })
  );

  app.use(
    "/api/games",
    requireAuth(config.accessTokenSecret),
    createGameRouter({
      getStore,
      cache,
      tmdb,
      now: deps.now
    })
  );

  app.use(
    "/api/leaderboard",
    requireAuth(config.accessTokenSecret),
    createLeaderboardRouter({
      getStore,
      cache
    })
  );

  app.use(
    "/api/movies",
    requireAuth(config.accessTokenSecret),
    rateLimit({
      cache,
      prefix: "movies-search",
      maxRequests: deps.rateLimitSearchMax ?? 60,
      windowSeconds: 60
    }),
    createMoviesRouter({ tmdb, cache })
  );

  app.use(
    "/api/admin",
    requireAuth(config.accessTokenSecret),
    requireRole("admin"),
    createAdminRouter({ getStore, cache, tmdb })
  );

  app.use("/api/*", (_req, res) => {
    res.status(404).json({ error: "API route not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (
      err instanceof SyntaxError &&
      "status" in err &&
      (err as { status?: number }).status === 400
    ) {
      res.status(400).json({ error: "Invalid JSON request body" });
      return;
    }

    console.error("Unhandled API error:", err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
