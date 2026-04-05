import { useScrollAnimate } from "@/hooks/use-scroll-animate";

const CTASection = () => {
  const { ref, isVisible } = useScrollAnimate();

  return (
    <section id="cta" className="relative py-32">
      <div className="absolute inset-0 grid-pattern opacity-20" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] rounded-full bg-primary/5 blur-[120px]" />

      <div
        ref={ref}
        className={`relative container mx-auto px-6 text-center transition-all duration-800 ease-out ${
          isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-12"
        }`}
      >
        <h2 className="text-3xl md:text-5xl font-bold tracking-tight max-w-2xl mx-auto">
          Stop discovering cost bugs in your{" "}
          <span className="text-primary">billing dashboard</span>
        </h2>
        <p className="text-muted-foreground mt-4 max-w-lg mx-auto text-lg">
          Set up Optimis in under 30 minutes. Catch behavioral cost regressions before they ship.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center mt-8">
          <button className="inline-flex items-center justify-center rounded-lg bg-primary px-8 py-3.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors glow-border-strong">
            Get Started Free
          </button>
          <button className="inline-flex items-center justify-center rounded-lg border border-border bg-secondary px-8 py-3.5 text-sm font-medium text-secondary-foreground hover:bg-muted transition-colors">
            Book a Demo
          </button>
        </div>
        <p className="text-xs text-muted-foreground mt-4 font-mono">
          No credit card required · AWS · Python &amp; Node.js · VSCode
        </p>
      </div>
    </section>
  );
};

export default CTASection;
