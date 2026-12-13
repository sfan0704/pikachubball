import { UserRound } from "lucide-react";
import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { Button } from "@/components/ui/button";

/** The header's Account icon button; the Account menu opens from it. */
export const AccountButton = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<"button">>(
  (props, ref) => (
    <Button
      ref={ref}
      variant="ghost"
      size="icon"
      className="h-11 w-11 shrink-0"
      aria-label="Account"
      data-testid="button-account"
      {...props}
    >
      <UserRound className="h-5 w-5" aria-hidden="true" />
    </Button>
  )
);
AccountButton.displayName = "AccountButton";
