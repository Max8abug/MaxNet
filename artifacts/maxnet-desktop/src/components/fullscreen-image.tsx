import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Makes the picture inside it open over the whole screen. Escape, Android's Back or a click anywhere closes it. */
export function FullscreenImage({ src, alt, className, children }: { src: string; alt: string; className?: string; children: React.ReactNode }) {
  return (
    <DialogPrimitive.Root>
      <DialogPrimitive.Trigger asChild>
        <button type="button" title="View full screen" aria-label={"View " + alt + " full screen"} data-testid="button-view-image"
          className={cn("block max-w-full cursor-zoom-in rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", className)}>{children}</button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content aria-describedby={undefined} data-testid="fullscreen-image" className="fixed inset-0 z-[1000] bg-black outline-none">
          <DialogPrimitive.Title className="sr-only">{alt}</DialogPrimitive.Title>
          <DialogPrimitive.Close asChild>
            <button type="button" aria-label="Close picture" className="block h-full w-full cursor-zoom-out">
              <img src={src} alt={alt} className="h-full w-full object-contain" />
              <span className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-xl border-2 border-white bg-black/70 text-white"><X className="h-5 w-5" /></span>
            </button>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
