/**
 * npm run push:keys — a new VAPID key pair for web push (alerts in the installed apps).
 * Put the lines in .env. Keep the same pair for good: every phone's subscription is tied to the
 * public key, so a new pair means every phone has to turn alerts on again.
 */
import { newVapidKeys } from "../src/server/core/notifications/web-push";

const k = newVapidKeys();
console.log(`VAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}`);
