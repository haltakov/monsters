// Invoked before database access. Diagnostics never contain credentials.
const required = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "GOOGLE_CLIENT_SECRET",
  "RESEND_API_KEY"
];
function validateStartup(env = process.env) {
  if (env.APP_ENV !== "prod" && env.APP_ENV !== "dev") throw new Error("Invalid APP_ENV");
  for (const key of required) {
    if (!env[key]?.trim()) throw new Error("Missing " + key);
  }
  if (required.includes("DATABASE_URL") &&
      (!URL.canParse(env.DATABASE_URL) || !/^postgres(ql)?:\/\//.test(env.DATABASE_URL)))
    throw new Error("Invalid DATABASE_URL");
  if (required.includes("BETTER_AUTH_SECRET") && env.BETTER_AUTH_SECRET.length < 32)
    throw new Error("Invalid BETTER_AUTH_SECRET");
}
module.exports = { validateStartup };
