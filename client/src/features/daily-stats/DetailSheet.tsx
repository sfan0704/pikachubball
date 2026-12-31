import { useRef, type ReactNode } from "react";
import { Sheet, SheetContent, type SheetSide } from "@/components/ui/sheet";

interface DetailSheetProps {
  open: boolean;
  /** Up from the bottom on a phone; "right" is the drawer screens use from the md breakpoint. */
  side?: SheetSide;
  testId: string;
  onClose: () => void;
  children: ReactNode;
}

/** Details in a sheet over the screen, which returns focus to the row that opened it on close. */
export function DetailSheet({ open, side, testId, onClose, children }: DetailSheetProps) {
  // Radix returns focus only to a Dialog.Trigger; the rows open the sheet themselves.
  const opener = useRef<Element | null>(null);
  // Opened by the screen, so the sheet only ever asks to close.
  return (
    <Sheet open={open} onOpenChange={onClose}>
      {open && (
        <SheetContent
          data-testid={testId}
          side={side}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (opener.current instanceof HTMLElement) {
              opener.current.focus();
            }
          }}
        >
          {children}
        </SheetContent>
      )}
    </Sheet>
  );
}
