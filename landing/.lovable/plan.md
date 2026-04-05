

## Plan: Align navbar with hero content margins

The navbar uses Tailwind's `container` class (max-width varies by breakpoint) while the hero content uses `max-w-6xl` (1152px). This causes the logo and "Get Started" button to sit at different margins than the page content.

### Change

**`src/components/NavBar.tsx`** (line 22): Replace `container mx-auto` with `mx-auto max-w-6xl` to match the hero section's container width.

```
// Before
<div className="container mx-auto flex items-center justify-between h-20 px-6">

// After
<div className="mx-auto max-w-6xl flex items-center justify-between h-20 px-6">
```

Single line change. Everything else stays the same.

