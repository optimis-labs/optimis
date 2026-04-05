"use client";

import { cn } from "@/lib/utils";
import React from "react";

export interface BentoItem {
    title: string;
    description: string;
    icon: React.ReactNode;
    status?: string;
    tags?: string[];
    meta?: string;
    cta?: string;
    colSpan?: number;
    hasPersistentHover?: boolean;
}

interface BentoGridProps {
    items: BentoItem[];
}

function BentoGrid({ items }: BentoGridProps) {
    return (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 max-w-5xl mx-auto">
            {items.map((item, index) => (
                <div
                    key={index}
                    className={cn(
                        "group relative rounded-xl border border-border bg-card p-1 transition-all duration-500",
                        item.colSpan === 2 && "md:col-span-2",
                        item.hasPersistentHover
                            ? "border-primary/30 shadow-[var(--glow-primary)]"
                            : "hover:border-primary/20 hover:shadow-[var(--glow-primary)]"
                    )}
                >
                    {/* Gradient overlay on hover */}
                    <div
                        className={cn(
                            "absolute inset-0 rounded-xl bg-gradient-to-br from-primary/5 via-transparent to-transparent transition-opacity duration-500",
                            item.hasPersistentHover ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                        )}
                    />

                    <div className="relative z-10 flex flex-col h-full p-5">
                        {/* Header row */}
                        <div className="flex items-center justify-between mb-4">
                            <div className="w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center">
                                {item.icon}
                            </div>
                            <span
                                className={cn(
                                    "text-[10px] font-mono font-semibold px-2.5 py-1 rounded-full border",
                                    item.status === "Live"
                                        ? "bg-primary/10 text-primary border-primary/20"
                                        : item.status === "Beta"
                                        ? "bg-amber-500/10 text-amber-400 border-amber-500/20"
                                        : "bg-muted text-muted-foreground border-border"
                                )}
                            >
                                {item.status || "Active"}
                            </span>
                        </div>

                        {/* Content */}
                        <div className="flex-1 space-y-2">
                            <div className="flex items-baseline justify-between gap-2">
                                <h3 className="font-semibold text-foreground text-sm">
                                    {item.title}
                                </h3>
                                <span className="text-[10px] font-mono text-muted-foreground whitespace-nowrap">
                                    {item.meta}
                                </span>
                            </div>
                            <p className="text-muted-foreground text-xs leading-relaxed">
                                {item.description}
                            </p>
                        </div>

                        {/* Footer */}
                        <div className="flex items-center justify-between mt-4 pt-3 border-t border-border/50">
                            <div className="flex items-center gap-1.5 flex-wrap">
                                {item.tags?.map((tag, i) => (
                                    <span
                                        key={i}
                                        className="text-[10px] font-mono text-muted-foreground bg-muted/50 px-2 py-0.5 rounded-md border border-border/50"
                                    >
                                        #{tag}
                                    </span>
                                ))}
                            </div>
                            <span className="text-[10px] font-mono text-primary opacity-0 group-hover:opacity-100 transition-opacity">
                                {item.cta || "Explore →"}
                            </span>
                        </div>
                    </div>

                    {/* Bottom glow line */}
                    <div
                        className={cn(
                            "absolute bottom-0 left-[10%] right-[10%] h-px bg-gradient-to-r from-transparent via-primary/60 to-transparent transition-opacity duration-500",
                            item.hasPersistentHover ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                        )}
                    />
                </div>
            ))}
        </div>
    );
}

export { BentoGrid };
