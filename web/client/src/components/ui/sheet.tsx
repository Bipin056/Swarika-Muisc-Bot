import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

export const SheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/75" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed inset-y-0 right-0 z-50 flex h-full w-4/5 max-w-xs flex-col border-l border-[#242430] bg-[#121218] p-6 text-[#F4F4F6] shadow-2xl focus:outline-none',
        className
      )}
      {...props}
    >
      <DialogPrimitive.Close
        className="self-end rounded p-2 text-[#A1A1B3] hover:bg-[#181820] hover:text-[#F4F4F6] focus:outline-none focus:ring-2 focus:ring-[#8B5CF6] min-h-[44px] min-w-[44px] inline-flex items-center justify-center cursor-pointer"
        aria-label="Close navigation menu"
      >
        <X className="h-5 w-5" />
      </DialogPrimitive.Close>
      {children}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
SheetContent.displayName = 'SheetContent';
