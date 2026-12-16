import { runtimeConfig } from "../config/runtime";
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { RequestHandler } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { getWebOrigins } from '../config/app-config';

export type AccountIdentity = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: string;
};

export type AccountSession = {
  user: AccountIdentity;
  session: { id: string; expiresAt: Date };
};

type BetterAuthInstance = {
  handler: (request: Request) => Promise<Response>;
  api: {
    getSession: (input: { headers: Headers }) => Promise<AccountSession | null>;
  };
};

const EPHEMERAL_AUTH_SECRET = randomBytes(32).toString('base64url');

function authSecret(signInEnabled: boolean) {
  const configured = runtimeConfig.BETTER_AUTH_SECRET?.trim();
  if (configured) return configured;
  if (runtimeConfig.NODE_ENV === 'production' && signInEnabled) {
    throw new Error(
      'BETTER_AUTH_SECRET is required when account sign-in is enabled in production',
    );
  }
  return runtimeConfig.NODE_ENV === 'production'
    ? EPHEMERAL_AUTH_SECRET
    : 'monsters-local-development-secret-change-before-production';
}

@Injectable()
export class AuthService {
  private authPromise: Promise<BetterAuthInstance> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  get configuration() {
    return {
      google: Boolean(
        runtimeConfig.GOOGLE_CLIENT_ID && runtimeConfig.GOOGLE_CLIENT_SECRET,
      ),
      magicLink: Boolean(
        runtimeConfig.RESEND_API_KEY && runtimeConfig.RESEND_FROM_EMAIL,
      ),
    };
  }

  async initialize(): Promise<BetterAuthInstance> {
    this.authPromise ??= this.createAuth();
    return this.authPromise;
  }

  private async createAuth(): Promise<BetterAuthInstance> {
    const [{ betterAuth }, { prismaAdapter }, { magicLink }, { Resend }] =
      await Promise.all([
        import('better-auth'),
        import('@better-auth/prisma-adapter'),
        import('better-auth/plugins'),
        import('resend'),
      ]);

    const resend = runtimeConfig.RESEND_API_KEY
      ? new Resend(runtimeConfig.RESEND_API_KEY)
      : null;
    const googleEnabled = this.configuration.google;
    const cookieDomain = runtimeConfig.AUTH_COOKIE_DOMAIN?.trim();
    const baseURL =
      runtimeConfig.BETTER_AUTH_URL?.trim() ?? 'http://localhost:3101';

    return betterAuth({
      appName: 'MonstersDNA',
      baseURL,
      basePath: '/api/auth',
      secret: authSecret(
        this.configuration.google || this.configuration.magicLink,
      ),
      database: prismaAdapter(this.prisma, {
        provider: 'postgresql',
        transaction: true,
      }),
      trustedOrigins: getWebOrigins(),
      socialProviders: googleEnabled
        ? {
            google: {
              clientId: runtimeConfig.GOOGLE_CLIENT_ID!,
              clientSecret: runtimeConfig.GOOGLE_CLIENT_SECRET!,
            },
          }
        : undefined,
      user: {
        additionalFields: {
          role: {
            type: 'string',
            required: true,
            defaultValue: 'user',
            input: false,
          },
        },
      },
      advanced: cookieDomain
        ? {
            crossSubDomainCookies: {
              enabled: true,
              domain: cookieDomain,
            },
          }
        : undefined,
      plugins: [
        magicLink({
          expiresIn: 15 * 60,
          storeToken: 'hashed',
          async sendMagicLink({ email, url }) {
            const from = runtimeConfig.RESEND_FROM_EMAIL;
            if (!resend || !from) {
              throw new ServiceUnavailableException(
                'Magic-link email is not configured yet',
              );
            }
            const result = await resend.emails.send({
              from,
              to: email,
              subject: 'Your MonstersDNA sign-in link',
              text: `Open this secure link to sign in to MonstersDNA: ${url}\n\nIt expires in 15 minutes.`,
              html: `<div style="font-family:system-ui,sans-serif;line-height:1.5;color:#173a2f"><h1 style="font-size:24px">Return to MonstersDNA</h1><p>Use the button below to sign in. This link expires in 15 minutes.</p><p><a href="${url}" style="display:inline-block;padding:12px 18px;border-radius:999px;background:#164f3e;color:white;text-decoration:none;font-weight:700">Sign in to MonstersDNA</a></p><p style="font-size:12px;color:#56706a">If you did not request this, you can ignore this email.</p></div>`,
            });
            if (result.error) throw new Error(result.error.message);
          },
        }),
      ],
    }) as BetterAuthInstance;
  }

  async nodeHandler(): Promise<RequestHandler> {
    const [auth, { toNodeHandler }] = await Promise.all([
      this.initialize(),
      import('better-auth/node'),
    ]);
    return toNodeHandler(auth) as RequestHandler;
  }

  async getSession(headers: IncomingHttpHeaders) {
    const [auth, { fromNodeHeaders }] = await Promise.all([
      this.initialize(),
      import('better-auth/node'),
    ]);
    return auth.api.getSession({ headers: fromNodeHeaders(headers) });
  }
}
