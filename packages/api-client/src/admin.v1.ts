// Generated from openapi/admin/v1.json by `npm run api:spec`. Do not edit by hand.

export const basePath = "/api/admin/v1";

export interface Operations {
  /** Modules on, permissions, and the minimum and latest app version */
  getConfig: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      surface: "admin";
      apiVersion: string;
      minSupportedVersion: string;
      latestVersion: string;
      updateRequired: boolean;
      updateAvailable: boolean;
      storeUrl: string | null;
      /** Module keys switched on for the school, e.g. attendance, diary */
      modules: Array<string>;
      /** Permission key → scope (school or assigned) */
      permissions: Record<string, string>;
      languages: Array<string>;
    };
  };
  /** Publish an exam's results */
  publishExamResults: {
    params: { examId: string };
    query: Record<never, never>;
    body: {
      /** Only these sections; all that are ready when left out */
      sectionIds?: Array<string>;
    };
    response: {
      /** Sections published now, e.g. 7-B */
      sections: Array<string>;
      papers: number;
      /** Sections still waiting for marks */
      remaining: Array<string>;
    };
  };
  /** The notification inbox, newest first, with the unread count */
  listNotifications: {
    params: Record<never, never>;
    query: { cursor?: string; limit?: number };
    body: undefined;
    response: {
      unread: number;
      items: Array<{
        id: string;
        /** e.g. announcement.published, attendance.absent */
        type: string;
        title: string;
        body: string | null;
        /** Deep link to the exact item */
        link: string | null;
        tone: "info" | "success" | "warning" | "danger";
        /** Family: the child it is about (switch to that child before opening the link) */
        studentId: string | null;
        read: boolean;
        /** A moment in UTC, ISO 8601 */
        createdAt: string;
      }>;
      /** Send back as `cursor` for the next page; null on the last page */
      nextCursor: string | null;
    };
  };
  /** Mark notifications as read */
  markNotificationsRead: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      /** "all", or the ids to mark as read */
      read: "all" | Array<string>;
    };
    response: {
      ok: true;
    };
  };
}

export const operations = {
  getConfig: { method: "GET", path: "/config", idempotent: false, file: false },
  publishExamResults: { method: "POST", path: "/exams/{examId}/results/publish", idempotent: true, file: false },
  listNotifications: { method: "GET", path: "/me/notifications", idempotent: false, file: false },
  markNotificationsRead: { method: "POST", path: "/me/notifications", idempotent: false, file: false },
} as const;
