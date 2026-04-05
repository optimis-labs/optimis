import { useScrollAnimate } from "@/hooks/use-scroll-animate";
import { GitPullRequest } from "lucide-react";

const PRPreviewSection = () => {
  const { ref, isVisible } = useScrollAnimate();

  return (
    <section className="relative py-32 bg-secondary/30">
      <div className="container mx-auto px-6">
        <div className="grid lg:grid-cols-2 gap-12 items-center max-w-5xl mx-auto">
          {/* Left: Copy */}
          <div
            ref={ref}
            className={`transition-all duration-700 ease-out ${
              isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-10"
            }`}
          >
            <p className="text-primary font-mono text-sm font-medium mb-3">PR Attribution</p>
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-4">
              Every PR tells you what it costs
            </h2>
            <p className="text-muted-foreground leading-relaxed mb-6">
              Optimis posts an automated comment on every pull request — mapping specific code changes to their estimated cloud cost impact. Behavioral costs are separated from infrastructure changes so you know exactly what to fix.
            </p>
            <div className="flex items-center gap-4 text-sm">
              <div className="flex items-center gap-2 text-muted-foreground">
                <span className="w-2 h-2 rounded-full bg-primary" />
                Behavioral costs
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <span className="w-2 h-2 rounded-full bg-muted-foreground/40" />
                Infra costs
              </div>
            </div>
          </div>

          {/* Right: GitHub PR comment mock */}
          <div
            className={`transition-all duration-700 delay-200 ease-out ${
              isVisible ? "opacity-100 translate-x-0" : "opacity-0 translate-x-8"
            }`}
          >
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              {/* Comment header */}
              <div className="flex items-center gap-3 px-5 py-3 border-b border-border bg-muted/30">
                <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center">
                  <GitPullRequest className="w-3.5 h-3.5 text-primary" />
                </div>
                <div className="flex-1">
                  <span className="text-sm font-semibold text-foreground">optimis-bot</span>
                  <span className="text-xs text-muted-foreground ml-2">commented 2 minutes ago</span>
                </div>
              </div>

              {/* Comment body */}
              <div className="p-5 space-y-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground">Cost Impact Summary</span>
                  <span className="font-mono text-destructive font-semibold text-base">+$0.20/1k req</span>
                </div>

                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div className="h-full rounded-full bg-gradient-to-r from-primary to-primary/60" style={{ width: "62%" }} />
                </div>

                {/* Breakdown table */}
                <div className="rounded-lg border border-border overflow-hidden">
                  <div className="grid grid-cols-4 px-3 py-2 bg-muted/50 text-xs font-mono text-muted-foreground border-b border-border">
                    <span className="col-span-1">File</span>
                    <span>Pattern</span>
                    <span>Type</span>
                    <span className="text-right">Delta</span>
                  </div>
                  <div className="grid grid-cols-4 px-3 py-2 text-xs border-b border-border">
                    <span className="text-primary font-mono col-span-1">users.ts:14</span>
                    <span className="text-foreground">N+1 query</span>
                    <span className="text-amber-400">behavioral</span>
                    <span className="text-right text-destructive font-mono">+$0.12</span>
                  </div>
                  <div className="grid grid-cols-4 px-3 py-2 text-xs">
                    <span className="text-primary font-mono col-span-1">api.ts:38</span>
                    <span className="text-foreground">Over-poll</span>
                    <span className="text-amber-400">behavioral</span>
                    <span className="text-right text-destructive font-mono">+$0.08</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                  Cost model v2.4.1 · consistent with IDE estimates
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default PRPreviewSection;
