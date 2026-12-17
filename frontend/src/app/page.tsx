import { HomeView } from "@/components/home-view";
import { routeMetadata } from "./route-metadata";

export const metadata = routeMetadata(
  "/",
  "Marrow | Practice recall with spelling support",
  "Recall a lesson by paper, keyboard, or voice and see which key terms Marrow recognizes, including some spelling and scanning errors. Works offline after one visit, no login.",
);

export default function Home() {
  return <HomeView />;
}
