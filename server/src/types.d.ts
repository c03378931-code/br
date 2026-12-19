import 'express';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        user: {
          id: string;
          email: string;
          fullName: string;
          roleId: string;
          roleKey: string;
          isStaff: boolean;
          status: string;
          emailVerifiedAt: Date | null;
          mfaEnabled: boolean;
        };
        session: { id: string; csrfToken: string; expiresAt: Date };
        permissions: Set<string>;
      };
    }
  }
}

export {};
