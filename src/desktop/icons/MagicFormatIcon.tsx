import { LucideProps } from 'lucide-react';

/**
 * The Magic Format icon: Lucide's sparkles icon without the small circle at the
 * bottom left. It takes the props of a Lucide icon and carries the same class,
 * so the window's icon styles reach it too.
 */
export function MagicFormatIcon({
  size = 24,
  color = 'currentColor',
  strokeWidth = 2,
  className = '',
  ...rest
}: LucideProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`lucide lucide-magic-format ${className}`.trim()}
      aria-hidden={rest['aria-label'] ? undefined : 'true'}
      {...rest}
    >
      <path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" />
      <path d="M20 2v4" />
      <path d="M22 4h-4" />
    </svg>
  );
}
