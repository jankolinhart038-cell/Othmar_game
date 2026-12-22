type PlaceholderProps = {
  label: string;
  variant?: "icon" | "portrait" | "item" | "location" | "illustration";
  small?: boolean;
  className?: string;
};

export function Placeholder({ label, variant = "icon", small = false, className = "" }: PlaceholderProps) {
  return (
    <div
      className={`placeholder ${small ? "small" : ""} ${className}`}
      role="img"
      aria-label={`${variant}: ${label}`}
    >
      [{variant.toUpperCase()}]
    </div>
  );
}
