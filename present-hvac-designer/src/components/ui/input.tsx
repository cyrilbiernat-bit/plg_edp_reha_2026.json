import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs outline-none',
      'focus-visible:ring-2 focus-visible:ring-primary/50',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        'w-full rounded-md border border-border bg-background px-2.5 py-2 text-xs outline-none resize-none',
        'focus-visible:ring-2 focus-visible:ring-primary/50',
        className,
      )}
      {...props}
    />
  ),
);
Textarea.displayName = 'Textarea';
