import type { ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import { cn } from "@/lib/utils";

interface PickerPopupProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The button that opens the picker; it gets the dialog's aria attributes. */
  trigger: ReactNode;
  /** The picker's heading, read out and shown on a phone. */
  title: string;
  /** Where the popover sits under its trigger from md, for example "left-0" or "right-0". */
  align: string;
  testId: string;
  children: ReactNode;
}

/**
 * A list to pick from: a sheet from the bottom on a phone, and from md a
 * popover under its trigger that leaves the page usable. Both close on Escape,
 * on a tap outside and on picking, and return focus to the trigger.
 */
export function PickerPopup({
  open,
  onOpenChange,
  trigger,
  title,
  align,
  testId,
  children,
}: PickerPopupProps) {
  const isPhone = useBreakpoint() === "phone";
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal={isPhone}>
      <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
      {isPhone ? (
        <SheetContent data-testid={testId} aria-describedby={undefined}>
          <SheetTitle className="pb-2 pr-10 text-base font-bold">{title}</SheetTitle>
          {children}
        </SheetContent>
      ) : (
        <DialogPrimitive.Content
          data-testid={testId}
          aria-describedby={undefined}
          className={cn(
            "absolute top-[calc(100%+6px)] z-20 max-h-[60vh] w-[320px] overflow-y-auto rounded-2xl border border-[#E2E5EA] bg-white p-2 text-left shadow-lg dark:border-border dark:bg-card",
            align
          )}
        >
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          {children}
        </DialogPrimitive.Content>
      )}
    </DialogPrimitive.Root>
  );
}
