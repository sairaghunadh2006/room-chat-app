type Props = {
  emoji: string;
  color: string;
  size?: "sm" | "md" | "lg" | "xl";
  online?: boolean;
  className?: string;
};

const SIZES = {
  sm: "h-8 w-8 text-base",
  md: "h-10 w-10 text-xl",
  lg: "h-14 w-14 text-3xl",
  xl: "h-20 w-20 text-5xl",
};

export default function Avatar({ emoji, color, size = "md", online, className = "" }: Props) {
  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      <span
        className={`inline-flex items-center justify-center rounded-full ring-2 ring-surface/80 select-none ${SIZES[size]}`}
        style={{ backgroundColor: color }}
        aria-hidden
      >
        <span className="leading-none">{emoji}</span>
      </span>
      {online !== undefined && (
        <span
          className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-surface ${
            online ? "bg-mint" : "bg-muted/40"
          }`}
          title={online ? "Online" : "Reconnecting…"}
        />
      )}
    </span>
  );
}
