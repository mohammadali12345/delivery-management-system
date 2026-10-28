"use client";
// Radix-based overlays with CSS enter/exit animations driven by data-state.
import { Dialog as D, DropdownMenu as DM, Popover as P, Tooltip as T } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/* ─── Dialog ─── */
export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <D.Portal>
      <D.Overlay className="anim-overlay fixed inset-0 z-50 bg-[rgb(8_12_21/0.45)] backdrop-blur-[2px]" />
      <D.Content
        className={cn(
          "anim-dialog fixed left-1/2 top-1/2 z-50 w-[calc(100vw-32px)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-surface p-5 shadow-lg focus:outline-none",
          className,
        )}
      >
        <div className="mb-4 pe-8">
          <D.Title className="text-[15px] font-semibold tracking-[-0.01em]">{title}</D.Title>
          {description ? (
            <D.Description className="mt-1 text-[13px] text-muted">{description}</D.Description>
          ) : (
            <D.Description className="sr-only">{title}</D.Description>
          )}
        </div>
        {children}
        <D.Close className="absolute end-3 top-3 rounded-md p-1.5 text-subtle transition-colors hover:bg-surface-3 hover:text-fg" aria-label="Close">
          <X className="size-4" />
        </D.Close>
      </D.Content>
    </D.Portal>
  );
}

/* ─── Sheet (mobile navigation drawer) ─── */
export function SheetContent({ children, title }: { children: React.ReactNode; title: string }) {
  return (
    <D.Portal>
      <D.Overlay className="anim-overlay fixed inset-0 z-50 bg-[rgb(8_12_21/0.5)]" />
      <D.Content className="anim-sheet fixed inset-y-0 start-0 z-50 flex w-[280px] max-w-[85vw] flex-col bg-nav shadow-lg focus:outline-none">
        <D.Title className="sr-only">{title}</D.Title>
        <D.Description className="sr-only">{title}</D.Description>
        {children}
      </D.Content>
    </D.Portal>
  );
}

/* ─── Dropdown menu ─── */
export const Menu = DM.Root;
export const MenuTrigger = DM.Trigger;

export function MenuContent({ className, align = "end", ...props }: React.ComponentProps<typeof DM.Content>) {
  return (
    <DM.Portal>
      <DM.Content
        align={align}
        sideOffset={6}
        className={cn("anim-pop z-50 min-w-[200px] rounded-lg border border-border bg-surface p-1 shadow-md", className)}
        {...props}
      />
    </DM.Portal>
  );
}

export function MenuItem({ className, ...props }: React.ComponentProps<typeof DM.Item>) {
  return (
    <DM.Item
      className={cn(
        "flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-fg outline-none transition-colors data-[disabled]:cursor-not-allowed data-[highlighted]:bg-surface-3 data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-muted",
        className,
      )}
      {...props}
    />
  );
}

export const MenuSeparator = () => <DM.Separator className="my-1 h-px bg-border" />;
export const MenuLabel = ({ children }: { children: React.ReactNode }) => (
  <DM.Label className="px-2 py-1.5 text-[11.5px] font-medium uppercase tracking-wider text-subtle">{children}</DM.Label>
);

/* ─── Popover ─── */
export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export function PopoverContent({ className, align = "end", ...props }: React.ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content
        align={align}
        sideOffset={6}
        className={cn("anim-pop z-50 w-80 rounded-lg border border-border bg-surface p-3 shadow-md focus:outline-none", className)}
        {...props}
      />
    </P.Portal>
  );
}

/* ─── Tooltip ─── */
export function Tip({ content, children, side = "top" }: { content: React.ReactNode; children: React.ReactNode; side?: "top" | "right" | "bottom" | "left" }) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          sideOffset={6}
          className="anim-pop z-[60] max-w-xs rounded-md bg-[#0d1424] px-2 py-1 text-[12px] font-medium text-white shadow-md dark:bg-[#e8ebf1] dark:text-[#0d1424]"
        >
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
