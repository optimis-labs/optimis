const OptimisLogo = ({ size = 32, className = "" }: { size?: number; className?: string }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
  >
    {/* Outer ring */}
    <circle cx="20" cy="20" r="16" stroke="url(#logo-gradient)" strokeWidth="3" fill="none" />
    {/* Inner pulse / arrow line */}
    <path
      d="M12 22 L17 17 L22 21 L28 13"
      stroke="url(#logo-gradient)"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
    {/* Arrow tip */}
    <path
      d="M25 13 L28 13 L28 16"
      stroke="url(#logo-gradient)"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
    <defs>
      <linearGradient id="logo-gradient" x1="4" y1="36" x2="36" y2="4" gradientUnits="userSpaceOnUse">
        <stop stopColor="hsl(152, 76%, 52%)" />
        <stop offset="1" stopColor="hsl(170, 80%, 60%)" />
      </linearGradient>
    </defs>
  </svg>
);

export default OptimisLogo;
