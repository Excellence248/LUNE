import * as SheetPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";

const Sheet = SheetPrimitive.Root;

const SheetTrigger = SheetPrimitive.Trigger;

const SheetClose = SheetPrimitive.Close;

const SheetPortal = SheetPrimitive.Portal;

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Overlay
    className={cn(
      "fixed inset-0 z-[210] bg-black/40 backdrop-blur-[6px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
    ref={ref}
  />
));
SheetOverlay.displayName = SheetPrimitive.Overlay.displayName;

const sheetVariants = cva(
  "fixed z-[210] gap-4 glass-strong p-6 transition ease-in-out data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-300 data-[state=open]:duration-500",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 border-b data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top",
        bottom:
          "inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] mx-auto max-w-xl rounded-[2rem] data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
        left: "bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-2 top-[max(0.5rem,env(safe-area-inset-top))] w-3/4 rounded-[2rem] data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left sm:max-w-sm",
        right:
          "bottom-[max(0.5rem,env(safe-area-inset-bottom))] right-2 top-[max(0.5rem,env(safe-area-inset-top))] w-3/4 rounded-[2rem] data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:max-w-sm",
      },
    },
    defaultVariants: {
      side: "right",
    },
  },
);

/** The little bar at the top of a bottom sheet: pull it down to close the sheet, as on a phone. */
const SheetGrabber = ({ onClose }: { onClose: () => void }) => {
  const start = React.useRef<{ y: number; at: number } | null>(null);
  const sheet = (event: React.PointerEvent) => event.currentTarget.closest<HTMLElement>("[role=dialog]");
  const end = (event: React.PointerEvent, cancelled = false) => {
    const from = start.current, el = sheet(event);
    start.current = null;
    if (!from || !el) return;
    const pulled = event.clientY - from.y;
    const flicked = pulled > 30 && pulled / Math.max(1, event.timeStamp - from.at) > 0.5;
    if (!cancelled && (pulled > 110 || flicked)) { onClose(); return; }
    el.style.transition = "transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)";
    el.style.transform = "";
  };
  return (
    <div
      aria-hidden
      className="absolute inset-x-14 top-0 z-10 hidden h-7 touch-none justify-center pt-2 [@media(pointer:coarse)]:flex"
      onPointerDown={event => { start.current = { y: event.clientY, at: event.timeStamp }; event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerMove={event => {
        const el = sheet(event);
        if (!start.current || !el) return;
        const pulled = event.clientY - start.current.y;
        el.style.transition = "none";
        // Upwards it only gives a little.
        el.style.transform = `translateY(${pulled > 0 ? pulled : pulled * 0.12}px)`;
      }}
      onPointerUp={event => end(event)}
      onPointerCancel={event => end(event, true)}
    >
      <span className="h-[5px] w-9 rounded-full bg-white/25" />
    </div>
  );
};

interface SheetContentProps
  extends
    React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content>,
    VariantProps<typeof sheetVariants> {}

const SheetContent = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Content>,
  SheetContentProps
>(({ side = "right", className, children, ...props }, ref) => {
  const close = React.useRef<HTMLButtonElement>(null);
  return (
  <SheetPortal>
    <SheetOverlay />
    <SheetPrimitive.Content
      ref={ref}
      data-popup={side}
      className={cn(sheetVariants({ side }), className)}
      {...props}
    >
      {side === "bottom" && <SheetGrabber onClose={() => close.current?.click()} />}
      {children}
      <SheetPrimitive.Close ref={close} className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.08] text-white/70 transition-colors after:absolute after:-inset-1 hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none">
        <X className="h-4 w-4" />
        <span className="sr-only">Close</span>
      </SheetPrimitive.Close>
    </SheetPrimitive.Content>
  </SheetPortal>
  );
});
SheetContent.displayName = SheetPrimitive.Content.displayName;

const SheetHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-2 text-center sm:text-left",
      className,
    )}
    {...props}
  />
);
SheetHeader.displayName = "SheetHeader";

const SheetFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className,
    )}
    {...props}
  />
);
SheetFooter.displayName = "SheetFooter";

const SheetTitle = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold text-foreground", className)}
    {...props}
  />
));
SheetTitle.displayName = SheetPrimitive.Title.displayName;

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
SheetDescription.displayName = SheetPrimitive.Description.displayName;

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetOverlay,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
};
