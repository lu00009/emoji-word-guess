export interface EnvConfig {
  nodeEnv: string;
  isProd: boolean;
  appOrigin: string;
  apiPort: number;
  databaseUrl: string;
  upstashRedisRestUrl: string;
  upstashRedisRestToken: string;
  googleClientId: string;
  googleClientSecret: string;
  accessTokenSecret: string;
  cookieSecure: boolean;
  adminEmails: Set<string>;
  tmdbReadToken: string;
  tmdbApiKey: string;
}

export function loadEnvConfig(env: NodeJS.ProcessEnv = process.env): EnvConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  const isProd = nodeEnv === "production";
  const appOrigin = (env.APP_ORIGIN ?? "http://localhost:5173").replace(/\/+$/, "");
  const cookieSecure =
    env.COOKIE_SECURE !== undefined ? env.COOKIE_SECURE === "true" : isProd;

  const adminEmails = new Set(
    (env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  );

  return {
    nodeEnv,
    isProd,
    appOrigin,
    apiPort: Number.parseInt(env.API_PORT ?? "3001", 10) || 3001,
    databaseUrl: env.DATABASE_URL ?? "",
    upstashRedisRestUrl: env.UPSTASH_REDIS_REST_URL ?? "",
    upstashRedisRestToken: env.UPSTASH_REDIS_REST_TOKEN ?? "",
    googleClientId: env.GOOGLE_CLIENT_ID ?? "",
    googleClientSecret: env.GOOGLE_CLIENT_SECRET ?? "",
    accessTokenSecret: env.ACCESS_TOKEN_SECRET ?? "",
    cookieSecure,
    adminEmails,
    tmdbReadToken: env.TMDB_READ_TOKEN ?? "",
    tmdbApiKey: env.TMDB_API_KEY ?? ""
  };
}
