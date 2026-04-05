import { useScrollAnimate } from "@/hooks/use-scroll-animate";

const steps = [
  {
    number: "01",
    title: "Connect",
    description: "Link your AWS credentials and CI platform. The setup wizard validates everything.",
    command: "optimis init --provider aws",
  },
  {
    number: "02",
    title: "Instrument",
    description: "Install the VSCode plugin. It auto-detects your project and loads the cost model.",
    command: "ext install optimis.vscode",
  },
  {
    number: "03",
    title: "Catch",
    description: "Costly patterns get flagged inline as you code. Fix N+1 queries before they cost you.",
    command: "optimis scan ./src --verbose",
  },
  {
    number: "04",
    title: "Gate",
    description: "Every PR runs through the cost regression gate. Regressions above threshold get blocked.",
    command: "optimis ci --threshold 10%",
  },
];

const HowItWorksSection = () => {
  const { ref: headerRef, isVisible: headerVisible } = useScrollAnimate();

  return (
    <section id="how-it-works" className="relative py-32 bg-secondary/30">
      <div className="container mx-auto px-6">
        <div
          ref={headerRef}
          className={`text-center mb-20 transition-all duration-700 ease-out ${
            headerVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-10"
          }`}
        >
          <p className="text-primary font-mono text-sm font-medium mb-3">How It Works</p>
          <h2 className="text-3xl md:text-5xl font-bold tracking-tight">
            Four steps to cost-aware shipping
          </h2>
        </div>

        {/* Vertical timeline */}
        <div className="relative max-w-2xl mx-auto">
          {/* Timeline line */}
          <div className="absolute left-[19px] top-0 bottom-0 w-px bg-gradient-to-b from-primary/50 via-primary/20 to-transparent hidden sm:block" />

          <div className="space-y-12">
            {steps.map((step, i) => (
              <TimelineStep key={step.number} step={step} index={i} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

const TimelineStep = ({ step, index }: { step: typeof steps[number]; index: number }) => {
  const { ref, isVisible } = useScrollAnimate({ threshold: 0.2 });

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${index * 120}ms` }}
      className={`relative flex gap-6 transition-all duration-600 ease-out ${
        isVisible ? "opacity-100 translate-x-0" : "opacity-0 -translate-x-6"
      }`}
    >
      {/* Dot */}
      <div className="relative z-10 flex-shrink-0">
        <div className={`w-10 h-10 rounded-full border-2 flex items-center justify-center font-mono text-xs font-bold transition-all duration-500 ${
          isVisible
            ? "border-primary bg-primary/10 text-primary"
            : "border-border bg-card text-muted-foreground"
        }`}>
          {step.number}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 pb-2">
        <h3 className="text-xl font-semibold text-foreground mb-1">{step.title}</h3>
        <p className="text-muted-foreground text-sm leading-relaxed mb-3">{step.description}</p>
        <div className="inline-flex items-center gap-2 rounded-md bg-muted/50 border border-border px-3 py-1.5 font-mono text-xs text-muted-foreground">
          <span className="text-primary">$</span>
          {step.command}
        </div>
      </div>
    </div>
  );
};

export default HowItWorksSection;
