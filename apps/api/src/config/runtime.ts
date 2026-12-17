// Only public settings belong in the hosted profile. Keep local CLI overrides local.
const production: Readonly<Record<string, string>> = {
  WEB_ORIGIN: 'https://monstersdna.com',
  PORT: '3000',
  AUTH_COOKIE_DOMAIN: '.monstersdna.com',
  BETTER_AUTH_URL: 'https://api.monstersdna.com',
  GOOGLE_CLIENT_ID:
    '155530547032-c5gru24qo9o8osk2b36i6fed8hqi26u2.apps.googleusercontent.com',
  RESEND_FROM_EMAIL: 'MonstersDNA <login@monstersdna.com>',
};

export const runtimeConfig: Readonly<Record<string, string | undefined>> =
  new Proxy(
    {},
    {
      get(_, key) {
        if (typeof key !== 'string') return undefined;
        if (process.env.APP_ENV === 'prod' && Object.hasOwn(production, key))
          return production[key];
        return process.env[key];
      },
    },
  );
