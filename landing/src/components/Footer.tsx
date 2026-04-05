const Footer = () => {
  return (
    <footer className="border-t border-border py-8">
      <div className="container mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
        <span className="font-mono font-bold text-sm text-foreground tracking-tight">optimis<span className="text-primary">.</span></span>
        <p className="text-xs text-muted-foreground">
          © {new Date().getFullYear()} Optimis. Behavioral cost attribution for engineering teams.
        </p>
      </div>
    </footer>
  );
};

export default Footer;
