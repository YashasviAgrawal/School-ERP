// Generated from openapi/auth/v1.json by `npm run api:spec`. Do not edit by hand.

export const basePath = "/api/auth/v1";

export interface Operations {
  /** WebAuthn request options for opening the app with the fingerprint */
  fingerprintUnlockOptions: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      refreshToken: string;
      surface: "teacher" | "family";
    };
    response: Record<string, unknown>;
  };
  /** Open the app with the fingerprint */
  unlockWithFingerprint: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      refreshToken: string;
      surface: "teacher" | "family";
      credential: {
        id: string;
        rawId: string;
        type: "public-key";
        response: Record<string, unknown>;
        clientExtensionResults?: Record<string, unknown>;
        authenticatorAttachment?: "platform" | "cross-platform";
      };
    };
    response: {
      /** Bearer token for the surface's endpoints; short-lived */
      accessToken: string;
      /** Rotated on every refresh; keep it in secure storage */
      refreshToken: string;
      /** Seconds until the access token expires */
      expiresIn: number;
    };
  };
  /** Sign this device out (revokes its refresh token) */
  logout: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      refreshToken: string;
    };
    response: {
      ok: true;
    };
  };
  /** Send an OTP to a mobile number */
  sendOtp: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      /** 10-digit Indian mobile number */
      mobile: string;
    };
    response: {
      expiresInSec: number;
      /** e.g. 98••••••10, to show on the code screen */
      maskedMobile: string;
      /** Development only: the code itself */
      devCode?: string;
    };
  };
  /** Verify the OTP; returns tokens scoped to the calling app */
  verifyOtp: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      mobile: string;
      code: string;
      /** Send the deviceId from an earlier sign-in to keep this phone's app lock */
      deviceId?: string;
      /** Shown under Signed-in devices, e.g. Pixel 7 */
      deviceName?: string;
      /** Teacher app: the school to sign in to, when the mobile is on the staff of more than one */
      schoolId?: string;
    };
    response: {
      /** Bearer token for the surface's endpoints; short-lived */
      accessToken: string;
      /** Rotated on every refresh; keep it in secure storage */
      refreshToken: string;
      /** Seconds until the access token expires */
      expiresIn: number;
      /** Keep it: send it again at the next sign-in on this phone */
      deviceId: string;
      scope: {
        surface: "teacher" | "family";
        /** Teacher app: the school; family apps: null (a parent may have children in several schools) */
        schoolId: string | null;
        /** Family apps: the children this login may see */
        studentIds?: Array<string>;
      };
    };
  };
  /** Teacher app: sign in with school code, employee ID and password */
  passwordLogin: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      schoolCode: string;
      employeeId: string;
      password: string;
      deviceId?: string;
    };
    response: {
      /** Bearer token for the surface's endpoints; short-lived */
      accessToken: string;
      /** Rotated on every refresh; keep it in secure storage */
      refreshToken: string;
      /** Seconds until the access token expires */
      expiresIn: number;
      /** Keep it: send it again at the next sign-in on this phone */
      deviceId: string;
      scope: {
        surface: "teacher";
        schoolId: string;
      };
    };
  };
  /** Forgot PIN: sign this phone out and clear its PIN */
  forgotPin: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      refreshToken: string;
      surface: "teacher" | "family";
    };
    response: {
      ok: true;
    };
  };
  /** Open the app with its 4-digit PIN */
  unlockWithPin: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      refreshToken: string;
      surface: "teacher" | "family";
      pin: string;
    };
    response: {
      /** Bearer token for the surface's endpoints; short-lived */
      accessToken: string;
      /** Rotated on every refresh; keep it in secure storage */
      refreshToken: string;
      /** Seconds until the access token expires */
      expiresIn: number;
    };
  };
  /** Parent app: a student signs in with admission number and the password a parent set */
  studentLogin: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      /** The common VPS app: the student's school code. A school's own app leaves it out (its X-Client-Id names the school) */
      schoolCode?: string;
      admissionNo: string;
      password: string;
      deviceId?: string;
      deviceName?: string;
    };
    response: {
      /** Bearer token for the surface's endpoints; short-lived */
      accessToken: string;
      /** Rotated on every refresh; keep it in secure storage */
      refreshToken: string;
      /** Seconds until the access token expires */
      expiresIn: number;
      /** Keep it: send it again at the next sign-in on this phone */
      deviceId: string;
      scope: {
        surface: "family";
        kind: "student";
        schoolId: string;
        /** Just the student */
        studentIds: Array<string>;
      };
    };
  };
  /** Rotate the refresh token and get a new access token */
  refreshToken: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      refreshToken: string;
      surface: "teacher" | "family" | "admin" | "platform";
    };
    response: {
      /** Bearer token for the surface's endpoints; short-lived */
      accessToken: string;
      /** Rotated on every refresh; keep it in secure storage */
      refreshToken: string;
      /** Seconds until the access token expires */
      expiresIn: number;
    };
  };
}

export const operations = {
  fingerprintUnlockOptions: { method: "POST", path: "/fingerprint/options", idempotent: false, file: false },
  unlockWithFingerprint: { method: "POST", path: "/fingerprint/unlock", idempotent: false, file: false },
  logout: { method: "POST", path: "/logout", idempotent: false, file: false },
  sendOtp: { method: "POST", path: "/otp/send", idempotent: false, file: false },
  verifyOtp: { method: "POST", path: "/otp/verify", idempotent: false, file: false },
  passwordLogin: { method: "POST", path: "/password/login", idempotent: false, file: false },
  forgotPin: { method: "POST", path: "/pin/forgot", idempotent: false, file: false },
  unlockWithPin: { method: "POST", path: "/pin/unlock", idempotent: false, file: false },
  studentLogin: { method: "POST", path: "/student/login", idempotent: false, file: false },
  refreshToken: { method: "POST", path: "/token/refresh", idempotent: false, file: false },
} as const;
