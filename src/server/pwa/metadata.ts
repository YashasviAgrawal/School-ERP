import type { Metadata } from "next";
import { appIdentity, type AppIdentity, type PwaApp } from "./identity";

function metadataFor(a: AppIdentity): Metadata {
  return {
    manifest: `/pwa/${a.app}/manifest${a.iconQuery}`,
    applicationName: a.name,
    appleWebApp: { capable: true, title: a.shortName, statusBarStyle: "default" },
    // naming icons here replaces the site's icon.svg link, so the browser tab icon is listed again
    icons: {
      icon: [
        { url: `/pwa/${a.app}/icon/192${a.iconQuery}`, sizes: "192x192", type: "image/png" },
        { url: "/icon.svg", type: "image/svg+xml" },
      ],
      apple: [{ url: `/pwa/${a.app}/icon/180${a.iconQuery}`, sizes: "180x180", type: "image/png" }],
    },
    formatDetection: { telephone: false },
  };
}

/** The install metadata of the teacher app or the common parent app. */
export const appMetadata = async (app: PwaApp) => metadataFor(await appIdentity(app));

/** The parent app's install metadata: a school's own app when the code names a branded school. */
export const familyAppMetadata = async (schoolCode: string | null) => metadataFor(await appIdentity("family", schoolCode));
