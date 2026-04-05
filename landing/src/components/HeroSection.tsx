import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfiniteSlider } from "@/components/ui/infinite-slider";
import { ProgressiveBlur } from "@/components/ui/progressive-blur";

const terminalLines = [
  { type: "prompt", text: "$ optimis analyze src/services/users.ts" },
  { type: "output", text: "⏳ Scanning behavioral patterns..." },
  { type: "output", text: "" },
  { type: "warning", text: "  ⚠  N+1 query detected at line 14" },
  { type: "detail", text: "     └─ db.users.find() called in loop" },
  { type: "cost", text: "     └─ est. +$0.12 / 1k requests" },
  { type: "output", text: "" },
  { type: "warning", text: "  ⚠  Over-polling detected at line 38" },
  { type: "detail", text: "     └─ setInterval(fetchStatus, 500)" },
  { type: "cost", text: "     └─ est. +$0.08 / 1k requests" },
  { type: "output", text: "" },
  { type: "summary", text: "  ✓  2 patterns found · +$0.20/1k total" },
  { type: "output", text: "" },
  { type: "prompt", text: "$ _" },
];

const colorMap: Record<string, string> = {
  prompt: "text-primary",
  output: "text-muted-foreground",
  warning: "text-amber-400",
  detail: "text-muted-foreground",
  cost: "text-primary",
  summary: "text-foreground font-semibold",
};

const logos = [
  { name: "AWS", svg: (
    <svg viewBox="0 0 80 24" className="h-5 w-auto fill-muted-foreground/60">
      <text x="0" y="18" fontSize="16" fontFamily="monospace" fontWeight="600">AWS</text>
    </svg>
  )},
  { name: "GCP", svg: (
    <svg viewBox="0 0 80 24" className="h-5 w-auto fill-muted-foreground/60">
      <text x="0" y="18" fontSize="16" fontFamily="monospace" fontWeight="600">GCP</text>
    </svg>
  )},
  { name: "Azure", svg: (
    <svg viewBox="0 0 80 24" className="h-5 w-auto fill-muted-foreground/60">
      <text x="0" y="18" fontSize="16" fontFamily="monospace" fontWeight="600">Azure</text>
    </svg>
  )},
  { name: "Vercel", svg: (
    <svg viewBox="0 0 80 24" className="h-5 w-auto fill-muted-foreground/60">
      <text x="0" y="18" fontSize="16" fontFamily="monospace" fontWeight="600">Vercel</text>
    </svg>
  )},
  { name: "Docker", svg: (
    <svg viewBox="0 0 80 24" className="h-5 w-auto fill-muted-foreground/60">
      <text x="0" y="18" fontSize="16" fontFamily="monospace" fontWeight="600">Docker</text>
    </svg>
  )},
  { name: "GitHub", svg: (
    <svg viewBox="0 0 80 24" className="h-5 w-auto fill-muted-foreground/60">
      <text x="0" y="18" fontSize="16" fontFamily="monospace" fontWeight="600">GitHub</text>
    </svg>
  )},
];

const HeroSection = () => {
  const [visibleLines, setVisibleLines] = useState(0);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsVisible(true), 100);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    let i = 0;
    const interval = setInterval(() => {
      i++;
      setVisibleLines(i);
      if (i >= terminalLines.length) clearInterval(interval);
    }, 180);
    return () => clearInterval(interval);
  }, [isVisible]);

  return (
    <>
      <section className="relative overflow-hidden pt-28 md:pt-40">
        <div className="absolute inset-0 hero-glow" />
        <div className="absolute inset-0 grid-pattern opacity-10" />
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[1000px] h-[600px] rounded-full bg-primary/3 blur-[180px]" />

        <div className="relative mx-auto max-w-6xl px-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            {/* Left column */}
            <div
              className={`transition-all duration-1000 ease-out ${
                isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"
              }`}
            >
              <div className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary px-4 py-1.5 text-xs font-mono text-muted-foreground mb-8">
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-glow-pulse" />
                Python · Node.js · AWS
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.1] mb-6">
                Know the cost of your code{" "}
                <span className="text-primary">before it ships</span>
              </h1>

              <p className="text-lg text-muted-foreground leading-relaxed max-w-xl mb-8">
                Optimis attributes cloud billing changes to runtime code behaviors — right in your IDE and CI pipeline. No more billing surprises.
              </p>

              <div className="flex flex-col sm:flex-row items-start gap-3">
                <Button size="lg" asChild className="glow-border">
                  <a href="#cta">
                    Start Free — 30 min setup
                    <ChevronRight className="ml-1 h-4 w-4" />
                  </a>
                </Button>
                <Button variant="ghost" size="lg" asChild>
                  <a href="#how-it-works">
                    See How It Works
                  </a>
                </Button>
              </div>
            </div>

            {/* Right column — Terminal */}
            <div
              className={`transition-all duration-1000 delay-300 ease-out ${
                isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-12"
              }`}
            >
              <div className="rounded-xl border border-border bg-card overflow-hidden glow-border">
                <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-muted/30">
                  <span className="w-3 h-3 rounded-full bg-destructive/50" />
                  <span className="w-3 h-3 rounded-full bg-amber-500/50" />
                  <span className="w-3 h-3 rounded-full bg-primary/50" />
                  <span className="ml-3 text-xs font-mono text-muted-foreground">Terminal</span>
                </div>
                <div className="p-5 font-mono text-[13px] leading-6 min-h-[320px]">
                  {terminalLines.slice(0, visibleLines).map((line, i) => (
                    <div
                      key={i}
                      className={`${colorMap[line.type]} ${
                        i === visibleLines - 1 ? "animate-fade-in-up" : ""
                      }`}
                      style={{ animationDuration: "0.3s" }}
                    >
                      {line.text || "\u00A0"}
                    </div>
                  ))}
                  {visibleLines < terminalLines.length && (
                    <span className="inline-block w-2 h-4 bg-primary animate-blink" />
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Logo slider */}
        <div className="relative mx-auto mt-20 max-w-6xl px-6 overflow-hidden">
          <div
            className={`transition-all duration-1000 delay-500 ease-out ${
              isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"
            }`}
          >
            <p className="text-center text-xs font-mono text-muted-foreground mb-6 uppercase tracking-widest">
              Works with your stack
            </p>
            <div className="relative">
              <InfiniteSlider gap={48} duration={30}>
                {logos.map((logo) => (
                  <div key={logo.name} className="flex items-center justify-center px-4">
                    {logo.svg}
                  </div>
                ))}
              </InfiniteSlider>
              <ProgressiveBlur
                className="pointer-events-none absolute left-0 top-0 h-full w-24"
                direction="left"
                blurIntensity={0.5}
              />
              <ProgressiveBlur
                className="pointer-events-none absolute right-0 top-0 h-full w-24"
                direction="right"
                blurIntensity={0.5}
              />
            </div>
          </div>
        </div>

        <div className="h-24" />
      </section>
    </>
  );
};

export default HeroSection;
