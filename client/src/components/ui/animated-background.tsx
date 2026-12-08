import { motion } from "framer-motion";

interface AnimatedBackgroundProps {
    variant?: "default" | "hero" | "subtle";
    className?: string;
}

export function AnimatedBackground({ variant = "default", className = "" }: AnimatedBackgroundProps) {
    const intensity = variant === "hero" ? "strong" : variant === "subtle" ? "minimal" : "medium";

    return (
        <div
            className={`fixed inset-0 overflow-hidden bg-background ${className}`}
            style={{ zIndex: -10 }}
        >
            {/* Subtle Electric Cobalt Ambient Wash */}
            <motion.div
                className="absolute inset-0 pointer-events-none"
                style={{ opacity: intensity === "strong" ? 0.14 : intensity === "minimal" ? 0.05 : 0.09 }}
                animate={{
                    background: [
                        "radial-gradient(circle at 0% 0%, hsl(var(--primary) / 0.22) 0%, transparent 50%)",
                        "radial-gradient(circle at 100% 100%, hsl(var(--primary) / 0.16) 0%, transparent 50%)",
                        "radial-gradient(circle at 0% 0%, hsl(var(--primary) / 0.22) 0%, transparent 50%)",
                    ],
                }}
                transition={{
                    duration: 24,
                    repeat: Infinity,
                    ease: "easeInOut",
                }}
            />
        </div>
    );
}
