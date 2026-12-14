// Generated from openapi/family/v1.json by `npm run api:spec`. Do not edit by hand.

export const basePath = "/api/family/v1";

export interface Operations {
  /** Modules on, permissions, and the minimum and latest app version */
  getConfig: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      surface: "family";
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
      /** Signed in: show the notice until it is acknowledged */
      privacyNotice?: {
        version: string;
        acknowledged: boolean;
      };
      /** Signed in: show the first-launch tour until seen */
      tour?: {
        seen: boolean;
      };
      /** The VAPID public key the installed app subscribes to web push with; null when push isn't set up */
      webPushKey?: string | null;
    };
  };
  /** Children this login may see; feeds the sibling switch */
  listChildren: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      /** Who signed in: a parent, or a student with their own login (read-only) */
      kind: "parent" | "student";
      children: Array<{
        id: string;
        name: string;
        photoUrl: string | null;
        admissionNo: string;
        classLabel: string | null;
        school: {
          id: string;
          name: string;
          logoUrl: string | null;
          brandColor: string | null;
        };
        years: Array<{
          sessionId: string;
          /** e.g. 2026-27 */
          name: string;
          /** A calendar day, YYYY-MM-DD, in the school's time zone */
          startDate: string;
          /** A calendar day, YYYY-MM-DD, in the school's time zone */
          endDate: string;
          current: boolean;
          /** Past years can be read but not changed */
          readOnly: boolean;
          /** The child's class that year, e.g. 7-B */
          classLabel: string | null;
          /** The day the year is shown on: today, or the last day the child was in school that year */
          asOf: string;
        }>;
      }>;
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
  /** The privacy notice and whether this parent has acknowledged it */
  getPrivacyNotice: {
    params: Record<never, never>;
    query: { lang?: "en" | "hi" };
    body: undefined;
    response: {
      notice: {
        version: string;
        language: "en" | "hi";
        title: string;
        intro: string;
        sections: Array<{
          heading: string;
          points: Array<string>;
        }>;
        contactHeading: string;
        contacts: Array<{
          school: string;
          phone: string | null;
          email: string | null;
        }>;
        /** The button's words */
        accept: string;
      };
      version: string;
      acknowledged: boolean;
      acknowledgedAt: string | null;
    };
  };
  /** Record that the parent read and accepted the notice */
  acknowledgePrivacyNotice: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: {
      /** The notice version that was shown */
      version: string;
    };
    response: {
      version: string;
      acknowledged: true;
      /** A moment in UTC, ISO 8601 */
      acknowledgedAt: string;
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
  /** Notices for a child's family, newest first */
  listNotices: {
    params: { studentId: string };
    query: { cursor?: string; limit?: number; session?: string };
    body: undefined;
    response: {
      /** The year shown; null when the child has no class this year */
      schoolYear: {
        sessionId: string;
        /** e.g. 2026-27 */
        name: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        startDate: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        endDate: string;
        current: boolean;
        /** Past years can be read but not changed */
        readOnly: boolean;
        /** The child's class that year, e.g. 7-B */
        classLabel: string | null;
        /** The day the year is shown on: today, or the last day the child was in school that year */
        asOf: string;
      } | null;
      unread: number;
      notices: Array<{
        id: string;
        title: string;
        body: string;
        urgent: boolean;
        needsAck: boolean;
        /** A moment in UTC, ISO 8601 */
        publishedAt: string;
        edited: boolean;
        senderName: string;
        senderLabel: string | null;
        read: boolean;
        acknowledgedAt: string | null;
        file: {
          name: string;
          type: string;
          /** Signed link, valid for a limited time */
          url: string;
        } | null;
      }>;
      /** Send back as `cursor` for the next page; null on the last page */
      nextCursor: string | null;
    };
  };
  /** Mark a notice read, or acknowledge it */
  readNotice: {
    params: { studentId: string; announcementId: string };
    query: Record<never, never>;
    body: {
      /** Also acknowledge, for notices that ask for it */
      acknowledge?: boolean;
    };
    response: {
      read: true;
    } | {
      /** A moment in UTC, ISO 8601 */
      acknowledgedAt: string;
    };
  };
  /** A child's attendance for a month */
  getAttendance: {
    params: { studentId: string };
    query: { month?: string; session?: string };
    body: undefined;
    response: {
      /** The year shown; null when the child has no class this year */
      schoolYear: {
        sessionId: string;
        /** e.g. 2026-27 */
        name: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        startDate: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        endDate: string;
        current: boolean;
        /** Past years can be read but not changed */
        readOnly: boolean;
        /** The child's class that year, e.g. 7-B */
        classLabel: string | null;
        /** The day the year is shown on: today, or the last day the child was in school that year */
        asOf: string;
      } | null;
      month: string;
      days: Array<{
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        date: string;
        kind: "working" | "holiday" | "weekly_off" | "outside_session";
        /** The holiday's name */
        title: string | null;
        status: "present" | "absent" | "late" | "leave" | null;
        approvedLeave: boolean;
        future: boolean;
      }>;
      monthTotals: {
        present: number;
        absent: number;
        late: number;
        leave: number;
        percent: number | null;
      };
      year: {
        present: number;
        absent: number;
        late: number;
        leave: number;
        days: number;
        percent: number | null;
      } | null;
      /** The school's minimum attendance */
      requiredPercent: number;
    };
  };
  /** A child's diary for a day */
  getDiary: {
    params: { studentId: string };
    query: { date?: string; session?: string };
    body: undefined;
    response: {
      /** The year shown; null when the child has no class this year */
      schoolYear: {
        sessionId: string;
        /** e.g. 2026-27 */
        name: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        startDate: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        endDate: string;
        current: boolean;
        /** Past years can be read but not changed */
        readOnly: boolean;
        /** The child's class that year, e.g. 7-B */
        classLabel: string | null;
        /** The day the year is shown on: today, or the last day the child was in school that year */
        asOf: string;
      } | null;
      /** A calendar day, YYYY-MM-DD, in the school's time zone */
      date: string;
      entries: Array<{
        id: string;
        /** Null for a general note to the class */
        subject: {
          id: string;
          name: string;
          color: string;
        } | null;
        type: "homework" | "classwork" | "note";
        body: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        date: string;
        dueDate: string | null;
        postedBy: string;
        /** A moment in UTC, ISO 8601 */
        postedAt: string;
        editedAt: string | null;
        files: Array<{
          name: string;
          mimeType: string;
          size: number;
          url: string;
        }>;
        seen: boolean;
      }>;
      due: Array<{
        id: string;
        /** Null for a general note to the class */
        subject: {
          id: string;
          name: string;
          color: string;
        } | null;
        type: "homework" | "classwork" | "note";
        body: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        date: string;
        dueDate: string | null;
        postedBy: string;
        /** A moment in UTC, ISO 8601 */
        postedAt: string;
        editedAt: string | null;
        files: Array<{
          name: string;
          mimeType: string;
          size: number;
          url: string;
        }>;
        seen: boolean;
      }>;
      /** Show the Seen button */
      seenAcknowledgement: boolean;
    };
  };
  /** Mark diary entries as seen by a parent */
  markDiarySeen: {
    params: { studentId: string };
    query: Record<never, never>;
    body: {
      entryIds: Array<string>;
    };
    response: {
      marked: number;
    };
  };
  /** A child's fees: what is due, earlier years still owing, and receipts */
  getFees: {
    params: { studentId: string };
    query: { session?: string };
    body: undefined;
    response: {
      /** The year shown; null when the child has no class this year */
      schoolYear: {
        sessionId: string;
        /** e.g. 2026-27 */
        name: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        startDate: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        endDate: string;
        current: boolean;
        /** Past years can be read but not changed */
        readOnly: boolean;
        /** The child's class that year, e.g. 7-B */
        classLabel: string | null;
        /** The day the year is shown on: today, or the last day the child was in school that year */
        asOf: string;
      } | null;
      published: boolean;
      dues: {
        sessionId: string;
        classLabel: string | null;
        instalments: Array<{
          id: string;
          name: string;
          /** A calendar day, YYYY-MM-DD, in the school's time zone */
          dueDate: string;
          status: "paid" | "due" | "overdue" | "upcoming";
          /** After concessions */
          payable: number;
          /** Whole rupees */
          paid: number;
          /** Still to pay, without the late fine */
          balance: number;
          fine: {
            /** Whole rupees */
            owed: number;
            /** Whole rupees */
            paid: number;
            /** Whole rupees */
            waived: number;
            /** Days late, after the grace days */
            days: number;
          };
          /** balance + fine.owed */
          toPay: number;
          clearedOn: string | null;
          lines: Array<{
            head: string;
            /** Whole rupees */
            amount: number;
            /** Whole rupees */
            concession: number;
            /** Whole rupees */
            payable: number;
            /** Whole rupees */
            paid: number;
          }>;
        }>;
        totals: {
          /** Whole rupees */
          payable: number;
          /** Whole rupees */
          paid: number;
          /** Still to pay this year, fines included */
          due: number;
          /** Whole rupees */
          overdue: number;
          /** Whole rupees */
          fine: number;
          /** Whole rupees */
          concession: number;
        };
        payNow: Array<string>;
      } | null;
      /** Earlier years with fees still due (up to three); empty for a past year */
      arrears: Array<{
        sessionId: string;
        name: string;
        /** Whole rupees */
        due: number;
        instalmentIds: Array<string>;
      }>;
      receipts: Array<{
        id: string;
        receiptNo: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        paidOn: string;
        /** Whole rupees */
        amount: number;
        mode: "cash" | "cheque" | "upi" | "card" | "bank" | "online";
        source: "counter" | "online";
        status: "paid" | "cancelled";
      }>;
      online: boolean;
      canPay: boolean;
      /** A payment started in the last half hour that hasn't come back yet */
      pending: {
        id: string;
        /** Whole rupees */
        amount: number;
      } | null;
    };
  };
  /** Start paying instalments online */
  startFeePayment: {
    params: { studentId: string };
    query: Record<never, never>;
    body: {
      /** Whole instalments, oldest unpaid first (no skipping one) */
      instalmentIds: Array<string>;
      /** The year the instalments belong to (`dues.sessionId` or an `arrears[].sessionId`); this year when left out */
      sessionId?: string;
    };
    response: {
      provider: "razorpay";
      orderId: string;
      /** Whole rupees */
      amount: number;
      keyId: string;
      providerOrderId: string;
      currency: "INR";
      name: string;
      description: string;
      prefill: {
        name: string;
        contact: string | null;
      };
    } | {
      provider: "test";
      orderId: string;
      /** Whole rupees */
      amount: number;
      /** A page of the parent web app */
      url: string;
    };
  };
  /** How a payment stands (poll after the gateway closes) */
  getFeePayment: {
    params: { studentId: string; orderId: string };
    query: Record<never, never>;
    body: undefined;
    response: {
      id: string;
      status: "created" | "paid" | "failed" | "expired";
      /** Whole rupees */
      amount: number;
      /** The receipt, once paid */
      paymentId: string | null;
      receiptNo: string | null;
      error: string | null;
    };
  };
  /** Hand back Razorpay's answer; the receipt is made once */
  confirmFeePayment: {
    params: { studentId: string; orderId: string };
    query: Record<never, never>;
    body: {
      /** razorpay_payment_id from Razorpay's checkout */
      providerPaymentId: string;
      /** razorpay_signature from Razorpay's checkout */
      signature: string;
    };
    response: {
      paymentId: string;
      already: boolean;
    };
  };
  /** One receipt */
  getFeeReceipt: {
    params: { studentId: string; receiptId: string };
    query: Record<never, never>;
    body: undefined;
    response: {
      id: string;
      receiptNo: string;
      /** A calendar day, YYYY-MM-DD, in the school's time zone */
      paidOn: string;
      /** Whole rupees */
      amount: number;
      mode: "cash" | "cheque" | "upi" | "card" | "bank" | "online";
      source: "counter" | "online";
      status: "paid" | "cancelled";
      reference: string | null;
      cancelledReason: string | null;
      session: string;
      student: {
        name: string;
        admissionNo: string;
        classLabel: string | null;
      };
      lines: Array<{
        instalment: string;
        head: string;
        /** Whole rupees */
        amount: number;
      }>;
      school: {
        name: string;
      };
    };
  };
  /** One receipt as a PDF */
  getFeeReceiptPdf: {
    params: { studentId: string; receiptId: string };
    query: Record<never, never>;
    body: undefined;
    response: Blob;
  };
  /** The child's own login: whether it can be set up, and how it stands */
  getStudentLogin: {
    params: { studentId: string };
    query: Record<never, never>;
    body: undefined;
    response: {
      /** A password can be set: the school allows a login for this child */
      available: boolean;
      /** Why not: the school has it off, the class is too young, or the child has left */
      unavailable: "off" | "class" | "left" | null;
      /** The school's choice: every class, or Class 6, 9 or 11 and up */
      from: "all" | "middle" | "secondary" | "senior_secondary";
      /** The child can sign in now */
      on: boolean;
      setByName: string | null;
      setByUserId: string | null;
      setAt: string | null;
      lastSignInAt: string | null;
      /** What the child types to sign in */
      admissionNo: string;
      /** What the child types in the common VPS app */
      schoolCode: string;
    };
  };
  /** Set or change the child's password (turns the login on) */
  setStudentPassword: {
    params: { studentId: string };
    query: Record<never, never>;
    body: {
      /** At least 8 characters, with letters and numbers; not the admission number */
      password: string;
    };
    response: {
      /** A password can be set: the school allows a login for this child */
      available: boolean;
      /** Why not: the school has it off, the class is too young, or the child has left */
      unavailable: "off" | "class" | "left" | null;
      /** The school's choice: every class, or Class 6, 9 or 11 and up */
      from: "all" | "middle" | "secondary" | "senior_secondary";
      /** The child can sign in now */
      on: boolean;
      setByName: string | null;
      setByUserId: string | null;
      setAt: string | null;
      lastSignInAt: string | null;
      /** What the child types to sign in */
      admissionNo: string;
      /** What the child types in the common VPS app */
      schoolCode: string;
    };
  };
  /** Turn the child's own login off (signed out everywhere) */
  turnOffStudentLogin: {
    params: { studentId: string };
    query: Record<never, never>;
    body: undefined;
    response: {
      /** A password can be set: the school allows a login for this child */
      available: boolean;
      /** Why not: the school has it off, the class is too young, or the child has left */
      unavailable: "off" | "class" | "left" | null;
      /** The school's choice: every class, or Class 6, 9 or 11 and up */
      from: "all" | "middle" | "secondary" | "senior_secondary";
      /** The child can sign in now */
      on: boolean;
      setByName: string | null;
      setByUserId: string | null;
      setAt: string | null;
      lastSignInAt: string | null;
      /** What the child types to sign in */
      admissionNo: string;
      /** What the child types in the common VPS app */
      schoolCode: string;
    };
  };
  /** A child's report card for an exam, as a PDF */
  getReportCard: {
    params: { studentId: string; examId: string };
    query: Record<never, never>;
    body: undefined;
    response: Blob;
  };
  /** What the parent can ask for, and the child's requests */
  listRequests: {
    params: { studentId: string };
    query: { cursor?: string; limit?: number; session?: string };
    body: undefined;
    response: {
      /** The year shown; null when the child has no class this year */
      schoolYear: {
        sessionId: string;
        /** e.g. 2026-27 */
        name: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        startDate: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        endDate: string;
        current: boolean;
        /** Past years can be read but not changed */
        readOnly: boolean;
        /** The child's class that year, e.g. 7-B */
        classLabel: string | null;
        /** The day the year is shown on: today, or the last day the child was in school that year */
        asOf: string;
      } | null;
      types: Array<{
        id: string;
        kind: "leave" | "profile_correction" | "certificate" | "meeting" | "query";
        name: string;
        description: string | null;
      }>;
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
  /** Raise a request for a child */
  raiseRequest: {
    params: { studentId: string };
    query: Record<never, never>;
    body: {
      typeId: string;
      fromDate?: string | null;
      toDate?: string | null;
      reason?: string | null;
      changes?: Array<{
        field: string;
        to: string;
      }> | null;
      certificate?: string | null;
      purpose?: string | null;
      topic?: string | null;
      preferredTime?: string | null;
      message?: string | null;
    };
    response: {
      id: string;
      route: "class_teacher" | "office";
      summary: string;
    };
  };
  /** One request with its conversation */
  getRequest: {
    params: { studentId: string; requestId: string };
    query: Record<never, never>;
    body: undefined;
    response: {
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
      admissionNo: string;
      decisionNote: string | null;
      /** Who raised it, e.g. Father */
      relation: string | null;
      raisedMobile: string | null;
      handledBy: string;
      file: {
        name: string;
        type: string;
        /** Signed link, valid for a limited time */
        url: string;
      } | null;
      thread: Array<{
        id: string;
        side: "family" | "school";
        kind: "comment" | "status";
        status: "submitted" | "in_review" | "approved" | "rejected" | "resolved" | "withdrawn" | null;
        body: string | null;
        author: string | null;
        /** A moment in UTC, ISO 8601 */
        at: string;
      }>;
      can: {
        review: boolean;
        decide: Array<"approve" | "reject" | "resolve">;
        reply: boolean;
        withdraw: boolean;
      };
    };
  };
  /** Reply on a request */
  commentOnRequest: {
    params: { studentId: string; requestId: string };
    query: Record<never, never>;
    body: {
      body: string;
    };
    response: {
      status: "submitted" | "in_review" | "approved" | "rejected" | "resolved" | "withdrawn";
    };
  };
  /** Upcoming tests and exams, published marks, and report cards */
  getResults: {
    params: { studentId: string };
    query: { session?: string };
    body: undefined;
    response: {
      /** The year shown; null when the child has no class this year */
      schoolYear: {
        sessionId: string;
        /** e.g. 2026-27 */
        name: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        startDate: string;
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        endDate: string;
        current: boolean;
        /** Past years can be read but not changed */
        readOnly: boolean;
        /** The child's class that year, e.g. 7-B */
        classLabel: string | null;
        /** The day the year is shown on: today, or the last day the child was in school that year */
        asOf: string;
      } | null;
      section: {
        id: string;
        label: string;
        className: string;
      } | null;
      upcoming: Array<{
        id: string;
        kind: "test" | "exam_paper";
        title: string;
        exam: string | null;
        subject: {
          name: string;
          color: string;
        };
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        date: string;
        startTime: string | null;
        endTime: string | null;
        maxMarks: number;
        syllabus: string | null;
      }>;
      dateSheets: Array<{
        examId: string;
        name: string;
        papers: Array<{
          subject: {
            name: string;
            color: string;
          };
          /** A calendar day, YYYY-MM-DD, in the school's time zone */
          date: string;
          startTime: string | null;
          endTime: string | null;
          maxMarks: number;
          syllabus: string | null;
        }>;
      }>;
      tests: Array<{
        id: string;
        title: string;
        subject: {
          name: string;
          color: string;
        };
        /** A calendar day, YYYY-MM-DD, in the school's time zone */
        date: string;
        publishedAt: string | null;
        value: number | null;
        flag: "AB" | "EX" | null;
        maxMarks: number;
        percent: number | null;
        grade: string | null;
        classAverage: number | null;
      }>;
      exams: Array<{
        id: string;
        name: string;
        got: number;
        max: number;
        percent: number | null;
        grade: string | null;
        publishedAt: string | null;
        /** GET it with the bearer token for the PDF */
        reportCardUrl: string;
        papers: Array<{
          subject: {
            name: string;
            color: string;
          };
          /** A calendar day, YYYY-MM-DD, in the school's time zone */
          date: string;
          value: number | null;
          flag: "AB" | "EX" | null;
          maxMarks: number;
          percent: number | null;
          grade: string | null;
          classAverage: number | null;
        }>;
      }>;
    };
  };
}

export const operations = {
  getConfig: { method: "GET", path: "/config", idempotent: false, file: false },
  listChildren: { method: "GET", path: "/me/children", idempotent: false, file: false },
  setFingerprint: { method: "PUT", path: "/me/fingerprint", idempotent: false, file: false },
  removeFingerprint: { method: "DELETE", path: "/me/fingerprint", idempotent: false, file: false },
  fingerprintSetupOptions: { method: "POST", path: "/me/fingerprint/options", idempotent: false, file: false },
  listNotifications: { method: "GET", path: "/me/notifications", idempotent: false, file: false },
  markNotificationsRead: { method: "POST", path: "/me/notifications", idempotent: false, file: false },
  getAppLock: { method: "GET", path: "/me/pin", idempotent: false, file: false },
  setPin: { method: "PUT", path: "/me/pin", idempotent: false, file: false },
  removePin: { method: "DELETE", path: "/me/pin", idempotent: false, file: false },
  lockNow: { method: "POST", path: "/me/pin/lock", idempotent: false, file: false },
  getPrivacyNotice: { method: "GET", path: "/me/privacy", idempotent: false, file: false },
  acknowledgePrivacyNotice: { method: "POST", path: "/me/privacy", idempotent: false, file: false },
  getPush: { method: "GET", path: "/me/push", idempotent: false, file: false },
  setPush: { method: "PUT", path: "/me/push", idempotent: false, file: false },
  removePush: { method: "DELETE", path: "/me/push", idempotent: false, file: false },
  testPush: { method: "POST", path: "/me/push/test", idempotent: false, file: false },
  getTour: { method: "GET", path: "/me/tour", idempotent: false, file: false },
  finishTour: { method: "POST", path: "/me/tour", idempotent: false, file: false },
  listNotices: { method: "GET", path: "/students/{studentId}/announcements", idempotent: false, file: false },
  readNotice: { method: "POST", path: "/students/{studentId}/announcements/{announcementId}/read", idempotent: false, file: false },
  getAttendance: { method: "GET", path: "/students/{studentId}/attendance", idempotent: false, file: false },
  getDiary: { method: "GET", path: "/students/{studentId}/diary", idempotent: false, file: false },
  markDiarySeen: { method: "POST", path: "/students/{studentId}/diary/seen", idempotent: false, file: false },
  getFees: { method: "GET", path: "/students/{studentId}/fees", idempotent: false, file: false },
  startFeePayment: { method: "POST", path: "/students/{studentId}/fees/orders", idempotent: true, file: false },
  getFeePayment: { method: "GET", path: "/students/{studentId}/fees/orders/{orderId}", idempotent: false, file: false },
  confirmFeePayment: { method: "POST", path: "/students/{studentId}/fees/orders/{orderId}/confirm", idempotent: false, file: false },
  getFeeReceipt: { method: "GET", path: "/students/{studentId}/fees/receipts/{receiptId}", idempotent: false, file: false },
  getFeeReceiptPdf: { method: "GET", path: "/students/{studentId}/fees/receipts/{receiptId}/pdf", idempotent: false, file: true },
  getStudentLogin: { method: "GET", path: "/students/{studentId}/login", idempotent: false, file: false },
  setStudentPassword: { method: "PUT", path: "/students/{studentId}/login", idempotent: false, file: false },
  turnOffStudentLogin: { method: "DELETE", path: "/students/{studentId}/login", idempotent: false, file: false },
  getReportCard: { method: "GET", path: "/students/{studentId}/reportcards/{examId}", idempotent: false, file: true },
  listRequests: { method: "GET", path: "/students/{studentId}/requests", idempotent: false, file: false },
  raiseRequest: { method: "POST", path: "/students/{studentId}/requests", idempotent: true, file: false },
  getRequest: { method: "GET", path: "/students/{studentId}/requests/{requestId}", idempotent: false, file: false },
  commentOnRequest: { method: "POST", path: "/students/{studentId}/requests/{requestId}/comments", idempotent: true, file: false },
  getResults: { method: "GET", path: "/students/{studentId}/results", idempotent: false, file: false },
} as const;
