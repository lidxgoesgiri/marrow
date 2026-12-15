import { cn } from "@/lib/utils";

/** Marrow's "Open Spine" mark: two angled notebook pages flanking a rising central core. */
export function BrandMark({
  variant = "mark",
  className,
}: {
  variant?: "mark" | "badge";
  className?: string;
}) {
  if (variant === "badge") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 64 64"
        fill="none"
        className={cn("size-8 shrink-0 text-primary", className)}
      >
        <rect width="64" height="64" rx="15" fill="currentColor" />
        <g transform="translate(9.6 9.6) scale(0.7)">
          <path
            d="M9 19.2C9 16.3 12 14.4 14.6 15.6L21.8 19C23.2 19.7 24 21 24 22.6V48.8C24 51.7 21 53.6 18.4 52.4L11.2 49C9.8 48.3 9 47 9 45.4V19.2Z"
            fill="var(--primary-foreground)"
          />
          <path
            d="M55 19.2C55 16.3 52 14.4 49.4 15.6L42.2 19C40.8 19.7 40 21 40 22.6V48.8C40 51.7 43 53.6 45.6 52.4L52.8 49C54.2 48.3 55 47 55 45.4V19.2Z"
            fill="var(--primary-foreground)"
          />
          <rect x="27.2" y="10.5" width="9.6" height="35" rx="4.8" fill="var(--primary-foreground)" />
        </g>
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 64"
      fill="none"
      className={cn("size-8 shrink-0 text-primary", className)}
    >
      <path
        d="M9 19.2C9 16.3 12 14.4 14.6 15.6L21.8 19C23.2 19.7 24 21 24 22.6V48.8C24 51.7 21 53.6 18.4 52.4L11.2 49C9.8 48.3 9 47 9 45.4V19.2Z"
        fill="currentColor"
      />
      <path
        d="M55 19.2C55 16.3 52 14.4 49.4 15.6L42.2 19C40.8 19.7 40 21 40 22.6V48.8C40 51.7 43 53.6 45.6 52.4L52.8 49C54.2 48.3 55 47 55 45.4V19.2Z"
        fill="currentColor"
      />
      <rect x="27.2" y="10.5" width="9.6" height="35" rx="4.8" fill="currentColor" />
    </svg>
  );
}
