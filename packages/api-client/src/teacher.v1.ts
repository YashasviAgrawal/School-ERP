// Generated from openapi/teacher/v1.json by `npm run api:spec`. Do not edit by hand.

export const basePath = "/api/teacher/v1";

export interface Operations {
  /** The teacher's tests and exam papers */
  listAssessments: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      toEnter: Array<{
        id: string;
        kind: "test" | "exam_paper";
        examId: string | null;
        title: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        date: string;
        maxMarks: number;
        status: "open" | "submitted" | "verified" | "published";
        /** Sent back with this note */
        returnNote: string | null;
        subject: {
          id: string;
          name: string;
          color: string;
        };
        section: {
          id: string;
          /** e.g. 7-B */
          label: string;
        };
        entered: number;
        strength: number;
      }>;
      upcoming: Array<{
        id: string;
        kind: "test" | "exam_paper";
        examId: string | null;
        title: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        date: string;
        maxMarks: number;
        status: "open" | "submitted" | "verified" | "published";
        /** Sent back with this note */
        returnNote: string | null;
        subject: {
          id: string;
          name: string;
          color: string;
        };
        section: {
          id: string;
          /** e.g. 7-B */
          label: string;
        };
        entered: number;
        strength: number;
      }>;
      toCheck: Array<{
        id: string;
        kind: "test" | "exam_paper";
        examId: string | null;
        title: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        date: string;
        maxMarks: number;
        status: "open" | "submitted" | "verified" | "published";
        /** Sent back with this note */
        returnNote: string | null;
        subject: {
          id: string;
          name: string;
          color: string;
        };
        section: {
          id: string;
          /** e.g. 7-B */
          label: string;
        };
        entered: number;
        strength: number;
      }>;
      done: Array<{
        id: string;
        kind: "test" | "exam_paper";
        examId: string | null;
        title: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        date: string;
        maxMarks: number;
        status: "open" | "submitted" | "verified" | "published";
        /** Sent back with this note */
        returnNote: string | null;
        subject: {
          id: string;
          name: string;
          color: string;
        };
        section: {
          id: string;
          /** e.g. 7-B */
          label: string;
        };
        entered: number;
        strength: number;
      }>;
      /** Marks are checked before results go out */
      verifyStep: boolean;
      /** Who publishes class test results */
      publishedBy: "teacher" | "office";
    };
  };
  /** One marks sheet */
  getAssessment: {
    params: { assessmentId: string };
    query: Record<never, never>;
    body: undefined;
    response: {
      id: string;
      kind: "test" | "exam_paper";
      title: string;
      exam: {
        id: string;
        name: string;
      } | null;
      subject: {
        id: string;
        name: string;
        color: string;
      };
      section: {
        id: string;
        /** e.g. 7-B */
        label: string;
      };
      /** A calendar day, YYYY-MM-DD, in the school's time zone */
      date: string;
      startTime: string | null;
      endTime: string | null;
      maxMarks: number;
      passingMarks: number | null;
      syllabus: string | null;
      status: "open" | "submitted" | "verified" | "published";
      returnNote: string | null;
      /** Why the sheet can't be edited, or a note about editing it */
      reason: string | null;
      can: {
        edit: boolean;
        submit: boolean;
        verify: boolean;
        sendBack: boolean;
        publish: boolean;
        editPublished: boolean;
      };
      students: Array<{
        id: string;
        name: string;
        rollNumber: number | null;
        value: number | null;
        /** AB absent, EX exempt */
        flag: "AB" | "EX" | null;
      }>;
      counts: {
        total: number;
        entered: number;
        absent: number;
        exempt: number;
      };
      stats: {
        average: number;
        highest: number;
        lowest: number;
        belowPassing: number | null;
      } | null;
    };
  };
  /** Save marks */
  saveMarks: {
    params: { assessmentId: string };
    query: Record<never, never>;
    body: {
      entries: Array<{
        studentId: string;
        value: number | null;
        flag: "AB" | "EX" | null;
      }>;
      /** Needed when changing published marks */
      reason?: string | null;
    };
    response: {
      saved: number;
    };
  };
  /** Submit a marks sheet */
  submitAssessment: {
    params: { assessmentId: string };
    query: Record<never, never>;
    body: {
      /** Marks to save before submitting */
      entries?: Array<{
        studentId: string;
        value: number | null;
        flag: "AB" | "EX" | null;
      }>;
    };
    response: {
      status: "submitted";
      /** What happens next: checked, published, or out with the exam */
      next: "verify" | "publish" | "exam";
    };
  };
  /** Modules on, permissions, and the minimum and latest app version */
  getConfig: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      surface: "teacher";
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
      /** Signed in: show the first-launch tour until seen */
      tour?: {
        seen: boolean;
      };
      /** The VAPID public key the installed app subscribes to web push with; null when push isn't set up */
      webPushKey?: string | null;
    };
  };
  /** Turn fingerprint unlock on with the sensor's answer */
  setFingerprint: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      id: string;
      rawId: string;
      type: "public-key";
      response: Record<string, unknown>;
      clientExtensionResults?: Record<string, unknown>;
      authenticatorAttachment?: "platform" | "cross-platform";
    };
    response: {
      /** This phone has a PIN */
      set: boolean;
      setAt: string | null;
      /** Show the offer to set a PIN after sign-in */
      offer: boolean;
      /** The phone also opens with its fingerprint sensor */
      fingerprint: boolean;
      lockAfterMinutes: number;
    };
  };
  /** Turn fingerprint unlock off; the PIN stays */
  removeFingerprint: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      /** This phone has a PIN */
      set: boolean;
      setAt: string | null;
      /** Show the offer to set a PIN after sign-in */
      offer: boolean;
      /** The phone also opens with its fingerprint sensor */
      fingerprint: boolean;
      lockAfterMinutes: number;
    };
  };
  /** WebAuthn creation options for this phone's fingerprint sensor */
  fingerprintSetupOptions: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: Record<string, unknown>;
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
  /** This phone's app lock */
  getAppLock: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      /** This phone has a PIN */
      set: boolean;
      setAt: string | null;
      /** Show the offer to set a PIN after sign-in */
      offer: boolean;
      /** The phone also opens with its fingerprint sensor */
      fingerprint: boolean;
      lockAfterMinutes: number;
    };
  };
  /** Set or change this phone's PIN */
  setPin: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      /** 4 digits; not 1111 or 1234 */
      pin: string;
    };
    response: {
      /** This phone has a PIN */
      set: boolean;
      setAt: string | null;
      /** Show the offer to set a PIN after sign-in */
      offer: boolean;
      /** The phone also opens with its fingerprint sensor */
      fingerprint: boolean;
      lockAfterMinutes: number;
    };
  };
  /** Turn the app lock off on this phone */
  removePin: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      /** This phone has a PIN */
      set: boolean;
      setAt: string | null;
      /** Show the offer to set a PIN after sign-in */
      offer: boolean;
      /** The phone also opens with its fingerprint sensor */
      fingerprint: boolean;
      lockAfterMinutes: number;
    };
  };
  /** Lock now: the next refresh asks for the PIN */
  lockNow: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      locked: true;
    };
  };
  /** Whether this phone gets alerts */
  getPush: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      /** This phone gets alerts */
      on: boolean;
      /** How: the installed app's web-push subscription, or a native app's FCM token */
      kind: "web" | "fcm" | null;
      setAt: string | null;
      /** The VAPID public key to subscribe with (applicationServerKey); null when web push isn't set up */
      webPushKey: string | null;
    };
  };
  /** Turn alerts on for this phone */
  setPush: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      kind: "web";
      /** PushSubscription.endpoint */
      endpoint: string;
      /** PushSubscription keys, base64url */
      keys: {
        p256dh: string;
        auth: string;
      };
    } | {
      kind: "fcm";
      /** The native app's FCM registration token */
      token: string;
    };
    response: {
      /** This phone gets alerts */
      on: boolean;
      /** How: the installed app's web-push subscription, or a native app's FCM token */
      kind: "web" | "fcm" | null;
      setAt: string | null;
      /** The VAPID public key to subscribe with (applicationServerKey); null when web push isn't set up */
      webPushKey: string | null;
    };
  };
  /** Turn alerts off for this phone (the inbox still gets everything) */
  removePush: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      /** This phone gets alerts */
      on: boolean;
      /** How: the installed app's web-push subscription, or a native app's FCM token */
      kind: "web" | "fcm" | null;
      setAt: string | null;
      /** The VAPID public key to subscribe with (applicationServerKey); null when web push isn't set up */
      webPushKey: string | null;
    };
  };
  /** Send a test alert to this phone */
  testPush: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      sent: true;
    };
  };
  /** Today's periods and pending tasks */
  getToday: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      /** A calendar day, YYYY-MM-DD, in the school's time zone */
      date: string;
      day: {
        kind: "working" | "holiday" | "weekly_off" | "outside_session";
        title: string | null;
      };
      periods: Array<{
        periodNo: number;
        /** A time of day, HH:MM, in the school's time zone */
        start: string;
        /** A time of day, HH:MM, in the school's time zone */
        end: string;
        section: {
          id: string;
          /** e.g. 7-B */
          label: string;
        };
        subject: {
          id: string;
          name: string;
          color: string;
        } | null;
        label: string | null;
      }>;
      pending: Array<{
        type: "attendance";
        sectionId: string;
        label: string;
      } | {
        type: "diary";
        sectionId: string;
        label: string;
        subjectId: string;
        subject: string;
        /** The lesson ended at */
        after: string;
      } | {
        type: "marks";
        assessmentId: string;
        sectionId: string;
        label: string;
        subject: string;
        title: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        date: string;
        left: number;
        returned: boolean;
      } | {
        type: "check";
        assessmentId: string;
        sectionId: string;
        label: string;
        subject: string;
        title: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        date: string;
      }>;
    };
  };
  /** Whether the first-launch tour was seen */
  getTour: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      app: "teacher" | "family";
      seen: boolean;
    };
  };
  /** The tour was finished or skipped */
  finishTour: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      app: "teacher" | "family";
      seen: boolean;
    };
  };
  /** Parent requests for the teacher's classes */
  listRequests: {
    params: Record<never, never>;
    query: { view?: "open" | "closed"; cursor?: string; limit?: number };
    body: undefined;
    response: {
      requests: Array<{
        id: string;
        kind: "leave" | "profile_correction" | "certificate" | "meeting" | "query";
        /** The request type's name, e.g. Leave application */
        type: string;
        status: "submitted" | "in_review" | "approved" | "rejected" | "resolved" | "withdrawn";
        route: "class_teacher" | "office";
        summary: string;
        details: {
          reason?: string;
          changes?: Array<{
            field: string;
            from: string | null;
            to: string;
          }>;
          certificate?: string;
          purpose?: string;
          topic?: string;
          preferredTime?: string | null;
          message?: string;
        };
        fromDate: string | null;
        toDate: string | null;
        student: {
          id: string;
          name: string;
          photo: string | null;
          label: string | null;
        };
        raisedBy: string;
        /** A moment in UTC, ISO 8601 */
        createdAt: string;
        /** A moment in UTC, ISO 8601 */
        lastActivityAt: string;
        decidedAt: string | null;
      }>;
      /** Send back as `cursor` for the next page; null on the last page */
      nextCursor: string | null;
    };
  };
  /** Approve, reject or resolve a request */
  decideRequest: {
    params: { requestId: string };
    query: Record<never, never>;
    body: {
      decision: "approve" | "reject" | "resolve";
      note?: string | null;
      changes?: Array<{
        field: string;
        to: string;
      }> | null;
    };
    response: {
      status: "approved" | "rejected" | "resolved";
    };
  };
  /** Class list for marking attendance */
  getRegister: {
    params: { sectionId: string; date: string };
    query: Record<never, never>;
    body: undefined;
    response: {
      section: {
        id: string;
        /** e.g. 7-B */
        label: string;
        className: string;
      };
      /** A calendar day, YYYY-MM-DD, in the school's time zone */
      date: string;
      /** A calendar day, YYYY-MM-DD, in the school's time zone */
      today: string;
      day: {
        kind: "working" | "holiday" | "weekly_off" | "outside_session";
        title?: string;
      };
      marked: {
        counts: {
          present: number;
          absent: number;
          late: number;
          leave: number;
        };
        /** A moment in UTC, ISO 8601 */
        markedAt: string;
        markedBy: string | null;
        updatedAt: string | null;
        updatedBy: string | null;
      } | null;
      window: {
        canSave: boolean;
        reason: string | null;
        code: "outside_session" | "holiday" | "weekly_off" | "future" | "closed" | "view_only" | "audit" | "until_midnight" | "submitted" | "late" | "past_edit" | "office_only" | null;
        mode: "first" | "edit" | "late" | "past_edit" | null;
      };
      students: Array<{
        id: string;
        name: string;
        firstName: string;
        photo: string | null;
        rollNumber: number | null;
        status: "present" | "absent" | "late" | "leave";
        approvedLeave: boolean;
        note: string | null;
      }>;
    };
  };
  /** Submit attendance */
  saveRegister: {
    params: { sectionId: string; date: string };
    query: Record<never, never>;
    body: {
      entries: Array<{
        studentId: string;
        status: "present" | "absent" | "late" | "leave";
        note?: string | null;
      }>;
      /** Needed when correcting a past day */
      reason?: string | null;
    };
    response: {
      counts: {
        present: number;
        absent: number;
        late: number;
        leave: number;
      };
      total: number;
      changed: number;
      /** Parents alerted about an absence */
      alerted: number;
      /** Absence alerts taken back after a correction */
      withdrawn: number;
      mode: "first" | "edit" | "late" | "past_edit" | null;
      /** A moment in UTC, ISO 8601 */
      savedAt: string;
    };
  };
}

export const operations = {
  listAssessments: { method: "GET", path: "/assessments", idempotent: false, file: false },
  getAssessment: { method: "GET", path: "/assessments/{assessmentId}", idempotent: false, file: false },
  saveMarks: { method: "PUT", path: "/assessments/{assessmentId}/marks", idempotent: true, file: false },
  submitAssessment: { method: "POST", path: "/assessments/{assessmentId}/submit", idempotent: true, file: false },
  getConfig: { method: "GET", path: "/config", idempotent: false, file: false },
  setFingerprint: { method: "PUT", path: "/me/fingerprint", idempotent: false, file: false },
  removeFingerprint: { method: "DELETE", path: "/me/fingerprint", idempotent: false, file: false },
  fingerprintSetupOptions: { method: "POST", path: "/me/fingerprint/options", idempotent: false, file: false },
  listNotifications: { method: "GET", path: "/me/notifications", idempotent: false, file: false },
  markNotificationsRead: { method: "POST", path: "/me/notifications", idempotent: false, file: false },
  getAppLock: { method: "GET", path: "/me/pin", idempotent: false, file: false },
  setPin: { method: "PUT", path: "/me/pin", idempotent: false, file: false },
  removePin: { method: "DELETE", path: "/me/pin", idempotent: false, file: false },
  lockNow: { method: "POST", path: "/me/pin/lock", idempotent: false, file: false },
  getPush: { method: "GET", path: "/me/push", idempotent: false, file: false },
  setPush: { method: "PUT", path: "/me/push", idempotent: false, file: false },
  removePush: { method: "DELETE", path: "/me/push", idempotent: false, file: false },
  testPush: { method: "POST", path: "/me/push/test", idempotent: false, file: false },
  getToday: { method: "GET", path: "/me/today", idempotent: false, file: false },
  getTour: { method: "GET", path: "/me/tour", idempotent: false, file: false },
  finishTour: { method: "POST", path: "/me/tour", idempotent: false, file: false },
  listRequests: { method: "GET", path: "/requests", idempotent: false, file: false },
  decideRequest: { method: "POST", path: "/requests/{requestId}/decision", idempotent: true, file: false },
  getRegister: { method: "GET", path: "/sections/{sectionId}/attendance/{date}", idempotent: false, file: false },
  saveRegister: { method: "PUT", path: "/sections/{sectionId}/attendance/{date}", idempotent: true, file: false },
} as const;
