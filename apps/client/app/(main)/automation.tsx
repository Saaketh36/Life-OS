import { Redirect } from "expo-router";

// Preserve old bookmarks while reminders live on Home.
export default function AutomationRedirect() {
  return <Redirect href="/home" />;
}
