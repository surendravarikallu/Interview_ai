import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Brain, ArrowLeft, ShieldCheck, Zap, Eye, EyeOff, Loader2 } from "lucide-react";
import { motion } from "framer-motion";
import { BorderBeam } from "@/components/ui/border-beam";

export default function Login() {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({
    identifier: "",
    password: "",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(formData),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Authentication failed");
      localStorage.removeItem("token");

      toast({ title: "Welcome back!", description: "Access granted to Skillnox Intelligence." });
      window.location.href = "/";
    } catch (error: any) {
      toast({ title: "Access Denied", description: error.message || "Invalid credentials provided.", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background relative overflow-hidden p-6">
      {/* Subtle architectural radial glow */}
      <div className="absolute inset-0 tech-radial-bg pointer-events-none" />

      <motion.button
        initial={{ opacity: 0, x: -12 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        onClick={() => (window.location.href = "/")}
        className="absolute top-8 left-8 flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors group z-20"
      >
        <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
        Back to Home
      </motion.button>

      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-md relative z-10"
      >
        <Card className="rounded-3xl surface-raised overflow-hidden border-border relative shadow-lg">
          <CardHeader className="space-y-5 pt-10 pb-6 text-center">
            <div className="flex items-center justify-center">
              <div className="w-14 h-14 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center shadow-sm">
                <Brain className="w-7 h-7" />
              </div>
            </div>
            <div className="space-y-1.5">
              <CardTitle className="text-2xl font-bold tracking-tight">Sign in to Skillnox AI</CardTitle>
              <CardDescription className="text-sm">Campus Placement &amp; Career Operations Portal</CardDescription>
            </div>
          </CardHeader>

          <CardContent className="px-8 pb-10">
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="space-y-4 text-left">
                <div className="space-y-2">
                  <Label htmlFor="identifier" className="text-xs font-bold uppercase tracking-wider text-muted-foreground ml-1">Email or Roll Number</Label>
                  <Input
                    id="identifier"
                    type="text"
                    placeholder="Email or Roll No. (e.g. 23JK1A0535)"
                    required
                    className="h-12 bg-muted/30 border-border rounded-xl focus:ring-primary focus:border-primary px-4 font-medium"
                    value={formData.identifier}
                    onChange={(e) => setFormData({ ...formData, identifier: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password" className="text-xs font-bold uppercase tracking-wider text-muted-foreground ml-1">Password</Label>
                  <div className="relative flex items-center">
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      placeholder="Enter your password"
                      required
                      className="h-12 bg-muted/30 border-border rounded-xl focus:ring-primary focus:border-primary pl-4 pr-12 font-medium"
                      value={formData.password}
                      onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-4 text-muted-foreground hover:text-foreground transition-colors p-2 rounded-lg"
                      title={showPassword ? "Hide password" : "Show password"}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? (
                        <EyeOff className="w-5 h-5" />
                      ) : (
                        <Eye className="w-5 h-5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <Button type="submit" className="w-full h-12 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-bold shadow-sm transition-colors" disabled={isLoading}>
                {isLoading ? (
                  <div className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Signing in...</span>
                  </div>
                ) : "Sign In"}
              </Button>
            </form>

            <div className="mt-8 pt-8 border-t border-border flex items-center justify-center gap-6 text-muted-foreground">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" />
                <span className="text-xs font-semibold">Secure Login</span>
              </div>
              <div className="w-1 h-1 bg-border rounded-full" />
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4" />
                <span className="text-xs font-semibold">Fast Access</span>
              </div>
            </div>
          </CardContent>
          <BorderBeam size={300} duration={12} />
        </Card>
      </motion.div>

      <div className="mt-12 flex flex-col items-center gap-2 text-muted-foreground">
        <p className="text-sm font-semibold">Skillnox AI Platform</p>
        <p className="text-xs">© 2026 Skillnox. All rights reserved.</p>
      </div>
    </div>
  );
}
