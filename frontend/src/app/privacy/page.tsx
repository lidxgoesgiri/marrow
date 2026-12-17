import { routeMetadata } from "../route-metadata";
import { PrivacyView } from "./privacy-view";

export const metadata = routeMetadata(
  "/privacy",
  "Privacy & data · Marrow",
  "What Marrow sends while you are online, who receives it, how long it is kept, and how to erase what it saves on your device.",
);

export default function PrivacyPage() {
  return <PrivacyView />;
}
