import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto grid max-w-2xl justify-items-start gap-4 px-4 py-16 sm:px-6">
      <h1 className="text-3xl font-extrabold">This page does not exist</h1>
      <p className="text-lg text-muted-foreground">
        The link may be old or mistyped. Your saved reviews are still on this device.
      </p>
      <Button asChild>
        <Link href="/">Go to the home page</Link>
      </Button>
    </div>
  );
}
