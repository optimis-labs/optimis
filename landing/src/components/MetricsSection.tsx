import { useEffect, useState, useRef } from "react";
import { useScrollAnimate } from "@/hooks/use-scroll-animate";

const metrics = [
  { value: 60, suffix: "%", prefix: ">", label: "Activation rate", detail: "complete onboarding within 7 days" },
  { value: 90, suffix: "%", prefix: ">", label: "Detection accuracy", detail: "precision on flagged patterns" },
  { value: 30, suffix: " min", prefix: "<", label: "Onboarding time", detail: "median time to first CI run" },
  { value: 3, suffix: "/mo", prefix: "≥", label: "Regressions caught", detail: "per account per month" },
];

function useCountUp(target: number, isVisible: boolean, duration = 1200) {
  const [count, setCount] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    if (!isVisible || started.current) return;
    started.current = true;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setCount(Math.round(eased * target));
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, [isVisible, target, duration]);

  return count;
}

const MetricsSection = () => {
  const { ref: headerRef, isVisible: headerVisible } = useScrollAnimate();

  return (
    <section id="metrics" className="relative py-32">
      <div className="container mx-auto px-6">
        <div
          ref={headerRef}
          className={`text-center mb-16 transition-all duration-700 ease-out ${
            headerVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-10"
          }`}
        >
          <p className="text-primary font-mono text-sm font-medium mb-3">By The Numbers</p>
          <h2 className="text-3xl md:text-5xl font-bold tracking-tight">
            Targets that matter
          </h2>
          <p className="text-muted-foreground mt-4 max-w-xl mx-auto">
            Built from interviews with engineering teams at State Farm, Deloitte, IBM, Nvidia, AWS, and more.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6 max-w-5xl mx-auto">
          {metrics.map((m, i) => (
            <MetricCard key={m.label} metric={m} index={i} />
          ))}
        </div>
      </div>
    </section>
  );
};

const MetricCard = ({ metric: m, index }: { metric: typeof metrics[number]; index: number }) => {
  const { ref, isVisible } = useScrollAnimate({ threshold: 0.2 });
  const count = useCountUp(m.value, isVisible);

  // Ring progress
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const progress = isVisible ? (m.value / 100) : 0;
  const strokeDashoffset = circumference * (1 - Math.min(progress, 1));

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${index * 100}ms` }}
      className={`rounded-xl border border-border bg-card p-6 text-center transition-all duration-600 ease-out ${
        isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6"
      }`}
    >
      {/* Ring gauge for percentage metrics */}
      {m.suffix === "%" ? (
        <div className="relative w-24 h-24 mx-auto mb-4">
          <svg className="w-24 h-24 -rotate-90" viewBox="0 0 80 80">
            <circle cx="40" cy="40" r={radius} fill="none" stroke="hsl(var(--border))" strokeWidth="4" />
            <circle
              cx="40" cy="40" r={radius}
              fill="none"
              stroke="url(#metric-gradient)"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              style={{ transition: "stroke-dashoffset 1.2s cubic-bezier(0.25, 0.46, 0.45, 0.94)" }}
            />
            <defs>
              <linearGradient id="metric-gradient" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="hsl(152, 76%, 52%)" />
                <stop offset="100%" stopColor="hsl(170, 80%, 60%)" />
              </linearGradient>
            </defs>
          </svg>
          <div className="absolute inset-0 flex items-center justify-center font-mono font-bold text-lg text-foreground">
            {m.prefix}{count}{m.suffix}
          </div>
        </div>
      ) : (
        <div className="text-3xl md:text-4xl font-bold text-primary font-mono mb-3 py-2">
          {m.prefix}{count}{m.suffix}
        </div>
      )}
      <div className="font-medium text-foreground text-sm mb-1">{m.label}</div>
      <div className="text-xs text-muted-foreground">{m.detail}</div>
    </div>
  );
};

export default MetricsSection;
