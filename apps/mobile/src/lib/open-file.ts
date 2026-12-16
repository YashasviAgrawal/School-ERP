import { Linking, Platform } from "react-native";

/**
 * Open a file whose link is fetched first (a report card, say). A browser
 * opens a new tab only straight from a tap, so on the web the tab opens at
 * once and is pointed at the file when the link comes; if fetching fails,
 * the empty tab is closed again.
 */
export async function openFetched(link: () => Promise<string>) {
  if (Platform.OS !== "web" || typeof window === "undefined") {
    await Linking.openURL(await link());
    return;
  }
  const tab = window.open("", "_blank");
  try {
    const url = await link();
    if (tab) tab.location.href = url;
    else window.location.href = url;
  } catch (e) {
    tab?.close();
    throw e;
  }
}
