import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-5 py-20">
      <p className="text-sm font-medium">This page does not exist or you do not have access to it.</p>
      <Link href="/" className={buttonClass("secondary", "sm", "mt-4")}>
        Back to Overview
      </Link>
    </div>
  );
}
