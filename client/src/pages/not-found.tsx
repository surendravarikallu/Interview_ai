import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Home, ArrowLeft, SearchX } from "lucide-react";
import { motion } from "framer-motion";
import { BorderBeam } from "@/components/ui/border-beam";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background relative overflow-hidden p-6">
      <div className="absolute inset-0 tech-radial-bg pointer-events-none" />

      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-lg relative z-10"
      >
        <Card className="rounded-3xl surface-raised overflow-hidden border-border relative shadow-lg">
          <CardContent className="p-10 text-center">
            <div className="flex items-center justify-center mb-6">
              <div className="w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                <SearchX className="w-8 h-8 text-primary" />
              </div>
            </div>

            <div className="text-7xl font-bold font-mono tabular-nums tracking-tighter text-primary/25 mb-2 select-none">
              404
            </div>

            <h1 className="text-2xl font-black tracking-tight mb-3" data-testid="text-not-found-title">
              Page Not Found
            </h1>
            <p className="text-muted-foreground mb-8 leading-relaxed">
              The page you're looking for doesn't exist or has been moved.
              Check the URL or head back to your dashboard.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Button
                variant="outline"
                size="lg"
                onClick={() => window.history.back()}
                className="rounded-2xl px-8 h-12 font-bold border-border hover:bg-accent"
                data-testid="button-go-back"
              >
                <ArrowLeft className="w-4 h-4 mr-2" />
                Go Back
              </Button>
              <Link href="/">
                <Button
                  size="lg"
                  className="rounded-2xl px-8 h-12 font-bold bg-primary hover:bg-primary/90 shadow-lg shadow-primary/20"
                  data-testid="button-go-home"
                >
                  <Home className="w-4 h-4 mr-2" />
                  Dashboard
                </Button>
              </Link>
            </div>
          </CardContent>
          <BorderBeam size={300} duration={12} />
        </Card>
      </motion.div>
    </div>
  );
}
