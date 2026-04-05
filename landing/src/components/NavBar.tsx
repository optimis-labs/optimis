import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ChevronRight } from "lucide-react";

const NavBar = () => {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <nav
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-500 ${
        scrolled
          ? "bg-background/80 backdrop-blur-xl border-b border-border/40 shadow-lg shadow-background/20"
          : "bg-transparent"
      }`}
    >
      <div className="mx-auto max-w-6xl flex items-center justify-between h-20 px-6">
        <a href="#" className="font-mono font-bold text-lg text-foreground tracking-tight">
          optimis<span className="text-primary">.</span>
        </a>

        <div className="hidden md:flex items-center gap-0.5 rounded-full border border-border/50 bg-secondary/40 backdrop-blur-sm px-1.5 py-1">
          {["Features", "How It Works", "Metrics"].map((item) => (
            <a
              key={item}
              href={`#${item.toLowerCase().replace(/\s+/g, "-")}`}
              className="px-4 py-1.5 text-sm text-muted-foreground hover:text-foreground rounded-full hover:bg-muted/60 transition-all duration-200"
            >
              {item}
            </a>
          ))}
        </div>

        <Button size="sm" asChild className="hidden sm:inline-flex rounded-full px-5">
          <a href="#cta">
            Get Started
            <ChevronRight className="ml-1 h-3.5 w-3.5" />
          </a>
        </Button>
      </div>
    </nav>
  );
};

export default NavBar;
