import { Code, GitPullRequest, ShieldCheck, Zap } from "lucide-react";
import { useScrollAnimate } from "@/hooks/use-scroll-animate";
import { BentoGrid, type BentoItem } from "@/components/ui/bento-grid";

const features: BentoItem[] = [
  {
    title: "IDE Instrumentation",
    meta: "VSCode · JetBrains",
    description:
      "Cost estimates appear inline as you write — the plugin flags N+1 queries, hot loops, and over-polling before you push.",
    icon: <Code className="w-4 h-4 text-primary" />,
    status: "Live",
    tags: ["Inline", "Real-time", "AI"],
    colSpan: 2,
    hasPersistentHover: true,
    cta: "Learn more →",
  },
  {
    title: "CI/CD Cost Gate",
    meta: "GitHub Actions",
    description:
      "Block PRs that exceed your cost regression threshold automatically. No more surprise bills after deploy.",
    icon: <ShieldCheck className="w-4 h-4 text-primary" />,
    status: "Active",
    tags: ["CI/CD", "Automation"],
    cta: "Configure →",
  },
  {
    title: "PR Attribution",
    meta: "per-commit",
    description:
      "Every PR gets a cost breakdown separating behavioral changes from infrastructure changes with line-level detail.",
    icon: <GitPullRequest className="w-4 h-4 text-primary" />,
    tags: ["Reports", "Breakdown"],
    colSpan: 2,
    cta: "See example →",
  },
  {
    title: "30-Minute Setup",
    meta: "3 steps",
    description:
      "Cloud credentials → CI token → Plugin install. The setup wizard handles every step — no procurement, no lengthy config.",
    icon: <Zap className="w-4 h-4 text-primary" />,
    status: "Beta",
    tags: ["Onboarding", "Wizard"],
    cta: "Get started →",
  },
];

const FeaturesSection = () => {
  const { ref: headerRef, isVisible: headerVisible } = useScrollAnimate();
  const { ref: gridRef, isVisible: gridVisible } = useScrollAnimate({ threshold: 0.05 });

  return (
    <section id="features" className="relative py-32">
      <div className="container mx-auto px-6">
        <div
          ref={headerRef}
          className={`text-center mb-16 transition-all duration-700 ease-out ${
            headerVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-10"
          }`}
        >
          <p className="text-primary font-mono text-sm font-medium mb-3">Core Features</p>
          <h2 className="text-3xl md:text-5xl font-bold tracking-tight">
            Cost visibility at every stage
          </h2>
        </div>

        <div
          ref={gridRef}
          className={`transition-all duration-700 ease-out ${
            gridVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-10"
          }`}
        >
          <BentoGrid items={features} />
        </div>
      </div>
    </section>
  );
};

export default FeaturesSection;
