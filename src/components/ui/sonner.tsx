import { useThemeChoice } from "@/lib/theme";
import { useIsMobile } from "@/hooks/use-mobile";
import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  const { shown } = useThemeChoice();
  const phone = useIsMobile();

  return (
    <Sonner
      theme={shown}
      // On a phone the bottom is the tab bar and the keyboard, so messages drop in from the top.
      position={phone ? "top-center" : "bottom-right"}
      offset={phone ? "calc(env(safe-area-inset-top) + 12px)" : undefined}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:glass-strong group-[.toaster]:text-foreground group-[.toaster]:rounded-[1.25rem]",
          description: "group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
